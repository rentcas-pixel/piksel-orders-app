import { describe, expect, it } from 'vitest';
import {
  applyCatalogToScreens,
  canonicalClipScreenType,
  clipDeliveryScreens,
  clipsPanelScreens,
  orderUsesManualMediaMark,
  clipCanPickScreens,
  compatibleScreensForClip,
  evaluateOrderClips,
  resolveClipDisplayScreens,
  owexxClipSendDecision,
  resolveClipUploadKind,
  isPikselOwnedScreen,
  pikselScreensOnly,
  screenMediaKind,
  summarizePlanMediaCoverage,
} from '@/lib/order-clips';

describe('screenMediaKind', () => {
  it('treats calculator Statinis / Viadukas as static', () => {
    expect(screenMediaKind({ type: 'Statinis' })).toBe('static');
    expect(screenMediaKind({ type: 'Viadukas' })).toBe('static');
  });

  it('treats calculator Video as video', () => {
    expect(screenMediaKind({ type: 'Video' })).toBe('video');
  });

  it('treats catalog orientation as video (Compensa, Kalvarijų, …)', () => {
    expect(screenMediaKind({ type: 'Horizontalus' })).toBe('video');
    expect(screenMediaKind({ type: 'Vertikalus' })).toBe('video');
  });

  it('canonicalizes catalog orientation to Video', () => {
    expect(canonicalClipScreenType('Horizontalus')).toBe('Video');
    expect(canonicalClipScreenType('Vertikalus')).toBe('Video');
    expect(canonicalClipScreenType('Statinis')).toBe('Statinis');
  });
});

describe('isPikselOwnedScreen', () => {
  it('treats Owexx screens as partner, not Piksel', () => {
    expect(isPikselOwnedScreen({ name: 'Ozas', owner: 'Owexx' })).toBe(false);
    expect(isPikselOwnedScreen({ name: 'Ukmergės', owner: 'Owexx' })).toBe(false);
    expect(isPikselOwnedScreen({ name: 'Spaudos rūmai', owner: 'Owexx' })).toBe(false);
    expect(isPikselOwnedScreen({ name: 'Pašilaičiai', owner: 'Owexx' })).toBe(false);
    expect(isPikselOwnedScreen({ name: 'Pilaitė', owner: 'Owexx' })).toBe(false);
  });

  it('treats Piksel owner as Piksel', () => {
    expect(isPikselOwnedScreen({ name: 'Panorama', owner: 'Piksel' })).toBe(true);
  });
});

