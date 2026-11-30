/** Viešų kampanijų hostas (ne hub). */
export const GO_PUBLIC_HOST = 'go.piksel.lt';

/** Nuorodų bazė, kurią mato klientas / agentūra. */
export const GO_PUBLIC_BASE_URL = `https://${GO_PUBLIC_HOST}`;

const RESERVED_GO_SEGMENTS = new Set([
  '',
  'api',
  'c',
  'login',
  'piksel',
  'test-orders',
  'test-pocketbase',
  'skaiciuokle',
  'agency',
  'campaign',
  'calculator',
  'devices',
  'media',
  'app-campaigns',
  'monitoring',
  'katalogas',
  'inbox',
  'favicon.ico',
  'robots.txt',
  '_next',
]);

export function normalizeHost(host: string): string {
  return host.split(':')[0].toLowerCase();
}

export function isGoPublicHost(host: string): boolean {
  return normalizeHost(host) === GO_PUBLIC_HOST;
}

/** Tokenas iš `/ugf0x754jr4wx9l` arba `/campaign/ugf0x754jr4wx9l`. */
export function extractGoCampaignToken(pathname: string): string | null {
  const campaignMatch = pathname.match(/^\/campaign\/([a-zA-Z0-9_-]{8,64})\/?$/);
  if (campaignMatch) return campaignMatch[1];

  const bareMatch = pathname.match(/^\/([a-zA-Z0-9_-]{8,64})\/?$/);
  if (!bareMatch) return null;
  const token = bareMatch[1];
  if (RESERVED_GO_SEGMENTS.has(token.toLowerCase())) return null;
  return token;
}

export function buildGoCampaignUrl(token: string, baseUrl = GO_PUBLIC_BASE_URL): string {
  if (!token) return '';
  return `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(token)}`;
}

/** Klientams siunčiama skaičiuoklės nuoroda. Play ir vietinis darbas kopijuoja play.piksel.lt, hub — go.piksel.lt. */
const PLAY_CLIENT_HOSTS = new Set(['play.piksel.lt', 'localhost', '127.0.0.1']);
const PLAY_CLIENT_BASE_URL = 'https://play.piksel.lt';

export function clientCampaignShareBase(pageOrigin: string): string {
  const trimmed = pageOrigin.trim().replace(/\/$/, '');
  if (!trimmed) return GO_PUBLIC_BASE_URL;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (PLAY_CLIENT_HOSTS.has(host)) return PLAY_CLIENT_BASE_URL;
  } catch {
    return GO_PUBLIC_BASE_URL;
  }
  return GO_PUBLIC_BASE_URL;
}

export function buildClientCampaignShareUrl(token: string, pageOrigin: string): string {
  const clean = token.trim();
  if (!clean) return '';
  return buildGoCampaignUrl(clean, clientCampaignShareBase(pageOrigin));
}
