import { describe, expect, it } from 'vitest';
import { assertSafeGitRef, isLocalDevHost } from './access';
import { analyzeCodeMap } from './analyze';
import { classifyFile } from './classify';
import { isIgnoredChangePath, parseGitLog, parseNumstat } from './git-report';
import { buildImpacts, buildModuleLinks, linkImports, resolveApiPath, resolveModuleSpec } from './graph';
import { parseSource } from './parse-source';
import { redactEvidence } from './redact';
import type { MapFile } from './types';
import { rollupModules } from './view-model';

function file(partial: Partial<MapFile> & Pick<MapFile, 'id' | 'path' | 'moduleId'>): MapFile {
  return {
    projectId: partial.projectId ?? 'orders-app',
    subsystemId: 'src/lib',
    subsystemLabel: 'Taisyklės',
    functions: [],
    functionOverflow: 0,
    parseStatus: 'parsed',
    imports: [],
    tables: [],
    ...partial,
  };
}

describe('klasifikacija pagal tikrus kelius', () => {
  it('Hub skirtukus ir Play maršrutus deda į tuos modulius, kurie yra kode', () => {
    expect(classifyFile('orders-app', 'src/components/OrdersTable.tsx')).toBe('orders');
    expect(classifyFile('orders-app', 'src/components/EditOrderModal.tsx')).toBe('orders');
    expect(classifyFile('orders-app', 'src/components/PlayOrdersPanel.tsx')).toBe('orders');
    expect(classifyFile('orders-app', 'src/components/CombinedInvoiceBuilder.tsx')).toBe('invoices');
    expect(classifyFile('orders-app', 'src/app/api/play-agencies/route.ts')).toBe('agencies');
    expect(classifyFile('orders-app', 'supabase/migrations/20260630_email_agent.sql')).toBe('email');
    expect(classifyFile('orders-app', 'src/components/PlayCampaignsTable.tsx')).toBe('campaigns');
    expect(classifyFile('orders-app', 'src/lib/invoice-service.ts')).toBe('invoices');
    expect(classifyFile('orders-app', 'src/lib/bank-import.ts')).toBe('bank');
    expect(classifyFile('orders-app', 'src/lib/screen-revenue.ts')).toBe('revenue');
    expect(classifyFile('orders-app', 'src/lib/partner-deliveries.ts')).toBe('partners');
    expect(classifyFile('orders-app', 'src/app/c/[token]/route.ts')).toBe('partners');
    expect(classifyFile('orders-app', 'src/components/AgencyAnalysis.tsx')).toBe('agencies');
    expect(classifyFile('orders-app', 'src/app/monitoring/page.tsx')).toBe('monitoring');
    expect(classifyFile('orders-app', 'src/app/devices/[deviceCode]/page.tsx')).toBe('devices');
    expect(classifyFile('orders-app', 'src/app/media/page.tsx')).toBe('media');
    expect(classifyFile('orders-app', 'src/lib/play-catalog.ts')).toBe('catalog');
    expect(classifyFile('orders-app', 'public/skaiciuokle/app.js')).toBe('calculator');
    expect(classifyFile('orders-app', 'src/lib/inbox/planner.ts')).toBe('inbox');
    expect(classifyFile('orders-app', 'src/lib/email/imap-client.ts')).toBe('email');
    expect(classifyFile('orders-app', 'src/lib/player-bridge.ts')).toBe('player-bridge');
    expect(classifyFile('orders-app', 'src/lib/pocketbase.ts')).toBe('pocketbase');
    expect(classifyFile('orders-app', 'src/app/page.tsx')).toBe('shell');
    expect(classifyFile('orders-app', 'src/hooks/useAppSession.ts')).toBe('auth');
    expect(classifyFile('orders-app', 'src/types/index.ts')).toBe('shared-types');
  });

  it('nesukuria modulio iš žodžio, kuris tik panašus', () => {
    expect(classifyFile('orders-app', 'src/lib/border-utils.ts')).toBe('unassigned');
    expect(classifyFile('orders-app', 'src/lib/recorder-notes.ts')).toBe('unassigned');
  });

  it('grotuvą ir API grupuoja pagal jų failus', () => {
    expect(classifyFile('player', 'player.js')).toBe('player-screen');
    expect(classifyFile('player', 'shell-update.js')).toBe('player-update');
    expect(classifyFile('player', 'runtime-sync.js')).toBe('player-sync');
    expect(classifyFile('api-server', 'server.js')).toBe('api-http');
    expect(classifyFile('api-server', 'monitoring.js')).toBe('api-monitoring');
    expect(classifyFile('api-server', 'plays.js')).toBe('api-plays');
  });
});

