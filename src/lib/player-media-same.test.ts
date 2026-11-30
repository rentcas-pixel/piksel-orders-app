import { describe, expect, it } from 'vitest';
import { findSameMediaFile, playerSafeFileName, type PlayerMediaFile } from '@/lib/player-media';

const file = (name: string, bytes: number, mtime = '2026-11-20T10:00:00Z') =>
  ({ name, path: `/media/${name}`, bytes, mtime, kind: name.endsWith('.png') ? 'image' : 'video', usedBy: [] }) as unknown as PlayerMediaFile;

describe('playerSafeFileName', () => {
  it('kaip serveryje: × ir taškai → brūkšniai, plėtinys mažosiomis', () => {
    expect(playerSafeFileName('ST_1152×576_11.25.MP4')).toBe('ST_1152-576_11-25.mp4');
  });
});

describe('findSameMediaFile', () => {
  const library = [
    file('5534-clip-1-abc-ST_1152-576_11-25.mp4', 1000, '2026-11-20T10:00:00Z'),
    file('7000-clip-2-def-ST_1152-576_11-25.mp4', 1000, '2026-11-22T10:00:00Z'),
    file('5534-clip-3-ghi-ST_1152-576_11-25.mp4', 999),
  ];
  it('randa tą patį vardą ir dydį (naujausią)', () => {
    expect(findSameMediaFile(library, { name: 'ST_1152×576_11.25.mp4', size: 1000 })?.name).toBe(
      '7000-clip-2-def-ST_1152-576_11-25.mp4'
    );
  });
  it('kitas dydis — ne tas pats failas', () => {
    expect(findSameMediaFile(library, { name: 'ST_1152×576_11.25.mp4', size: 1234 })).toBeNull();
  });
  it('kitas vardas — ne tas pats', () => {
    expect(findSameMediaFile(library, { name: 'kitas.mp4', size: 1000 })).toBeNull();
  });
});
