import { ownerPolicyError, ownerPolicyNotes } from './owner-policy';
import { createCampaignCalculator, type CampaignScreen } from '@/lib/campaign-calculator';
import { flattenCampaignGrid } from '@/lib/reklamos-planas-grid';
import type { PlayPublicCampaignRecord } from '@/lib/play-public-campaigns';

export type Brief = { client: string; agency?: string; city: string; from: string; to: string; budget: number; duration: number; objective: string; assumptions: string[]; fullCityPackage: boolean; requestedScreens?: import('./screen-priority').RequestedScreen[]; requestedScreenNames?:string[] };
export type Candidate = CampaignScreen & { city:string; city_display?:string; owner: string; rationale: string; selectionNotes?:string[]; address?:string; proximity?:{name:string;km:number;sourceUrl:string;checkedAt:string} | null };
export class NeedsReview extends Error {}
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export function validateBrief(b: Brief, today: string) {
  if (!b.client?.trim() || !b.city?.trim()) throw new NeedsReview('Patikslinkite klientą ir miestą.');
  if (!validDate(b.from) || !validDate(b.to) || b.from > b.to || b.from < today) throw new NeedsReview('Reikia galiojančio būsimos kampanijos laikotarpio.');
  if ((Date.parse(b.to) - Date.parse(b.from)) / 86400000 < 6) throw new NeedsReview('Minimali užsakymo trukmė – 7 dienos. Patikslinkite laikotarpį.');
  if ((Date.parse(b.to) - Date.parse(b.from)) / 86400000 > 92) throw new NeedsReview('Ilgesnį nei 93 dienų planą reikia suderinti rankiniu būdu.');
  if (!Number.isFinite(b.budget) || (b.budget !== 0 && (b.budget < 100 || b.budget > 100000)) || ![5, 10, 15, 20, 30].includes(b.duration)) throw new NeedsReview('Patikslinkite biudžetą be PVM arba klipo trukmę.');
  if (b.budget===0 && !b.requestedScreens?.length) throw new NeedsReview('Be biudžeto pasirinkite konkrečius ekranus.');
  if (b.fullCityPackage) throw new NeedsReview('Viso miesto paketą parinkite skaičiuoklėje: jam Vilniaus 70 % taisyklė netaikoma.');
}

export type PlanPreset = 'Max' | 'Medi' | 'Min';
export const MAX_GRID_CHANGES = 6;
export const BUDGET_TOLERANCE = 1.03;
// Base phase of the existing calculator's applyPreset (06:00–23:00).
export function presetGrid(preset: PlanPreset): boolean[][] {
  return Array.from({length:7},(_,day)=>Array.from({length:17},(_,hour)=>
    preset==='Max' || (preset==='Medi' ? (day+hour)%2===0 : hour%3===(day%2===0?1:0))));
}
function calculator(b: Brief,screens: Candidate[],grid:boolean[][],id='test-preview') {
  return createCampaignCalculator({id,client:b.client,agency:b.agency || '',invoice_id:'',viaduct:false,from:b.from,to:b.to,screens:screens.map(s=>s.id),grid:flattenCampaignGrid(grid),clip_duration:b.duration,viaduct_frequency:1,discount:80},screens,[],null);
}
export function templateQuotes(b:Brief,screens:Candidate[]) {
  return (['Max','Medi','Min'] as PlanPreset[]).map(preset=>({preset,price:calculator(b,screens,presetGrid(preset)).totals().total}));
}

