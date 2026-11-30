import { describe, expect, it } from 'vitest';
import {
  buildClientCampaignShareUrl,
  buildGoCampaignUrl,
  extractGoCampaignToken,
  GO_PUBLIC_BASE_URL,
  isGoPublicHost,
} from './go-campaign-paths';

describe('go-campaign-paths', () => {
  it('detects go host', () => {
    expect(isGoPublicHost('go.piksel.lt')).toBe(true);
    expect(isGoPublicHost('GO.piksel.lt:443')).toBe(true);
    expect(isGoPublicHost('hub.piksel.lt')).toBe(false);
  });

  it('extracts bare and /campaign tokens', () => {
    expect(extractGoCampaignToken('/ugf0x754jr4wx9l')).toBe('ugf0x754jr4wx9l');
    expect(extractGoCampaignToken('/campaign/ugf0x754jr4wx9l')).toBe('ugf0x754jr4wx9l');
    expect(extractGoCampaignToken('/skaiciuokle')).toBeNull();
    expect(extractGoCampaignToken('/api')).toBeNull();
    expect(extractGoCampaignToken('/c')).toBeNull();
    expect(extractGoCampaignToken('/c/x7k2m9pq4w')).toBeNull();
    expect(extractGoCampaignToken('/monitoring')).toBeNull();
    expect(extractGoCampaignToken('/devices')).toBeNull();
    expect(extractGoCampaignToken('/media')).toBeNull();
    expect(extractGoCampaignToken('/calculator')).toBeNull();
  });

  it('builds go urls without hub', () => {
    expect(buildGoCampaignUrl('ugf0x754jr4wx9l')).toBe(`${GO_PUBLIC_BASE_URL}/ugf0x754jr4wx9l`);
    expect(buildGoCampaignUrl('')).toBe('');
  });

  it('builds the calculator client share url', () => {
    expect(buildClientCampaignShareUrl('ugf0x754jr4wx9l', 'https://play.piksel.lt')).toBe(
      'https://play.piksel.lt/ugf0x754jr4wx9l'
    );
    expect(buildClientCampaignShareUrl('ugf0x754jr4wx9l', 'http://localhost:3000')).toBe(
      'https://play.piksel.lt/ugf0x754jr4wx9l'
    );
    expect(buildClientCampaignShareUrl('ugf0x754jr4wx9l', 'https://hub.piksel.lt')).toBe(
      `${GO_PUBLIC_BASE_URL}/ugf0x754jr4wx9l`
    );
    expect(buildClientCampaignShareUrl('  ', 'https://play.piksel.lt')).toBe('');
  });
});
