/** Kanoniniai agentūrų pavadinimai (sutampa su AgencyAnalysis) */
const AGENCY_CANONICAL: Record<string, string> = {
  bpn: 'BPN',
  omg: 'OMG',
  omd: 'OMD',
  mbd: 'MBD',
  ddb: 'DDB',
  mccann: 'McCann',
  dentsu: 'Dentsu',
  carat: 'Carat',
  mediacom: 'Mediacom',
  mindshare: 'Mindshare',
  'media house': 'Media House',
  'arena media': 'Arena Media',
  havas: 'Havas Media',
  'havas media': 'Havas Media',
  inspired: 'Inspired',
  'publicis groupe': 'Publicis Groupe',
  open: 'Open',
  'open agency': 'Open',
};

/** Unikalūs kanoniniai pavadinimai dropdown'ams (A→Z) */
export const CANONICAL_AGENCY_OPTIONS: string[] = [
  ...new Set(Object.values(AGENCY_CANONICAL)),
].sort((a, b) => a.localeCompare(b, 'lt'));

export function normalizeAgencyKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getCanonicalAgencyLabel(value: string): string {
  const raw = value.trim();
  if (!raw || raw === '-') return 'Nepriskirta';
  return AGENCY_CANONICAL[normalizeAgencyKey(raw)] || raw;
}

export function agencyMatchesFilter(orderAgency: string, selectedAgency: string): boolean {
  const orderKey = normalizeAgencyKey(orderAgency);
  const selectedKey = normalizeAgencyKey(selectedAgency);
  if (!selectedKey) return true;
  if (orderKey === selectedKey) return true;
  const orderCanonical = normalizeAgencyKey(getCanonicalAgencyLabel(orderAgency));
  const selectedCanonical = normalizeAgencyKey(getCanonicalAgencyLabel(selectedAgency));
  return orderCanonical === selectedCanonical || orderKey.includes(selectedKey) || selectedKey.includes(orderKey);
}

/** Skaičiuoja užsakymus pagal kanoninę agentūrą */
export function countOrdersByAgency(orderAgencies: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const raw of orderAgencies) {
    const label = getCanonicalAgencyLabel(raw);
    if (label === 'Nepriskirta') continue;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return counts;
}

/**
 * Agentūros: daugiausia užsakymų viršuje, mažiausiai apačioje.
 * Lygiam skaičiui — A→Z.
 */
export function sortAgenciesByOrderFrequency(
  agencies: readonly string[] = CANONICAL_AGENCY_OPTIONS,
  orderAgencies: Iterable<string> = []
): string[] {
  const counts = countOrdersByAgency(orderAgencies);
  return [...agencies].sort((a, b) => {
    const diff = (counts.get(b) || 0) - (counts.get(a) || 0);
    if (diff !== 0) return diff;
    return a.localeCompare(b, 'lt');
  });
}
