import { owexxCodesForScreen } from '@/lib/owexx-screen-codes';

export type PlayScreen = {
  id: string;
  name: string;
  city: string;
  type: string;
  dimensions: string;
  resolution: string;
  ots: number;
  viaduct: boolean;
  owner: string;
  link: string;
  priority: number;
  price: number;
  price_by_avg_views_per_day: Record<string, number>;
  address: string;
  image: string;
  lat: number | null;
  lng: number | null;
  /** OWEXX kodai, atskirti kableliu. Akropolis △ turi tris. */
  owexxCode?: string;
};

export type PlayPartner = { id: string; name: string };

export type PlayCatalog = {
  screens: PlayScreen[];
  partners: PlayPartner[];
  agencies: string[];
};

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function uniqueInOrder(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of names) {
    const key = name.toLocaleLowerCase('lt-LT');
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

function num(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function priceTiers(raw: Record<string, unknown>, fallback: number): Record<string, number> {
  const source = raw.price_by_avg_views_per_day;
  const tiers: Record<string, number> = {};
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
      const price = num(value);
      if (key.trim()) tiers[key.trim()] = price;
    }
  }
  const viaduct = Boolean(raw.viaduct) || /viaduk/i.test(text(raw.type));
  if (viaduct && Object.keys(tiers).some((key) => key !== '0')) delete tiers['0'];
  if (!Object.keys(tiers).length) tiers['0'] = fallback;
  else if (!viaduct && tiers['0'] == null) tiers['0'] = fallback;
  return tiers;
}

export function partnerIdFromName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'partneris';
}

export function normalizeScreen(
  raw: Record<string, unknown>,
  fallbackPriority: number
): PlayScreen | null {
  const id = text(raw.id);
  const name = text(raw.name);
  if (!id || !name) return null;
  const typeRaw = text(raw.type) || 'Video';
  const viaduct = Boolean(raw.viaduct) || /viaduk/i.test(typeRaw);
  const fallbackPrice = num(raw.price);
  const tiers = priceTiers(raw, fallbackPrice);
  const lat = raw.lat == null || raw.lat === '' ? null : num(raw.lat);
  const lng = raw.lng == null || raw.lng === '' ? null : num(raw.lng);
  const city = text(raw.city);
  const owner = text(raw.owner || raw.partner);
  const linked = owexxCodesForScreen({ id, city, name, owner });
  return {
    id,
    name,
    city,
    type: viaduct ? 'Viadukas' : typeRaw,
    dimensions: text(raw.dimensions || raw.parameters),
    resolution: text(raw.resolution),
    ots: num(raw.ots),
    viaduct,
    owner,
    link: text(raw.link),
    priority: typeof raw.priority === 'number' && Number.isFinite(raw.priority) ? raw.priority : fallbackPriority,
    price: tiers['0'] ?? tiers['255'] ?? tiers['1020'] ?? fallbackPrice,
    price_by_avg_views_per_day: tiers,
    address: text(raw.address),
    image: text(raw.image || raw.photo),
    lat,
    lng,
    owexxCode: linked ? linked.codes.join(', ') : '',
  };
}

export function seedPartners(screens: PlayScreen[]): PlayPartner[] {
  const names = new Set<string>();
  for (const screen of screens) {
    if (screen.owner) names.add(screen.owner);
  }
  return [...names]
    .sort((a, b) => a.localeCompare(b, 'lt'))
    .map((name) => ({ id: partnerIdFromName(name), name }));
}

export function normalizeCatalog(raw: unknown, fallbackAgencies: readonly string[]): PlayCatalog | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const rawScreens = body.screens;
  if (!Array.isArray(rawScreens)) return null;
  const screens = rawScreens
    .map((row, index) =>
      row && typeof row === 'object'
        ? normalizeScreen(row as Record<string, unknown>, rawScreens.length - index)
        : null
    )
    .filter((row): row is PlayScreen => Boolean(row));
  if (!screens.length) return null;

  const seenIds = new Set<string>();
  for (const screen of screens) {
    if (seenIds.has(screen.id)) return null;
    seenIds.add(screen.id);
  }

  const partners = Array.isArray(body.partners)
    ? body.partners
        .map((row) => {
          if (!row || typeof row !== 'object') return null;
          const name = text((row as { name?: unknown }).name);
          if (!name) return null;
          return { id: text((row as { id?: unknown }).id) || partnerIdFromName(name), name };
        })
        .filter((row): row is PlayPartner => Boolean(row))
    : seedPartners(screens);

  const partnerNames = new Set(partners.map((partner) => partner.name));
  for (const screen of screens) {
    if (screen.owner && !partnerNames.has(screen.owner)) {
      partners.push({ id: partnerIdFromName(screen.owner), name: screen.owner });
      partnerNames.add(screen.owner);
    }
  }

  const agencies = Array.isArray(body.agencies)
    ? uniqueInOrder(body.agencies.map((name) => text(name)))
    : [...fallbackAgencies];

  return { screens, partners, agencies };
}

