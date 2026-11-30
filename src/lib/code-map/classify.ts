/**
 * Moduliai kilę iš esamų pavadinimų kode:
 * PAGE_META (src/lib/app-navigation.ts), PLAY_WORK_LINKS (src/lib/play-nav.ts),
 * katalogų ir failų vardų. Kas neturi taisyklės — „Nepriskirta“.
 */

import type { ModuleInfo } from './types';

export const MODULES: ModuleInfo[] = [
  {
    id: 'orders',
    projectId: 'orders-app',
    title: 'Užsakymai',
    summary: 'Reklamos užsakymai, statusai ir sąrašas.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.orders',
    hub: false,
    order: 10,
  },
  {
    id: 'campaigns',
    projectId: 'orders-app',
    title: 'Kampanijos',
    summary: 'Kampanijų įrašai, reklamos planas ir barteras.',
    nameSource: 'src/app/api/play-campaigns, src/lib/reklamos-planas-*.ts, src/lib/barter-*.ts',
    hub: false,
    order: 20,
  },
  {
    id: 'calculator',
    projectId: 'orders-app',
    title: 'Skaičiuoklė',
    summary: 'Kampanijos skaičiuoklė ir viešas skaičiuoklės puslapis.',
    nameSource: 'maršrutas /calculator ir public/skaiciuokle',
    hub: false,
    order: 30,
  },
  {
    id: 'invoices',
    projectId: 'orders-app',
    title: 'Sąskaitos',
    summary: 'Išrašytos, gautos sąskaitos ir balansas.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.invoices',
    hub: false,
    order: 40,
  },
  {
    id: 'bank',
    projectId: 'orders-app',
    title: 'Bankas',
    summary: 'Banko pavedimai, apžvalga ir sudengimas.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.bank',
    hub: false,
    order: 50,
  },
  {
    id: 'revenue',
    projectId: 'orders-app',
    title: 'Ekranų pajamos',
    summary: 'Pajamos pagal ekranus.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.revenue',
    hub: false,
    order: 60,
  },
  {
    id: 'partners',
    projectId: 'orders-app',
    title: 'Partneriai',
    summary: 'Partnerių pajamos, planai ir patvirtinimai.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.partners',
    hub: false,
    order: 70,
  },
  {
    id: 'agencies',
    projectId: 'orders-app',
    title: 'Agentūros',
    summary: 'Agentūrų užsakymai, portalas ir analizė.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.agencies ir /piksel/agency',
    hub: false,
    order: 80,
  },
  {
    id: 'analytics',
    projectId: 'orders-app',
    title: 'Analizė',
    summary: 'Užsakymų rodikliai ir tendencijos.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.analytics',
    hub: false,
    order: 90,
  },
  {
    id: 'latest',
    projectId: 'orders-app',
    title: 'Naujausi',
    summary: 'Neseniai patvirtinti ir nepatvirtinti užsakymai.',
    nameSource: 'src/lib/app-navigation.ts · PAGE_META.latest',
    hub: false,
    order: 100,
  },
  {
    id: 'monitoring',
    projectId: 'orders-app',
    title: 'Stebėjimas',
    summary: 'Play stebėjimo langas.',
    nameSource: 'src/lib/play-nav.ts · „Stebėjimas“',
    hub: false,
    order: 110,
  },
  {
    id: 'devices',
    projectId: 'orders-app',
    title: 'Įrenginiai',
    summary: 'Ekranų įrenginiai ir jų tvarkaraščiai.',
    nameSource: 'src/lib/play-nav.ts · „Devices“ ir maršrutas /devices',
    hub: false,
    order: 120,
  },
  {
    id: 'media',
    projectId: 'orders-app',
    title: 'Media',
    summary: 'Klipai, media tikrinimas ir Play cloud.',
    nameSource: 'src/lib/play-nav.ts · „Media“',
    hub: false,
    order: 130,
  },
  {
    id: 'catalog',
    projectId: 'orders-app',
    title: 'Katalogas',
    summary: 'Ekranų katalogas.',
    nameSource: 'src/lib/play-nav.ts · „Katalogas“',
    hub: false,
    order: 140,
  },
  {
    id: 'inbox',
    projectId: 'orders-app',
    title: 'Užklausos',
    summary: 'Play užklausų paštas ir pasiūlymų ruošimas.',
    nameSource: 'maršrutas /inbox',
    hub: false,
    order: 150,
  },
  {
    id: 'email',
    projectId: 'orders-app',
    title: 'Paštas',
    summary: 'Pašto dėžutė, siuntimas ir IMAP.',
    nameSource: 'src/lib/email ir /api/email',
    hub: false,
    order: 160,
  },
  {
    id: 'app-campaigns',
    projectId: 'orders-app',
    title: 'Kampanijų vardai',
    summary: 'Išorinio kampanijų sąrašo sutapdinimas su užsakymais.',
    nameSource: 'src/lib/app-piksel-client.ts ir /api/app-campaigns',
    hub: false,
    order: 170,
  },
  {
    id: 'player-bridge',
    projectId: 'orders-app',
    title: 'Ryšys su grotuvu',
    summary: 'Užsakymų programos ryšys su grotuvu.',
    nameSource: 'src/lib/player-bridge.ts',
    hub: false,
    order: 180,
  },
  {
    id: 'pocketbase',
    projectId: 'orders-app',
    title: 'PocketBase',
    summary: 'Užsakymų duomenų klientas.',
    nameSource: 'src/lib/pocketbase.ts',
    hub: true,
    order: 200,
  },
  {
    id: 'supabase',
    projectId: 'orders-app',
    title: 'Supabase',
    summary: 'Bendras Supabase klientas ir sesija.',
    nameSource: 'src/lib/supabase.ts',
    hub: true,
    order: 210,
  },
  {
    id: 'auth',
    projectId: 'orders-app',
    title: 'Prisijungimas',
    summary: 'Prisijungimas ir teisės.',
    nameSource: 'src/app/login ir src/lib/app-auth.ts',
    hub: false,
    order: 220,
  },
  {
    id: 'shell',
    projectId: 'orders-app',
    title: 'Programos langas',
    summary: 'Bendras langas, navigacija ir maršrutų vartai.',
    nameSource: 'src/app/page.tsx, src/lib/app-navigation.ts, src/middleware.ts',
    hub: true,
    order: 230,
  },
  {
    id: 'shared-types',
    projectId: 'orders-app',
    title: 'Bendri tipai',
    summary: 'Bendri TypeScript tipai. Tai nėra atskiras verslo skyrius.',
    nameSource: 'src/types/index.ts',
    hub: true,
    order: 240,
  },
  {
    id: 'shared-utils',
    projectId: 'orders-app',
    title: 'Bendri įrankiai',
    summary: 'Datos, paieška ir kiti pagalbiniai failai be atskiro skyriaus navigacijoje.',
    nameSource: 'src/lib/date-utils.ts, src/lib/portal-ui.ts ir panašūs failai',
    hub: true,
    order: 250,
  },
  {
    id: 'app-config',
    projectId: 'orders-app',
    title: 'Nustatymai',
    summary: 'Vietiniai programos adresai. Reikšmės žemėlapyje nerodomos.',
    nameSource: 'src/config/index.ts',
    hub: true,
    order: 260,
  },
  {
    id: 'code-map',
    projectId: 'orders-app',
    title: 'Kodo žemėlapis',
    summary: 'Šis kūrėjų įrankis. Jis nėra klientų funkcija.',
    nameSource: 'src/lib/code-map ir /dev/zemelapis',
    hub: false,
    order: 270,
  },
  {
    id: 'unassigned',
    projectId: 'orders-app',
    title: 'Nepriskirta',
    summary: 'Failai, kuriems taisyklė nerado verslo skyriaus. Tai ne naujas modulis.',
    nameSource: 'nėra taisyklės',
    hub: false,
    order: 280,
  },
  {
    id: 'player-runtime',
    projectId: 'player',
    title: 'Player programa',
    summary: 'Electron langas, kuris paleidžia grotuvą.',
    nameSource: 'piksel-player/package.json · productName ir main.js',
    hub: false,
    order: 10,
  },
  {
    id: 'player-screen',
    projectId: 'player',
    title: 'Ekranas',
    summary: 'Tai, ką rodo ekranas: player.js, player.html, player.css.',
    nameSource: 'piksel-player/player.js',
    hub: false,
    order: 20,
  },
  {
    id: 'player-update',
    projectId: 'player',
    title: 'Atnaujinimas',
    summary: 'Grotuvo apvalkalo atnaujinimas be pilno perinstaliavimo.',
    nameSource: 'shell-update.js, shell-apply.js, shell-version.js',
    hub: false,
    order: 30,
  },
  {
    id: 'player-sync',
    projectId: 'player',
    title: 'Sinchronizacija',
    summary: 'Grotuvo ryšys su serveriu.',
    nameSource: 'runtime-sync.js',
    hub: false,
    order: 40,
  },
  {
    id: 'player-diagnostics',
    projectId: 'player',
    title: 'Diagnostika',
    summary: 'Ekrano diagnostika.',
    nameSource: 'display-diagnostics.test.js',
    hub: false,
    order: 50,
  },
  {
    id: 'player-unassigned',
    projectId: 'player',
    title: 'Nepriskirta',
    summary: 'Player failai be aiškios grupės.',
    nameSource: 'nėra taisyklės',
    hub: false,
    order: 90,
  },
  {
    id: 'api-http',
    projectId: 'api-server',
    title: 'Serveris',
    summary: 'HTTP serveris, prie kurio jungiasi grotuvas.',
    nameSource: 'piksel-api-server/package.json · piksel-player-api ir server.js',
    hub: false,
    order: 10,
  },
  {
    id: 'api-monitoring',
    projectId: 'api-server',
    title: 'Stebėjimas',
    summary: 'Serverio stebėjimas ir disko įspėjimai.',
    nameSource: 'monitoring.js (disk-alert.test.js jį require)',
    hub: false,
    order: 20,
  },
  {
    id: 'api-plays',
    projectId: 'api-server',
    title: 'Parodymai',
    summary: 'Parodymų skaičiai.',
    nameSource: 'plays.js ir server.js komentaras „parodymų log’as“',
    hub: false,
    order: 30,
  },
  {
    id: 'api-release',
    projectId: 'api-server',
    title: 'Leidimai',
    summary: 'Grotuvo leidimų publikavimas.',
    nameSource: 'player-release.js',
    hub: false,
    order: 40,
  },
  {
    id: 'api-thumbs',
    projectId: 'api-server',
    title: 'Miniatiūros',
    summary: 'Media miniatūros.',
    nameSource: 'media-thumbs.js',
    hub: false,
    order: 50,
  },
  {
    id: 'api-unassigned',
    projectId: 'api-server',
    title: 'Nepriskirta',
    summary: 'API failai be aiškios grupės.',
    nameSource: 'nėra taisyklės',
    hub: false,
    order: 90,
  },
];

