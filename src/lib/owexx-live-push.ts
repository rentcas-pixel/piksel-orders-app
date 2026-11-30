function flagOn(value: string | undefined): boolean {
  const flag = String(value || '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

/**
 * Live kuria Owexx užsakymą ir kelia klipų failus tik kai tai įjungta.
 * Kol kas išjungta: Owexx planą ir klipus gauna laišku, kaip anksčiau.
 */
export function owexxPartnerPushEnabled(): boolean {
  return flagOn(process.env.OWEXX_PARTNER_PUSH);
}

export function owexxLivePushEnabled(): boolean {
  return flagOn(process.env.NEXT_PUBLIC_OWEXX_PARTNER_PUSH);
}