export const STANDARD_PRICE_TIERS = [
  { key: '400', label: 'Max' },
  { key: '181', label: 'Medi' },
  { key: '151', label: 'Min' },
  { key: '0', label: 'Pikas' },
] as const;

export const VIADUCT_PRICE_TIERS = [
  { key: '1020', label: 'Max' },
  { key: '510', label: 'Medi' },
  { key: '255', label: 'Min' },
] as const;

export function screenPriceTiers(viaduct: boolean) {
  return viaduct ? VIADUCT_PRICE_TIERS : STANDARD_PRICE_TIERS;
}

export function screenForSave(screen: PlayScreen): PlayScreen {
  const viaduct = screen.type === 'Viadukas' || screen.viaduct;
  const tiers = { ...screen.price_by_avg_views_per_day };
  const price = tiers['0'] ?? tiers['255'] ?? screen.price ?? 0;
  return {
    ...screen,
    viaduct,
    type: viaduct ? 'Viadukas' : screen.type,
    price,
    price_by_avg_views_per_day: tiers,
  };
}

/** Skaičiuoklės rawScreens eilė. Vilniaus viršus sutampa su VILNIUS_SCREEN_ORDER skaičiuoklėje. */
const CALCULATOR_SCREEN_ORDER: Array<[string, string, boolean]> = [
  ['Panorama', 'Vilnius', false],
  ['Laisvės kelias', 'Vilnius', false],
  ['Narbuto žiedas', 'Vilnius', false],
  ['Justiniškės', 'Vilnius', false],
  ['Kareivių', 'Vilnius', false],
  ['Compensa', 'Vilnius', false],
  ['Mada', 'Vilnius', false],
  ['Senukai', 'Vilnius', false],
  ['Nordika', 'Vilnius', false],
  ['Kalvarijų', 'Vilnius', false],
  ['Ukmergės', 'Vilnius', false],
  ['Spaudos rūmai', 'Vilnius', false],
  ['Outlet', 'Vilnius', false],
  ['Pašilaičiai', 'Vilnius', false],
  ['Pilaitė', 'Vilnius', false],
  ['Ozas', 'Vilnius', false],
  ['Konstitucijos', 'Vilnius', true],
  ['Narbuto', 'Vilnius', true],
  ['Pedagoginis', 'Vilnius', true],
  ['Lazdynai', 'Vilnius', true],
  ['Jasinskio', 'Vilnius', true],
  ['Geležinio Vilko', 'Vilnius', true],
  ['Šeškinės', 'Vilnius', true],
  ['Ateities', 'Vilnius', true],
  ['Akropolis △', 'Vilnius', false],
  ['Urmas', 'Kaunas', false],
  ['Taikos pr.', 'Kaunas', false],
  ['Pramonės', 'Kaunas', false],
  ['Centras', 'Kaunas', false],
  ['Girstučio', 'Kaunas', false],
  ['Molas', 'Kaunas', false],
  ['Akropolis', 'Kaunas', false],
  ['Vytauto pr.', 'Kaunas', false],
  ['Mega', 'Kaunas', false],
  ['Į Senamiestį', 'Kaunas', false],
  ['Iš Senamiesčio', 'Kaunas', false],
  ['Žemaičių plentas', 'Kaunas', false],
  ['Šilainiai', 'Kaunas', false],
  ['Varnių', 'Kaunas', false],
  ['Baltijos', 'Klaipėda', false],
  ['Centras', 'Klaipėda', false],
  ['Šilutės', 'Klaipėda', false],
  ['Dubijos', 'Šiauliai', false],
  ['Rūta', 'Šiauliai', false],
  ['Ryo', 'Panevėžys', false],
  ['Klaipėdos', 'Panevėžys', false],
  ['Vilniaus', 'Panevėžys', false],
  ['Centras', 'Panevėžys', false],
  ['Maxima', 'Panevėžys', false],
  ['Mažeikiai', 'Regionai', false],
  ['Alytus', 'Regionai', false],
  ['Marijampolė', 'Regionai', false],
  ['Utena', 'Regionai', false],
  ['Jonava', 'Regionai', false],
  ['Tauragė', 'Regionai', false],
  ['Joniškis', 'Regionai', false],
  ['Ateities', 'Vilnius', false],
  ['Riomerio', 'Vilnius', false],
  ['Žirmūnai', 'Vilnius', false],
  ['Savanorių žiedas', 'Vilnius', false],
];

