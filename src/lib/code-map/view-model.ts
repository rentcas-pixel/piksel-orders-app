import { moduleInfo } from './classify';
import type { AnalysisReport, FileChange, MapFile, ModuleInfo, RiskLevel } from './types';

export interface ModuleRollup {
  module: ModuleInfo;
  files: MapFile[];
  changes: FileChange[];
  added: number;
  deleted: number;
  unknownLines: boolean;
  directImpactFiles: number;
  indirectImpactFiles: number;
  otherModules: number;
  state: 'changed' | 'possible' | 'none';
  risk: RiskLevel;
  riskReason: string;
}

export function editorHref(root: string, relPath: string, line = 1): string {
  const abs = `${root.replace(/\/$/, '')}/${relPath.replace(/^\//, '')}`;
  return `vscode://file${abs}:${line}:1`;
}

export function changeDate(change: FileChange): string | null {
  return change.latestDate;
}

export function matchesDate(change: FileChange, from: string): boolean {
  if (!from) return true;
  if (change.sources.includes('worktree') || change.sources.includes('untracked')) return true;
  if (!change.latestDate) return true;
  return change.latestDate.slice(0, 10) >= from;
}

export function rollupModules(report: AnalysisReport, options?: { from?: string; query?: string }): ModuleRollup[] {
  const from = options?.from ?? '';
  const query = (options?.query ?? '').trim().toLowerCase();
  const visibleChanges = report.changes.filter((change) => matchesDate(change, from));
  const changedIds = new Set(visibleChanges.filter((change) => change.inMap).map((change) => change.fileId));
  const fileById = new Map(report.files.map((file) => [file.id, file]));
  const directByModule = new Map<string, Set<string>>();
  const indirectByModule = new Map<string, Set<string>>();
  const otherModulesByChanged = new Map<string, Set<string>>();

  for (const impact of report.impacts) {
    if (!changedIds.has(impact.changedFileId)) continue;
    const affected = fileById.get(impact.affectedFileId);
    const changed = fileById.get(impact.changedFileId);
    if (!affected || !changed) continue;
    const bucket = impact.kind === 'direct' ? directByModule : indirectByModule;
    const set = bucket.get(affected.moduleId) ?? new Set<string>();
    set.add(affected.id);
    bucket.set(affected.moduleId, set);
    if (impact.kind === 'direct' && affected.moduleId !== changed.moduleId) {
      const mods = otherModulesByChanged.get(changed.moduleId) ?? new Set<string>();
      mods.add(affected.moduleId);
      otherModulesByChanged.set(changed.moduleId, mods);
    }
  }

  return report.modules.map((module) => {
    const files = report.files.filter((file) => file.moduleId === module.id);
    const changes = visibleChanges.filter((change) => change.inMap && fileById.get(change.fileId)?.moduleId === module.id);
    let added = 0;
    let deleted = 0;
    let unknownLines = false;
    for (const change of changes) {
      if (change.binary || (change.rangeAdded === null && change.worktreeAdded === null && change.sources.includes('range'))) {
        unknownLines = true;
      }
      added += (change.rangeAdded ?? 0) + (change.worktreeAdded ?? 0);
      deleted += (change.rangeDeleted ?? 0) + (change.worktreeDeleted ?? 0);
    }
    const directImpactFiles = directByModule.get(module.id)?.size ?? 0;
    const indirectImpactFiles = indirectByModule.get(module.id)?.size ?? 0;
    let directDependents = 0;
    for (const impact of report.impacts) {
      if (impact.kind !== 'direct' || !changedIds.has(impact.changedFileId)) continue;
      if (fileById.get(impact.changedFileId)?.moduleId === module.id) directDependents += 1;
    }
    const state: ModuleRollup['state'] =
      changes.length > 0 ? 'changed' : directImpactFiles + indirectImpactFiles > 0 ? 'possible' : 'none';
    const parseFailed = changes.some((change) => fileById.get(change.fileId)?.parseStatus === 'failed');
    const changedFiles = changes.map((change) => fileById.get(change.fileId)).filter((file): file is MapFile => Boolean(file));
    const otherModules = otherModulesByChanged.get(module.id)?.size ?? 0;
    const risk = moduleRisk(module, state, { parseFailed, changedFiles, directDependents, otherModules });
    return {
      module,
      files,
      changes,
      added,
      deleted,
      unknownLines,
      directImpactFiles,
      indirectImpactFiles,
      otherModules,
      state,
      risk: risk.level,
      riskReason: risk.reason,
    };
  }).filter((row) => {
    if (!query) return row.files.length > 0 || row.changes.length > 0;
    if (row.module.title.toLowerCase().includes(query)) return true;
    return row.files.some(
      (file) =>
        file.path.toLowerCase().includes(query) ||
        file.functions.some((fn) => fn.name.toLowerCase().includes(query))
    );
  });
}

function moduleRisk(
  module: ModuleInfo,
  state: ModuleRollup['state'],
  input: { parseFailed: boolean; changedFiles: MapFile[]; directDependents: number; otherModules: number }
): { level: RiskLevel; reason: string } {
  if (state === 'possible') {
    return {
      level: 'nežinoma',
      reason: 'Galimas poveikis rastas pagal importą arba API kelią. Ar kas nors sulūš, nepatikrinta.',
    };
  }
  if (state === 'none') {
    return { level: 'nežinoma', reason: 'Šiame palyginime modulio failai nepakeisti.' };
  }
  if (input.parseFailed) {
    return { level: 'nežinoma', reason: 'Dalis pakeistų failų neperskaityta, todėl poveikis nepilnas.' };
  }
  const sensitive = input.changedFiles.some((file) =>
    /middleware\.ts$|app-navigation\.ts$|pocketbase\.ts$|supabase\.ts$|layout\.tsx$|\/page\.tsx$/.test(file.path)
  );
  if (module.hub || sensitive || input.otherModules >= 2) {
    return {
      level: 'aukšta',
      reason: module.hub || sensitive
        ? 'Pakeistas bendras failas. Jį naudoja daug vietų.'
        : `Pakeitimą tiesiogiai liečia ${input.otherModules} kiti moduliai.`,
    };
  }
  if (input.directDependents > 0) {
    return { level: 'vidutinė', reason: 'Yra failų, kurie šį pakeitimą importuoja arba šaukia jo API.' };
  }
  if (input.changedFiles.length > 0) {
    return {
      level: 'žema',
      reason: 'Kitų failų, kurie importuoja pakeitimą, nerasta. Tai nereiškia, kad saugu.',
    };
  }
  return { level: 'nežinoma', reason: 'Nepakanka duomenų.' };
}

export function formatWhen(iso: string | null): string {
  if (!iso) return 'data nežinoma';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('lt-LT', { dateStyle: 'medium', timeStyle: 'short' });
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export function lineLabel(change: FileChange): string {
  const parts: string[] = [];
  if (change.sources.includes('range')) {
    parts.push(change.rangeAdded === null ? 'šakoje eilutės nežinomos' : `šakoje +${change.rangeAdded} / −${change.rangeDeleted ?? 0}`);
  }
  if (change.sources.includes('worktree') || change.sources.includes('untracked')) {
    parts.push(
      change.worktreeAdded === null ? 'darbo kopijoje eilutės nežinomos' : `darbo kopijoje +${change.worktreeAdded} / −${change.worktreeDeleted ?? 0}`
    );
  }
  return parts.join(' · ') || 'eilučių skaičius nežinomas';
}
