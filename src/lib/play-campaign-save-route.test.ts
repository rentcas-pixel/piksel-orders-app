import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ getOrder: vi.fn(), updateOrder: vi.fn(), get: vi.fn(), save: vi.fn(), access: vi.fn() }));
vi.mock('@/lib/pocketbase', () => ({ PocketBaseService: { getOrder: mocks.getOrder, updateOrder: mocks.updateOrder } }));
vi.mock('@/lib/app-auth', () => ({ requireAppAccess: mocks.access }));
vi.mock('@/lib/play-public-campaigns-store', () => ({ getPlayPublicCampaign: mocks.get, getPlayPublicCampaignByOrderId: mocks.get, savePlayPublicCampaign: mocks.save }));
import { GET, PATCH, PUT } from '@/app/api/play-campaigns/[token]/route';
import { GET as GET_BY_ORDER, POST } from '@/app/api/play-campaigns/route';
import { GET as GET_PLAY_ORDER } from '@/app/api/play-orders/[orderId]/route';
const record = { token: 'autosavetest123', orderId: 'real-order', kind: 'live', campaign: {}, screens: [], status: 'awaiting_approval', locked: false };
const invoke = () => PUT(new Request('http://localhost/api/play-campaigns/autosavetest123', { method: 'PUT', body: JSON.stringify({ campaign: { final_price: 123 }, screens: [] }) }), { params: Promise.resolve({ token: record.token }) });
const anonymous = () => mocks.access.mockResolvedValue({ error: Response.json({ error: 'Neprisijungęs.' }, { status: 401 }), auth: null });
beforeEach(() => { vi.clearAllMocks(); mocks.access.mockResolvedValue({ error: null, auth: { status: 'ok' } }); mocks.get.mockResolvedValue(record); mocks.getOrder.mockResolvedValue({ id: 'real-order', approved: false, details: {} }); mocks.save.mockImplementation(async r => r); mocks.updateOrder.mockResolvedValue({}); });
describe('public plan order persistence', () => {
 it('reuses the existing token when the browser proposes a new one', async () => {
  const response = await POST(new Request('http://localhost/api/play-campaigns', { method: 'POST', body: JSON.stringify({ orderId: record.orderId, token: 'differentnewtoken', campaign: {}, screens: [] }) }));
  expect(response.status).toBe(200);
  expect((await response.json()).token).toBe(record.token);
 });

 it('saves the public plan without PocketBase', async () => {
  expect((await invoke()).status).toBe(200);
  expect(mocks.getOrder).not.toHaveBeenCalled();
  expect(mocks.updateOrder).not.toHaveBeenCalled();
  expect(mocks.save).toHaveBeenCalledTimes(1);
 });
 it('rejects editing a locked campaign even when the client omits locked', async () => {
  mocks.get.mockResolvedValue({ ...record, orderId: 'test-lock-1', kind: 'test', locked: true, status: 'approved' });
  expect((await invoke()).status).toBe(409); expect(mocks.save).not.toHaveBeenCalled();
 });
 it('opens a plan link without reading PocketBase', async () => {
  const response = await GET(new Request('http://localhost/api/play-campaigns/autosavetest123'), { params: Promise.resolve({ token: record.token }) });
  expect(response.status).toBe(200);
  expect((await response.json()).locked).toBe(false);
  expect(mocks.getOrder).not.toHaveBeenCalled();
 });
 it('PATCH can unlock a locked campaign without changing screens', async () => {
  mocks.get.mockResolvedValue({ ...record, locked: true, status: 'approved', screens: [{ screen_id: 'a' }] });
  const response = await PATCH(new Request('http://localhost/api/play-campaigns/autosavetest123', { method: 'PATCH', body: JSON.stringify({ locked: false }) }), { params: Promise.resolve({ token: record.token }) });
  expect(response.status).toBe(200);
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.save.mock.calls[0][0].locked).toBe(false);
  expect(mocks.save.mock.calls[0][0].screens).toEqual([{ screen_id: 'a' }]);
 });
 it('does not let a client PUT unlock a campaign', async () => {
  expect((await PUT(new Request('http://localhost/api/play-campaigns/autosavetest123', { method: 'PUT', body: JSON.stringify({ campaign: { final_price: 1 }, screens: [], locked: true }) }), { params: Promise.resolve({ token: record.token }) })).status).toBe(200);
  expect(mocks.save.mock.calls[0][0].locked).toBe(false);
 });
 it('keeps the stored lock when the client edits the plan', async () => {
  expect((await invoke()).status).toBe(200);
  expect(mocks.updateOrder).not.toHaveBeenCalled();
  expect(mocks.save.mock.calls[0][0].locked).toBe(false);
 });
});
describe('staff-only plan endpoints', () => {
 it('rejects an anonymous unlock of an approved plan', async () => {
  anonymous();
  mocks.get.mockResolvedValue({ ...record, orderId: 'test-lock-1', kind: 'test', locked: true, status: 'approved' });
  const response = await PATCH(new Request('http://localhost/api/play-campaigns/autosavetest123', { method: 'PATCH', body: JSON.stringify({ locked: false }) }), { params: Promise.resolve({ token: record.token }) });
  expect(response.status).toBe(401); expect(mocks.save).not.toHaveBeenCalled();
 });
 it('rejects an anonymous POST that would write a real order', async () => {
  anonymous();
  const response = await POST(new Request('http://localhost/api/play-campaigns', { method: 'POST', body: JSON.stringify({ orderId: 'real-order', campaign: { final_price: 1 }, screens: [], locked: false }) }));
  expect(response.status).toBe(401); expect(mocks.updateOrder).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
 });
 it('rejects an anonymous token lookup by order id', async () => {
  anonymous();
  expect((await GET_BY_ORDER(new Request('http://localhost/api/play-campaigns?orderId=real-order'))).status).toBe(401);
  expect(mocks.get).not.toHaveBeenCalled();
 });
 it('rejects an anonymous read of a real order', async () => {
  anonymous();
  expect((await GET_PLAY_ORDER(new Request('http://localhost/api/play-orders/real-order'), { params: Promise.resolve({ orderId: 'real-order' }) })).status).toBe(401);
  expect(mocks.getOrder).not.toHaveBeenCalled();
 });
 it('still lets a client with the link open and edit an unapproved plan', async () => {
  anonymous();
  const opened = await GET(new Request('http://localhost/api/play-campaigns/autosavetest123'), { params: Promise.resolve({ token: record.token }) });
  expect(opened.status).toBe(200);
  expect((await invoke()).status).toBe(200); expect(mocks.save).toHaveBeenCalledTimes(1);
 });
});
describe('new link for an order without one', () => {
 const post = (token: string) => POST(new Request('http://localhost/api/play-campaigns', { method: 'POST', body: JSON.stringify({ orderId: 'test-hub-5354', token, campaign: {}, screens: [] }) }));
 it('does not take over a link that belongs to another order', async () => {
  mocks.get.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...record, orderId: 'test-other' });
  const saved = await (await post('autosavetest123')).json();
  expect(saved.token).not.toBe('autosavetest123');
  expect(saved.orderId).toBe('test-hub-5354');
 });
 it('keeps a proposed link nobody owns yet', async () => {
  mocks.get.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  expect((await (await post('freshtoken12345')).json()).token).toBe('freshtoken12345');
 });
});
