import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({from:vi.fn(),analyze:vi.fn(),choose:vi.fn(),build:vi.fn(),get:vi.fn(),save:vi.fn(),updates:[] as Record<string,unknown>[],current:{} as Record<string,unknown>}));
vi.mock('@/lib/email/email-supabase',()=>({emailDb:{from:m.from}}));
vi.mock('./ai',()=>({analyzeTurn:m.analyze,chooseScreens:m.choose}));
vi.mock('./planner',async original=>({...await original<typeof import('./planner')>(),buildInboxPlan:m.build}));
vi.mock('@/lib/play-public-campaigns-store',()=>({getPlayPublicCampaign:m.get,savePlayPublicCampaign:m.save}));
import {prepareManualInquiry} from './manual';
import {advanceConversation} from './conversation';
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const state=advanceConversation(undefined,{client:'Testas',city:'Vilnius',budget:2000},'49 savaitė, biudžetas 2000','2026-09-21');
const record={campaign:{grid:[[true]],final_price:1200},screens:[{screen_id:'a'}]};
beforeEach(()=>{
 vi.resetAllMocks();m.updates.length=0;vi.stubEnv('OPENAI_API_KEY','test');
 m.current={id,status:'needs_review',email_id:id,token:'token',result:{conversation:state},source:{folder:'MANUAL',body_text:'Senas pokalbis'}};
 m.from.mockImplementation(()=>{
  const q:Record<string,unknown>={};for(const method of ['eq','lt','in','select','upsert']) q[method]=()=>q;
  q.update=(v:Record<string,unknown>)=>{m.updates.push(v);return q;};
  q.single=async()=>({data:m.current,error:null});
  q.then=(resolve:(x:unknown)=>void)=>resolve({data:[{id}],error:null});return q;
 });
 m.analyze.mockResolvedValue(state);m.choose.mockResolvedValue([]);m.build.mockReturnValue({record,rationale:[{name:'Ekranas'}]});
 m.get.mockResolvedValueOnce(null).mockResolvedValue(record);
});
it('sends only the new reply and structured state, then verifies the saved plan',async()=>{
 await prepareManualInquiry(id,'49 savaitė','http://localhost:3000',true);
 expect(m.analyze.mock.calls[0][0]).toBe('49 savaitė');
 expect(m.analyze.mock.calls[0][2]).toEqual(state);
 expect(m.updates.at(-1)).toMatchObject({status:'ready',result:{conversation:state}});
});
it('retains agreed data when screen selection fails',async()=>{
 m.choose.mockRejectedValue(new Error('Katalogas nepasiekiamas'));
 await prepareManualInquiry(id,'Tęsti','http://localhost:3000',true);
 expect(m.updates.at(-1)).toMatchObject({status:'failed',result:{conversation:state,brief:state.brief}});
 expect(m.save).not.toHaveBeenCalled();
});
it('does not mark ready after failed read-back',async()=>{
 m.get.mockReset().mockResolvedValue(null);
 await prepareManualInquiry(id,'Tęsti','http://localhost:3000',true);
 expect(m.updates.at(-1)).toMatchObject({status:'failed',result:{conversation:state}});
});
it('never overwrites an existing shared plan on retry',async()=>{
 m.get.mockReset().mockResolvedValue(record);
 await prepareManualInquiry(id,'Tęsti','http://localhost:3000',true);
 expect(m.save).not.toHaveBeenCalled();expect(m.updates.at(-1)?.status).toBe('needs_review');
});
