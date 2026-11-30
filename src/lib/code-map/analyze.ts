import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeGitRef } from './access';
import { classifyFile, MODULES, subsystemOf } from './classify';
import {
  applyNumstat,
  emptyChange,
  isIgnoredChangePath,
  parseGitLog,
  parseNumstat,
  type NumstatRow,
} from './git-report';
import { buildImpacts, buildModuleLinks, linkImports, suggestTests } from './graph';
import { parseSource } from './parse-source';
import { isEnvFile, omitFileSnippets } from './redact';
import type { AnalysisReport, AnalyzeOptions, FileChange, MapFile, ProjectReport, TestRun } from './types';

const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.sql', '.html', '.css']);
const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  'dist',
  'release',
  'coverage',
  '.git',
  'data',
  'assets',
  'untitled folder',
  'sample-playlist',
  'kiosk',
  '.data',
  'backups',
]);

export type CommandResult = { code: number; stdout: string; stderr: string };
export type CommandRunner = (args: string[], cwd: string) => Promise<CommandResult>;

export function defaultGitRunner(): CommandRunner {
  return (args, cwd) =>
    new Promise((resolve) => {
      execFile('git', args, { cwd, timeout: 30_000, maxBuffer: 12_000_000 }, (error, stdout, stderr) => {
        const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : 1) : 0;
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      });
    });
}

let runner: CommandRunner = defaultGitRunner();

export function setGitRunner(next: CommandRunner | null): void {
  runner = next ?? defaultGitRunner();
}

export function resolvePocketRoot(cwd = process.cwd()): string {
  const candidates = [cwd, path.resolve(cwd, '..'), path.resolve(cwd, '../..')];
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'piksel-orders-app', 'package.json')) &&
      fs.existsSync(path.join(candidate, 'piksel-player', 'package.json'))
    ) {
      return candidate;
    }
  }
  throw new Error('Nerasta Piksel Pocket šaknis su piksel-orders-app ir piksel-player.');
}

const PROJECTS = [
  {
    id: 'orders-app',
    title: 'Užsakymų programa',
    dir: 'piksel-orders-app',
    roots: ['src', 'scripts', 'supabase/migrations', 'public/skaiciuokle'],
  },
  {
    id: 'player',
    title: 'Piksel Player',
    dir: 'piksel-player',
    roots: ['.'],
  },
  {
    id: 'api-server',
    title: 'Player API',
    dir: 'piksel-api-server',
    roots: ['.'],
  },
] as const;

const NOT_SCANNED = [
  { path: 'piksel-orders', reason: 'Senesnė užsakymų kopija, ne dabartinė programa.' },
  { path: 'piksel-orders-app 2', reason: 'Atsarginė kopija.' },
  { path: 'ocr-prod-deploy', reason: 'Atskira diegimo kopija, ne šios analizės medis.' },
  { path: 'play-live-fix', reason: 'Atskiras darbinis medis, ne pagrindinė šaka.' },
  { path: 'piksel-mail-mac', reason: 'Atskiras katalogas be git šaknies šiame aplanke.' },
  { path: 'piksel-mail-server', reason: 'Atskiras katalogas be git šaknies šiame aplanke.' },
  { path: 'piksel-recorder-android', reason: 'Atskiras katalogas be git šaknies šiame aplanke.' },
  { path: 'piksel-player/kiosk', reason: 'Diegimo skriptai, ne grotuvo kodas.' },
  { path: 'piksel-api-server/data/player-ui', reason: 'Publikuota grotuvo kopija, kad nebūtų skaičiuojama du kartus.' },
  { path: '.hub-alert-deploy', reason: 'Atskiros diegimo kopijos aplankas, ne šios programos medis.' },
  { path: 'piksel-orders-app/public/skaiciuokle/assets', reason: 'Trečių šalių suglaudintos bibliotekos (xlsx, jszip).' },
];

