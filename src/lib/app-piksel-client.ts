import 'server-only';
import { collectAppCampaignNames } from '@/lib/app-piksel-match';

const APP_API_BASE = 'https://7qywnxfih7.execute-api.eu-west-2.amazonaws.com/Prod';
const CACHE_MS = 5 * 60 * 1000;

type TokenCache = {
  access: string;
  expiresAt: number;
};

type NamesCache = {
  names: string[];
  fetchedAt: number;
};

let tokenCache: TokenCache | null = null;
let namesCache: NamesCache | null = null;

export function isAppPikselConfigured(): boolean {
  return Boolean(process.env.APP_PIKSEL_EMAIL?.trim() && process.env.APP_PIKSEL_PASSWORD);
}

function readAccessToken(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const row = body as Record<string, unknown>;
  for (const field of ['access', 'token', 'accessToken', 'access_token']) {
    if (typeof row[field] === 'string' && row[field].trim()) return row[field].trim();
  }
  return '';
}

async function loginAppPiksel(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.access;

  const email = process.env.APP_PIKSEL_EMAIL?.trim();
  const password = process.env.APP_PIKSEL_PASSWORD;
  if (!email || !password) {
    throw new Error('APP_PIKSEL_EMAIL / APP_PIKSEL_PASSWORD nenustatyti');
  }

  const response = await fetch(`${APP_API_BASE}/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
    cache: 'no-store',
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`app.piksel.lt session ${response.status}`);
  }
  const access = readAccessToken(body);
  if (!access) throw new Error('app.piksel.lt negrąžino tokeno');
  tokenCache = { access, expiresAt: Date.now() + 20 * 60 * 1000 };
  return access;
}

async function appGet(path: string, access: string): Promise<unknown> {
  const response = await fetch(`${APP_API_BASE}${path}`, {
    headers: {
      accept: 'application/json',
      Authorization: `Bearer ${access}`,
    },
    cache: 'no-store',
  });
  if (response.status === 401) {
    tokenCache = null;
  }
  if (!response.ok) {
    throw new Error(`app.piksel.lt ${path} ${response.status}`);
  }
  return response.json().catch(() => ({}));
}

export async function fetchAppCampaignNames(): Promise<string[]> {
  if (namesCache && Date.now() - namesCache.fetchedAt < CACHE_MS) {
    return namesCache.names;
  }

  const access = await loginAppPiksel();
  const payload = await appGet('/v2/campaigns/order/names', access);
  const names = collectAppCampaignNames(payload);
  namesCache = { names, fetchedAt: Date.now() };
  return names;
}