describe('applyCatalogToScreens', () => {
  const catalog = [
    { id: 'ozas', name: 'Ozas', city: 'Vilnius', owner: 'Owexx', type: 'Statinis' },
    { id: 'ukmerges', name: 'Ukmergės', city: 'Vilnius', owner: 'Owexx', type: 'Statinis' },
    { id: 'spaudos', name: 'Spaudos rūmai', city: 'Vilnius', owner: 'Owexx', type: 'Statinis' },
    { id: 'pasilaiciai', name: 'Pašilaičiai', city: 'Vilnius', owner: 'Owexx', type: 'Statinis' },
    { id: 'pilaite', name: 'Pilaitė', city: 'Vilnius', owner: 'Owexx', type: 'Statinis' },
    { id: 'panorama', name: 'Panorama', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
  ];

  it('overwrites a wrong Piksel owner from catalog (Owexx screens)', () => {
    const screens = applyCatalogToScreens(
      [
        { name: 'Ukmergės', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
        { name: 'Spaudos rūmai', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
        { name: 'Pašilaičiai', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
        { name: 'Pilaitė', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
        { name: 'Ozas', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
        { name: 'Panorama', city: 'Vilnius', owner: 'Piksel', type: 'Statinis' },
      ],
      catalog
    );
    expect(screens.map((s) => s.owner)).toEqual([
      'Owexx',
      'Owexx',
      'Owexx',
      'Owexx',
      'Owexx',
      'Piksel',
    ]);
    expect(pikselScreensOnly(screens).map((s) => s.name)).toEqual(['Panorama']);
  });

  it('matches name + city labels like Ukmergės Vilnius', () => {
    const screens = applyCatalogToScreens(
      [{ name: 'Ukmergės Vilnius', owner: 'Piksel' }],
      catalog
    );
    expect(screens[0].owner).toBe('Owexx');
    expect(isPikselOwnedScreen(screens[0])).toBe(false);
  });

  it('keeps Ateities viaduct as Owexx and the 1152 screen as Piksel', () => {
    const ateitiesCatalog = [
      {
        id: '641rcg36nnq3i9x',
        name: 'Ateities',
        city: 'Vilnius',
        owner: 'Owexx',
        type: 'Statinis',
        resolution: '3.040 x 240',
      },
      {
        id: 'lt01042ateities',
        name: 'Ateities',
        city: 'Vilnius',
        owner: 'Piksel',
        type: 'Horizontalus',
        resolution: '1152 x 576',
      },
    ];
    const screens = applyCatalogToScreens(
      [
        { name: 'Ateities', city: 'Vilnius', owner: 'Piksel', type: 'Viadukas', resolution: '3040 x 240' },
        { name: 'Ateities', city: 'Vilnius', owner: 'Owexx', type: 'Horizontalus', resolution: '1152 x 576' },
      ],
      ateitiesCatalog
    );
    expect(screens.map((screen) => screen.owner)).toEqual(['Owexx', 'Piksel']);
    expect(pikselScreensOnly(screens).map((screen) => screen.resolution)).toEqual(['1152 x 576']);
  });

  it('uses the catalog spec for Žirmūnai even when the order still says 576 static', () => {
    const screens = applyCatalogToScreens(
      [
        {
          id: 'lt01039zirmunai',
          name: 'Žirmūnai',
          city: 'Vilnius',
          owner: 'Owexx',
          type: 'Statinis',
          resolution: '576 x 576',
        },
      ],
      [
        {
          id: 'lt01039zirmunai',
          name: 'Žirmūnai',
          city: 'Vilnius',
          owner: 'Owexx',
          type: 'Video',
          resolution: '1152 x 576',
        },
      ]
    );
    expect(screens[0].resolution).toBe('1152 x 576');
    expect(screens[0].type).toBe('Video');
    expect(screenMediaKind(screens[0])).toBe('video');
  });
});

describe('larger same-aspect clips', () => {
  const artea = {
    name: 'Artea',
    city: 'Kaunas',
    owner: 'Piksel',
    type: 'Video',
    resolution: '1152 x 576',
  };
  const clip = {
    id: 'clip-1800',
    orderId: 'test',
    filename: 'artea.mp4',
    mimeType: 'video/mp4',
    width: 1800,
    height: 900,
    resolutionKey: '1800x900',
    resolutionLabel: '1800 × 900',
    uploadKind: 'video' as const,
    createdAt: '2026-10-29T00:00:00.000Z',
  };

  it('matches 1800×900 to a 1152×576 video screen', () => {
    expect(compatibleScreensForClip(clip, [artea]).map((screen) => screen.name)).toEqual(['Artea']);
  });

  it('treats the slot as covered for media received', () => {
    const evaluation = evaluateOrderClips([artea], [clip]);
    expect(evaluation.plan.isComplete).toBe(true);
    expect(evaluation.plan.unmatchedClips).toHaveLength(0);
    expect(evaluation.canMarkMediaReceived).toBe(true);
    expect(evaluation.plan.coveredScreenNames).toEqual(['Artea']);
  });

  it('list coverage counts Piksel resolutions, not partner screens', () => {
    const screens = [
      artea,
      {
        name: 'Justiniškės',
        city: 'Vilnius',
        owner: 'Piksel',
        type: 'Video',
        resolution: '1152 x 576',
      },
      {
        name: 'Panorama',
        city: 'Vilnius',
        owner: 'Piksel',
        type: 'Statinis',
        resolution: '1152 x 576',
      },
      {
        name: 'Nordika',
        city: 'Vilnius',
        owner: 'Piksel',
        type: 'Vertikalus',
        resolution: '448 x 672',
      },
      {
        name: 'Pilaitė',
        city: 'Vilnius',
        owner: 'Owexx',
        type: 'Statinis',
        resolution: '1152 x 576',
      },
      {
        name: 'Savanorių žiedas',
        city: 'Vilnius',
        owner: 'Owexx',
        type: 'Video',
        resolution: '1920 x 576',
      },
    ];
    const evaluation = evaluateOrderClips(screens, [clip]);
    expect(summarizePlanMediaCoverage(evaluation.plan).total).toBeGreaterThan(
      summarizePlanMediaCoverage(evaluation.live).total
    );
    expect(summarizePlanMediaCoverage(evaluation.live)).toMatchObject({
      ok: 1,
      total: 3,
    });
  });
});

describe('clipDeliveryScreens', () => {
  it('keeps Piksel and Owexx and drops every other owner', () => {
    const screens = clipDeliveryScreens([
      { name: 'Panorama', city: 'Vilnius', owner: 'Piksel' },
      { name: 'Rūta', city: 'Šiauliai', owner: 'Owexx' },
      { id: 'lt01039zirmunai', name: 'Žirmūnai', city: 'Vilnius', owner: 'Gijota' },
      { name: 'Marijampolė', city: 'Marijampolė', owner: 'Marijampole' },
      { name: 'Utena', city: 'Utena', owner: 'Utena' },
      { name: 'Akropolis', city: 'Kaunas', owner: 'Gijota' },
      { name: 'Be savininko', city: 'Vilnius', owner: '' },
    ]);
    expect(screens.map((screen) => screen.name)).toEqual([
      'Panorama',
      'Rūta',
      'Žirmūnai',
      'Be savininko',
    ]);
  });
});

describe('clipsPanelScreens', () => {
  const screens = [
    { name: 'Panorama', city: 'Vilnius', owner: 'Piksel' },
    { name: 'Akropolis', city: 'Vilnius', owner: 'Owexx' },
    { id: 'lt01039zirmunai', name: 'Žirmūnai', city: 'Vilnius', owner: 'Gijota' },
    { name: 'Utena', city: 'Utena', owner: 'Utena' },
  ];

  it('hides Owexx screens while their Live path is off', () => {
    expect(clipsPanelScreens(screens, false).map((screen) => screen.name)).toEqual(['Panorama']);
  });

  it('shows Owexx screens when their Live path is on', () => {
    expect(clipsPanelScreens(screens, true).map((screen) => screen.name)).toEqual([
      'Panorama',
      'Akropolis',
      'Žirmūnai',
    ]);
  });
});

describe('orderUsesManualMediaMark', () => {
  it('is true only when every screen belongs to another owner', () => {
    expect(
      orderUsesManualMediaMark(
        ['a', 'b'],
        [
          { catalogId: 'a', name: 'Akropolis', owner: 'Gijota' },
          { catalogId: 'b', name: 'Utena', owner: 'Utena' },
        ]
      )
    ).toBe(true);
    expect(
      orderUsesManualMediaMark(
        ['a', 'b'],
        [
          { catalogId: 'a', name: 'Panorama', owner: 'Piksel' },
          { catalogId: 'b', name: 'Utena', owner: 'Utena' },
        ]
      )
    ).toBe(false);
    // Owexx Live kelias išjungtas – Owexx klipus gauna laišku, media žymima ranka.
    expect(
      orderUsesManualMediaMark([], [{ catalogId: 'o', name: 'Rūta', owner: 'Owexx' }])
    ).toBe(true);
    expect(
      orderUsesManualMediaMark([], [{ catalogId: 'x', name: 'Be savininko', owner: '' }])
    ).toBe(false);
    expect(orderUsesManualMediaMark([], [])).toBe(false);
  });

  it('lets the catalog owner override a wrong plan owner', () => {
    expect(
      orderUsesManualMediaMark(
        ['ext'],
        [{ catalogId: 'ext', name: 'Kaunas', owner: 'Piksel' }],
        [{ id: 'ext', owner: 'JCDecaux' }]
      )
    ).toBe(true);
    expect(
      orderUsesManualMediaMark(
        ['ours'],
        [{ catalogId: 'ours', name: 'Kaunas', owner: 'Gijota' }],
        [{ id: 'ours', owner: 'Piksel' }]
      )
    ).toBe(false);
  });
});

describe('owexxClipSendDecision', () => {
  const clip = {
    filename: 'bendras.mp4',
    mimeType: 'video/mp4',
    width: 1152,
    height: 576,
    resolutionKey: '1152x576',
    uploadKind: 'video' as const,
  };
  const screens = [
    { id: 'z', name: 'Žirmūnai', city: 'Vilnius', owner: 'Owexx', type: 'Video', resolution: '1152 x 576' },
    { id: 's', name: 'Savanorių', city: 'Vilnius', owner: 'Owexx', type: 'Video', resolution: '1152 x 576' },
    { id: 'j', name: 'Justiniškės', city: 'Vilnius', owner: 'Piksel', type: 'Video', resolution: '448 x 672' },
  ];

  it('sends a clip that fits every Owexx screen of that size', () => {
    expect(owexxClipSendDecision(clip, screens)).toBe('send');
  });

  it('holds a clip pinned to one Owexx screen', () => {
    expect(owexxClipSendDecision({ ...clip, displayScreenNames: ['Žirmūnai'] }, screens)).toBe('hold');
  });

  it('holds a clip whose screens were cleared by hand', () => {
    expect(owexxClipSendDecision({ ...clip, displayScreensManual: true }, screens)).toBe('hold');
    expect(
      owexxClipSendDecision(
        { filename: 'be-raskos.mp4', displayScreensManual: true },
        screens
      )
    ).toBe('hold');
  });

  it('skips a clip that fits no Owexx screen', () => {
    expect(
      owexxClipSendDecision(
        { ...clip, width: 448, height: 672, resolutionKey: '448x672' },
        screens
      )
    ).toBe('skip');
  });
});

describe('Stat- filename', () => {
  const staticScreen = {
    name: 'Laisvės kelias',
    city: 'Vilnius',
    owner: 'Piksel',
    type: 'Statinis',
    resolution: '1152 x 576',
  };
  const videoScreen = {
    name: 'Žirmūnai',
    city: 'Vilnius',
    owner: 'Owexx',
    type: 'Video',
    resolution: '1152 x 576',
  };
  const stillVideo = {
    filename: 'Stat-laisves.mp4',
    mimeType: 'video/mp4',
    width: 1152,
    height: 576,
    resolutionKey: '1152x576',
    uploadKind: 'video' as const,
  };

  it('treats a Stat- video as a static clip', () => {
    expect(resolveClipUploadKind(stillVideo)).toBe('static');
    expect(compatibleScreensForClip(stillVideo, [staticScreen, videoScreen]).map((screen) => screen.name)).toEqual([
      'Laisvės kelias',
    ]);
  });

  it('keeps a video without Stat- on video screens', () => {
    const moving = { ...stillVideo, filename: 'Sample-1152x576-10s.mp4' };
    expect(resolveClipUploadKind(moving)).toBe('video');
    expect(compatibleScreensForClip(moving, [staticScreen, videoScreen]).map((screen) => screen.name)).toEqual([
      'Žirmūnai',
    ]);
  });

  it('treats a 3040×240 video as a viaduct clip without Stat-', () => {
    const viaduct = {
      name: 'Konstitucijos',
      city: 'Vilnius',
      owner: 'Piksel',
      type: 'Statinis',
      resolution: '3.040 x 240',
    };
    const clip = {
      filename: 'Topocentras-Samsung-TV-3040x240.mp4',
      mimeType: 'video/mp4',
      width: 3040,
      height: 240,
      resolutionKey: '3040x240',
      uploadKind: 'video' as const,
    };
    expect(resolveClipUploadKind(clip)).toBe('static');
    expect(compatibleScreensForClip(clip, [viaduct, staticScreen, videoScreen]).map((screen) => screen.name)).toEqual([
      'Konstitucijos',
    ]);
    const evaluation = evaluateOrderClips([viaduct], [
      {
        id: 'clip-viaduct',
        orderId: 'test',
        ...clip,
        resolutionLabel: '3040 × 240',
        createdAt: '2026-11-19T00:00:00.000Z',
      },
    ]);
    expect(evaluation.plan.isComplete).toBe(true);
    expect(evaluation.plan.coveredScreenNames).toEqual(['Konstitucijos']);
  });
});

describe('clip screen pick', () => {
  const clip = {
    filename: 'Topocentras-A.mp4',
    mimeType: 'video/mp4',
    width: 3040,
    height: 240,
    resolutionKey: '3040x240',
    uploadKind: 'static' as const,
  };
  const other = { ...clip, filename: 'Topocentras-B.mp4' };
  const screens = ['Konstitucijos', 'Narbuto'];

  it('shows the screen icon only when another clip shares the resolution', () => {
    expect(clipCanPickScreens(clip, [clip])).toBe(false);
    expect(clipCanPickScreens(clip, [clip, other])).toBe(true);
    expect(
      clipCanPickScreens(clip, [clip, { ...other, resolutionKey: '1920x1080', width: 1920, height: 1080 }])
    ).toBe(false);
  });

  it('keeps every matching screen until a manual pick, and none when the pick is empty', () => {
    expect(resolveClipDisplayScreens(clip, screens)).toEqual(screens);
    expect(
      resolveClipDisplayScreens({ ...clip, displayScreenNames: ['Narbuto'] }, screens)
    ).toEqual(['Narbuto']);
    expect(
      resolveClipDisplayScreens({ ...clip, displayScreensManual: true }, screens)
    ).toEqual([]);
  });
});
