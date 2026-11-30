import { type ConversationState, emptyBrief, advanceConversation } from './conversation';
import { randomUUID, randomInt } from 'crypto';
import { emailDb } from '@/lib/email/email-supabase';
import { analyzeTurn, chooseScreens } from './ai';
import { type Brief, buildInboxPlan, NeedsReview } from './planner';
import { getPlayPublicCampaign, savePlayPublicCampaign } from '@/lib/play-public-campaigns-store';

export async function prepareManualInquiry(id: string, text: string, origin: string, followup: boolean, seed?: ConversationState, lineage?: {parentId:string;discussion:unknown[]}) {
  if (!/^[a-f0-9-]{36}$/i.test(id) || !text.trim() || text.length > 18000) throw new Error('Įrašykite užklausą iki 18 000 simbolių.');
  if (!process.env.OPENAI_API_KEY?.trim()) throw new Error('Trūksta OpenAI serverio rakto.');
  const environment = process.env.NODE_ENV === 'production' && process.env.PLAY_CAMPAIGNS_LOCAL !== '1' ? 'production' : 'local';
  const now = new Date().toISOString();
  if (!followup) {
    const { error: emailError } = await emailDb.from('processed_emails').upsert({ id, imap_uid: -randomInt(1, 281474976710655), folder: 'MANUAL', subject: text.trim().slice(0,100), body_text: text.trim(), received_at: now, category: 'needs_reply', draft_status: 'none' }, { onConflict: 'id', ignoreDuplicates: true });
    if (emailError) throw new Error(emailError.message);
    const { error } = await emailDb.from('play_inbox_jobs').upsert({ id, email_id: id, subject: text.trim().slice(0,100), status: 'needs_review', result: {environment,...(lineage || {}), ...(seed ? {conversation:seed,brief:seed.brief} : {})} }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  const { error: staleError } = await emailDb.from('play_inbox_jobs').update({status:'failed',error:'Ankstesnis bandymas nutrūko.'}).eq('id',id).eq('status','processing').lt('lease_until',now);
  if(staleError) throw new Error(staleError.message);
  const { data: current, error: currentError } = await emailDb.from('play_inbox_jobs').select('*,source:processed_emails(body_text,folder)').eq('id',id).single();
  if (currentError) throw new Error(currentError.message);
  if(current.result?.environment && current.result.environment!==environment) throw new Error('Užklausa priklauso kitai aplinkai.');
  if (current.source?.folder !== 'MANUAL') throw new Error('Ši užklausa nėra rankinė.');
  if (current.status === 'ready') return { id, status: 'ready' };
  const lease = randomUUID();
  const { data: acquired, error: lockError } = await emailDb.from('play_inbox_jobs').update({ status: 'processing', lease_id: lease, lease_until: new Date(Date.now()+300000).toISOString(), updated_at: now }).eq('id',id).in('status',['needs_review','failed']).select('id');
  if (lockError) throw new Error(lockError.message);
  if (!acquired?.length) return { id, status: 'processing' };
  const finish = async (values: Record<string,unknown>) => {
    if (values.result && typeof values.result === 'object') values.result = {...values.result, environment};
    const {data,error} = await emailDb.from('play_inbox_jobs').update({...values,lease_until:null,updated_at:new Date().toISOString()}).eq('id',id).eq('lease_id',lease).select('id');
    if(error || !data?.length) throw new Error(error?.message || 'Užklausa jau apdorojama kitur.');
  };
  const discussion=[...(current.result?.discussion || []),{role:'user',text}];
  const metadata={...(current.result?.parentId?{parentId:current.result.parentId}:{}),discussion};
  let savedState = current.result?.conversation as ConversationState | undefined;
  try {
    const conversation = followup ? `${current.source.body_text}\n\nSistemos klausimai: ${(current.result?.questions || []).join(' ')}\nPatikslinimas:\n${text.trim()}` : current.source.body_text;
    if (conversation.length > 30000 && !savedState) throw new NeedsReview('Senas pokalbis per ilgas. Sukurkite naują trumpesnę užklausą.');
    const {error} = await emailDb.from('processed_emails').update({body_text:conversation}).eq('id',current.email_id);
    if(error) throw new Error(error.message);
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Vilnius',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    // Existing v1 jobs migrate once. New turns use only structured state and the latest message.
    let previous = savedState || (current.result?.brief ? {version:2 as const,brief:{...emptyBrief(),...current.result.brief},budgetMode:current.result.brief.budget?'specified' as const:'missing' as const,questions:current.result.questions || []} : undefined);
    if(previous && !savedState && followup) previous=advanceConversation(previous,{},current.source.body_text,today);
    const analysis = await analyzeTurn(followup && previous ? text : conversation,today,previous);
    savedState=analysis;
    const checkpoint=await emailDb.from('play_inbox_jobs').update({result:{environment,...metadata,conversation:analysis,brief:analysis.brief,questions:analysis.questions}}).eq('id',id).eq('lease_id',lease).select('id');
    if(checkpoint.error || !checkpoint.data?.length) throw new Error(checkpoint.error?.message || 'Užklausa jau apdorojama kitur.');
    if (analysis.questions.length) { await finish({status:'needs_review',result:{...metadata,...analysis,conversation:analysis,discussion:[...discussion,{role:'assistant',text:analysis.questions.join('\n')}]},error:null}); return {id,status:'needs_review'}; }
    // A stable token protects edits made through a previously generated link.
    const existing = await getPlayPublicCampaign(current.token);
    if(existing) { await finish({status:'needs_review',error:'Planas jau išsaugotas. Atidarykite esamą nuorodą.',result:{...current.result,record:existing}}); return {id,status:'needs_review'}; }
    const brief=analysis.brief;
    const plan=buildInboxPlan(brief,await chooseScreens(brief,analysis.preferredScreenIds),current.token,`test-inbox-${id}`);
    await savePlayPublicCampaign(plan.record);
    const saved=await getPlayPublicCampaign(current.token);
    if(!saved || JSON.stringify(saved.campaign.grid)!==JSON.stringify(plan.record.campaign.grid) || saved.campaign.final_price!==plan.record.campaign.final_price || JSON.stringify(saved.screens)!==JSON.stringify(plan.record.screens)) throw new Error('Plano išsaugojimo patikra nepraėjo.');
    const price=new Intl.NumberFormat('lt-LT',{style:'currency',currency:'EUR'}).format(Number(saved.campaign.final_price));
    const reply=`Sveiki,\n\nParuošėme preliminarų reklamos pasiūlymą klientui ${brief.client}: ${plan.rationale.map(s=>s.name).join(', ')}.\n\nLaikotarpis: ${brief.from}–${brief.to}.\nKlipo trukmė: ${brief.duration} sek.\nKaina: ${price} + PVM.\n\nPlanas: ${origin}/${current.token}\n\nJei pasiūlymas tinka, patikrinsime ekranų užimtumą ir suderinsime rezervaciją.\n\nRenatas`;
    await finish({status:'ready',result:{...metadata,...plan,brief,conversation:analysis,discussion:[...discussion,{role:'assistant',text:`Planas paruoštas. ${price} be PVM, ${brief.from}–${brief.to}. Gali klausti apie pasirinkimą arba paprašyti pataisyti.`}]},reply,error:null});
    return {id,status:'ready'};
  } catch(e) {
    await finish({status:e instanceof NeedsReview?'needs_review':'failed',result:{...metadata,conversation:savedState,brief:savedState?.brief,questions:savedState?.questions || []},error:e instanceof Error?e.message:'Nepavyko paruošti plano.'});
    return {id,status:e instanceof NeedsReview?'needs_review':'failed'};
  }
}

// Revisions use a new draft/token, preserving any edits or approvals of the shared plan.
export async function reviseManualInquiry(parentId: string, id: string, text: string, origin: string) {
  if (!text.trim() || text.length > 18000 || parentId === id) throw new Error('Aprašykite pageidaujamus pakeitimus.');
  const {data:parent,error} = await emailDb.from('play_inbox_jobs').select('token,result,source:processed_emails(body_text)').eq('id',parentId).single();
  const environment = process.env.NODE_ENV === 'production' && process.env.PLAY_CAMPAIGNS_LOCAL !== '1' ? 'production' : 'local';
  if(parent?.result?.environment && parent.result.environment!==environment) throw new Error('Planas priklauso kitai aplinkai.');
  if(error || !parent?.result?.record) throw new Error('Nerastas paruoštas planas.');
  const record = await getPlayPublicCampaign(parent.token);
  if(!record) throw new Error('Nepavyko perskaityti dabartinio plano.');
  const previous = parent.result.conversation as ConversationState | undefined;
  const brief: Brief = {...emptyBrief(),...parent.result.brief,
    client:String(record.campaign.client_name || parent.result.brief?.client || ''),
    from:String(record.campaign.date_from || ''),to:String(record.campaign.date_to || ''),
    duration:Number(record.campaign.clip_duration_seconds || 10)};
  const seed: ConversationState={version:2,brief,budgetMode:previous?.budgetMode || 'specified',questions:[],preferredScreenIds:record.screens.map(s=>String(s.screen_id))};
  return prepareManualInquiry(id,text,origin,false,seed,{parentId,discussion:parent.result.discussion || []});
}
