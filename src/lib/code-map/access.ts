/** Žemėlapis tik lokalioje kūrėjų aplinkoje. Vieši hostai jo negauna. */

export function isLocalDevHost(host: string | null | undefined): boolean {
  const name = (host ?? '').split(':')[0].trim().toLowerCase();
  return name === 'localhost' || name === '127.0.0.1' || name === '::1' || name === '[::1]';
}

const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,120}$/;

export function assertSafeGitRef(ref: string): string {
  const value = ref.trim();
  if (!REF_RE.test(value) || value.includes('..') || value.includes('@{')) {
    throw new Error('Netinkama Git nuoroda. Naudokite šaką arba commit santrumpą.');
  }
  return value;
}
