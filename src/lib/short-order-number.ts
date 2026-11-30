function orderDigits(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

/** Ekrane rodomas užsakymo numeris.
 *  Trumpas (5354) lieka. Ilga laiko žyma sutrumpėja iki paskutinių 4 skaitmenų. */
export function shortOrderNumber(value: string | number | null | undefined): string {
  const digits = orderDigits(value);
  if (!digits) return "";
  if (digits.length <= 4) return digits;
  return digits.slice(-4);
}

export const ORDER_NUMBER_START = 7001;

/** Kitas naujas numeris. Eilė prasideda nuo 7001.
 *  Laiko žymos ir senesni trumpi numeriai (5354) šios eilės nestumia. */
export function nextSequentialInvoiceId(
  values: Array<string | number | null | undefined>,
): string {
  const used = new Set<number>();
  for (const value of values) {
    const digits = orderDigits(value);
    if (!digits || digits.length > 6) continue;
    const n = Number(digits);
    if (Number.isFinite(n)) used.add(n);
  }
  let n = ORDER_NUMBER_START;
  while (used.has(n)) n += 1;
  return String(n);
}
