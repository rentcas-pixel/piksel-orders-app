import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), sync: vi.fn(), extract: vi.fn(), choose: vi.fn(), build: vi.fn(), get: vi.fn(), save: vi.fn(), updates: [] as Record<string, unknown>[] }));
vi.mock('@/lib/email/email-supabase', () => ({ emailDb: { rpc: mocks.rpc, from: mocks.from } }));
vi.mock('./sync', () => ({ syncInboxInquiries: mocks.sync }));
vi.mock('./ai', () => ({ extractBrief: mocks.extract, chooseScreens: mocks.choose }));
vi.mock('./planner', async importOriginal => ({ ...await importOriginal<typeof import('./planner')>(), buildInboxPlan: mocks.build }));
vi.mock('@/lib/play-public-campaigns-store', () => ({ getPlayPublicCampaign: mocks.get, savePlayPublicCampaign: mocks.save }));
import { runInboxWorker } from './worker';
import { NeedsReview } from './planner';
const job = { id: 'job-1', lease_id: 'lease-1', email_id: 'email-1', token: 'token-1' };
const record = { campaign: { grid: [[true]], final_price: 1200 }, screens: [{ screen_id: 'a' }] };
beforeEach(() => {
  vi.resetAllMocks(); mocks.updates.length = 0;
  for (const key of ['EMAIL_USERNAME', 'EMAIL_PASSWORD', 'SUPABASE_SERVICE_ROLE_KEY', 'OPENAI_API_KEY', 'CRON_SECRET']) vi.stubEnv(key, 'test-value');
  vi.stubEnv('PLAY_INBOX_SINCE', '2026-09-21T00:00:00Z'); vi.stubEnv('PLAY_INBOX_ENABLED', '1');
  mocks.rpc.mockImplementation(async name => ({ data: name === 'claim_play_inbox_job' ? [job] : null, error: null }));
  mocks.from.mockImplementation(() => {
    const q: Record<string, unknown> = {};
    for (const key of ['eq', 'gte', 'lt', 'select']) q[key] = () => q;
    q.update = (v: Record<string, unknown>) => { mocks.updates.push(v); return q; };
    q.single = async () => ({ data: { subject: 'Test', body_text: 'Test' }, error: null });
    q.then = (resolve: (value: unknown) => void) => resolve({ data: [{ id: job.id }], error: null });
    return q;
  });
  mocks.sync.mockResolvedValue({ imported: 1 });
  mocks.extract.mockResolvedValue({ from: '2026-10-05', to: '2026-10-18', duration: 10 });
  mocks.choose.mockResolvedValue([]);
  mocks.build.mockReturnValue({ record, rationale: [{ name: 'Test' }] });
  mocks.get.mockResolvedValueOnce(null).mockResolvedValue(record);
});
describe('Inbox worker', () => {
  it('marks ready only after persistence read-back and creates a draft', async () => {
    expect(await runInboxWorker()).toMatchObject({ processed: 1 });
    expect(mocks.save).toHaveBeenCalledWith(record);
    expect(mocks.updates.at(-1)).toMatchObject({ status: 'ready', error: null });
    expect(mocks.updates.at(-1)?.reply).toContain('https://play.piksel.lt/token-1');
  });
  it('never overwrites an already published token on retry', async () => {
    mocks.get.mockReset().mockResolvedValue(record);
    await runInboxWorker();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.updates.at(-1)?.status).toBe('needs_review');
  });
  it('does not report ready when persistence verification fails', async () => {
    mocks.get.mockReset().mockResolvedValue(null);
    await runInboxWorker();
    expect(mocks.updates.at(-1)?.status).toBe('failed');
  });
  it('holds an incomplete inquiry without publishing', async () => {
    mocks.extract.mockRejectedValue(new NeedsReview('Nėra miesto'));
    await runInboxWorker();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.updates.at(-1)).toMatchObject({ status: 'needs_review', error: 'Nėra miesto' });
  });
  it('does no mailbox work when disabled', async () => {
    vi.stubEnv('PLAY_INBOX_ENABLED', '0');
    await expect(runInboxWorker()).rejects.toThrow('neįjungtas');
    expect(mocks.sync).not.toHaveBeenCalled();
  });
});
