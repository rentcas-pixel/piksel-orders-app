import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function harness() {
  const source = readFileSync('public/skaiciuokle/app.js', 'utf8');
  const snippet = source.slice(source.indexOf('let publicSaveTimer ='), source.indexOf('/**\n * Agentūra kopijuoja'));
  let revision = 0;
  const status = { textContent: '', setAttribute() {} };
  const request = vi.fn().mockResolvedValue({});
  const context = vm.createContext({
    setTimeout, clearTimeout, JSON,
    publicCampaignState: { active: true, locked: false, token: 'test', campaign: {} },
    buildExcelPlan: () => ({ revision }),
    buildGoMockPayloadFromPlan: (plan: unknown) => ({ campaign: plan, screens: [{}] }),
    $: () => status,
    document: { addEventListener() {} }, window: { addEventListener() {} },
    syncSharedTestOrder() {}, playCampaignRequest: request, showToast() {}, setPublicCampaignMode() {}, renderGrid() {}, renderScreens() {},
  });
  vm.runInContext(snippet, context);
  const run = (code: string) => vm.runInContext(code, context);
  run('initializePublicAutosave()');
  return { request, status, run, edit: () => { revision++; run('schedulePublicSave()'); } };
}

afterEach(() => vi.useRealTimers());
describe('public plan autosave', () => {
  it('does not save on open and debounces edits', async () => {
    vi.useFakeTimers(); const h = harness();
    h.run('schedulePublicSave()'); await vi.advanceTimersByTimeAsync(1000);
    expect(h.request).not.toHaveBeenCalled();
    h.edit(); await vi.advanceTimersByTimeAsync(400); h.edit();
    await vi.advanceTimersByTimeAsync(799); expect(h.request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); expect(h.request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(h.request.mock.calls[0][1].body).campaign.revision).toBe(2);
  });
  it('serializes edits made while a request is pending', async () => {
    vi.useFakeTimers(); const h = harness(); let resolve!: () => void;
    h.request.mockImplementationOnce(() => new Promise<void>(r => { resolve = r; }));
    h.edit(); await vi.advanceTimersByTimeAsync(800);
    h.edit(); await vi.advanceTimersByTimeAsync(800);
    expect(h.request).toHaveBeenCalledTimes(1);
    resolve(); await vi.advanceTimersByTimeAsync(800);
    expect(h.request).toHaveBeenCalledTimes(2);
    expect(h.status.textContent).toBe('Išsaugota');
  });
  it('keeps failed changes dirty and allows retry', async () => {
    vi.useFakeTimers(); const h = harness(); h.request.mockRejectedValueOnce(new Error('offline'));
    h.edit(); await vi.advanceTimersByTimeAsync(800);
    expect(h.status.textContent).toContain('Nepavyko');
    await h.run('updatePublicCampaign()'); expect(h.request).toHaveBeenCalledTimes(2);
    expect(h.status.textContent).toBe('Išsaugota');
  });
});
