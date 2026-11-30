import { getPlayerApiBase, playerAdminCallError, withPlayerAdminSecret } from '@/lib/player-bridge';
import { fetchAdminState } from '@/lib/player-devices';

export type PlayerMediaKind = 'video' | 'image' | 'file';

export type PlayerMediaUsage = {
  campaignId: string;
  client: string;
};

export type PlayerMediaFile = {
  name: string;
  path: string;
  bytes: number;
  mtime: string;
  kind: PlayerMediaKind;
  usedBy: PlayerMediaUsage[];
};

export function playerMediaUrl(relPath: string): string {
  const base = getPlayerApiBase().replace(/\/$/, '');
  const path = relPath.startsWith('/') ? relPath : `/${relPath}`;
  return `${base}${path}`;
}

/** Mažas 2:1 kadras sąrašui. Video kadrą paruošia grotuvo serveris. */
export function playerMediaThumbUrl(file: Pick<PlayerMediaFile, 'name' | 'kind' | 'path' | 'mtime'>): string | null {
  if (file.kind === 'image') return playerMediaUrl(file.path);
  if (file.kind !== 'video') return null;
  const base = getPlayerApiBase().replace(/\/$/, '');
  const version = file.mtime ? `?v=${encodeURIComponent(file.mtime)}` : '';
  return `${base}/media/thumb/${encodeURIComponent(file.name)}${version}`;
}

/** Hub įkelia `{orderId}-clip-{ts}-{rand}-{original}`. */
/** Tas pats pavadinimų valymas kaip piksel-api-server `safeFileName`. */
export function playerSafeFileName(value: string): string {
  const raw = String(value || '');
  const leaf = raw.split(/[\\/]/).pop() || '';
  const dot = leaf.lastIndexOf('.');
  const extension = dot > 0 ? leaf.slice(dot) : '';
  const base = (extension ? leaf.slice(0, -extension.length) : leaf || 'media')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 80);
  return `${base || 'media'}${extension.toLowerCase()}`;
}

/**
 * Ar toks pat failas jau guli Media bibliotekoje: tas pats (išvalytas) vardas
 * ir tiksliai tas pats dydis baitais. Grąžina naujausią atitikmenį.
 */
export function findSameMediaFile(
  library: PlayerMediaFile[],
  file: { name: string; size: number }
): PlayerMediaFile | null {
  if (!file.size) return null;
  const suffix = `-${playerSafeFileName(file.name)}`;
  const plain = playerSafeFileName(file.name);
  const matches = library.filter(
    (item) =>
      Number(item.bytes) === file.size &&
      (item.kind === 'video' || item.kind === 'image') &&
      (item.name === plain || item.name.endsWith(suffix))
  );
  if (!matches.length) return null;
  return [...matches].sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)))[0];
}

export function clipDisplayName(fileName: string): string {
  const match = String(fileName || '').match(/-clip-\d+-[a-z0-9]+-(.+)$/i);
  return match?.[1] || fileName;
}

export function playerMediaDownloadUrl(relPath: string): string {
  const url = playerMediaUrl(relPath);
  return `${url}${url.includes('?') ? '&' : '?'}download=1`;
}

export async function downloadPlayerMedia(file: {
  name: string;
  path: string;
}): Promise<{ ok: boolean; error?: string }> {
  const fileName = clipDisplayName(file.name) || file.name || 'klipas';
  try {
    const link = document.createElement('a');
    link.href = playerMediaDownloadUrl(file.path);
    link.download = fileName;
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Nepavyko atsisiųsti failo.' };
  }
}

export function formatMediaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** Tik grotuvo /media kelias. Atmeta viską, kas galėtų išeiti iš to katalogo. */
export function safePlayerMediaPath(raw: string | null | undefined): string | null {
  const path = String(raw || '').trim().split('?')[0];
  if (!path.startsWith('/media/')) return null;
  if (path.length > 800) return null;
  if (path.includes('..') || path.includes('\\') || path.includes('\0')) return null;
  if (/[\u0000-\u001f]/.test(path)) return null;
  return path;
}

export function playerMediaMime(file: Pick<PlayerMediaFile, 'name' | 'kind'>): string {
  const name = file.name.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.gif')) return 'image/gif';
  if (/\.jpe?g$/.test(name)) return 'image/jpeg';
  if (name.endsWith('.webm')) return 'video/webm';
  if (name.endsWith('.mov')) return 'video/quicktime';
  if (name.endsWith('.m4v') || name.endsWith('.mp4')) return 'video/mp4';
  if (file.kind === 'image') return 'image/jpeg';
  return 'video/mp4';
}

