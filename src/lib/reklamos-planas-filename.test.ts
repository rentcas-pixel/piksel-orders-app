import { describe, expect, it } from 'vitest';
import {
  asciiDownloadFilename,
  buildReklamosPlanasFilename,
  contentDispositionAttachment,
} from '@/lib/reklamos-planas-data';
import type { CampaignOrderInput } from '@/lib/campaign-calculator';

const order = {
  id: 'calc-1',
  client: 'Impress – NT renginys',
  agency: 'Impress',
  invoice_id: '17669938042886',
  screens: [],
} as unknown as CampaignOrderInput;

describe('Excel download filename', () => {
  it('replaces en-dashes so response headers stay ASCII', () => {
    const filename = buildReklamosPlanasFilename(order, 'U', 'xlsx');
    expect(filename).not.toMatch(/[^\x20-\x7E]/);
    expect(filename).toContain('Impress-NT-renginys');
    const ascii = asciiDownloadFilename(filename);
    expect([...ascii].every((char) => char.charCodeAt(0) <= 126)).toBe(true);
    expect(contentDispositionAttachment(filename)).toContain('filename="');
    expect(contentDispositionAttachment(filename)).not.toMatch(/[^\x20-\x7E]/);
  });

  it('writes Lithuanian letters as Latin letters in the file name', () => {
    const filename = buildReklamosPlanasFilename(
      { ...order, client: 'Perkūnkiemis Šiauliai' },
      'U',
      'xlsx'
    );
    expect(filename).toContain('Perkunkiemis-Siauliai');
    expect(filename).not.toContain('Perk-nkiemis');
    expect(filename).not.toMatch(/[^\x20-\x7E]/);
  });
});
