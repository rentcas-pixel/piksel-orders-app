import { NextResponse } from 'next/server';
import { PocketBaseService } from '@/lib/pocketbase';
import { buildReklamosPlanasXlsxBuffer } from '@/lib/export-reklamos-planas';
import {
  toCampaignOrderInput,
  toCampaignScreen,
} from '@/lib/reklamos-planas-data';
import {
  resolvePartnerPlanEmails,
  shouldSkipPartnerPlanSend,
} from '@/lib/partner-contacts';
import {
  sendPartnerPackageEmail,
  formatPartnerPlanPeriod,
  sanitizePartnerEmailNote,
} from '@/lib/partner-plan-email';
import {
  createPartnerDeliveryToken,
  savePartnerDelivery,
} from '@/lib/partner-deliveries';
import { isResendConfigured } from '@/lib/resend-client';
import { buildPartnerConfirmUrl } from '@/lib/partner-confirm-url';
import { savePartnerPackage } from '@/lib/play-cloud-store';
import { loadPlayOrPocketOrder } from '@/lib/load-play-or-pocket-order';
import { campaignWavesFromOrder } from '@/lib/order-billing-periods';
import { getPlayCatalog } from '@/lib/play-catalog-store';
import { playCatalogRowToScreen } from '@/lib/play-screen-catalog';
import {
  playCloudOrderForExport,
  playExportPartnersFromPlan,
} from '@/lib/play-cloud-export';

export const runtime = 'nodejs';
export const maxDuration = 120;

