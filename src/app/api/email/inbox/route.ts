import { getPlayPublicCampaign } from '@/lib/play-public-campaigns-store';
import { sendInboxChat, planFromHistory } from '@/lib/inbox/chat';
import { getOrderServer } from '@/lib/pocketbase-server';
import { discussInboxPlan } from '@/lib/inbox/discussion';
import { prepareManualInquiry, reviseManualInquiry } from '@/lib/inbox/manual';
import { NextRequest, NextResponse } from 'next/server';
import { guardAdminFinanceApi } from '@/lib/supabase/middleware';
import { emailDb } from '@/lib/email/email-supabase';
import { inboxEnabled, inboxSetupIssues, runInboxWorker } from '@/lib/inbox/worker';
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths';
export const runtime = 'nodejs';
export const maxDuration = 300;
async function guard(request: NextRequest) {
  if (!isPlaySandboxHost(request.headers.get('host') || '')) return NextResponse.json({ error: 'Tik Play aplinkai.' }, { status: 404 });
  return guardAdminFinanceApi(request);
}
export async function GET(request: NextRequest) {
  const blocked = await guard(request); if (blocked) return blocked;
  try {
    const orderId=request.nextUrl.searchParams.get('order');
    if(orderId) {
      if(!/^[a-zA-Z0-9]{10,30}$/.test(orderId)) return NextResponse.json({error:'Netinkamas užsakymas.'},{status:400});
      const order=await getOrderServer(orderId);
      if(!order || order.details?.isTest) return NextResponse.json({error:'Užsakymas nerastas.'},{status:404});
      return NextResponse.json({order:{id:order.id,client:order.client,agency:order.agency,from:order.from,to:order.to,price:order.final_price,approved:order.approved,screens:order.details?.plan?.screenNames || order.screens || []}},{headers:{'Cache-Control':'no-store'}});
    }
    const { data, error } = await emailDb.from('play_inbox_jobs').select('*,source:processed_emails(body_text,from_address,folder)').or(`result->>environment.is.null,result->>environment.eq.${process.env.NODE_ENV === 'production' && process.env.PLAY_CAMPAIGNS_LOCAL !== '1' ? 'production' : 'local'}`).order('created_at', { ascending: false }).limit(100);
    if (error) throw new Error(error.message);
    const selected=request.nextUrl.searchParams.get('current');
    const active=data?.find(j=>j.id===selected);
    if(active?.result?.record) {
      const current=await getPlayPublicCampaign(active.token);
      if(current) {
        active.result={...active.result,record:current};
        const campaign=current.campaign;
        const names=current.screens.map(s=>String((s.calculation_snapshot as {name?:string}|undefined)?.name || s.screen_id)).join(', ');
        active.reply=`Sveiki,\n\nParuoštas planas klientui ${campaign.client_name || campaign.name || ''}: ${names}.\nLaikotarpis: ${campaign.date_from}–${campaign.date_to}.\nKlipo trukmė: ${campaign.clip_duration_seconds} sek.\nKaina: ${Number(campaign.final_price).toLocaleString('lt-LT',{minimumFractionDigits:2,maximumFractionDigits:2})} € + PVM.\n\nPlanas: ${request.nextUrl.origin}/${active.token}\n\nEkranų užimtumą ir rezervaciją reikia suderinti.\n\nRenatas`;
        if(active.result.brief) active.result.brief={...active.result.brief,from:String(campaign.date_from || ''),to:String(campaign.date_to || ''),duration:Number(campaign.clip_duration_seconds || 10)};
      }
    }
    return NextResponse.json({ jobs: data, enabled: inboxEnabled(), setupIssues: inboxSetupIssues() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return NextResponse.json({ error: e instanceof Error && /invalid api key/i.test(e.message) ? 'Nepavyko prisijungti prie duomenų bazės: serverio API raktas negalioja. Reikia atnaujinti Play serverio nustatymus.' : e instanceof Error ? e.message : 'Inbox klaida.', enabled: inboxEnabled(), setupIssues: inboxSetupIssues() }, { status: 503 }); }
}
export async function POST(request: NextRequest) {
  const blocked = await guard(request); if (blocked) return blocked;
  if (request.headers.get('origin') !== request.nextUrl.origin) return NextResponse.json({ error: 'Netinkama užklausos kilmė.' }, { status: 403 });
  try {
    const body = await request.json();
    if(body.action==='fromHistory' && typeof body.id==='string' && typeof body.parentId==='string' && typeof body.orderId==='string') return NextResponse.json(await planFromHistory(body.parentId,body.id,body.orderId,request.nextUrl.origin));
    if ((body.action==='chat' || body.action==='applyChange') && typeof body.id==='string' && typeof body.text==='string') return NextResponse.json(await sendInboxChat(body.id,body.text,request.nextUrl.origin,body.action==='applyChange'));
    if ((body.action === 'manual' || body.action === 'answer') && typeof body.id === 'string' && typeof body.text === 'string') return NextResponse.json(await prepareManualInquiry(body.id, body.text, request.nextUrl.origin, body.action === 'answer'));
    if (body.action === 'revise' && typeof body.parentId === 'string' && typeof body.id === 'string' && typeof body.text === 'string') return NextResponse.json(await reviseManualInquiry(body.parentId, body.id, body.text, request.nextUrl.origin));
    if (body.action === 'discuss' && typeof body.id === 'string' && typeof body.text === 'string') return NextResponse.json(await discussInboxPlan(body.id,body.text));
    if (body.action === 'process') return NextResponse.json(await runInboxWorker());
    if (body.action === 'reviewed' && typeof body.id === 'string') {
      const { error } = await emailDb.from('play_inbox_jobs').update({ reviewed_at: new Date().toISOString() }).eq('id', body.id).eq('status', 'ready');
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Nežinomas veiksmas.' }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Apdorojimo klaida.' }, { status: 500 }); }
}