const BY_ID = new Map(MODULES.map((mod) => [mod.id, mod]));

export function moduleInfo(id: string): ModuleInfo {
  return (
    BY_ID.get(id) ?? {
      id,
      projectId: 'orders-app',
      title: id,
      summary: 'Modulis be aprašo.',
      nameSource: 'nežinoma',
      hub: false,
      order: 999,
    }
  );
}

export function modulesForProject(projectId: string): ModuleInfo[] {
  return MODULES.filter((mod) => mod.projectId === projectId).sort((a, b) => a.order - b.order);
}

/** Žodis failo kelyje. „order“ pagauna Orders ir EditOrder, bet ne border ar recorder. */
function has(path: string, base: string, needle: string): boolean {
  const split = `${path}/${base}`
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
  const token = needle.toLowerCase();
  const re = new RegExp(`(?:^|[^a-z0-9])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  return re.test(split);
}

export function classifyFile(projectId: string, relPath: string): string {
  const path = relPath.replace(/\\/g, '/');
  const base = path.split('/').pop() ?? path;
  if (projectId === 'player') return classifyPlayer(path, base);
  if (projectId === 'api-server') return classifyApi(base);
  return classifyOrders(path, base);
}

function classifyPlayer(path: string, base: string): string {
  if (base.startsWith('shell-') || base.includes('shell-update') || base.includes('shell-apply') || base.includes('shell-version')) {
    return 'player-update';
  }
  if (base.startsWith('runtime-sync')) return 'player-sync';
  if (base.startsWith('display-diagnostics')) return 'player-diagnostics';
  if (base.startsWith('loop-hold') || base === 'player.js' || base === 'player.html' || base === 'player.css' || path.includes('/renderer/')) {
    return 'player-screen';
  }
  if (base === 'main.js' || base === 'preload.js' || base === 'admin-server.js') return 'player-runtime';
  return 'player-unassigned';
}

function classifyApi(base: string): string {
  if (base.startsWith('monitoring') || base.startsWith('disk-alert') || base.startsWith('display-diagnostics')) return 'api-monitoring';
  if (base.startsWith('plays')) return 'api-plays';
  if (base.startsWith('player-release')) return 'api-release';
  if (base.startsWith('media-thumbs')) return 'api-thumbs';
  if (base === 'server.js' || base.startsWith('auth.test')) return 'api-http';
  return 'api-unassigned';
}

function classifyOrders(path: string, base: string): string {
  if (path.includes('/code-map/') || path.includes('/dev/zemelapis') || path.includes('/api/dev/code-map') || path.endsWith('analyze-code-map.ts')) {
    return 'code-map';
  }
  if (has(path, base, 'email') || path.includes('/email') || path.includes('/api/email')) return 'email';
  if (has(path, base, 'inbox') || base.startsWith('PlayInbox')) return 'inbox';
  if (has(path, base, 'bank')) return 'bank';
  if (has(path, base, 'partner') || path.startsWith('src/app/c/') || path === 'src/app/c') return 'partners';
  if (has(path, base, 'agencies') || has(path, base, 'agency') || has(path, base, 'photo-proof') || has(path, base, 'setup-open')) {
    return 'agencies';
  }
  if (
    has(path, base, 'invoice') ||
    has(path, base, 'ocr') ||
    has(path, base, 'mistral') ||
    has(path, base, 'billing') ||
    has(path, base, 'payment-allocation') ||
    has(path, base, 'payment-tracking') ||
    has(path, base, 'balance') ||
    has(path, base, 'month-folder') ||
    has(path, base, 'monthly-folder')
  ) {
    return 'invoices';
  }
  if (has(path, base, 'screen-revenue') || base.startsWith('ScreenRevenue') || base.startsWith('Charts')) return 'revenue';
  if (has(path, base, 'analytics') || base.startsWith('OrderAnalytics')) return 'analytics';
  if (has(path, base, 'monitoring')) return 'monitoring';
  if (has(path, base, 'device') || path.startsWith('src/app/devices')) return 'devices';
  if (
    has(path, base, 'media') ||
    has(path, base, 'order-clips') ||
    has(path, base, 'clip-times') ||
    has(path, base, 'play-cloud') ||
    has(path, base, 'screen-clip') ||
    base.startsWith('OrderClips') ||
    base.startsWith('OrderMedia')
  ) {
    return 'media';
  }
  if (path.includes('skaiciuokle') || has(path, base, 'calculator') || has(path, base, 'campaign-intensity') || has(path, base, 'public-plan')) {
    return 'calculator';
  }
  if (has(path, base, 'katalogas') || has(path, base, 'catalog') || has(path, base, 'piksel-screens') || has(path, base, 'screen-links')) {
    return 'catalog';
  }
  if (
    has(path, base, 'barter') ||
    has(path, base, 'reklamos-planas') ||
    has(path, base, 'play-campaign') ||
    has(path, base, 'go-campaign') ||
    has(path, base, 'post-campaign') ||
    has(path, base, 'play-public') ||
    has(path, base, 'hub-play') ||
    has(path, base, 'plan-changed') ||
    has(path, base, 'app-campaigns') ||
    has(path, base, 'verify-export')
  ) {
    return 'campaigns';
  }
  if (has(path, base, 'app-piksel')) return 'app-campaigns';
  if (has(path, base, 'player-bridge') || has(path, base, 'player-sync') || path.includes('/api/play/') || base.startsWith('LivePublish')) {
    return 'player-bridge';
  }
  if (has(path, base, 'pocketbase')) return 'pocketbase';
  if (path.includes('/supabase') || base.startsWith('supabase')) return 'supabase';
  if (path.startsWith('src/config/')) return 'app-config';
  if (path.startsWith('src/types/')) return 'shared-types';
  if (
    path.includes('/login') ||
    has(path, base, 'app-auth') ||
    has(path, base, 'app-permissions') ||
    has(path, base, 'use-app-session') ||
    base.startsWith('useAppSession') ||
    path.includes('/api/app/') ||
    has(path, base, 'staff')
  ) {
    return 'auth';
  }
  if (base.startsWith('RecentApproved')) return 'latest';
  if (
    has(path, base, 'order') ||
    has(path, base, 'Orders') ||
    has(path, base, 'reminder') ||
    has(path, base, 'week-numbers') ||
    has(path, base, 'comment') ||
    path.includes('/designs/') ||
    path.startsWith('src/app/test-orders')
  ) {
    return 'orders';
  }
  if (
    base === 'middleware.ts' ||
    base === 'page.tsx' ||
    base === 'layout.tsx' ||
    base === 'globals.css' ||
    has(path, base, 'app-navigation') ||
    has(path, base, 'play-nav') ||
    has(path, base, 'play-sandbox') ||
    has(path, base, 'play-operator') ||
    base.startsWith('AppShell') ||
    base.startsWith('Header') ||
    base.startsWith('PlaySidebar') ||
    base.startsWith('PlayOperator') ||
    base.startsWith('AppBreadcrumb') ||
    base.startsWith('AppTabs') ||
    base.startsWith('FilterTab') ||
    base.startsWith('MonthTab') ||
    has(path, base, 'portal-ui') ||
    base.startsWith('HubOrigin')
  ) {
    return 'shell';
  }
  if (
    has(path, base, 'date-utils') ||
    has(path, base, 'vilnius-date') ||
    has(path, base, 'random-id') ||
    has(path, base, 'storage-path') ||
    has(path, base, 'table-theme') ||
    has(path, base, 'filter-options') ||
    has(path, base, 'company-name') ||
    has(path, base, 'export-excel') ||
    has(path, base, 'xlsx-embed') ||
    has(path, base, 'resend-client') ||
    base.startsWith('useDebounce') ||
    base.startsWith('useCache') ||
    base.startsWith('useOptimized') ||
    base.startsWith('useCollapsed') ||
    base.startsWith('IsoDate') ||
    base.startsWith('SearchAndFilters') ||
    base.startsWith('PortalSearch') ||
    base.startsWith('PortalFilters') ||
    base.startsWith('FilterDropdown') ||
    base.startsWith('FilterQuick') ||
    base.startsWith('StatusIcon')
  ) {
    return 'shared-utils';
  }
  return 'unassigned';
}

export function subsystemOf(relPath: string): { id: string; label: string } {
  const path = relPath.replace(/\\/g, '/');
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.';
  if (dir.startsWith('src/app/api/')) return { id: dir, label: `API · ${dir.slice('src/app/api/'.length)}` };
  if (dir.startsWith('src/app/')) {
    const rest = dir.slice('src/app/'.length);
    return { id: dir, label: rest ? `Puslapis · /${rest}` : 'Pagrindinis puslapis' };
  }
  if (dir.startsWith('src/components/')) return { id: dir, label: `Ekranas · ${dir.slice('src/components/'.length)}` };
  if (dir === 'src/components') return { id: dir, label: 'Ekrano dalys' };
  if (dir.startsWith('src/lib/')) return { id: dir, label: `Taisyklės · ${dir.slice('src/lib/'.length)}` };
  if (dir === 'src/lib') return { id: dir, label: 'Taisyklės' };
  if (dir.startsWith('src/hooks')) return { id: dir, label: 'Ekrano kabliukai' };
  if (dir.startsWith('supabase/migrations')) return { id: dir, label: 'Duomenų bazės schema' };
  if (dir === 'scripts' || dir.startsWith('scripts/')) return { id: dir, label: 'Skriptai' };
  if (dir.startsWith('public/skaiciuokle')) return { id: dir, label: 'Skaičiuoklės puslapis' };
  if (dir === 'src' || dir === 'src/renderer') return { id: dir, label: 'Grotuvo ekranas' };
  if (dir === '.') return { id: '.', label: 'Pagrindiniai failai' };
  return { id: dir, label: dir };
}
