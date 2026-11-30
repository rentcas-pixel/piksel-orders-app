import {it,expect,vi,beforeEach} from 'vitest';
const get=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/pocketbase-server',()=>({getOrdersServer:get}));
import {findOrderHistory} from './order-history';
beforeEach(()=>{get.mockReset();get.mockResolvedValue({items:[{id:'realid12345',client:'Testas',agency:'Agentūra',from:'2026-01-01',to:'2026-01-07',final_price:1000,details:{}},{id:'test-1',details:{}},{id:'fake',details:{isTest:true}}],totalItems:3,totalPages:1});});
it('requires a specific client or agency',async()=>{await expect(findOrderHistory({})).rejects.toThrow('klientą');expect(get).not.toHaveBeenCalled();});
it('escapes filters and excludes test records',async()=>{
 const r=await findOrderHistory({client:'A" || id != "',agency:'Agentūra'});
 expect(get.mock.calls[0][0].filter).toBe('client ~ "A\\" || id != \\"" && agency ~ "Agentūra"'.replace('\\\\"','\\"'));
 expect(r.orders).toHaveLength(1);expect(r.orders[0].href).toContain('realid12345');
});
it('uses a bounded chronological read and rejects invalid dates',async()=>{
 await expect(findOrderHistory({client:'Testas',from:'bad'})).rejects.toThrow('data');
 await findOrderHistory({client:'Testas'});expect(get.mock.calls[0][0]).toMatchObject({perPage:30,sort:'-from'});
});