function walk(absRoot: string, rel: string, out: string[]): void {
  const abs = path.join(absRoot, rel === '.' ? '' : rel);
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const child = rel === '.' || rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(absRoot, child, out);
      continue;
    }
    if (!CODE_EXT.has(path.extname(entry.name).toLowerCase())) continue;
    out.push(child.replace(/\\/g, '/'));
  }
}

function readText(abs: string): { text: string | null; note?: string } {
  try {
    const stat = fs.statSync(abs);
    if (stat.size > 1_200_000) return { text: null, note: 'Failas per didelis šiai analizei.' };
    const buffer = fs.readFileSync(abs);
    if (buffer.includes(0)) return { text: null, note: 'Dvejetainis failas. Turinys neanalizuotas.' };
    return { text: buffer.toString('utf8') };
  } catch {
    return { text: null, note: 'Failo perskaityti nepavyko.' };
  }
}

function countLines(abs: string): number | null {
  const read = readText(abs);
  if (!read.text) return null;
  return read.text.split('\n').length;
}

function parseNameStatus(text: string): Map<string, { status: FileChange['status']; oldPath?: string }> {
  const result = new Map<string, { status: FileChange['status']; oldPath?: string }>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const code = parts[0] ?? '';
    if ((code.startsWith('R') || code.startsWith('C')) && parts[2]) {
      result.set(parts[2], { status: 'renamed', oldPath: parts[1] });
    } else if (parts[1]) {
      const status = code.startsWith('A') ? 'added' : code.startsWith('D') ? 'deleted' : 'modified';
      result.set(parts[1], { status });
    }
  }
  return result;
}

function looksLikeCode(relPath: string): boolean {
  return CODE_EXT.has(path.extname(relPath).toLowerCase());
}

async function gitText(cwd: string, args: string[]): Promise<CommandResult> {
  return runner(args, cwd);
}

