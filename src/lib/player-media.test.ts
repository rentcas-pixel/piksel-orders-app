import { describe, expect, it } from 'vitest';
import {
  addClipsButtonLabel,
  clipDisplayName,
  formatMediaBytes,
  playerMediaMime,
  safePlayerMediaPath,
} from '@/lib/player-media';

describe('player-media helpers', () => {
  it('strips hub upload prefix from clip filenames', () => {
    expect(clipDisplayName('abc123-clip-1725123456789-x7k2m9-banner.jpg')).toBe(
      'banner.jpg'
    );
    expect(clipDisplayName('plain-file.mp4')).toBe('plain-file.mp4');
  });

  it('formats byte sizes', () => {
    expect(formatMediaBytes(500)).toBe('500 B');
    expect(formatMediaBytes(512 * 1024)).toBe('512.0 KB');
    expect(formatMediaBytes(12 * 1024 * 1024)).toBe('12.0 MB');
  });

  it('labels how many clips will be added', () => {
    expect(addClipsButtonLabel(0)).toBe('Pridėti');
    expect(addClipsButtonLabel(1)).toBe('Pridėti 1 klipą');
    expect(addClipsButtonLabel(2)).toBe('Pridėti 2 klipus');
    expect(addClipsButtonLabel(11)).toBe('Pridėti 11 klipų');
    expect(addClipsButtonLabel(21)).toBe('Pridėti 21 klipą');
  });

  it('keeps only player media paths', () => {
    expect(safePlayerMediaPath('/media/piksel.mp4')).toBe('/media/piksel.mp4');
    expect(safePlayerMediaPath('/media/../secret')).toBeNull();
    expect(safePlayerMediaPath('https://player.piksel.lt/media/a.mp4')).toBeNull();
  });

  it('guesses a mime from the file name', () => {
    expect(playerMediaMime({ name: 'Stat-board.png', kind: 'image' })).toBe('image/png');
    expect(playerMediaMime({ name: 'clip.mp4', kind: 'video' })).toBe('video/mp4');
  });
});
