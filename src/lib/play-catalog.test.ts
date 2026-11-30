import { describe, expect, it } from 'vitest';
import { moveItem, normalizeCatalog, normalizeScreen, orderScreensLikeCalculator, partnerIdFromName, screenForSave, screenPriceTiers } from '@/lib/play-catalog';
import { readPlayScreenCatalogRows } from '@/lib/play-screen-catalog';

describe('play catalog', () => {
  it('keeps a screen id and the base price', () => {
    const screen = normalizeScreen(
      {
        id: 'lt01042ateities',
        name: 'Ateities',
        city: 'Vilnius',
        type: 'Video',
        dimensions: '6 x 3',
        viaduct: false,
        owner: 'Piksel',
        price_by_avg_views_per_day: { '0': 0.91, '151': 0.47 },
      },
      10
    );
    expect(screen?.id).toBe('lt01042ateities');
    expect(screen?.price).toBe(0.91);
    expect(screen?.price_by_avg_views_per_day['151']).toBe(0.47);
    expect(screen?.viaduct).toBe(false);
    expect(screen?.owexxCode).toBe('');
  });

  it('writes an Owexx code on every Owexx screen', async () => {
    const rows = await readPlayScreenCatalogRows();
    const screens = rows
      .map((row, index) => normalizeScreen(row, rows.length - index))
      .filter((row): row is NonNullable<ReturnType<typeof normalizeScreen>> => Boolean(row));
    const owexx = screens.filter((screen) => screen.owner === 'Owexx');
    expect(owexx).toHaveLength(27);
    expect(owexx.every((screen) => screen.owexxCode)).toBe(true);
    expect(screens.find((screen) => screen.id === 'qxvlabdu18wk14p')?.owexxCode).toBe(
      'LT01001, LT01002, LT01003'
    );
    expect(screens.find((screen) => screen.id === 'lt01042ateities')?.owexxCode).toBe('');
  });

  it('writes the Owexx code onto Žirmūnai', () => {
    const screen = normalizeScreen(
      {
        id: 'lt01039zirmunai',
        name: 'Žirmūnai',
        city: 'Vilnius',
        owner: 'Owexx',
      },
      1
    );
    expect(screen?.owexxCode).toBe('LT01039');
  });

  it('keeps Pocket viaduct tiers and does not invent a zero price', () => {
    const screen = normalizeScreen(
      {
        id: 'x5cgb8l7070xwho',
        name: 'Lazdynai',
        type: 'Viadukas',
        viaduct: true,
        price: 0,
        price_by_avg_views_per_day: {
          '0': 0,
          '255': 0.735294117647059,
          '510': 0.560224089635854,
          '1020': 0.481442577030812,
        },
      },
      1
    );
    expect(screen?.price_by_avg_views_per_day).toEqual({
      '255': 0.735294117647059,
      '510': 0.560224089635854,
      '1020': 0.481442577030812,
    });
    expect(screen?.price_by_avg_views_per_day['0']).toBeUndefined();
    expect(screen?.price).toBe(0.735294117647059);
  });

  it('rejects a catalog with duplicate ids', () => {
    const catalog = normalizeCatalog(
      {
        screens: [
          { id: 'a', name: 'Vienas' },
          { id: 'a', name: 'Kitas' },
        ],
      },
      ['Inspired']
    );
    expect(catalog).toBeNull();
  });

  it('builds a partner id from the name', () => {
    expect(partnerIdFromName('Media House')).toBe('media-house');
  });

  it('keeps the agency order from the saved list', () => {
    const catalog = normalizeCatalog(
      {
        screens: [{ id: 'a', name: 'Vienas' }],
        agencies: ['Inspired', 'DDB', 'OMD', 'Inspired'],
      },
      []
    );
    expect(catalog?.agencies).toEqual(['Inspired', 'DDB', 'OMD']);
  });

  it('moves an item to the dropped position', () => {
    expect(moveItem(['Arena Media', 'BPN', 'Carat', 'DDB'], 3, 0)).toEqual([
      'DDB',
      'Arena Media',
      'BPN',
      'Carat',
    ]);
    expect(moveItem(['Arena Media', 'BPN', 'Carat'], 0, 2)).toEqual(['BPN', 'Carat', 'Arena Media']);
  });

  it('keeps Max, Medi, Min and Pikas prices', () => {
    const saved = screenForSave({
      id: 'molas',
      name: 'Molas',
      city: 'Kaunas',
      type: 'Video',
      dimensions: '6.5 x 3',
      resolution: '',
      ots: 93,
      viaduct: false,
      owner: 'Owexx',
      link: '',
      priority: 1,
      price: 1.09,
      price_by_avg_views_per_day: { '0': 1.09, '151': 0.52, '181': 0.49, '400': 0.41 },
      address: '',
      image: '',
      lat: null,
      lng: null,
    });
    expect(saved.price_by_avg_views_per_day).toEqual({
      '0': 1.09,
      '151': 0.52,
      '181': 0.49,
      '400': 0.41,
    });
    expect(screenPriceTiers(false).map((tier) => tier.label)).toEqual(['Max', 'Medi', 'Min', 'Pikas']);
    expect(screenPriceTiers(true).map((tier) => tier.key)).toEqual(['1020', '510', '255']);
  });

  it('orders screens like the calculator', async () => {
    const rows = await readPlayScreenCatalogRows();
    const screens = rows
      .map((row, index) => normalizeScreen(row, rows.length - index))
      .filter((row): row is NonNullable<ReturnType<typeof normalizeScreen>> => Boolean(row));
    const ordered = orderScreensLikeCalculator(screens);
    const regular = ordered.filter((screen) => !screen.viaduct).map((screen) => screen.name);
    expect(regular.slice(0, 22)).toEqual([
      'Panorama',
      'Laisvės kelias',
      'Narbuto žiedas',
      'Justiniškės',
      'Mada',
      'Ateities',
      'Riomerio',
      'Kareivių',
      'Senukai',
      'Compensa',
      'Nordika',
      'Kalvarijų',
      'Ukmergės',
      'Spaudos rūmai',
      'Outlet',
      'Pašilaičiai',
      'Pilaitė',
      'Žirmūnai',
      'Savanorių žiedas',
      'Ozas',
      'Akropolis △',
      'Urmas',
    ]);
    expect(regular.slice(22, 36)).toEqual([
      'Taikos',
      'Pramonės',
      'Centras',
      'Girstučio',
      'Molas',
      'Akropolis',
      'Vytauto pr.',
      'Mega',
      'Į Senamiestį',
      'Iš Senamiesčio',
      'Žemaičių plentas',
      'Šilainių',
      'Varnių',
      'Baltijos',
    ]);
    expect(regular.slice(-7)).toEqual([
      'Žemaitijos',
      'Alytus',
      'Marijampolė',
      'Utena',
      'Jonava',
      'Tauragė',
      'Joniškis',
    ]);
    expect(ordered.filter((screen) => screen.viaduct).map((screen) => screen.name)).toEqual([
      'Konstitucijos',
      'Narbuto',
      'Pedagoginis',
      'Lazdynai',
      'Jasinskio',
      'Geležinio Vilko',
      'Šeškinės',
      'Ateities',
    ]);
    expect(ordered[0]?.priority).toBeGreaterThan(ordered[1]?.priority ?? 0);
  });
});