export function buildInboxPlan(b: Brief, screens: Candidate[], token: string, orderId: string) {
  validateBrief(b, b.from);
  if (!screens.length || new Set(screens.map(s=>s.id)).size!==screens.length) throw new NeedsReview('Reikia skirtingų katalogo ekranų.');
  const ownershipError=ownerPolicyError(b,screens);
  if(ownershipError && !b.requestedScreens?.length) throw new NeedsReview(ownershipError);
  if (screens.some(s => s.viaduct || !Object.keys(s.price).length || Object.values(s.price).some(p => !Number.isFinite(p) || p <= 0))) throw new NeedsReview('Ekrano kainynas netinkamas automatiniam planui.');
  const quotes=templateQuotes(b,screens);
  const base=b.budget===0 ? quotes.find(q=>q.preset==='Medi')! : [...quotes].sort((a,c)=>Math.abs(a.price-b.budget)-Math.abs(c.price-b.budget))[0];
  const grid=presetGrid(base.preset);
  const calculate=()=>calculator(b,screens,grid,orderId);
  const adjustments:{day:number;hour:number;enabled:boolean}[]=[];
  // At most six weekly hour cells, each changed once. Never add weekend hours.
  for(let step=0;step<(b.budget===0?0:MAX_GRID_CHANGES);step++) {
    const price=calculate().totals().total;
    let distance=Math.abs(price-b.budget);
    let best:{day:number;hour:number;enabled:boolean}|undefined;
    for(let day=0;day<7;day++) for(let hour=0;hour<17;hour++) {
      if(adjustments.some(a=>a.day===day && a.hour===hour) || (day>=5 && !grid[day][hour])) continue;
      grid[day][hour]=!grid[day][hour];
      const next=calculate().totals().total;
      grid[day][hour]=!grid[day][hour];
      if(next>0 && Math.abs(next-b.budget)<distance-0.005) {
        distance=Math.abs(next-b.budget);best={day,hour,enabled:!grid[day][hour]};
      }
    }
    if(!best) break;
    grid[best.day][best.hour]=best.enabled;adjustments.push(best);
  }
  const calc = calculate();
  const totals = calc.totals();
  const pikselNet = screens.filter(s => s.owner.toLowerCase() === 'piksel').reduce((sum, s) => sum + calc.discountPrice(s), 0);
  const share = pikselNet / totals.finalPrice;
  if (!Number.isFinite(totals.total) || totals.total <= 0 || (b.budget>0 && totals.total > b.budget * BUDGET_TOLERANCE + .005) || !Number.isFinite(share)) throw new NeedsReview('Nepavyko sudaryti galiojančios kainos plano pagal biudžetą.');
  const ownerNotes = b.requestedScreens?.length ? ['Naudojami tik kliento aiškiai pasirinkti ekranai; bendros proporcijos netaikomos.'] : ownerPolicyNotes(b,screens);
  const record: PlayPublicCampaignRecord = {
    token, orderId, kind: 'test', status: 'awaiting_approval', locked: false, updatedAt: new Date().toISOString(),
    campaign: { name: b.client, client_name: b.client, agency_name: b.agency || '', date_from: b.from, date_to: b.to, clip_duration_seconds: b.duration, intensity: adjustments.length ? 'Individualus' : base.preset, grid, volume_discount: totals.amountDiscount, period_discount: totals.periodDiscount, final_price: totals.total },
    screens: screens.map(s => ({ screen_id: s.id, owner: s.owner, impressions: calc.views(s), ots_total: calc.ots(s), clip_price: calc.clipPrice(s), cpt: calc.cpt(s), gross_price: calc.totalPrice(s), discount: calc.getScreenDiscount(s), net_price: calc.discountPrice(s), calculation_snapshot: { name: s.name, city: s.city_display || s.city, type: s.type, resolution: s.resolution } })),
  };
  const budgetDelta=b.budget===0?null:Math.round((totals.total-b.budget)*100)/100;
  const weekdays=['Pr','An','Tr','Kt','Pn','Št','Sk'];
  const templateNote=`Pagrindas: ${base.preset} (${base.price.toFixed(2)} €). ${adjustments.length ? 'Korekcijos: '+adjustments.map(a=>`${weekdays[a.day]} ${a.hour+6}–${a.hour+7} ${a.enabled?'pridėta':'nuimta'}`).join(', ') : 'Valandų korekcijų nėra'}. Nuo BU: ${(budgetDelta||0)>0?'+':''}${(budgetDelta||0).toFixed(2)} €.`;
  return { record, planning:{preset:base.preset,basePrice:base.price,templateQuotes:quotes,adjustments,budget:b.budget||null,budgetDelta}, pikselShare: share, rationale: screens.map(s => ({ name: s.name, owner: s.owner, reason: s.rationale })), assumptions: [...b.assumptions, ...(screens[0]?.selectionNotes || []), (b.budget===0?`Pagrindas: Medi (${base.price.toFixed(2)} €). Biudžetas nepateiktas; kaina apskaičiuota skaičiuokle, valandų korekcijų nėra.`:templateNote), ...(totals.total < b.budget*.9 ? ['Šis variantas daugiau nei 10% mažesnis už BU. Reikia peržiūrėti ekranų pasirinkimą; grafikas neplečiamas dirbtinai.'] : []), ...ownerNotes, 'Ekranų užimtumas nepatikrintas. Tai pasiūlymas peržiūrai.'] };
}
