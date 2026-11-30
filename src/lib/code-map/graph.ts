import path from 'node:path';
import { moduleInfo } from './classify';
import type { FileChange, ImpactItem, MapFile, MapImport, ModuleLink } from './types';

const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css'];

export function resolveModuleSpec(
  fromPath: string,
  spec: string,
  files: Set<string>
): { to: string; external: boolean; confidence: 'static' | 'unknown' } {
  if (!spec) return { to: '', external: false, confidence: 'unknown' };
  if (spec.startsWith('node:') || spec.startsWith('http://') || spec.startsWith('https://') || spec.startsWith('data:')) {
    return { to: '', external: true, confidence: 'static' };
  }
  let base = '';
  if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith('.')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), spec));
  } else {
    return { to: '', external: true, confidence: 'static' };
  }
  const candidates = [base];
  for (const ext of EXTENSIONS) {
    candidates.push(`${base}${ext}`, `${base}/index${ext}`);
  }
  for (const candidate of candidates) {
    if (files.has(candidate)) return { to: candidate, external: false, confidence: 'static' };
  }
  return { to: '', external: false, confidence: 'unknown' };
}

export function resolveApiPath(spec: string, routeFiles: string[]): { to: string; confidence: 'static' | 'unknown' } {
  const clean = spec.split('?')[0].replace(/\/$/, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts[0] !== 'api') return { to: '', confidence: 'unknown' };
  let best: { file: string; score: number } | null = null;
  for (const file of routeFiles) {
    const rel = file.replace(/^src\/app\//, '').replace(/\/route\.tsx?$/, '');
    const segs = rel.split('/');
    if (segs.length !== parts.length) continue;
    let score = 0;
    let ok = true;
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      if (seg.startsWith('[...')) score += 1;
      else if (seg.startsWith('[')) score += 2;
      else if (seg === parts[i]) score += 3;
      else {
        ok = false;
        break;
      }
    }
    if (ok && (!best || score > best.score)) best = { file, score };
  }
  return best ? { to: best.file, confidence: 'static' } : { to: '', confidence: 'unknown' };
}

export function linkImports(file: MapFile, files: Set<string>, routeFiles: string[]): void {
  for (const item of file.imports) {
    if (!item.spec) {
      item.confidence = 'unknown';
      item.to = '';
      continue;
    }
    if (item.kind === 'api') {
      const hit = resolveApiPath(item.spec, routeFiles);
      item.to = hit.to ? `${file.projectId}:${hit.to}` : '';
      item.confidence = hit.confidence;
      if (!hit.to) item.evidence = `${item.evidence} · API kelias nesusietas su route.ts`.slice(0, 180);
      continue;
    }
    const spec =
      item.kind === 'script' && !item.spec.startsWith('.') && !item.spec.startsWith('/') && !item.spec.includes(':')
        ? `./${item.spec}`
        : item.spec;
    const hit = resolveModuleSpec(file.path, spec, files);
    item.external = hit.external;
    item.confidence = hit.confidence;
    item.to = hit.to ? `${file.projectId}:${hit.to}` : '';
    if (!hit.to && !hit.external) {
      item.evidence = `${item.evidence} · failas nerastas`.slice(0, 180);
    }
  }
}

const IMPACT_CAP = 2500;

export function buildImpacts(files: MapFile[], changedIds: Set<string>): { items: ImpactItem[]; truncated: boolean; skippedHubDepth: boolean } {
  const byId = new Map(files.map((file) => [file.id, file]));
  const reverse = new Map<string, Array<{ from: MapFile; item: MapImport }>>();
  for (const file of files) {
    for (const item of file.imports) {
      if (!item.to || item.external || item.confidence !== 'static') continue;
      const list = reverse.get(item.to) ?? [];
      list.push({ from: file, item });
      reverse.set(item.to, list);
    }
  }

  const items: ImpactItem[] = [];
  let truncated = false;
  let skippedHubDepth = false;
  const seen = new Set<string>();

  const push = (impact: ImpactItem) => {
    const key = `${impact.changedFileId}|${impact.affectedFileId}|${impact.kind}`;
    if (seen.has(key)) return;
    if (items.length >= IMPACT_CAP) {
      truncated = true;
      return;
    }
    seen.add(key);
    items.push(impact);
  };

  const directAffected: Array<{ changed: MapFile; affected: MapFile }> = [];
  for (const changedId of changedIds) {
    const changed = byId.get(changedId);
    if (!changed) continue;
    for (const edge of reverse.get(changedId) ?? []) {
      push({
        changedFileId: changedId,
        affectedFileId: edge.from.id,
        kind: 'direct',
        confidence: 'static',
        evidence: `${edge.from.path}:${edge.item.line} · ${edge.item.evidence}`,
      });
      directAffected.push({ changed, affected: edge.from });
    }
  }

  for (const { changed, affected } of directAffected) {
    if (moduleInfo(changed.moduleId).hub || moduleInfo(affected.moduleId).hub) {
      skippedHubDepth = true;
      continue;
    }
    for (const edge of reverse.get(affected.id) ?? []) {
      if (edge.from.id === changed.id || changedIds.has(edge.from.id)) continue;
      if (moduleInfo(edge.from.moduleId).hub) {
        skippedHubDepth = true;
        continue;
      }
      push({
        changedFileId: changed.id,
        affectedFileId: edge.from.id,
        kind: 'indirect',
        confidence: 'static',
        viaFileId: affected.id,
        evidence: `Per ${affected.path}. ${edge.from.path}:${edge.item.line} · ${edge.item.evidence}`,
      });
    }
  }

  return { items, truncated, skippedHubDepth };
}

