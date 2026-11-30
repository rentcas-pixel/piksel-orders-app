import { describe, expect, it } from 'vitest';
import { isOwexxOwner, owexxCodesForScreen, owexxLinkForScreen, owexxLinkForScreenId, owexxPlanCode } from './owexx-screen-codes';

describe('owexx screen codes', () => {
  it('maps Žirmūnai and the Akropolis triangle', () => {
    expect(owexxLinkForScreen('Vilnius', 'Žirmūnai')?.codes).toEqual(['LT01039']);
    expect(owexxLinkForScreen('Vilnius', 'Akropolis △')?.codes).toEqual([
      'LT01001',
      'LT01002',
      'LT01003',
    ]);
  });

  it('sends the four screens Owexx used to hide', () => {
    expect(owexxLinkForScreen('Joniškis', 'Joniškis')).toEqual({
      codes: ['LT13001'],
      fulfilment: 'forwarded',
    });
    expect(owexxLinkForScreen('Tauragė', 'Tauragė')?.fulfilment).toBe('forwarded');
    expect(owexxLinkForScreen('Kaunas', 'Šilainių')?.fulfilment).toBe('forwarded');
    expect(owexxLinkForScreen('Klaipėda', 'Centras')).toEqual({
      codes: ['LT03002'],
      fulfilment: 'owexx',
    });
  });

  it('does not invent a code', () => {
    expect(owexxLinkForScreen('Vilnius', 'Panorama')).toBeNull();
  });

  it('keeps Piksel Ateities off the Owexx viaduct', () => {
    expect(owexxLinkForScreenId('lt01042ateities')).toBeNull();
    expect(
      owexxCodesForScreen({ id: 'lt01042ateities', city: 'Vilnius', name: 'Ateities', owner: 'Piksel' })
    ).toBeNull();
    expect(owexxLinkForScreenId('641rcg36nnq3i9x')?.codes).toEqual(['LT01004']);
  });

  it('accepts both ids for Žirmūnai and the Mažeikiai display name', () => {
    expect(owexxLinkForScreenId('lt01039zirmunai')?.codes).toEqual(['LT01039']);
    expect(owexxLinkForScreenId('t5dpkq4r5053t70')?.codes).toEqual(['LT01039']);
    expect(
      owexxCodesForScreen({ city: 'Mažeikiai', name: 'Mažeikiai', owner: 'Owexx' })?.codes
    ).toEqual(['LT08001']);
  });

  it('recognises the Owexx owner name', () => {
    expect(isOwexxOwner('Owexx')).toBe(true);
    expect(isOwexxOwner('Piksel')).toBe(false);
  });

  it('maps our plan names', () => {
    expect(owexxPlanCode({ intensity: 'Pikas', viaduct: false, viaductFrequency: 1 })).toBe('PIKO');
    expect(owexxPlanCode({ intensity: 'Max', viaduct: true, viaductFrequency: 4 })).toBe('MINI');
  });
});
