import type { ChangeSource, FileChange } from './types';

export interface NumstatRow {
  added: number | null;
  deleted: number | null;
  path: string;
  oldPath?: string;
  binary: boolean;
}

export function parseNumstat(text: string): NumstatRow[] {
  const rows: NumstatRow[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const binary = parts[0] === '-' || parts[1] === '-';
    const added = binary ? null : Number(parts[0]);
    const deleted = binary ? null : Number(parts[1]);
    let filePath = parts.slice(2).join('\t').trim();
    let oldPath: string | undefined;
    if (filePath.includes('=>')) {
      const brace = filePath.match(/^(.*)\{(.*?) => (.*?)\}(.*)$/);
      if (brace) {
        oldPath = `${brace[1]}${brace[2]}${brace[4]}`.replace(/\/{2,}/g, '/');
        filePath = `${brace[1]}${brace[3]}${brace[4]}`.replace(/\/{2,}/g, '/');
      } else {
        const [from, to] = filePath.split(' => ');
        oldPath = from?.trim();
        filePath = (to ?? filePath).trim();
      }
    }
    rows.push({
      added: added !== null && Number.isFinite(added) ? added : null,
      deleted: deleted !== null && Number.isFinite(deleted) ? deleted : null,
      path: filePath,
      oldPath,
      binary,
    });
  }
  return rows;
}

export interface GitCommitTouch {
  sha: string;
  date: string;
  subject: string;
  files: string[];
}

/** git log --pretty=format:COMMIT%x09%H%x09%cI%x09%s --name-only */
export function parseGitLog(text: string): GitCommitTouch[] {
  const commits: GitCommitTouch[] = [];
  let current: GitCommitTouch | null = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('COMMIT\t')) {
      const [, sha, date, ...rest] = line.split('\t');
      current = { sha: sha ?? '', date: date ?? '', subject: rest.join('\t'), files: [] };
      commits.push(current);
      continue;
    }
    if (!current || !line.trim()) continue;
    current.files.push(line.trim());
  }
  return commits;
}

export function isIgnoredChangePath(relPath: string): boolean {
  const path = relPath.replace(/\\/g, '/');
  return (
    path.startsWith('.next/') ||
    path.includes('/node_modules/') ||
    path.startsWith('node_modules/') ||
    path.startsWith('dist/') ||
    path.startsWith('release/') ||
    path.startsWith('.data/') ||
    path.startsWith('.hub-alert-deploy/') ||
    path.endsWith('.tsbuildinfo') ||
    path.endsWith('.zip') ||
    path.startsWith('data/player-ui/') ||
    path.includes('/untitled folder/')
  );
}

export function emptyChange(projectId: string, path: string): FileChange {
  return {
    projectId,
    path,
    fileId: `${projectId}:${path}`,
    rangeAdded: null,
    rangeDeleted: null,
    worktreeAdded: null,
    worktreeDeleted: null,
    status: 'modified',
    sources: [],
    latestDate: null,
    commits: [],
    binary: false,
    inMap: false,
  };
}

export function applyNumstat(
  change: FileChange,
  row: NumstatRow,
  source: ChangeSource
): void {
  if (!change.sources.includes(source)) change.sources.push(source);
  if (row.binary) change.binary = true;
  if (source === 'range') {
    change.rangeAdded = row.added;
    change.rangeDeleted = row.deleted;
  } else {
    change.worktreeAdded = row.added;
    change.worktreeDeleted = row.deleted;
  }
  if (row.oldPath && row.oldPath !== change.path) change.status = 'renamed';
}

export function lineDelta(change: FileChange): { added: number; deleted: number; unknown: boolean } {
  const parts = [change.rangeAdded, change.rangeDeleted, change.worktreeAdded, change.worktreeDeleted];
  const unknown = change.binary || parts.every((value) => value === null);
  return {
    added: (change.rangeAdded ?? 0) + (change.worktreeAdded ?? 0),
    deleted: (change.rangeDeleted ?? 0) + (change.worktreeDeleted ?? 0),
    unknown,
  };
}