/** Mygtuko tekstas: „Pridėti 1 klipą“, „Pridėti 2 klipus“, „Pridėti 10 klipų“. */
export function addClipsButtonLabel(count: number): string {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n <= 0) return 'Pridėti';
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `Pridėti ${n} klipą`;
  if (mod10 >= 2 && mod10 <= 9 && (mod100 < 10 || mod100 > 19)) return `Pridėti ${n} klipus`;
  return `Pridėti ${n} klipų`;
}

function probeMediaSize(
  url: string,
  kind: 'video' | 'image'
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (size: { width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(size);
    };
    const timer = window.setTimeout(() => finish(null), 8000);
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => {
        finish(
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? { width: img.naturalWidth, height: img.naturalHeight }
            : null
        );
      };
      img.onerror = () => finish(null);
      img.src = url;
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      video.removeAttribute('src');
      video.load();
      finish(width > 0 && height > 0 ? { width, height } : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

/** Rezoliucija iš grotuvo failo, be atsisiuntimo į užsakymo saugyklą. */
export async function measurePlayerMediaSize(
  file: Pick<PlayerMediaFile, 'path' | 'kind'>
): Promise<{ width: number; height: number } | null> {
  if (typeof document === 'undefined') return null;
  if (file.kind !== 'video' && file.kind !== 'image') return null;
  const path = safePlayerMediaPath(file.path.startsWith('/') ? file.path : `/${file.path}`);
  if (!path) return null;
  const direct = await probeMediaSize(playerMediaUrl(path), file.kind);
  if (direct) return direct;
  return probeMediaSize(`/api/play/player-media?path=${encodeURIComponent(path)}`, file.kind);
}

function kindFromPath(filePath: string): PlayerMediaKind {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
  return 'file';
}

function leafFromMediaPath(relPath: string): string {
  const raw = String(relPath || '').replace(/^\/media\//, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function fetchPlayerMediaFromCampaigns(): Promise<{
  ok: boolean;
  files: PlayerMediaFile[];
  totalBytes: number;
  count: number;
  error?: string;
}> {
  const state = await fetchAdminState();
  if (!state.ok) {
    return {
      ok: false,
      files: [],
      totalBytes: 0,
      count: 0,
      error: state.error,
    };
  }
  const byName = new Map<string, PlayerMediaFile>();
  for (const campaign of state.campaigns) {
    for (const item of campaign.media || []) {
      const name = leafFromMediaPath(item.path);
      if (!name) continue;
      const existing = byName.get(name);
      const usage = {
        campaignId: String(campaign.id || ''),
        client: String(campaign.client || ''),
      };
      if (existing) {
        existing.usedBy.push(usage);
        continue;
      }
      byName.set(name, {
        name,
        path: item.path.startsWith('/') ? item.path : `/media/${encodeURIComponent(name)}`,
        bytes: 0,
        mtime: campaign.publishedAt || '',
        kind: kindFromPath(name),
        usedBy: [usage],
      });
    }
  }
  const files = [...byName.values()].sort((a, b) =>
    String(b.mtime).localeCompare(String(a.mtime))
  );
  return { ok: true, files, totalBytes: 0, count: files.length };
}

export async function fetchPlayerMedia(): Promise<{
  ok: boolean;
  files: PlayerMediaFile[];
  totalBytes: number;
  count: number;
  error?: string;
}> {
  const base = getPlayerApiBase();
  try {
    const res = await fetch(`${base}/api/admin/media`, {
      method: 'GET',
      headers: await withPlayerAdminSecret(),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 404) {
      return fetchPlayerMediaFromCampaigns();
    }
    if (!res.ok || body?.ok === false) {
      return {
        ok: false,
        files: [],
        totalBytes: 0,
        count: 0,
        error: playerAdminCallError(res.status, `API ${res.status}`, body),
      };
    }
    const files = Array.isArray(body.files) ? (body.files as PlayerMediaFile[]) : [];
    return {
      ok: true,
      files,
      totalBytes: Number(body.totalBytes) || 0,
      count: Number(body.count) || files.length,
    };
  } catch {
    return {
      ok: false,
      files: [],
      totalBytes: 0,
      count: 0,
      error: `Nepasiekia piksel-api-server (${base})`,
    };
  }
}

export async function deletePlayerMedia(
  name: string
): Promise<{ ok: boolean; error?: string }> {
  const base = getPlayerApiBase();
  try {
    const res = await fetch(
      `${base}/api/admin/media?name=${encodeURIComponent(name)}`,
      { method: 'DELETE', headers: await withPlayerAdminSecret() }
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.ok === false) {
      return { ok: false, error: playerAdminCallError(res.status, `API ${res.status}`, body) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: `Nepasiekia piksel-api-server (${base})` };
  }
}