async function collectProjectGit(
  projectId: string,
  title: string,
  root: string,
  base: string,
  includeWorktree: boolean
): Promise<{ project: ProjectReport; changes: Map<string, FileChange> }> {
  const project: ProjectReport = {
    id: projectId,
    title,
    root,
    branch: null,
    head: null,
    base,
    baseResolved: null,
    gitStatus: 'failed',
    gitError: null,
    compareLabel: 'Git palyginimas nepavyko',
    commits: [],
    ignoredChangeCount: 0,
    ignoredChangeExamples: [],
  };
  const changes = new Map<string, FileChange>();
  const head = await gitText(root, ['rev-parse', 'HEAD']);
  const branch = await gitText(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (head.code !== 0) {
    project.gitError = (head.stderr || branch.stderr || 'Git repozitorija nepasiekiama').trim().slice(0, 300);
    return { project, changes };
  }
  project.head = head.stdout.trim();
  project.branch = branch.code === 0 ? branch.stdout.trim() : null;
  const log = await gitText(root, ['log', '-40', '--pretty=format:%H%x09%cI%x09%s']);
  if (log.code === 0) {
    project.commits = log.stdout
      .split('\n')
      .map((line) => {
        const [sha, date, ...rest] = line.split('\t');
        return { sha: sha ?? '', date: date ?? '', subject: rest.join('\t') };
      })
      .filter((commit) => commit.sha);
  }

  const verified = await gitText(root, ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`]);
  const rangeOk = verified.code === 0;
  project.baseResolved = rangeOk ? verified.stdout.trim() : null;
  if (!rangeOk) {
    project.gitError = `Bazė „${base}“ šioje repozitorijoje nerasta.`;
    project.gitStatus = 'partial';
    project.compareLabel = includeWorktree ? 'Tik neišsaugoti pakeitimai' : 'Palyginimo nėra';
  } else {
    project.gitStatus = 'ok';
    project.compareLabel = includeWorktree ? `${base}...HEAD ir darbo kopija` : `${base}...HEAD`;
    const [numstat, names, touches] = await Promise.all([
      gitText(root, ['diff', '--numstat', '-M', `${base}...HEAD`]),
      gitText(root, ['diff', '--name-status', '-M', `${base}...HEAD`]),
      gitText(root, ['log', '--pretty=format:COMMIT%x09%H%x09%cI%x09%s', '--name-only', '--max-count=400', `${base}..HEAD`]),
    ]);
    if (numstat.code !== 0 || names.code !== 0) {
      project.gitStatus = 'partial';
      project.gitError = (numstat.stderr || names.stderr || 'git diff nepavyko').trim().slice(0, 300);
      project.compareLabel = includeWorktree ? 'Šakų palyginimas nepavyko. Rodoma darbo kopija.' : 'Šakų palyginimas nepavyko';
    } else {
      mergeDiff(project, changes, 'range', numstat.stdout, names.stdout);
      const commitTouches = touches.code === 0 ? parseGitLog(touches.stdout) : [];
      if (touches.stdout.split('\n').filter((line) => line.startsWith('COMMIT\t')).length >= 400) {
        project.gitError = 'Commit istorija sutrumpinta iki 400 įrašų. Senesnių failų data gali būti tuščia.';
        project.gitStatus = 'partial';
      }
      for (const change of changes.values()) {
        for (const commit of commitTouches) {
          if (!commit.files.includes(change.path) && !(change.status === 'renamed' && commit.files.includes(change.path))) continue;
          if (change.commits.length < 5) {
            change.commits.push({ sha: commit.sha, date: commit.date, subject: commit.subject });
          }
          if (!change.latestDate) change.latestDate = commit.date;
        }
      }
    }
  }

  if (includeWorktree) {
    const [numstat, names, untracked] = await Promise.all([
      gitText(root, ['diff', '--numstat', '-M', 'HEAD']),
      gitText(root, ['diff', '--name-status', '-M', 'HEAD']),
      gitText(root, ['ls-files', '--others', '--exclude-standard']),
    ]);
    if (numstat.code !== 0) {
      project.gitStatus = project.gitStatus === 'ok' ? 'partial' : project.gitStatus;
      project.gitError = project.gitError ?? (numstat.stderr || 'Darbo kopijos diff nepavyko').trim().slice(0, 300);
    } else {
      mergeDiff(project, changes, 'worktree', numstat.stdout, names.stdout);
    }
    if (untracked.code === 0) {
      for (const rel of untracked.stdout.split('\n').map((line) => line.trim()).filter(Boolean)) {
        if (isIgnoredChangePath(rel)) {
          noteIgnored(project, rel);
          continue;
        }
        const change = changes.get(rel) ?? emptyChange(projectId, rel);
        change.status = 'untracked';
        if (!change.sources.includes('untracked')) change.sources.push('untracked');
        if (!isEnvFile(rel) && looksLikeCode(rel)) {
          const lines = countLines(path.join(root, rel));
          change.worktreeAdded = lines;
          change.worktreeDeleted = lines === null ? null : 0;
          if (lines === null) change.binary = true;
        }
        changes.set(rel, change);
      }
    }
  }

  for (const change of changes.values()) change.projectId = projectId;
  return { project, changes };
}

function noteIgnored(project: ProjectReport, rel: string) {
  project.ignoredChangeCount += 1;
  if (project.ignoredChangeExamples.length < 5) project.ignoredChangeExamples.push(rel);
}

function mergeDiff(
  project: ProjectReport,
  changes: Map<string, FileChange>,
  source: 'range' | 'worktree',
  numstatText: string,
  nameStatusText: string
) {
  const names = parseNameStatus(nameStatusText);
  const rows = new Map<string, NumstatRow>();
  for (const row of parseNumstat(numstatText)) rows.set(row.path, row);
  const paths = new Set<string>([...names.keys(), ...rows.keys()]);
  for (const rel of paths) {
    if (isIgnoredChangePath(rel)) {
      noteIgnored(project, rel);
      continue;
    }
    const change = changes.get(rel) ?? emptyChange(project.id, rel);
    const named = names.get(rel);
    if (named && source === 'range') change.status = named.status;
    if (named && source === 'worktree' && change.sources.length === 0) change.status = named.status;
    const row = rows.get(rel);
    if (row) applyNumstat(change, row, source);
    else if (!change.sources.includes(source)) change.sources.push(source);
    changes.set(rel, change);
  }
}

function scanProject(projectId: string, root: string, roots: readonly string[]): MapFile[] {
  const rels: string[] = [];
  for (const start of roots) walk(root, start, rels);
  const unique = [...new Set(rels)].sort();
  const fileSet = new Set(unique);
  const routeFiles = unique.filter((rel) => /\/route\.tsx?$/.test(rel));
  const files: MapFile[] = unique.map((rel) => {
    const subsystem = subsystemOf(rel);
    const base: MapFile = {
      id: `${projectId}:${rel}`,
      projectId,
      path: rel,
      moduleId: classifyFile(projectId, rel),
      subsystemId: subsystem.id,
      subsystemLabel: subsystem.label,
      functions: [],
      functionOverflow: 0,
      parseStatus: 'skipped',
      imports: [],
      tables: [],
    };
    if (isEnvFile(rel) || omitFileSnippets(rel)) {
      base.parseNote = 'Turinys neanalizuotas, kad nepatektų raktai ar slaptažodžiai.';
      return base;
    }
    const read = readText(path.join(root, rel));
    if (!read.text) {
      base.parseStatus = 'failed';
      base.parseNote = read.note;
      return base;
    }
    try {
      const parsed = parseSource(rel, read.text);
      base.functions = parsed.functions;
      base.functionOverflow = parsed.functionOverflow;
      base.imports = parsed.imports;
      base.tables = parsed.tables;
      base.parseStatus = parsed.parseStatus;
      base.parseNote = parsed.parseNote;
    } catch {
      base.parseStatus = 'failed';
      base.parseNote = 'Analizė šiam failui nulūžo. Ryšiai iš jo nežinomi.';
    }
    return base;
  });
  for (const file of files) {
    if (file.parseStatus === 'failed' || file.parseStatus === 'skipped') continue;
    linkImports(file, fileSet, routeFiles);
  }
  return files;
}

const EMPTY_TEST: TestRun = {
  ran: false,
  at: null,
  exitCode: null,
  files: [],
  output: '',
  note: 'Testai dar nepaleisti. Mygtukas paleidžia tik susijusius testus ir tik tada čia atsiranda rezultatas.',
};

export async function analyzeCodeMap(options: AnalyzeOptions = {}): Promise<AnalysisReport> {
  const pocketRoot = options.pocketRoot ?? resolvePocketRoot();
  const base = assertSafeGitRef(options.base?.trim() || 'main');
  const includeWorktree = options.includeWorktree !== false;
  const files: MapFile[] = [];
  const projects: ProjectReport[] = [];
  const changes: FileChange[] = [];

  for (const def of PROJECTS) {
    const root = path.join(pocketRoot, def.dir);
    const scanned = fs.existsSync(root) ? scanProject(def.id, root, def.roots) : [];
    files.push(...scanned);
    const git = fs.existsSync(path.join(root, '.git'))
      ? await collectProjectGit(def.id, def.title, root, base, includeWorktree)
      : {
          project: {
            id: def.id,
            title: def.title,
            root,
            branch: null,
            head: null,
            base,
            baseResolved: null,
            gitStatus: 'failed' as const,
            gitError: 'Šiame kataloge nėra .git',
            compareLabel: 'Git nėra',
            commits: [],
            ignoredChangeCount: 0,
            ignoredChangeExamples: [],
          },
          changes: new Map<string, FileChange>(),
        };
    projects.push(git.project);
    const known = new Set(scanned.map((file) => file.path));
    for (const change of git.changes.values()) {
      if (known.has(change.path)) {
        change.inMap = true;
        change.fileId = `${def.id}:${change.path}`;
        changes.push(change);
        continue;
      }
      if (change.status === 'deleted' && looksLikeCode(change.path)) {
        const subsystem = subsystemOf(change.path);
        files.push({
          id: `${def.id}:${change.path}`,
          projectId: def.id,
          path: change.path,
          moduleId: classifyFile(def.id, change.path),
          subsystemId: subsystem.id,
          subsystemLabel: subsystem.label,
          functions: [],
          functionOverflow: 0,
          parseStatus: 'skipped',
          parseNote: 'Failo dabartiniame medyje nebėra. Rodomas pagal Git.',
          imports: [],
          tables: [],
        });
        change.inMap = true;
        change.fileId = `${def.id}:${change.path}`;
      }
      changes.push(change);
    }
  }

  const changedIds = new Set(changes.filter((change) => change.inMap).map((change) => change.fileId));
  const impact = buildImpacts(files, changedIds);
  const limitations = [
    'Tai momentinė kopija po „Atnaujinti analizę“, ne gyvas srautas.',
    'DI hipotezių šis įrankis nekuria.',
    'Poveikis skaičiuojamas pagal dabartinius importus, ne pagal bazinės versijos medį.',
    'Tiesioginis poveikis: failas importuoja pakeistą failą arba šaukia jo /api kelią.',
    'Netiesioginis poveikis: dar vienas toks žingsnis. Per bendrus tipus, duomenų klientus ir programos langą antras žingsnis neinamas, nes per juos susiję beveik visi moduliai.',
    'Nerastas importas, dinaminis require ir sutampantis lentelės vardas žymimi „nežinoma“, ne kaip tikras ryšys.',
    'Skirtingos git repozitorijos (programa, grotuvas, API) tarpusavyje automatiškai nesiejamos.',
    'Eilučių skaičiai yra git diff --numstat ir, naujiems failams, eilučių kiekis. Tai ne verslo pakeitimo dydis.',
    'Jokio „100 % saugu“ vertinimo nėra.',
  ];
  if (impact.skippedHubDepth) {
    limitations.push('Daliai pakeitimų antras poveikio žingsnis praleistas, nes kelias eina per bendrą modulį.');
  }
  if (impact.truncated) limitations.push('Poveikio sąrašas sutrumpintas iki 2500 eilučių.');
  for (const project of projects) {
    if (project.gitStatus !== 'ok' && project.gitError) {
      limitations.push(`${project.title}: ${project.gitError}`);
    }
    if (project.ignoredChangeCount > 0) {
      limitations.push(
        `${project.title}: Git rodo dar ${project.ignoredChangeCount} pakeitimų už žemėlapio ribų (pvz. ${project.ignoredChangeExamples.join(', ')}).`
      );
    }
  }

  const mappedChanges = changes.filter((change) => change.inMap);
  const outsideChanges = changes.filter((change) => !change.inMap);
  if (outsideChanges.length > 0) {
    limitations.push(
      `Už modulių medžio Git rodo dar ${outsideChanges.length} failų. Sąraše palikti pirmieji ${Math.min(20, outsideChanges.length)}.`
    );
  }

  const unknownImportCount = files.reduce(
    (sum, file) => sum + file.imports.filter((item) => item.confidence === 'unknown').length,
    0
  );

  return {
    generatedAt: (options.now ?? new Date()).toISOString(),
    baseRequest: base,
    includeWorktree,
    limitations,
    notScanned: NOT_SCANNED,
    projects,
    modules: MODULES,
    files,
    changes: [...mappedChanges, ...outsideChanges.slice(0, 20)],
    links: buildModuleLinks(files),
    impacts: impact.items,
    impactsTruncated: impact.truncated,
    suggestedTests: suggestTests(files, changes),
    aiHypotheses: {
      generated: false,
      reason: 'Analizė nekviečia modelio. Spėjimų, kurių nepagrindžia Git ar importas, čia nėra.',
    },
    testRun: EMPTY_TEST,
    stats: {
      fileCount: files.length,
      parsedCount: files.filter((file) => file.parseStatus === 'parsed' || file.parseStatus === 'partial').length,
      failedCount: files.filter((file) => file.parseStatus === 'failed').length,
      unknownImportCount,
      unassignedFileCount: files.filter((file) => file.moduleId.endsWith('unassigned') || file.moduleId === 'unassigned').length,
    },
  };
}