type SendBody = {
  orderId?: string;
  clipUrl?: string;
  note?: string;
  /** Jei nurodyta — tik šiam partneriui; kitaip visiems (be Piksel) */
  partnerId?: string;
};

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    if (!isResendConfigured()) {
      return NextResponse.json(
        {
          error:
            'RESEND_API_KEY nerastas .env.local — pridėk raktą ir perkrauk serverį.',
        },
        { status: 503 }
      );
    }

    const body = (await request.json()) as SendBody;
    const orderId = String(body.orderId || '').trim();
    const clipUrl = String(body.clipUrl || '').trim();
    const note = sanitizePartnerEmailNote(body.note);
    if (!orderId) {
      return NextResponse.json({ error: 'Trūksta orderId' }, { status: 400 });
    }
    if (!clipUrl || !isHttpUrl(clipUrl)) {
      return NextResponse.json(
        { error: 'Įklijuokite galiojančią video nuorodą (http/https).' },
        { status: 400 }
      );
    }

    const fullOrder = await loadPlayOrPocketOrder(orderId);
    const isPlayOrder = String(fullOrder.id || orderId).startsWith('test-');
    let campaignOrder;
    let screens;
    let bundles: Awaited<ReturnType<typeof PocketBaseService.getBundles>> = [];
    let targets: Array<{
      id: string;
      name: string;
      slug: string;
      screenCount: number;
    }>;

    if (isPlayOrder) {
      const exported = playCloudOrderForExport(
        fullOrder as unknown as Record<string, unknown>
      );
      const { catalog } = await getPlayCatalog();
      screens = catalog.screens.map((screen, index) =>
        playCatalogRowToScreen(
          screen as unknown as Record<string, unknown>,
          index,
          catalog.screens.length
        )
      );
      campaignOrder = toCampaignOrderInput(exported);
      const planRows =
        (
          fullOrder.details as
            | { plan?: { screenRows?: Array<{ catalogId?: string; owner?: string }> } }
            | undefined
        )?.plan?.screenRows || [];
      targets = playExportPartnersFromPlan(
        fullOrder.screens || [],
        planRows,
        catalog.screens
      );
    } else {
      const [screenRecords, bundleRecords, partners] = await Promise.all([
        PocketBaseService.getCampaignScreens(!!fullOrder.viaduct),
        PocketBaseService.getBundles(),
        PocketBaseService.getPartners(),
      ]);
      bundles = bundleRecords;
      campaignOrder = toCampaignOrderInput(
        fullOrder as unknown as Record<string, unknown>
      );
      screens = screenRecords.map((r) =>
        toCampaignScreen(r as Record<string, unknown>)
      );
      const screenIds = [...new Set(fullOrder.screens?.filter(Boolean) || [])];
      const screensMap = await PocketBaseService.getScreensWithPartner(screenIds);
      const partnerById = new Map(partners.map((p) => [p.id, p]));
      const screenCountByPartner = new Map<string, number>();
      for (const screenId of screenIds) {
        const partnerId = screensMap[screenId]?.partner;
        if (!partnerId) continue;
        screenCountByPartner.set(
          partnerId,
          (screenCountByPartner.get(partnerId) || 0) + 1
        );
      }
      targets = [...screenCountByPartner.entries()]
        .map(([id, screenCount]) => {
          const partner = partnerById.get(id);
          if (!partner) return null;
          return {
            id: partner.id,
            name: partner.name,
            slug: partner.slug || partner.name,
            screenCount,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
    }

    if (body.partnerId) {
      targets = targets.filter((item) => item.id === body.partnerId);
    }

    const campaignLabel =
      String(fullOrder.client || campaignOrder.client || 'Kampanija').trim() ||
      'Kampanija';
    const planNumber = String(
      fullOrder.invoice_id || campaignOrder.invoice_id || ''
    ).trim();
    const period = formatPartnerPlanPeriod(fullOrder.from, fullOrder.to);

    const waves = campaignWavesFromOrder(fullOrder);

    const results: Array<{
      partnerId: string;
      partnerName: string;
      status: 'sent' | 'skipped' | 'error';
      to?: string[];
      confirmUrl?: string;
      resendId?: string;
      error?: string;
    }> = [];

    for (const partner of targets) {
      if (shouldSkipPartnerPlanSend(partner.name) || shouldSkipPartnerPlanSend(partner.slug)) {
        results.push({
          partnerId: partner.id,
          partnerName: partner.name,
          status: 'skipped',
        });
        continue;
      }

      const resolved = resolvePartnerPlanEmails(partner.name, partner.slug);
      if (resolved.skipped || !resolved.emails.length) {
        results.push({
          partnerId: partner.id,
          partnerName: partner.name,
          status: 'skipped',
          error: resolved.reason || 'Nėra el. pašto',
        });
        continue;
      }

      try {
        const { buffer, filename } = await buildReklamosPlanasXlsxBuffer({
          order: campaignOrder,
          partnerId: partner.id,
          partnerName: partner.name,
          screens,
          bundles,
          waves,
        });

        const token = createPartnerDeliveryToken();
        const xlsxBase64 = Buffer.from(buffer).toString('base64');
        const send = await sendPartnerPackageEmail({
          to: resolved.emails,
          campaign: campaignLabel,
          planNumber,
          partner: partner.name,
          period,
          clipUrl,
          note,
          confirmToken: token,
          filename,
          xlsxBase64,
        });

        if (!send.ok) {
          results.push({
            partnerId: partner.id,
            partnerName: partner.name,
            status: 'error',
            to: resolved.emails,
            error: send.error,
          });
          continue;
        }

        await savePartnerDelivery({
          orderId,
          partnerId: partner.id,
          partnerName: partner.name,
          campaignLabel: planNumber
            ? `Užsakymas: ${campaignLabel} | ${planNumber}`
            : `Užsakymas: ${campaignLabel}`,
          stage: 'plan',
          toEmail: resolved.emails.join(', '),
          resendId: send.id,
          token,
        });
        await savePartnerDelivery({
          orderId,
          partnerId: partner.id,
          partnerName: partner.name,
          campaignLabel: planNumber
            ? `Užsakymas: ${campaignLabel} | ${planNumber}`
            : `Užsakymas: ${campaignLabel}`,
          stage: 'clips',
          toEmail: resolved.emails.join(', '),
          resendId: send.id,
          token: createPartnerDeliveryToken(),
        });

        results.push({
          partnerId: partner.id,
          partnerName: partner.name,
          status: 'sent',
          to: resolved.emails,
          confirmUrl: buildPartnerConfirmUrl(token),
          resendId: send.id,
        });
      } catch (err) {
        results.push({
          partnerId: partner.id,
          partnerName: partner.name,
          status: 'error',
          to: resolved.emails,
          error: err instanceof Error ? err.message : 'Siuntimo klaida',
        });
      }
    }

    const sent = results.filter((r) => r.status === 'sent').length;
    const errors = results.filter((r) => r.status === 'error').length;

    if (sent > 0) {
      await savePartnerPackage(orderId, { clipUrl, note }).catch(() => undefined);
    }

    return NextResponse.json({
      ok: errors === 0,
      sent,
      errors,
      clipUrl,
      results,
    });
  } catch (error) {
    console.error('partner-plans/send', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Nepavyko išsiųsti planų',
      },
      { status: 500 }
    );
  }
}
