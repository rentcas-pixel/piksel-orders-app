import { describe, expect, it } from 'vitest';
import {
  displayedMonitorStatus,
  formatDeviceShellVersion,
  isDeviceOnline,
  screenPlayerStatus,
  type PlayerDevice,
} from '@/lib/player-devices';

describe('formatDeviceShellVersion', () => {
  it('shows the heartbeat version', () => {
    expect(formatDeviceShellVersion('0.5.5')).toBe('0.5.5');
  });

  it('shows a dash when an old player sent no version', () => {
    expect(formatDeviceShellVersion(null)).toBe('—');
    expect(formatDeviceShellVersion(undefined)).toBe('—');
    expect(formatDeviceShellVersion('')).toBe('—');
    expect(formatDeviceShellVersion('   ')).toBe('—');
  });
});

describe('player online grace', () => {
  const now = Date.parse('2026-11-15T16:00:00.000Z');
  const device = (ageMs: number): PlayerDevice => ({
    deviceCode: 'PIK-089A13',
    screenName: 'Mada',
    width: 1152,
    height: 576,
    lastSeenAt: new Date(now - ageMs).toISOString(),
  });

  it('keeps a screen on when one heartbeat is late', () => {
    expect(isDeviceOnline(device(90_000), now)).toBe(true);
    expect(screenPlayerStatus([device(90_000)], 'Mada', now)).toBe('online');
    expect(
      displayedMonitorStatus({
        status: 'offline',
        ageMs: 90_000,
        stuck: false,
        playlistCount: 2,
      })
    ).toBe('online');
  });

  it('marks a screen off after three quiet minutes', () => {
    expect(isDeviceOnline(device(4 * 60_000), now)).toBe(false);
    expect(screenPlayerStatus([device(4 * 60_000)], 'Mada', now)).toBe('offline');
    expect(
      displayedMonitorStatus({
        status: 'offline',
        ageMs: 4 * 60_000,
        stuck: false,
        playlistCount: 2,
      })
    ).toBe('offline');
  });

  it('treats an empty playlist as fine only during the 23–06 night pause', () => {
    const empty = { status: 'warning' as const, ageMs: 10_000, stuck: false, playlistCount: 0 };
    // 2026-11-25 23:30 Vilnius = 21:30 UTC; 14:00 Vilnius = 12:00 UTC
    expect(displayedMonitorStatus(empty, new Date('2026-11-25T21:30:00Z'))).toBe('online');
    expect(displayedMonitorStatus(empty, new Date('2026-11-26T03:59:00Z'))).toBe('online');
    expect(displayedMonitorStatus(empty, new Date('2026-11-26T04:00:00Z'))).toBe('warning');
    expect(displayedMonitorStatus(empty, new Date('2026-11-25T12:00:00Z'))).toBe('warning');
  });

  it('keeps a stuck player as needing attention while it still checks in', () => {
    expect(
      displayedMonitorStatus({
        status: 'warning',
        ageMs: 10_000,
        stuck: true,
        playlistCount: 2,
      })
    ).toBe('warning');
  });
});

describe('darbo valandos (activeHours)', () => {
  const nordika = {
    status: 'offline' as const,
    ageMs: 3_600_000,
    stuck: false,
    playlistCount: 0,
    device: { activeHours: { from: '09:00', to: '21:00' } },
  };
  it('už valandų — paused, ne problema', () => {
    expect(displayedMonitorStatus(nordika, new Date('2026-11-28T19:30:00Z'))).toBe('paused');
    expect(displayedMonitorStatus(nordika, new Date('2026-11-28T06:59:00Z'))).toBe('paused');
  });
  it('per darbo valandas — tikra būsena', () => {
    expect(displayedMonitorStatus(nordika, new Date('2026-11-28T07:00:00Z'))).toBe('offline');
    expect(displayedMonitorStatus(nordika, new Date('2026-11-28T18:59:00Z'))).toBe('offline');
  });
});
