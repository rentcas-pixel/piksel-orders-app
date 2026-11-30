import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({from:vi.fn(),classify:vi.fn(),discuss:vi.fn(),prepare:vi.fn(),revise:vi.fn(),history:vi.fn(),job:{} as Record<string,unknown>,updates:[] as Record<string,unknown>[]}));
vi.mock('@/lib/email/email-supabase',()=>({emailDb:{from:m.from}}));
vi.mock('./ai',()=>({classifyPlanMessage:m.classify}));
vi.mock('./discussion',()=>({discussInboxPlan:m.discuss}));
vi.mock('./manual',()=>({prepareManualInquiry:m.prepare,reviseManualInquiry:m.revise}));
vi.mock('./order-history',()=>({findOrderHistory:m.history}));
import {sendInboxChat} from './chat';
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
beforeEach(()=>{
 vi.resetAllMocks();m.updates.length=0;m.job={status:'ready',updated_at:'t',result:{record:{},brief:{client:'Testas'}}};
 m.from.mockImplementation(()=>{const q:Record<string,unknown>={};for(const k of ['select','eq']) q[k]=()=>q;q.maybeSingle=async()=>({data:m.job,error:null});q.update=(v:Record<string,unknown>)=>{m.updates.push(v);return q;};q.then=(r:(v:unknown)=>void)=>r({data:[{id}],error:null});return q;});
});
it('a question never changes a plan',async()=>{
 m.classify.mockResolvedValue({intent:'discuss'});await sendInboxChat(id,'Kodėl?','http://localhost:3000');
 expect(m.discuss).toHaveBeenCalledWith(id,'Kodėl?');expect(m.revise).not.toHaveBeenCalled();
});
it('a change request only records a proposal until explicitly applied',async()=>{
 m.classify.mockResolvedValue({intent:'revise',instruction:'Biudžetas 1200'});await sendInboxChat(id,'Pakeisk BU','http://localhost:3000');
 expect(m.revise).not.toHaveBeenCalled();expect(m.updates[0].result).toMatchObject({pendingChange:{instruction:'Biudžetas 1200'}});
});
it('apply uses the stored instruction and stable version id',async()=>{
 m.job.result={record:{},pendingChange:{id:'new-version',instruction:'Tik Vilnius'}};
 await sendInboxChat(id,'apply','http://localhost:3000',true);
 expect(m.classify).not.toHaveBeenCalled();expect(m.revise).toHaveBeenCalledWith(id,'new-version','Tik Vilnius','http://localhost:3000');
});
it('history search never modifies orders or creates a plan',async()=>{
 m.classify.mockResolvedValue({intent:'history',client:'Testas'});m.history.mockResolvedValue({orders:[]});
 await sendInboxChat(id,'Ankstesni užsakymai?','http://localhost:3000');
 expect(m.history).toHaveBeenCalled();expect(m.prepare).not.toHaveBeenCalled();expect(m.revise).not.toHaveBeenCalled();
});

it('accepts explicit apply in the same composer',async()=>{
 m.job.result={record:{},pendingChange:{id:'v2',instruction:'Tik Vilnius'}};
 await sendInboxChat(id,'Gerai, pritaikyk','http://localhost:3000');
 expect(m.revise).toHaveBeenCalledWith(id,'v2','Tik Vilnius','http://localhost:3000');
});
it('rejects a different environment before sending anything to AI',async()=>{
 m.job.result={environment:'production',record:{}};
 await expect(sendInboxChat(id,'Kodėl?','http://localhost:3000')).rejects.toThrow('kitai aplinkai');
 expect(m.classify).not.toHaveBeenCalled();
});
