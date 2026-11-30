import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const nightly = vi.hoisted(() => vi.fn());
vi.mock('@/lib/barter-nightly', () => ({ runBarterNightly: nightly }));

import { GET } from './route';

afterEach(() => {
  vi.unstubAllEnvs();
  nightly.mockReset();
});

describe('barter nightly cron', () => {
  it('rejects a request without the cron secret', async () => {
    vi.stubEnv('CRON_SECRET', 'test-secret');
    vi.stubEnv('PLAY_INBOX_DEPLOYMENT', 'play');
    const response = await GET(
      new NextRequest('https://play.piksel.lt/api/cron/barter-sync', {
        headers: { authorization: 'Bearer wrong' },
      })
    );
    expect(response.status).toBe(401);
    expect(nightly).not.toHaveBeenCalled();
  });

  it('does not run outside the play deployment', async () => {
    vi.stubEnv('CRON_SECRET', 'test-secret');
    vi.stubEnv('PLAY_INBOX_DEPLOYMENT', 'hub');
    const response = await GET(
      new NextRequest('https://hub.piksel.lt/api/cron/barter-sync', {
        headers: { authorization: 'Bearer test-secret' },
      })
    );
    expect(response.status).toBe(404);
    expect(nightly).not.toHaveBeenCalled();
  });
});