describe('statiniai ryšiai', () => {
  it('dinaminį importą žymi nežinomu, o @/ susieja su src', () => {
    const parsed = parseSource(
      'src/lib/demo.ts',
      `import { a } from '@/lib/invoice-utils';\nexport async function load() {\n  await import(name);\n}\nexport function listed() { return 1; }\n`
    );
    expect(parsed.imports.map((item) => item.spec)).toContain('@/lib/invoice-utils');
    expect(parsed.imports.some((item) => item.confidence === 'unknown')).toBe(true);
    expect(parsed.functions.map((item) => item.name)).toContain('listed');
    const known = new Set(['src/lib/invoice-utils.ts']);
    expect(resolveModuleSpec('src/lib/demo.ts', '@/lib/invoice-utils', known).to).toBe('src/lib/invoice-utils.ts');
    expect(resolveModuleSpec('src/lib/demo.ts', './missing', known).confidence).toBe('unknown');
    expect(resolveModuleSpec('src/lib/demo.ts', 'react', known).external).toBe(true);
  });

  it('API kelią riša prie route.ts, o nepriskirtą palieka nežinomą', () => {
    const routes = ['src/app/api/play-orders/route.ts', 'src/app/api/play-orders/[orderId]/route.ts'];
    expect(resolveApiPath('/api/play-orders', routes).to).toBe('src/app/api/play-orders/route.ts');
    expect(resolveApiPath('/api/play-orders/abc', routes).to).toBe('src/app/api/play-orders/[orderId]/route.ts');
    expect(resolveApiPath('/api/nera-tokio', routes).confidence).toBe('unknown');
  });

  it('tiesioginį ir vieno žingsnio poveikį skiria, per bendrą modulį antro žingsnio neina', () => {
    const pocket = file({
      id: 'orders-app:src/lib/pocketbase.ts',
      path: 'src/lib/pocketbase.ts',
      moduleId: 'pocketbase',
    });
    const mid = file({
      id: 'orders-app:src/lib/order-price.ts',
      path: 'src/lib/order-price.ts',
      moduleId: 'orders',
      imports: [
        {
          to: pocket.id,
          spec: '@/lib/pocketbase',
          kind: 'import',
          confidence: 'static',
          external: false,
          line: 1,
          evidence: "import { PocketBaseService } from '@/lib/pocketbase'",
        },
      ],
    });
    const edge = file({
      id: 'orders-app:src/components/OrdersTable.tsx',
      path: 'src/components/OrdersTable.tsx',
      moduleId: 'orders',
      imports: [
        {
          to: mid.id,
          spec: '@/lib/order-price',
          kind: 'import',
          confidence: 'static',
          external: false,
          line: 4,
          evidence: "import { price } from '@/lib/order-price'",
        },
      ],
    });
    const viaHub = file({
      id: 'orders-app:src/lib/invoice-service.ts',
      path: 'src/lib/invoice-service.ts',
      moduleId: 'invoices',
      imports: [
        {
          to: pocket.id,
          spec: '@/lib/pocketbase',
          kind: 'import',
          confidence: 'static',
          external: false,
          line: 2,
          evidence: "import { PocketBaseService } from '@/lib/pocketbase'",
        },
      ],
    });
    const changedLeaf = buildImpacts([pocket, mid, edge, viaHub], new Set([mid.id]));
    expect(changedLeaf.items.some((item) => item.affectedFileId === edge.id && item.kind === 'direct')).toBe(true);
    expect(changedLeaf.items.some((item) => item.kind === 'indirect')).toBe(false);

    const changedHub = buildImpacts([pocket, mid, viaHub], new Set([pocket.id]));
    expect(changedHub.items.filter((item) => item.kind === 'direct')).toHaveLength(2);
    expect(changedHub.skippedHubDepth).toBe(true);
    expect(changedHub.items.some((item) => item.kind === 'indirect')).toBe(false);
  });

  it('sutampantį lentelės vardą laiko nežinomu, ne tikru ryšiu', () => {
    const a = file({
      id: 'orders-app:src/lib/invoice-service.ts',
      path: 'src/lib/invoice-service.ts',
      moduleId: 'invoices',
      tables: [{ name: 'invoices', line: 3 }],
    });
    const b = file({
      id: 'orders-app:src/lib/agency-invoice-match.ts',
      path: 'src/lib/agency-invoice-match.ts',
      moduleId: 'agencies',
      tables: [{ name: 'invoices', line: 9 }],
    });
    const links = buildModuleLinks([a, b]);
    const shared = links.find((link) => link.kind === 'shared-table');
    expect(shared?.confidence).toBe('unknown');
    expect(shared?.evidence.join(' ')).toContain('ne patikrintas ryšys');
  });
});