const CALCULATOR_CITY_ORDER = ['Vilnius', 'Kaunas', 'Klaipėda', 'Šiauliai', 'Panevėžys', 'Regionai'];

const VILNIUS_SCREEN_ORDER = [
  'panorama',
  'laisvės kelias',
  'narbuto žiedas',
  'justiniškės',
  'mada',
  'ateities',
  'riomerio',
  'kareivių',
  'senukai',
  'compensa',
  'nordika',
];

function calculatorNameKey(name: string): string {
  const key = name
    .trim()
    .toLocaleLowerCase('lt-LT')
    .replace(/△/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (key === 'taikos pr.' || key === 'taikos pr') return 'taikos';
  if (key === 'šilainiai') return 'šilainių';
  if (key === 'mažeikiai') return 'žemaitijos';
  return key;
}

type CalculatorSlot = { key: string; city: string; viaduct: boolean; rank: number };

const CALCULATOR_SLOTS: CalculatorSlot[] = CALCULATOR_SCREEN_ORDER.map(([name, city, viaduct], index) => {
  const key = calculatorNameKey(name);
  let rank = index + 1;
  if (key === 'žirmūnai') rank = 15.2;
  if (key === 'savanorių žiedas') rank = 15.4;
  if (!viaduct && city === 'Vilnius') {
    const pinned = VILNIUS_SCREEN_ORDER.indexOf(key);
    rank = pinned >= 0 ? pinned + 1 : 100 + rank;
  }
  return { key, city, viaduct, rank };
});

function calculatorPlace(screen: { name: string; city: string; viaduct: boolean; type?: string }) {
  const viaduct = screen.viaduct || /viaduk/i.test(screen.type || '');
  const key = calculatorNameKey(screen.name);
  const cityKey = screen.city.trim().toLocaleLowerCase('lt-LT');
  const candidates = CALCULATOR_SLOTS.filter((slot) => slot.key === key && slot.viaduct === viaduct);
  const slot =
    candidates.find((item) => item.city.toLocaleLowerCase('lt-LT') === cityKey) ||
    (candidates.length === 1 ? candidates[0] : undefined) ||
    candidates.find((item) => item.city === 'Regionai') ||
    candidates[0];
  const cityIndex = slot ? CALCULATOR_CITY_ORDER.indexOf(slot.city) : CALCULATOR_CITY_ORDER.length;
  return {
    group: viaduct ? 1 : 0,
    city: cityIndex < 0 ? CALCULATOR_CITY_ORDER.length : cityIndex,
    rank: slot?.rank ?? 10000,
  };
}

/** Ekranai ta pačia eile kaip skaičiuoklės Ekranai kortelė, viadukai po jų. Prioritetas palieka pertemptą eilę. */
export function orderScreensLikeCalculator<T extends { name: string; city: string; viaduct: boolean; type?: string; priority: number }>(
  screens: readonly T[]
): T[] {
  const sorted = [...screens].sort((a, b) => {
    const left = calculatorPlace(a);
    const right = calculatorPlace(b);
    return (
      left.group - right.group ||
      left.city - right.city ||
      left.rank - right.rank ||
      a.name.localeCompare(b.name, 'lt')
    );
  });
  return sorted.map((screen, index) => ({ ...screen, priority: sorted.length - index }));
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] | null {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return null;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function applyScreenPrice(screen: PlayScreen, price: number): PlayScreen {
  return {
    ...screen,
    price,
    price_by_avg_views_per_day: { ...screen.price_by_avg_views_per_day, '0': price },
    viaduct: screen.type === 'Viadukas' || screen.viaduct,
    type: screen.type === 'Viadukas' || screen.viaduct ? 'Viadukas' : screen.type,
  };
}
