import { emailDb } from '@/lib/email/email-supabase';
import { getPlayPublicCampaign } from '@/lib/play-public-campaigns-store';
import { answerPlanQuestion } from './ai';
export type DiscussionMessage = { role: 'user' | 'assistant'; text: string };

export async function discussInboxPlan(id: string, question: string) {
  if(!/^[a-f0-9-]{36}$/i.test(id) || !question.trim() || question.length>2000) throw new Error('Įrašykite klausimą iki 2 000 simbolių.');
  const {data:job,error} = await emailDb.from('play_inbox_jobs').select('token,status,result,updated_at').eq('id',id).single();
  if(error || !job?.result?.record) throw new Error('Pirmiausia reikia paruošto plano.');
  if(job.status==='processing') throw new Error('Palaukite, kol baigsis plano ruošimas.');
  const environment=process.env.NODE_ENV==='production' && process.env.PLAY_CAMPAIGNS_LOCAL!=='1'?'production':'local';
  if(job.result.environment && job.result.environment!==environment) throw new Error('Planas priklauso kitai aplinkai.');
  const record=await getPlayPublicCampaign(job.token);
  if(!record) throw new Error('Nepavyko perskaityti dabartinio plano.');
  const history: DiscussionMessage[]=Array.isArray(job.result.discussion)?job.result.discussion:[];
  const answer=await answerPlanQuestion(question.trim(),record,job.result.brief,job.result.rationale || [],history.slice(-20),job.result.historySources);
  const discussion=[...history,{role:'user' as const,text:question.trim()},{role:'assistant' as const,text:answer}].slice(-80);
  // Optimistic concurrency: discussion must never overwrite a newer plan or another reply.
  const updated=await emailDb.from('play_inbox_jobs').update({result:{...job.result,discussion},updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',job.updated_at).select('id');
  if(updated.error || !updated.data?.length) throw new Error(updated.error?.message || 'Pokalbis tuo metu pasikeitė. Atnaujinkite ir pakartokite klausimą.');
  return {id,answer};
}