describe('Git ir paslaptys', () => {
  it('skaito numstat ir pervadinimą', () => {
    const rows = parseNumstat('12\t3\tsrc/lib/a.ts\n-\t-\tbin.zip\n1\t0\tsrc/{old.ts => new.ts}\n');
    expect(rows[0]).toMatchObject({ added: 12, deleted: 3, path: 'src/lib/a.ts' });
    expect(rows[1].binary).toBe(true);
    expect(rows[2].path).toBe('src/new.ts');
    expect(rows[2].oldPath).toBe('src/old.ts');
    expect(isIgnoredChangePath('.hub-alert-deploy/package.json')).toBe(true);
    expect(isIgnoredChangePath('src/lib/a.ts')).toBe(false);
    const commits = parseGitLog('COMMIT\tabc\t2026-11-01T10:00:00Z\tPakeista\n\nsrc/lib/a.ts\n');
    expect(commits[0].files).toEqual(['src/lib/a.ts']);
  });

  it('paslepia raktą ir nepriima keistos Git nuorodos', () => {
    expect(redactEvidence('publishableKey: "sb_publishable_AuOrbvLNXvQ2Y-2CRE0lhg_HogPI3XG"')).not.toContain('AuOrbv');
    expect(redactEvidence('const ADMIN_SECRET = "local-check-only"')).toBe('const ADMIN_SECRET = "***"');
    expect(redactEvidence('contact monika@example.com today')).not.toContain('@example.com');
    expect(isLocalDevHost('localhost:3000')).toBe(true);
    expect(isLocalDevHost('play.piksel.lt')).toBe(false);
    expect(() => assertSafeGitRef('main;rm')).toThrow(/Netinkama/);
    expect(assertSafeGitRef('main')).toBe('main');
  });
});

describe('rizika', () => {
  it('nežemina į „saugu“, kai importuotojų nerasta', () => {
    const changed = file({ id: 'orders-app:src/lib/a.ts', path: 'src/lib/a.ts', moduleId: 'orders' });
    const report = {
      generatedAt: '2026-11-03T00:00:00.000Z',
      baseRequest: 'main',
      includeWorktree: true,
      limitations: [],
      notScanned: [],
      projects: [],
      modules: [{ id: 'orders', projectId: 'orders-app', title: 'Užsakymai', summary: '', nameSource: '', hub: false, order: 1 }],
      files: [changed],
      changes: [
        {
          projectId: 'orders-app',
          path: changed.path,
          fileId: changed.id,
          rangeAdded: 2,
          rangeDeleted: 1,
          worktreeAdded: null,
          worktreeDeleted: null,
          status: 'modified' as const,
          sources: ['range' as const],
          latestDate: '2026-11-01T00:00:00.000Z',
          commits: [],
          binary: false,
          inMap: true,
        },
      ],
      links: [],
      impacts: [],
      impactsTruncated: false,
      suggestedTests: [],
      aiHypotheses: { generated: false as const, reason: 'nėra' },
      testRun: { ran: false, at: null, exitCode: null, files: [], output: '', note: 'nepaleista' },
      stats: { fileCount: 1, parsedCount: 1, failedCount: 0, unknownImportCount: 0, unassignedFileCount: 0 },
    };
    const [row] = rollupModules(report);
    expect(row.risk).toBe('žema');
    expect(row.riskReason.toLowerCase()).not.toContain('100');
    expect(row.riskReason).toContain('nereiškia, kad saugu');
    expect(row.added).toBe(2);
    expect(row.deleted).toBe(1);
  });
});

describe('tikras medis', () => {
  it('sudaro ataskaitą iš repozitorijos ir neįrašo raktų', async () => {
    const report = await analyzeCodeMap({ base: 'main', includeWorktree: true });
    expect(report.files.length).toBeGreaterThan(200);
    expect(report.modules.some((mod) => mod.title === 'Užsakymai')).toBe(true);
    expect(report.aiHypotheses.generated).toBe(false);
    expect(report.projects.find((project) => project.id === 'orders-app')?.gitStatus).not.toBe('failed');
    const player = report.projects.find((project) => project.id === 'player');
    expect(player?.gitStatus === 'ok' || player?.gitError?.includes('nerasta')).toBe(true);
    const blob = JSON.stringify(report);
    for (const needle of ['sb_publishable_', 'kiosk-secret', 'BEGIN PRIVATE KEY']) {
      if (blob.includes(needle)) throw new Error(`Ataskaitoje liko jautrus fragmentas (${needle.slice(0, 14)})`);
    }
    const orders = report.files.filter((item) => item.moduleId === 'orders');
    expect(orders.length).toBeGreaterThan(5);
    expect(report.stats.unassignedFileCount).toBeLessThan(80);
  }, 60_000);
});

describe('importų susiejimas', () => {
  it('script src be ./ vis tiek randa gretimą failą', () => {
    const html = file({
      id: 'orders-app:public/skaiciuokle/index.html',
      path: 'public/skaiciuokle/index.html',
      moduleId: 'calculator',
      imports: [
        {
          to: '',
          spec: 'app.js',
          kind: 'script',
          confidence: 'static',
          external: false,
          line: 10,
          evidence: '<script src="app.js">',
        },
      ],
    });
    linkImports(html, new Set(['public/skaiciuokle/app.js']), []);
    expect(html.imports[0].to).toBe('orders-app:public/skaiciuokle/app.js');
  });
});
