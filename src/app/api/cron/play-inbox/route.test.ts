import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const worker = vi.hoisted(() => vi.fn());
vi.mock('@/lib/inbox/worker', () => ({ runInboxWorker: worker }));
import { GET } from './route';
afterEach(() => { vi.unstubAllEnvs(); worker.mockReset(); });
describe('Play-only cron authorization', () => {
  it('rejects absent or invalid credentials before doing work', async () => {
    vi.stubEnv('CRON_SECRET', 'test-secret'); vi.stubEnv('PLAY_INBOX_DEPLOYMENT', 'play');
    for (const authorization of ['', 'Bearer wrong']) expect((await GET(new NextRequest('https://play.piksel.lt/api/cron/play-inbox', { headers: { authorization } }))).status).toBe(401);
    expect(worker).not.toHaveBeenCalled();
  });
  it('does not run on a deployment without the explicit Play flag', async () => {
    vi.stubEnv('CRON_SECRET', 'test-secret'); vi.stubEnv('PLAY_INBOX_DEPLOYMENT', 'hub');
    expect((await GET(new NextRequest('https://hub.piksel.lt/api/cron/play-inbox', { headers: { authorization: 'Bearer test-secret' } }))).status).toBe(404);
    expect(worker).not.toHaveBeenCalled();
  });
  it('runs the worker only with both credentials and deployment flag', async () => {
    vi.stubEnv('CRON_SECRET', 'test-secret'); vi.stubEnv('PLAY_INBOX_DEPLOYMENT', 'play');
    worker.mockResolvedValue({ processed: 1 });
    const response = await GET(new NextRequest('https://play.piksel.lt/api/cron/play-inbox', { headers: { authorization: 'Bearer test-secret' } }));
    expect(response.status).toBe(200); expect(worker).toHaveBeenCalledOnce();
  });
});
