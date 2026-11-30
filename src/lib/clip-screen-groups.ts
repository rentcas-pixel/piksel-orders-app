import type { ScreenClipAlert } from '@/lib/screen-clip-alert';

/** Vienas plano ekranas Klipų tabe. */
export type ClipScreenItem = {
  key: string;
  label: string;
  resolution: string | null;
  /** „statinis“ / „video“ — kokio klipo reikia ekranui. */
  kindLabel?: string | null;
  hasClip: boolean;
  clipName: string | null;
  alert: ScreenClipAlert | null;
};

/**
 * Klipų tabo grupės (variantas C — pirma tai, kas reikalauja dėmesio):
 * - noClip: ekranui nėra tinkamo klipo (tai daro žmogus — įkelti);
 * - notDelivered: klipas yra, ekranas veikia, bet klipas nenuėjo;
 * - off: klipas yra, bet ekranas išjungtas / neprijungtas (nueis vėliau);
 * - ok: klipas yra ir nuėjo (arba Live dar nesiųstas — tada „turi klipą“).
 */
export type ClipScreenGroups = {
  noClip: ClipScreenItem[];
  notDelivered: ClipScreenItem[];
  off: ClipScreenItem[];
  ok: ClipScreenItem[];
  total: number;
  /** Ar žinom pristatymą bent vienam ekranui (tada antraštė „rodo klipą“). */
  deliveryKnown: boolean;
};

export function groupClipScreens(items: ClipScreenItem[]): ClipScreenGroups {
  const groups: ClipScreenGroups = {
    noClip: [],
    notDelivered: [],
    off: [],
    ok: [],
    total: items.length,
    deliveryKnown: false,
  };
  for (const item of items) {
    if (!item.hasClip) {
      groups.noClip.push(item);
      continue;
    }
    const code = item.alert?.code;
    if (code === 'sent' || code === 'not-delivered') groups.deliveryKnown = true;
    if (code === 'off') groups.off.push(item);
    else if (code === 'not-delivered') groups.notDelivered.push(item);
    else groups.ok.push(item);
  }
  return groups;
}

/** Viršutinis sakinys: „4 iš 11 ekranų rodo klipą“ / „9 iš 11 ekranų turi klipą“. */
export function clipScreensHeadline(groups: ClipScreenGroups): string {
  const verb = groups.deliveryKnown ? 'rodo klipą' : 'turi klipą';
  return `${groups.ok.length} iš ${groups.total} ${groups.total === 1 ? 'ekrano' : 'ekranų'} ${verb}`;
}

/** „ką tik“ / „prieš 3 min.“ / „prieš 2 val.“ / „prieš 3 d.“ */
export function formatUpdatedAgo(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return 'ką tik';
  if (minutes < 60) return `prieš ${minutes} min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `prieš ${hours} val.`;
  return `prieš ${Math.floor(hours / 24)} d.`;
}

/** Naujausio klipo laikas: failo pakeitimas, įkėlimas arba sukūrimas (ms, arba null). */
export function latestClipTime(
  clips: Array<{ fileChange?: { at?: string } | null; uploadedAt?: string; createdAt?: string }>
): number | null {
  let latest: number | null = null;
  for (const clip of clips) {
    const stamp = Date.parse(String(clip.fileChange?.at || clip.uploadedAt || clip.createdAt || ''));
    if (!Number.isNaN(stamp) && (latest === null || stamp > latest)) latest = stamp;
  }
  return latest;
}
