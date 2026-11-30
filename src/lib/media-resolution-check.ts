export type ResolutionSize = {
  width: number;
  height: number;
};

export type RequiredResolution = {
  key: string;
  label: string;
  width: number;
  height: number;
  screenNames: string[];
};

export type ClipResolutionResult = {
  fileName: string;
  width: number | null;
  height: number | null;
  key: string | null;
  label: string | null;
  error?: string;
};

export type MediaResolutionCheckResult = {
  required: RequiredResolution[];
  clips: ClipResolutionResult[];
  coveredKeys: string[];
  missing: RequiredResolution[];
  unmatchedClips: ClipResolutionResult[];
  isComplete: boolean;
};

/** Parse PocketBase resolution strings like "1152 x 576", "3.040 x 240". */
export function parseResolution(raw: string | null | undefined): ResolutionSize | null {
  if (!raw?.trim()) return null;
  const cleaned = raw
    .trim()
    .replace(/×/gi, 'x')
    .replace(/,/g, '.')
    .replace(/\s+/g, ' ');

  const match = cleaned.match(/(\d[\d.\s]*)\s*[xX]\s*(\d[\d.\s]*)/);
  if (!match) return null;

  const width = parseDimension(match[1]);
  const height = parseDimension(match[2]);
  if (!width || !height) return null;
  return { width, height };
}

function parseDimension(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function resolutionKey(size: ResolutionSize): string {
  return `${size.width}x${size.height}`;
}

export function parseResolutionKey(key: string | null | undefined): ResolutionSize | null {
  const match = String(key || '').trim().match(/^(\d+)x(\d+)$/i);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!width || !height) return null;
  return { width, height };
}

export function clipSizeFromRecord(clip: {
  width?: number | null;
  height?: number | null;
  resolutionKey?: string | null;
  key?: string | null;
}): ResolutionSize | null {
  const width = Number(clip.width);
  const height = Number(clip.height);
  if (width > 0 && height > 0) return { width, height };
  return parseResolutionKey(clip.resolutionKey || clip.key);
}

/** Ta pati taisyklė kaip grotuve: tiksli raiška arba didesnis tos pačios proporcijos klipas. */
export function clipFitsScreenSize(clip: ResolutionSize, screen: ResolutionSize): boolean {
  if (clip.width === screen.width && clip.height === screen.height) return true;
  const left = clip.width * screen.height;
  const right = clip.height * screen.width;
  const sameAspect = Math.abs(left - right) / Math.max(left, right, 1) < 0.01;
  return sameAspect && clip.width >= screen.width && clip.height >= screen.height;
}

export function clipFitsScreenResolution(
  clip: {
    width?: number | null;
    height?: number | null;
    resolutionKey?: string | null;
    key?: string | null;
  },
  screen: ResolutionSize | string | null | undefined
): boolean {
  const clipSize = clipSizeFromRecord(clip);
  const screenSize =
    screen && typeof screen === 'object'
      ? screen
      : parseResolution(screen) || parseResolutionKey(screen);
  if (!clipSize || !screenSize) return false;
  return clipFitsScreenSize(clipSize, screenSize);
}

export function formatResolution(size: ResolutionSize): string {
  return `${size.width} × ${size.height}`;
}

export function collectRequiredResolutions(
  screens: Array<{ name?: string; resolution?: string | null }>
): RequiredResolution[] {
  const byKey = new Map<string, RequiredResolution>();

  for (const screen of screens) {
    const size = parseResolution(screen.resolution);
    if (!size) continue;
    const key = resolutionKey(size);
    const existing = byKey.get(key);
    const screenName = (screen.name || 'Nežinomas').trim();
    if (existing) {
      if (screenName && !existing.screenNames.includes(screenName)) {
        existing.screenNames.push(screenName);
      }
      continue;
    }
    byKey.set(key, {
      key,
      label: formatResolution(size),
      width: size.width,
      height: size.height,
      screenNames: screenName ? [screenName] : [],
    });
  }

  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label, 'lt'));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Plain-text brief for client/agency email (copy-paste fallback). */
