export type OwexxFulfilment = 'owexx' | 'forwarded';

export type OwexxScreenLink = {
  codes: string[];
  /**
   * owexx — transliuoja Owexx, klipas eina į jų grotuvą.
   * forwarded — užsakymas ir klipas vis tiek siunčiami, Owexx perduoda tiekėjui laišku.
   */
  fulfilment: OwexxFulfilment;
};

/**
 * Mūsų katalogo ekranas → OWEXX kodas.
 * Suderinta pagal koordinates ir pavadinimą 2026-11-15.
 * Akropolis △ yra trys jų ekranai vienoje vietoje.
 */
const LINKS: Record<string, OwexxScreenLink> = {
  'joniskis|joniskis': { codes: ['LT13001'], fulfilment: 'forwarded' },
  'kaunas|centras': { codes: ['LT02005'], fulfilment: 'owexx' },
  'kaunas|girstucio': { codes: ['LT02006'], fulfilment: 'owexx' },
  'kaunas|molas': { codes: ['LT02007'], fulfilment: 'owexx' },
  'kaunas|pramones': { codes: ['LT02008'], fulfilment: 'owexx' },
  'kaunas|varniu': { codes: ['LT02017'], fulfilment: 'owexx' },
  'kaunas|silainiu': { codes: ['LT02014'], fulfilment: 'forwarded' },
  'kaunas|zemaiciu plentas': { codes: ['LT02012'], fulfilment: 'owexx' },
  'klaipeda|baltijos': { codes: ['LT03001'], fulfilment: 'owexx' },
  'klaipeda|centras': { codes: ['LT03002'], fulfilment: 'owexx' },
  'klaipeda|silutes': { codes: ['LT03003'], fulfilment: 'owexx' },
  'mazeikiai|zemaitijos': { codes: ['LT08001'], fulfilment: 'owexx' },
  'mazeikiai|mazeikiai': { codes: ['LT08001'], fulfilment: 'owexx' },
  'panevezys|klaipedos': { codes: ['LT05002'], fulfilment: 'owexx' },
  'panevezys|ryo': { codes: ['LT05003'], fulfilment: 'owexx' },
  'taurage|taurage': { codes: ['LT11001'], fulfilment: 'forwarded' },
  'vilnius|akropolis': { codes: ['LT01001', 'LT01002', 'LT01003'], fulfilment: 'owexx' },
  'vilnius|ateities': { codes: ['LT01004'], fulfilment: 'owexx' },
  'vilnius|outlet': { codes: ['LT01027'], fulfilment: 'owexx' },
  'vilnius|ozas': { codes: ['LT01028'], fulfilment: 'owexx' },
  'vilnius|pasilaiciai': { codes: ['LT01029'], fulfilment: 'owexx' },
  'vilnius|pilaite': { codes: ['LT01032'], fulfilment: 'owexx' },
  'vilnius|savanoriu ziedas': { codes: ['LT01038'], fulfilment: 'owexx' },
  'vilnius|spaudos rumai': { codes: ['LT01033'], fulfilment: 'owexx' },
  'vilnius|ukmerges': { codes: ['LT01030'], fulfilment: 'owexx' },
  'vilnius|zirmunai': { codes: ['LT01039'], fulfilment: 'owexx' },
  'siauliai|dubijos': { codes: ['LT04001'], fulfilment: 'owexx' },
  'siauliai|ruta': { codes: ['LT04002'], fulfilment: 'owexx' },
};

/** Katalogo ir PocketBase id. Žirmūnai ir Savanorių žiedas turi abu. */
const BY_ID: Record<string, OwexxScreenLink> = {
  '5wlrmdzgey7vxoy': LINKS['joniskis|joniskis'],
  z6msjm9k2h2fxu6: LINKS['kaunas|centras'],
  fy2jjyol2qqousk: LINKS['kaunas|girstucio'],
  yqbd96sxid1orra: LINKS['kaunas|molas'],
  hj5ny7q0kg8ob8m: LINKS['kaunas|pramones'],
  '8z1542zn3rz5604': LINKS['kaunas|varniu'],
  '9f7vl47t3g88q52': LINKS['kaunas|silainiu'],
  bk0z8gd52347gni: LINKS['kaunas|zemaiciu plentas'],
  xo277if08fzzm13: LINKS['klaipeda|baltijos'],
  '262zil0965t4rh1': LINKS['klaipeda|centras'],
  cgh8utxq0mixy3m: LINKS['klaipeda|silutes'],
  n7sr9hbbkr2uvao: LINKS['mazeikiai|zemaitijos'],
  d1j7r55xm5cp99b: LINKS['panevezys|klaipedos'],
  '6uw3r74x369w7x2': LINKS['panevezys|ryo'],
  ckvy4m8zlne14vp: LINKS['taurage|taurage'],
  qxvlabdu18wk14p: LINKS['vilnius|akropolis'],
  '641rcg36nnq3i9x': LINKS['vilnius|ateities'],
  lt01039zirmunai: LINKS['vilnius|zirmunai'],
  t5dpkq4r5053t70: LINKS['vilnius|zirmunai'],
  lt01038savanoriu: LINKS['vilnius|savanoriu ziedas'],
  k2s7m1k2sqm8012: LINKS['vilnius|savanoriu ziedas'],
  dsv1z5klq5nthwu: LINKS['vilnius|ozas'],
  tbqfx89v3bcxo7c: LINKS['vilnius|pasilaiciai'],
  qj7fbnsq4528au3: LINKS['vilnius|pilaite'],
  '5lho8d3ziq9ovk1': LINKS['vilnius|spaudos rumai'],
  g690tqd81g8j50v: LINKS['vilnius|ukmerges'],
  y389fa8ii71w02m: LINKS['vilnius|outlet'],
  d9ve1athq5al5is: LINKS['siauliai|dubijos'],
  ofdknx7qoj2t27u: LINKS['siauliai|ruta'],
};

function fold(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('lt-LT')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function owexxScreenKey(city: string, name: string): string {
  return `${fold(city)}|${fold(name)}`;
}

export function owexxLinkForScreenId(id: string): OwexxScreenLink | null {
  return BY_ID[String(id || '').trim()] || null;
}

export function owexxLinkForScreen(city: string, name: string): OwexxScreenLink | null {
  return LINKS[owexxScreenKey(city, name)] || null;
}

export function isOwexxOwner(owner: string): boolean {
  return fold(owner) === 'owexx';
}

export function owexxCodesForScreen(screen: {
  id?: string;
  city?: string;
  name?: string;
  owner?: string;
}): OwexxScreenLink | null {
  const byId = owexxLinkForScreenId(screen.id || '');
  if (byId) return byId;
  if (!isOwexxOwner(screen.owner || '')) return null;
  return owexxLinkForScreen(screen.city || '', screen.name || '');
}

const PLAN_BY_LABEL: Record<string, string> = {
  max: 'MAX',
  medi: 'MEDI',
  min: 'MINI',
  pikas: 'PIKO',
};

export function owexxPlanCode(input: {
  intensity: string;
  viaduct: boolean;
  viaductFrequency: number;
}): string {
  if (input.viaduct) {
    if (input.viaductFrequency === 2) return 'MEDI';
    if (input.viaductFrequency === 3) return 'K3';
    if (input.viaductFrequency === 4) return 'MINI';
    return 'MAX';
  }
  const key = input.intensity
    .trim()
    .toLocaleLowerCase('lt-LT')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return PLAN_BY_LABEL[key] || 'MAX';
}
