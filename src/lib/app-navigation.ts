export type AppTab = 'orders' | 'invoices' | 'bank' | 'revenue' | 'partners' | 'agencies' | 'analytics' | 'latest';

export type LatestSubTab = 'approved' | 'unapproved' | 'piksel-approved' | 'piksel-unapproved';

export const LATEST_SUB_TABS: { value: LatestSubTab; label: string }[] = [
  { value: 'approved', label: 'Patvirtinti' },
  { value: 'unapproved', label: 'Nepatvirtinti' },
];

/** Tik play: užsakymai su Piksel ekranais, suma — Piksel dalis. */
export const LATEST_PIKSEL_SUB_TABS: { value: LatestSubTab; label: string }[] = [
  { value: 'piksel-approved', label: 'Piksel patvirtinti' },
  { value: 'piksel-unapproved', label: 'Piksel nepatvirtinti' },
];

export type InvoicesSubTab = 'issued' | 'received' | 'balance' | 'clients';

export type BankSubTab = 'dashboard' | 'income' | 'expense' | 'balance';

export const BANK_SUB_TABS: { value: BankSubTab; label: string }[] = [
  { value: 'income', label: 'Gauta' },
  { value: 'expense', label: 'Išleista' },
  { value: 'balance', label: 'Balansas' },
  { value: 'dashboard', label: 'Apžvalga' },
];

export const INVOICES_SUB_TABS: { value: InvoicesSubTab; label: string }[] = [
  { value: 'issued', label: 'Išrašytos' },
  { value: 'received', label: 'Gautos' },
  { value: 'balance', label: 'Balansas' },
  { value: 'clients', label: 'Klientai' },
];

export const PAGE_META: Record<AppTab, { title: string; description: string }> = {
  orders: {
    title: 'Užsakymai',
    description: 'Valdykite reklamos užsakymus, statusus ir sąskaitas.',
  },
  invoices: {
    title: 'Sąskaitos',
    description: 'Išrašytos, gautos sąskaitos ir balansas.',
  },
  bank: {
    title: 'Bankas',
    description: 'Banko pavedimai, apžvalga, sudengimas ir balansas.',
  },
  revenue: {
    title: 'Ekranų pajamos',
    description: 'Pajamos pagal ekranus ir pasirinktą laikotarpį.',
  },
  partners: {
    title: 'Partneriai',
    description: 'Partnerių pajamų suvestinė.',
  },
  agencies: {
    title: 'Agentūros',
    description: 'Agentūrų užsakymų ir sumų analizė.',
  },
  latest: {
    title: 'Naujausi',
    description: 'Neseniai patvirtinti ir nepatvirtinti užsakymai.',
  },
  analytics: {
    title: 'Analizė',
    description: 'KPI ir tendencijos pagal užsakymus.',
  },
};

export const APP_TABS: AppTab[] = [
  'orders',
  'revenue',
  'partners',
  'agencies',
  'latest',
  'analytics',
  'invoices',
  'bank',
];

export const STAFF_APP_TABS: AppTab[] = [
  'orders',
  'revenue',
  'partners',
  'agencies',
  'latest',
  'analytics',
  'invoices',
];

export const ADMIN_ONLY_APP_TABS: AppTab[] = ['bank'];

export const STAFF_INVOICES_SUB_TABS: InvoicesSubTab[] = ['issued'];

export const ADMIN_ONLY_INVOICES_SUB_TABS: InvoicesSubTab[] = ['received', 'balance', 'clients'];

export interface AppBreadcrumbSegment {
  label: string;
}

export function appTabHref(tab: AppTab): string {
  return tab === 'orders' ? '/' : `/?tab=${tab}`;
}

export function parseAppTab(value: string | null | undefined): AppTab | null {
  if (!value) return null;
  return APP_TABS.includes(value as AppTab) ? (value as AppTab) : null;
}

export function getAppBreadcrumb(
  activeTab: AppTab,
  options?: {
    invoicesSubTab?: InvoicesSubTab;
    bankSubTab?: BankSubTab;
    ordersViewMode?: 'list' | 'calendar';
  }
): AppBreadcrumbSegment[] {
  const segments: AppBreadcrumbSegment[] = [{ label: PAGE_META[activeTab].title }];

  if (activeTab === 'invoices' && options?.invoicesSubTab) {
    const sub = INVOICES_SUB_TABS.find((tab) => tab.value === options.invoicesSubTab);
    if (sub) segments.push({ label: sub.label });
  }

  if (activeTab === 'bank' && options?.bankSubTab) {
    const sub = BANK_SUB_TABS.find((tab) => tab.value === options.bankSubTab);
    if (sub) segments.push({ label: sub.label });
  }

  if (activeTab === 'orders' && options?.ordersViewMode === 'calendar') {
    segments.push({ label: 'Kalendorius' });
  }

  return segments;
}