export function buildMediaBriefText(required: RequiredResolution[]): string {
  const lines: string[] = ['Reikalingi šie klipai:', ''];

  if (required.length === 0) {
    lines.push('(rezoliucijų sąrašas tuščias)');
    return lines.join('\n');
  }

  for (const item of required) {
    const screens =
      item.screenNames.length > 0 ? ` — ${item.screenNames.join(', ')}` : '';
    lines.push(`• ${item.label}${screens}`);
  }

  return lines.join('\n');
}

/** HTML list for rich paste into Gmail / Docs (no bold, no table). */
export function buildMediaBriefHtml(required: RequiredResolution[]): string {
  const items =
    required.length === 0
      ? '<li>(rezoliucijų sąrašas tuščias)</li>'
      : required
          .map((item) => {
            const screens =
              item.screenNames.length > 0
                ? ` — ${escapeHtml(item.screenNames.join(', '))}`
                : '';
            return `<li>${escapeHtml(item.label)}${screens}</li>`;
          })
          .join('');

  return [
    '<div style="font-family:Arial,sans-serif;font-size:14px;">',
    '<p style="margin:0 0 8px 0;">Reikalingi šie klipai:</p>',
    `<ul style="margin:0;padding-left:20px;">${items}</ul>`,
    '</div>',
  ].join('');
}

export function evaluateMediaResolutions(
  required: RequiredResolution[],
  clips: ClipResolutionResult[]
): MediaResolutionCheckResult {
  const clipCovers = (clip: ClipResolutionResult, item: RequiredResolution) => {
    const clipSize = clipSizeFromRecord(clip);
    if (!clipSize) return clip.key === item.key;
    return clipFitsScreenSize(clipSize, { width: item.width, height: item.height });
  };
  const coveredKeys = required
    .filter((item) => clips.some((clip) => clipCovers(clip, item)))
    .map((item) => item.key);
  const covered = new Set(coveredKeys);
  const missing = required.filter((r) => !covered.has(r.key));
  const unmatchedClips = clips.filter(
    (clip) => clip.key && !required.some((item) => clipCovers(clip, item))
  );

  return {
    required,
    clips,
    coveredKeys,
    missing,
    unmatchedClips,
    isComplete: required.length > 0 && missing.length === 0,
  };
}

export function isMediaFile(file: File): boolean {
  const type = file.type.toLowerCase();
  if (type.startsWith('video/') || type.startsWith('image/')) return true;
  return /\.(mp4|mov|m4v|webm|avi|mkv|jpg|jpeg|png|webp|gif)$/i.test(file.name);
}

export async function readFileResolution(file: File): Promise<ClipResolutionResult> {
  const base = {
    fileName: file.name,
    width: null as number | null,
    height: null as number | null,
    key: null as string | null,
    label: null as string | null,
  };

  if (!isMediaFile(file)) {
    return { ...base, error: 'Nepalaikomas formatas' };
  }

  try {
    const isImage =
      file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
    const size = isImage
      ? await readImageSize(file)
      : (await readContainerSize(file)) || (await readVideoSize(file));

    if (!size) {
      return { ...base, error: 'Nepavyko nuskaityti rezoliucijos' };
    }

    return {
      fileName: file.name,
      width: size.width,
      height: size.height,
      key: resolutionKey(size),
      label: formatResolution(size),
    };
  } catch {
    return { ...base, error: 'Nepavyko nuskaityti rezoliucijos' };
  }
}

const VIDEO_SIZE_TIMEOUT_MS = 2500;
const MP4_SCAN_BYTES = 3 * 1024 * 1024;

type Mp4Box = { type: string; end: number; payload: number };

function readFourCc(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );
}

