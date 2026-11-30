import { describe, expect, it } from 'vitest';
import {
  isPlaySandboxEnabled,
  isPlaySandboxRoute,
  shouldBlockPlaySandboxOnHost,
} from '@/lib/play-sandbox-paths';

describe('play-sandbox-paths', () => {
  it('recognizes sandbox routes', () => {
    expect(isPlaySandboxRoute('/test-orders')).toBe(true);
    expect(isPlaySandboxRoute('/devices')).toBe(true);
    expect(isPlaySandboxRoute('/devices/PK-123/scheduling')).toBe(true);
    expect(isPlaySandboxRoute('/media')).toBe(true);
    expect(isPlaySandboxRoute('/inbox')).toBe(true);
    expect(isPlaySandboxRoute('/inbox/history')).toBe(true);
    expect(isPlaySandboxRoute('/monitoring')).toBe(true);
    expect(isPlaySandboxRoute('/calculator')).toBe(true);
    expect(isPlaySandboxRoute('/calculator/abc123')).toBe(false);
    expect(isPlaySandboxRoute('/')).toBe(false);
  });

  it('blocks sandbox on hub but not on play', () => {
    expect(shouldBlockPlaySandboxOnHost('hub.piksel.lt', '/test-orders')).toBe(true);
    expect(shouldBlockPlaySandboxOnHost('hub.piksel.lt', '/inbox/history')).toBe(true);
    expect(shouldBlockPlaySandboxOnHost('play.piksel.lt', '/inbox/history')).toBe(false);
    expect(shouldBlockPlaySandboxOnHost('hub.piksel.lt', '/media')).toBe(true);
    expect(shouldBlockPlaySandboxOnHost('play.piksel.lt', '/test-orders')).toBe(false);
    expect(shouldBlockPlaySandboxOnHost('play.piksel.lt', '/media')).toBe(false);
    expect(shouldBlockPlaySandboxOnHost('hub.piksel.lt', '/calculator/order-id')).toBe(false);
  });

  it('enables sandbox on play and localhost only', () => {
    expect(isPlaySandboxEnabled('play.piksel.lt')).toBe(true);
    expect(isPlaySandboxEnabled('localhost:3000')).toBe(true);
    expect(isPlaySandboxEnabled('hub.piksel.lt')).toBe(false);
  });
});
