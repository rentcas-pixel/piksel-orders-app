import { emailDb } from '@/lib/email/email-supabase';
import { syncInboxInquiries } from './sync';
import { extractBrief, chooseScreens } from './ai';
import { buildInboxPlan, NeedsReview } from './planner';
import { getPlayPublicCampaign, savePlayPublicCampaign } from '@/lib/play-public-campaigns-store';

export function inboxEnabled() { return process.env.PLAY_INBOX_ENABLED === '1'; }
export function inboxSetupIssues(): string[] {
  return ['EMAIL_USERNAME', 'EMAIL_PASSWORD', 'SUPABASE_SERVICE_ROLE_KEY', 'OPENAI_API_KEY', 'PLAY_INBOX_SINCE', 'CRON_SECRET'].filter(key => !process.env[key]?.trim());
}
export async function runInboxWorker() {
  if (!inboxEnabled()) throw new Error('Automatinis Inbox dar neįjungtas.');
  const missing = inboxSetupIssues();
  if (missing.length) throw new Error(`Trūksta konfigūracijos: ${missing.join(', ')}`);
  const since = process.env.PLAY_INBOX_SINCE!;
  if (!Number.isFinite(Date.parse(since))) throw new Error('Netinkamas PLAY_INBOX_SINCE.');
  const sync = await syncInboxInquiries(since);
  const { error: enqueueError } = await emailDb.rpc('enqueue_play_inbox_jobs', { since_at: since });
  if (enqueueError) throw new Error(enqueueError.message);
  // Exhausted leases become visible failures rather than permanently "processing".
  const { error: staleError } = await emailDb.from('play_inbox_jobs').update({ status: 'failed', error: 'Apdorojimas nutrūko 3 kartus. Reikia peržiūros.' }).eq('status', 'processing').gte('attempts', 3).lt('lease_until', new Date().toISOString());
  if (staleError) throw new Error(staleError.message);
  const { data: claimed, error: claimError } = await emailDb.rpc('claim_play_inbox_job');
  if (claimError) throw new Error(claimError.message);
  const job = claimed?.[0];
  if (!job) return { processed: 0, sync };
  const finish = async (values: Record<string, unknown>) => {
    const { data, error: finishError } = await emailDb.from('play_inbox_jobs').update({ ...values, updated_at: new Date().toISOString(), lease_until: null }).eq('id', job.id).eq('lease_id', job.lease_id).select('id');
    if (finishError || !data?.length) throw new Error(finishError?.message || 'Darbo užraktas pasikeitė.');
  };
  try {
    const { data: email, error: readError } = await emailDb.from('processed_emails').select('subject,body_text,body_html,received_at').eq('id', job.email_id).single();
    if (readError) throw new Error(readError.message);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const brief = await extractBrief(email, today);
    const plan = await buildInboxPlan(brief, await chooseScreens(brief), job.token, `test-inbox-${job.id}`);
    // Stable job token makes retry publication idempotent; never overwrite recipient edits.
    const existing = await getPlayPublicCampaign(job.token);
    if (existing) {
      await finish({ status: 'needs_review', error: 'Planas jau išsaugotas ankstesnio bandymo metu. Peržiūrėkite nuorodą.', result: { ...plan, record: existing }, reply: null });
      return { processed: 1, sync };
    }
    await savePlayPublicCampaign(plan.record);
    const saved = await getPlayPublicCampaign(job.token);
    if (!saved || JSON.stringify(saved.campaign.grid) !== JSON.stringify(plan.record.campaign.grid) || saved.campaign.final_price !== plan.record.campaign.final_price || JSON.stringify(saved.screens) !== JSON.stringify(plan.record.screens)) throw new Error('Išsaugojimo patikra nepraėjo.');
    const price = new Intl.NumberFormat('lt-LT', { style: 'currency', currency: 'EUR' }).format(Number(plan.record.campaign.final_price));
    const reply = `Sveiki,\n\nAčiū už užklausą! Paruošėme preliminarų reklamos pasiūlymą: ${plan.rationale.map(s => s.name).join(', ')}.\n\nLaikotarpis: ${brief.from}–${brief.to}.\nReklamos trukmė: ${brief.duration} sek.\nKaina: ${price} + PVM.\n\nPlanas: https://play.piksel.lt/${job.token}\n\nJei pasiūlymas tinka, patikrinsime ekranų užimtumą ir suderinsime rezervaciją.\n\nRenatas`;
    await finish({ status: 'ready', error: null, result: { ...plan, brief }, reply });
    return { processed: 1, sync };
  } catch (e) {
    await finish({ status: e instanceof NeedsReview ? 'needs_review' : 'failed', error: e instanceof Error ? e.message : 'Apdorojimo klaida.' });
    return { processed: 0, failed: 1, sync };
  }
}
