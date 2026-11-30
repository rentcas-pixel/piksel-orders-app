import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({from:vi.fn(),get:vi.fn(),answer:vi.fn(),updates:[] as Record<string,unknown>[],conflict:false,job:{} as Record<string,unknown>}));
vi.mock('@/lib/email/email-supabase',()=>({emailDb:{from:m.from}}));
vi.mock('@/lib/play-public-campaigns-store',()=>({getPlayPublicCampaign:m.get}));
vi.mock('./ai',()=>({answerPlanQuestion:m.answer}));
import {discussInboxPlan} from './discussion';
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const original={record:{campaign:{final_price:100}},brief:{client:'Testas'},discussion:[{role:'user',text:'Kodėl?'},{role:'assistant',text:'Pagal katalogą.'}]};
beforeEach(()=>{
 vi.resetAllMocks();m.updates.length=0;m.conflict=false;
 m.job={token:'token',status:'ready',updated_at:'2026-09-21T00:00:00Z',result:structuredClone(original)};
 m.from.mockImplementation(()=>{
  const q:Record<string,unknown>={};for(const method of ['select','eq']) q[method]=()=>q;
  q.update=(v:Record<string,unknown>)=>{m.updates.push(v);return q;};
  q.single=async()=>({data:m.job,error:null});q.then=(resolve:(v:unknown)=>void)=>resolve({data:m.conflict?[]:[{id}],error:null});return q;
 });
 m.get.mockResolvedValue({campaign:{final_price:150},screens:[]});m.answer.mockResolvedValue('Pirminė priežastis nebuvo užfiksuota.');
});
it('uses the current plan and discussion history without changing plan or status',async()=>{
 await discussInboxPlan(id,'Kodėl ne Panorama?');
 expect(m.answer.mock.calls[0][1].campaign.final_price).toBe(150);
 expect(m.answer.mock.calls[0][4]).toEqual(original.discussion);
 expect(m.updates[0]).not.toHaveProperty('status');
 expect(m.updates[0]).not.toHaveProperty('token');
 expect(m.updates[0].result).toMatchObject({record:original.record,brief:original.brief});
 expect((m.updates[0].result as {discussion:unknown[]}).discussion).toHaveLength(4);
});
it('does not save when AI fails',async()=>{
 m.answer.mockRejectedValue(new Error('AI nepasiekiamas'));
 await expect(discussInboxPlan(id,'Kodėl?')).rejects.toThrow('AI nepasiekiamas');expect(m.updates).toEqual([]);
});
it('reports concurrent update instead of claiming reply was saved',async()=>{
 m.conflict=true;await expect(discussInboxPlan(id,'Kodėl?')).rejects.toThrow('Pokalbis tuo metu pasikeitė');
});
it('rejects oversized questions before reading private state',async()=>{
 await expect(discussInboxPlan(id,'x'.repeat(2001))).rejects.toThrow('2 000');expect(m.from).not.toHaveBeenCalled();
});
