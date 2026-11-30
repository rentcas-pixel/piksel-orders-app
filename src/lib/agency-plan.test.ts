import { describe, expect, it } from 'vitest';
import {
  agencyApprovalNotices,
  agencyPlanDraftUrl,
  buildAgencyDraftCampaign,
  buildAgencyDraftOrder,
  buildAgencyPlanApprovedEmail,
  enforceScreensOnlyCampaign,
  isAgencyCreatedOrder,
  withoutViaductScreens,
} from '@/lib/agency-plan';
import { buildPlayAgencyKeys, filterPlayAgencyOrders } from '@/lib/play-agency-orders';
import type { Order } from '@/types';

const createdBy = { agencyId: 'a1', agencySlug: 'open', email: 'user@agency.test', at: '2026-11-30T10:00:00.000Z' };

function draft(extra: Partial<Order> = {}): Order {
  return {
    ...buildAgencyDraftOrder({
      id: 'test-1',
      client: '  Vasaros kampanija ',
      agencyName: 'Open',
      invoiceId: '7120',
      createdBy,
      today: new Date(2026, 11, 1),
    }),
    ...extra,
  } as Order;
}

describe('agency draft order', () => {
  it('is a screens-only Play order owned by the agency', () => {
    const order = draft();
    expect(order.client).toBe('Vasaros kampanija');
    expect(order.agency).toBe('Open');
    expect(order.viaduct).toBe(false);
    expect(order.approved).toBe(false);
    expect(order.from).toBe('2026-12-01');
    expect(order.to).toBe('2026-12-07');
    expect(isAgencyCreatedOrder(order)).toBe(true);
    expect(order.details?.plan?.viaduct).toBe(false);
  });

  it('builds a campaign record the calculator understands', () => {
    const campaign = buildAgencyDraftCampaign(draft());
    expect(campaign).toMatchObject({
      client_name: 'Vasaros kampanija',
      agency_name: 'Open',
      order_no: '7120',
      mode: 'screens',
      viaduct: false,
      created_by_agency: true,
      status: 'awaiting_approval',
    });
  });
});

describe('screens only', () => {
  it('turns any viaduct attempt back into a screens plan', () => {
    const campaign = enforceScreensOnlyCampaign({ viaduct: true, mode: 'viaducts', intensity: 'Kas 1 minutę', viaduct_frequency: 2 });
    expect(campaign).toMatchObject({ viaduct: false, mode: 'screens', intensity: 'Medi', viaduct_frequency: 1, created_by_agency: true });
    expect(enforceScreensOnlyCampaign({ intensity: 'Max' }).intensity).toBe('Max');
  });

  it('drops viaduct screens from the plan', () => {
    const screens = [{ screen_id: 's1' }, { screen_id: 'v1' }, { catalogId: 'v2' }];
    expect(withoutViaductScreens(screens, new Set(['v1', 'v2']))).toEqual([{ screen_id: 's1' }]);
  });
});

describe('agency draft visibility', () => {
  it('opens drafts in the calculator, approved plans in the order window', () => {
    expect(agencyPlanDraftUrl(draft({ details: { ...draft().details, publicToken: 'abc12345' } } as Partial<Order>))).toBe(
      '/campaign/abc12345'
    );
    expect(agencyPlanDraftUrl(draft({ approved: true, details: { ...draft().details, publicToken: 'abc12345' } } as Partial<Order>))).toBeNull();
    expect(agencyPlanDraftUrl({ id: 'x', approved: false, details: { publicToken: 'abc12345' } })).toBeNull();
  });

  it('keeps drafts in the list even with the "Patvirtinta" filter', () => {
    const keys = buildPlayAgencyKeys({ name: 'Open', pocketbase_values: ['Open'] });
    const plain = { ...draft(), id: 'test-2', details: {} } as Order;
    const result = filterPlayAgencyOrders([draft(), plain], {
      agencyKeys: keys,
      searchQuery: '',
      filters: { status: 'taip', month: '', year: '', client: '' },
      periodTab: 'all',
      referenceDate: new Date(2026, 11, 1),
    });
    expect(result.map((order) => order.id)).toEqual(['test-1']);
  });
});

describe('approval email and notices', () => {
  const approved = draft({
    approved: true,
    final_price: 3380,
    screens: ['a', 'b'],
    details: {
      ...draft().details,
      agencyApproval: { email: 'user@agency.test', at: '2026-11-30T12:22:00.000Z' },
      plan: { screenRows: [{ city: 'Vilnius' }, { city: 'Vilnius' }] },
    },
  } as unknown as Partial<Order>);

  it('writes a clear email with the plan facts', () => {
    const email = buildAgencyPlanApprovedEmail({
      order: approved,
      agencyName: 'Open',
      approvedBy: 'user@agency.test',
      approvedAt: new Date('2026-11-30T12:22:00.000Z'),
      playUrl: 'https://play.piksel.lt/?open=test-1',
    });
    expect(email.subject).toBe('Open patvirtino planą: Vasaros kampanija');
    expect(email.text).toContain('Užsakymo nr.: 7120');
    expect(email.text).toContain('2026-12-01 – 2026-12-07 (7 d.)');
    expect(email.text).toContain('Ekranai: 2 · Vilnius 2');
    expect(email.html).toContain('https://play.piksel.lt/?open=test-1');
  });

  it('escapes names in the email html', () => {
    const email = buildAgencyPlanApprovedEmail({
      order: { ...approved, client: '<b>X</b>' } as Order,
      agencyName: 'Open',
      approvedBy: 'a',
      approvedAt: new Date(),
      playUrl: 'https://play.piksel.lt',
    });
    expect(email.html).not.toContain('<b>X</b>');
  });

  it('lists only recent agency approvals, newest first', () => {
    const older = { ...approved, id: 'test-old', details: { ...approved.details, agencyApproval: { email: '', at: '2026-11-01T00:00:00.000Z' } } } as Order;
    const newer = { ...approved, id: 'test-new', details: { ...approved.details, agencyApproval: { email: '', at: '2026-11-29T00:00:00.000Z' } } } as Order;
    const notices = agencyApprovalNotices([older, approved, newer, draft()], new Date('2026-11-30T13:00:00.000Z'));
    expect(notices.map((notice) => notice.orderId)).toEqual(['test-1', 'test-new']);
    expect(notices[0]).toMatchObject({ agency: 'Open', screenCount: 2, finalPrice: 3380 });
  });
});