function readMp4Box(view: DataView, offset: number, limit: number): Mp4Box | null {
  if (offset + 8 > limit) return null;
  let size = view.getUint32(offset);
  const type = readFourCc(view, offset + 4);
  let payload = offset + 8;
  if (size === 1) {
    if (offset + 16 > limit) return null;
    size = view.getUint32(offset + 8) * 2 ** 32 + view.getUint32(offset + 12);
    payload = offset + 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  if (size < 8) return null;
  const end = Math.min(offset + size, limit);
  if (end <= payload) return null;
  return { type, end, payload };
}

function parseTkhdSize(view: DataView, payload: number, end: number): ResolutionSize | null {
  if (payload + 4 > end) return null;
  const version = view.getUint8(payload);
  let offset = payload + 4;
  offset += version === 1 ? 32 : 20;
  offset += 8 + 8 + 36;
  if (offset + 8 > end) return null;
  const width = view.getUint32(offset) / 65536;
  const height = view.getUint32(offset + 4) / 65536;
  if (width < 1 || height < 1) return null;
  return { width: Math.round(width), height: Math.round(height) };
}

const MP4_CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts']);

function indexOfFourCc(view: DataView, code: string): number {
  const b0 = code.charCodeAt(0);
  const b1 = code.charCodeAt(1);
  const b2 = code.charCodeAt(2);
  const b3 = code.charCodeAt(3);
  for (let i = 0; i <= view.byteLength - 4; i += 1) {
    if (
      view.getUint8(i) === b0 &&
      view.getUint8(i + 1) === b1 &&
      view.getUint8(i + 2) === b2 &&
      view.getUint8(i + 3) === b3
    ) {
      return i;
    }
  }
  return -1;
}

/** MP4 / MOV dydis iš tkhd — be <video>, nes Chrome pirmam failui dažnai nešauna loadedmetadata. */
export function readMp4SizeFromBuffer(buffer: ArrayBuffer): ResolutionSize | null {
  const view = new DataView(buffer);
  let best: ResolutionSize | null = null;

  const visitFrom = (start: number) => {
    const walk = (from: number, to: number) => {
      let offset = from;
      while (offset + 8 <= to) {
        const box = readMp4Box(view, offset, to);
        if (!box) break;
        if (box.type === 'tkhd') {
          const size = parseTkhdSize(view, box.payload, box.end);
          if (
            size &&
            (!best || size.width * size.height > best.width * best.height)
          ) {
            best = size;
          }
        } else if (MP4_CONTAINER_BOXES.has(box.type)) {
          walk(box.payload, box.end);
        }
        if (box.end <= offset) break;
        offset = box.end;
      }
    };
    walk(start, buffer.byteLength);
  };

  visitFrom(0);
  if (best) return best;
  const moovAt = indexOfFourCc(view, 'moov');
  if (moovAt >= 4) visitFrom(moovAt - 4);
  return best;
}

async function readContainerSize(file: File): Promise<ResolutionSize | null> {
  if (!/\.(mp4|mov|m4v)$/i.test(file.name) && !/mp4|quicktime|m4v/i.test(file.type)) {
    return null;
  }
  const headLen = Math.min(MP4_SCAN_BYTES, file.size);
  const fromHead = readMp4SizeFromBuffer(await file.slice(0, headLen).arrayBuffer());
  if (fromHead) return fromHead;
  if (file.size <= headLen) return null;
  const tailStart = Math.max(0, file.size - MP4_SCAN_BYTES);
  return readMp4SizeFromBuffer(await file.slice(tailStart).arrayBuffer());
}

function readVideoSize(file: File): Promise<ResolutionSize | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.style.cssText =
      'position:fixed;left:-99px;top:-99px;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(video);

    let settled = false;
    const finish = (size: ResolutionSize | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      video.remove();
      URL.revokeObjectURL(url);
      resolve(size);
    };

    const takeSize = () => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width > 0 && height > 0) finish({ width, height });
    };

    const timer = window.setTimeout(() => finish(null), VIDEO_SIZE_TIMEOUT_MS);
    video.onloadedmetadata = () => {
      takeSize();
      void video
        .play()
        .then(() => {
          video.pause();
          takeSize();
        })
        .catch(() => takeSize());
    };
    video.onloadeddata = takeSize;
    video.onerror = () => finish(null);
    video.src = url;
    video.load();
  });
}

function readImageSize(file: File): Promise<ResolutionSize | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    const cleanup = () => URL.revokeObjectURL(url);

    image.onload = () => {
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      cleanup();
      resolve(width > 0 && height > 0 ? { width, height } : null);
    };
    image.onerror = () => {
      cleanup();
      resolve(null);
    };

    image.src = url;
  });
}