function remember(
  bucket: Map<string, ModuleLink>,
  link: Omit<ModuleLink, 'evidence'> & { evidence: string }
) {
  const key = `${link.from}|${link.to}|${link.kind}`;
  const existing = bucket.get(key);
  if (!existing) {
    bucket.set(key, { ...link, evidence: [link.evidence] });
    return;
  }
  if (existing.evidence.length < 4 && !existing.evidence.includes(link.evidence)) {
    existing.evidence.push(link.evidence);
  }
}

export function buildModuleLinks(files: MapFile[]): ModuleLink[] {
  const bucket = new Map<string, ModuleLink>();
  const uses = new Map<string, Set<string>>();
  const byId = new Map(files.map((file) => [file.id, file]));

  for (const file of files) {
    for (const item of file.imports) {
      if (!item.to || item.external || item.confidence !== 'static') continue;
      const target = byId.get(item.to);
      if (!target || target.moduleId === file.moduleId) continue;
      const kind = item.kind === 'api' ? 'api' : 'uses';
      remember(bucket, {
        from: file.moduleId,
        to: target.moduleId,
        kind,
        confidence: 'static',
        evidence: `${file.path}:${item.line} → ${target.path}`,
      });
      if (kind === 'uses') {
        const set = uses.get(file.moduleId) ?? new Set<string>();
        set.add(target.moduleId);
        uses.set(file.moduleId, set);
      }
    }
  }

  for (const [from, targets] of uses) {
    for (const mid of targets) {
      if (moduleInfo(mid).hub) continue;
      for (const next of uses.get(mid) ?? []) {
        if (next === from || targets.has(next) || moduleInfo(next).hub || moduleInfo(from).hub) continue;
        remember(bucket, {
          from,
          to: next,
          kind: 'indirect',
          confidence: 'static',
          evidence: `Per modulį „${moduleInfo(mid).title}“`,
        });
      }
    }
  }

  const tableModules = new Map<string, Map<string, string>>();
  for (const file of files) {
    for (const table of file.tables) {
      const mods = tableModules.get(table.name) ?? new Map<string, string>();
      if (!mods.has(file.moduleId)) mods.set(file.moduleId, `${file.path}:${table.line}`);
      tableModules.set(table.name, mods);
    }
  }
  for (const [table, mods] of tableModules) {
    const ids = [...mods.keys()];
    if (ids.length < 2 || ids.length > 8) continue;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        remember(bucket, {
          from: ids[i],
          to: ids[j],
          kind: 'shared-table',
          confidence: 'unknown',
          evidence: `Abu mini lentelę „${table}“ (${mods.get(ids[i])}; ${mods.get(ids[j])}). Tai vardų sutapimas, ne patikrintas ryšys.`,
        });
      }
    }
  }

  return [...bucket.values()];
}

export function suggestTests(files: MapFile[], changes: FileChange[]): string[] {
  const changed = new Set(changes.filter((change) => change.inMap).map((change) => change.fileId));
  const paths = new Set(files.map((file) => `${file.projectId}:${file.path}`));
  const found = new Set<string>();
  for (const file of files) {
    if (!changed.has(file.id)) continue;
    const candidates = [
      file.path.replace(/\.(tsx|ts|jsx|js|mjs)$/, '.test.ts'),
      file.path.replace(/\.(tsx|ts|jsx|js|mjs)$/, '.test.js'),
    ];
    for (const candidate of candidates) {
      const id = `${file.projectId}:${candidate}`;
      if (paths.has(id)) found.add(id);
    }
  }
  for (const file of files) {
    if (!/\.test\.(tsx?|jsx?)$/.test(file.path)) continue;
    if (file.imports.some((item) => item.to && changed.has(item.to))) found.add(file.id);
  }
  return [...found].sort().slice(0, 25);
}
