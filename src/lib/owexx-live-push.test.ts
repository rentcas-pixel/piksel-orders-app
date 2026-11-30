import { afterEach, describe, expect, it, vi } from 'vitest';
import { owexxLivePushEnabled, owexxPartnerPushEnabled } from './owexx-live-push';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('owexx live push', () => {
  it('stays off unless the flag is set', () => {
    vi.stubEnv('OWEXX_PARTNER_PUSH', '');
    vi.stubEnv('NEXT_PUBLIC_OWEXX_PARTNER_PUSH', '');
    expect(owexxPartnerPushEnabled()).toBe(false);
    expect(owexxLivePushEnabled()).toBe(false);
  });

  it('turns on only for an explicit yes', () => {
    vi.stubEnv('OWEXX_PARTNER_PUSH', '1');
    vi.stubEnv('NEXT_PUBLIC_OWEXX_PARTNER_PUSH', 'yes');
    expect(owexxPartnerPushEnabled()).toBe(true);
    expect(owexxLivePushEnabled()).toBe(true);
  });
});
