export type CityCount = {
  city: string;
  count: number;
};

export type CityAlertRule = 'no-vilnius' | 'vilnius-small' | 'kaunas-heavy';

/** Kaune „nemažai“ — daugiau negu 1–2 ekranai. */
export const KAUNAS_MANY = 3;

export type CityAlertMatch = {
  rule: CityAlertRule;
  vilnius: number;
  kaunas: number;
  klaipeda: number;
  siauliai: number;
  counts: CityCount[];
};

export type OrderCityAlertInput = {
  client: string;
  agency: string;
  invoiceId: string;
  from: string;
  to: string;
  approved: boolean;
  match: CityAlertMatch;
};

const CITY_KEYS = {
  vilnius: 'vilnius',
  kaunas: 'kaunas',
  klaipeda: 'klaipeda',
  siauliai: 'siauliai',
} as const;

export function normalizeCity(city: string): string {
  return city
    .trim()
    .toLocaleLowerCase('lt')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

export function countScreenCities(screens: Array<{ city?: string | null }>): CityCount[] {
  const map = new Map<string, CityCount>();
  for (const screen of screens) {
    const city = String(screen.city || '').trim() || 'be miesto';
    const key = normalizeCity(city);
    const existing = map.get(key);
    if (existing) existing.count += 1;
    else map.set(key, { city, count: 1 });
  }
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.city.localeCompare(b.city, 'lt')
  );
}

function totalFor(counts: CityCount[], key: string): number {
  return counts
    .filter((row) => normalizeCity(row.city) === key)
    .reduce((sum, row) => sum + row.count, 0);
}

/** Vienas laiškas, jei tinka bent viena taisyklė. Šiauliai yra pirmos taisyklės patikslinimas. */
export function matchOrderCityAlert(counts: CityCount[]): CityAlertMatch | null {
  const vilnius = totalFor(counts, CITY_KEYS.vilnius);
  const kaunas = totalFor(counts, CITY_KEYS.kaunas);
  const klaipeda = totalFor(counts, CITY_KEYS.klaipeda);
  const siauliai = totalFor(counts, CITY_KEYS.siauliai);
  const base = { vilnius, kaunas, klaipeda, siauliai, counts };

  if (vilnius === 0 && kaunas > 0 && klaipeda > 0) {
    return { rule: 'no-vilnius', ...base };
  }
  if ((vilnius === 1 || vilnius === 2) && kaunas > vilnius && klaipeda > vilnius) {
    return { rule: 'vilnius-small', ...base };
  }
  if (vilnius <= 2 && kaunas >= KAUNAS_MANY) {
    return { rule: 'kaunas-heavy', ...base };
  }
  return null;
}

export function orderCityAlertDecision(input: {
  isTest: boolean;
  screenCount: number;
  unresolvedScreens: number;
  counts: CityCount[];
}): 'send' | 'skip' | 'wait' {
  if (input.isTest) return 'skip';
  if (input.screenCount === 0 || input.unresolvedScreens > 0) return 'wait';
  return matchOrderCityAlert(input.counts) ? 'send' : 'skip';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dateOnly(value: string): string {
  const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] || String(value || '').trim();
}

function screenWord(count: number): string {
  const last = count % 10;
  const lastTwo = count % 100;
  if (last === 1 && lastTwo !== 11) return `${count} ekranas`;
  if (last >= 2 && last <= 9 && (lastTwo < 12 || lastTwo > 19)) return `${count} ekranai`;
  return `${count} ekranų`;
}

function ruleTitle(match: CityAlertMatch): string {
  if (match.rule === 'no-vilnius' && match.siauliai > 0) {
    return 'Vilniaus nėra, yra Kaunas, Klaipėda ir Šiauliai';
  }
  if (match.rule === 'no-vilnius') {
    return 'Vilniaus nėra, yra Kaunas ir Klaipėda';
  }
  if (match.rule === 'kaunas-heavy') {
    const kaunas = `Kaune ${screenWord(match.kaunas)}`;
    if (match.vilnius === 0) return `${kaunas}, Vilniaus nėra`;
    return `${kaunas}, Vilniuje ${screenWord(match.vilnius)}`;
  }
  return `Vilniuje ${screenWord(match.vilnius)}, Kaune ir Klaipėdoje daugiau`;
}

export function buildOrderCityAlertEmail(input: OrderCityAlertInput): {
  subject: string;
  text: string;
  html: string;
} {
  const client = input.client.trim() || 'Be kliento';
  const agency = input.agency.trim() || '—';
  const invoice = input.invoiceId.trim() || '—';
  const title = ruleTitle(input.match);
  const period = [dateOnly(input.from), dateOnly(input.to)].filter(Boolean).join(' – ');
  const approved = input.approved ? 'taip' : 'ne';
  const cities = input.match.counts.map((row) => `${row.city} ${row.count}`).join(', ');
  const subject = `${title}: ${client} | ${invoice}`;
  const lines = [
    title,
    '',
    `Klientas: ${client}`,
    `Agentūra: ${agency}`,
    `Sąskaita: ${invoice}`,
    `Datos: ${period || '—'}`,
    `Patvirtintas: ${approved}`,
    `Ekranai: ${cities}`,
  ];
  const text = lines.join('\n');
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.45;color:#0f172a;">${lines
    .map((line) => (line ? `<p style="margin:0 0 8px;">${escapeHtml(line)}</p>` : '<br>'))
    .join('')}</div>`;
  return { subject, text, html };
}
