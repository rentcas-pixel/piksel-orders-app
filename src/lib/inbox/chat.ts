import { randomUUID, randomInt } from 'crypto';
import { emailDb } from '@/lib/email/email-supabase';
import { classifyPlanMessage } from './ai';
import { discussInboxPlan } from './discussion';
import { prepareManualInquiry, reviseManualInquiry } from './manual';
import { findOrderHistory } from './order-history';

export async function sendInboxChat(id:string,text:string,origin:string,apply=false) {
  if(!/^[a-f0-9-]{36}$/i.test(id) || !text.trim() || text.length>18000) throw new Error('Įrašykite žinutę iki 18 000 simbolių.');
  const {data:found,error}=await emailDb.from('play_inbox_jobs').select('*,source:processed_emails(body_text)').eq('id',id).maybeSingle();
  if(error) throw new Error(error.message);
  let job=found;
  const environment=process.env.NODE_ENV==='production' && process.env.PLAY_CAMPAIGNS_LOCAL!=='1'?'production':'local';
  if(job?.result?.environment && job.result.environment!==environment) throw new Error('Užklausa priklauso kitai aplinkai.');
  if(job?.status==='processing') return {id,status:'processing'};
  const applyByMessage=/^(?:gerai[,! ]*)?pritaikyk[.! ]*$/i.test(text.trim());
  if(apply || applyByMessage) {
    if(!job?.result?.pendingChange) throw new Error('Nėra pasiūlyto pakeitimo.');
    return reviseManualInquiry(id,job.result.pendingChange.id,job.result.pendingChange.instruction,origin);
  }
  const intent=await classifyPlanMessage(text,job?.result?.brief,job?.result?.discussion || []);
  if(!job && intent.intent!=='history') return prepareManualInquiry(id,text,origin,false);
  if(!job) {
    const source=await emailDb.from('processed_emails').upsert({id,imap_uid:-randomInt(1,281474976710655),folder:'MANUAL',subject:text.slice(0,100),body_text:text,received_at:new Date().toISOString(),category:'needs_reply',draft_status:'none'},{onConflict:'id',ignoreDuplicates:true});
    if(source.error) throw new Error(source.error.message);
    const created=await emailDb.from('play_inbox_jobs').upsert({id,email_id:id,subject:text.slice(0,100),status:'needs_review',result:{environment}},{onConflict:'id',ignoreDuplicates:true}).select('*').single();
    if(created.error) throw new Error(created.error.message);job=created.data;
  }
  if(job.result?.environment && job.result.environment!==environment) throw new Error('Užklausa priklauso kitai aplinkai.');
  if(job.status==='processing') return {id,status:'processing'};
  if(!job.result?.record && intent.intent!=='history') return prepareManualInquiry(id,text,origin,true);
  const discussion=job.result.discussion || [];
  if(intent.intent==='discuss') return discussInboxPlan(id,text);
  let sources=job.result.historySources;
  let pendingChange=job.result.pendingChange;
  let answer:string;
  if(intent.intent==='history') {
    sources=await findOrderHistory({client:intent.client || job.result.brief?.client,agency:intent.agency,from:intent.from,to:intent.to});
    answer=sources.orders.length?`Radau ${sources.orders.length} tikrų užsakymų${sources.truncated?' (rodoma naujausia dalis)':''}. Šaltiniai pateikti po pokalbiu. Tai ankstesni užsakymai, ne kampanijų efektyvumo įrodymai. Naujam planui kainą perskaičiuosime.`:'Pagal šiuos kriterijus tikrų užsakymų nerasta.';
  } else {
    pendingChange={id:randomUUID(),instruction:intent.instruction};
    answer=`Siūlomas plano pakeitimas: ${intent.instruction}\nJei tinka, spausk „Pritaikyti pakeitimą“. Sukursiu naują versiją; dabartinė išliks.`;
  }
  const nextDiscussion=[...discussion,{role:'user',text},{role:'assistant',text:answer}].slice(-80);
  const update=await emailDb.from('play_inbox_jobs').update({result:{...job.result,discussion:nextDiscussion,pendingChange,historySources:sources},updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',job.updated_at).select('id');
  if(update.error || !update.data?.length) throw new Error(update.error?.message || 'Pokalbis tuo metu pasikeitė. Pakartokite žinutę.');
  return {id,answer};
}

export async function planFromHistory(parentId:string,newId:string,orderId:string,origin:string) {
  const {getOrderServer}=await import('@/lib/pocketbase-server');
  const {emptyBrief}=await import('./conversation');
  const {data:job,error}=await emailDb.from('play_inbox_jobs').select('result').eq('id',parentId).single();
  if(error || !job?.result?.historySources?.orders?.some((o:{id:string})=>o.id===orderId)) throw new Error('Pirmiausia raskite užsakymą šio pokalbio istorijos paieškoje.');
  const environment=process.env.NODE_ENV==='production' && process.env.PLAY_CAMPAIGNS_LOCAL!=='1'?'production':'local';
  if(job.result.environment && job.result.environment!==environment) throw new Error('Užklausa priklauso kitai aplinkai.');
  const order=await getOrderServer(orderId);
  if(!order || order.id.startsWith('test-') || order.details?.isTest) throw new Error('Tikras užsakymas nerastas.');
  const prior=job.result.brief;
  const cities=[...new Set((order.details?.plan?.screenRows || []).map(s=>s.city).filter(Boolean))].join(', ');
  const brief={...emptyBrief(),client:order.client,agency:order.agency,city:prior?.city || cities,from:prior?.from || '',to:prior?.to || '',budget:prior?.budget || order.final_price,duration:prior?.duration || order.details?.plan?.clip_duration || 10,assumptions:[`Pagrindas: ankstesnis užsakymas ${order.id}. Kainos perskaičiuojamos pagal dabartinį kainyną.`]};
  return prepareManualInquiry(newId,'Paruošk naują pasiūlymą pagal pasirinktą ankstesnį užsakymą. Jei trūksta naujo laikotarpio, paklausk jo.',origin,false,{version:2,brief,budgetMode:prior?.budget?'specified':'suggested',questions:[],preferredScreenIds:order.screens},{parentId,discussion:job.result.discussion || []});
}
