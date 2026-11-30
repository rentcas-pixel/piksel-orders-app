import { normalizeRequests } from './screen-priority';
import { validateBrief, type Brief } from './planner';

export type ConversationState = {
  version: 2;
  brief: Brief;
  budgetMode: 'missing' | 'specified' | 'suggested';
  budgetVat?: 'excluded' | 'included';
  questions: string[];
  preferredScreenIds?: string[];
};
export const emptyBrief = (): Brief => ({ client: '', city: '', from: '', to: '', budget: 0, duration: 10, objective: '', assumptions: ['Siūlomas 10 sekundžių klipas; trukmę galima pakeisti.'], fullCityPackage: false });

// ISO weeks are calculated in UTC, independent of server timezone or model arithmetic.
export function isoWeekRange(year: number, week: number, endWeek = week) {
  if (!Number.isInteger(year) || year < 2020 || year > 2100 || week < 1 || endWeek < week || endWeek > 53) throw new Error('Netinkamas savaitės numeris.');
  const monday = (w: number) => { const d = new Date(Date.UTC(year, 0, 4)); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() || 7) + 1 + (w - 1) * 7); return d; };
  const end = monday(endWeek);
  const thursday = new Date(end); thursday.setUTCDate(thursday.getUTCDate() + 3);
  if (thursday.getUTCFullYear() !== year) throw new Error(`${year} metais nėra ${endWeek} savaitės.`);
  end.setUTCDate(end.getUTCDate() + 6);
  return { from: monday(week).toISOString().slice(0,10), to: end.toISOString().slice(0,10) };
}
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function requestedCities(city: string) { return city.split(/[,;/]|\s+ir\s+/i).map(s=>s.trim()).filter(Boolean); }

/** Apply only the current turn's facts. Empty model fields never erase established facts. */
export function advanceConversation(previous: ConversationState | undefined, patch: Record<string, unknown>, text: string, today: string): ConversationState {
  const state: ConversationState = previous ? structuredClone(previous) : {version:2,brief:emptyBrief(),budgetMode:'missing',questions:[]};
  const b = state.brief;
  const oldCity=b.city;
  const oldObjective=b.objective;
  const t = plain(text);
  const priorQuestions = plain(state.questions.join(' '));
  state.questions = [];
  for (const key of ['client','agency','city','objective'] as const) if(typeof patch[key] === 'string' && patch[key].trim()) b[key] = patch[key].trim().slice(0,key==='objective'?1500:180);
  if (Array.isArray(patch.cities) && patch.cities.length && patch.cities.every(c=>typeof c==='string' && c.trim())) b.city = [...new Set(patch.cities as string[])].join(', ').slice(0,180);
  if(Array.isArray(patch.requestedScreens)) {b.requestedScreens=normalizeRequests(patch.requestedScreens);delete state.preferredScreenIds;}
  if(Array.isArray(patch.requestedScreenNames)) {b.requestedScreenNames=patch.requestedScreenNames.filter((n):n is string=>typeof n==='string' && ['Nordika','Kalvarijų','Outlet'].includes(n));delete state.preferredScreenIds;}
  if (typeof patch.fullCityPackage === 'boolean') b.fullCityPackage = patch.fullCityPackage;
  if(b.city!==oldCity || b.objective!==oldObjective) delete state.preferredScreenIds;
  const assumptions = new Set(b.assumptions);
  const bareWeek=t.match(/(?:datos|laikotarpis|savaite)\s*[-:]?\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*$/);
  const weekMatch = [...t.matchAll(/\b(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(?:sav(?:aite|aites|aitems|aitem)?\b|w\b)/g)].at(-1) || bareWeek;
  const week = weekMatch ? Number(weekMatch[1]) : null;
  if (week !== null) {
    const explicitYear = t.match(/\b(20[2-9]\d)\s*(?:m(?:etais|etu|\.)?\b|(?:\d{1,2}\s*(?:sav|w)))/);
    const year = Number(explicitYear?.[1] || b.from.slice(0,4) || today.slice(0,4));
    try {
      Object.assign(b,isoWeekRange(year,week,Number(weekMatch?.[2] || week)));
      if (!explicitYear) assumptions.add(`Savaitės numeris skaičiuojamas pagal ${year} metų ISO kalendorių.`);
    } catch(e) { state.questions.push(e instanceof Error ? e.message : 'Patikslinkite savaitę.'); }
  } else {
    for (const key of ['from','to'] as const) if(typeof patch[key]==='string' && patch[key]) b[key]=patch[key] as string;
  }
  const amount = t.match(/(?:biudzet[a-z]*|kaina|suma)\s*(?:iki\s*)?(\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?)\s*(k\b|tukst)?/) || t.match(/(\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?)\s*(k\b|tukst)?\s*(?:eur|€)/) || (/biudzet/.test(priorQuestions) ? t.match(/^\s*(\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?)\s*(k\b|tukst)?(?:\s|$)/) : null);
  if(amount) patch={...patch,budget:Number(amount[1].replace(/[ \u00a0]/g,'').replace(',','.'))*(amount[2]?1000:1)};
  const duration = t.match(/\b(\d+)\s*(?:s\b|sek)/);
  if(duration) patch={...patch,duration:Number(duration[1])};
  const budgetContext = /biudzet|\bbu\b/.test(t) || (/biudzet/.test(priorQuestions) && text.length < 100);
  const unknownBudget = /savo nuoziura/.test(t) || budgetContext && /nzn|nezin|neturiu|neturim|nera|nenustat|nenurod|pasiulyk|parink|savo nuoziura/.test(t);
  if (unknownBudget) {
    b.budget=2000; state.budgetMode='suggested'; state.budgetVat='excluded';
    assumptions.add('Biudžetas nenurodytas: siūlomas pradinis iki 2 000 € be PVM variantas; tai nėra kliento patvirtintas biudžetas.');
  } else if (typeof patch.budget === 'number' && Number.isFinite(patch.budget) && patch.budget > 0) {
    b.budget=patch.budget; state.budgetMode='specified';
    for (const a of assumptions) if (/biudžet/i.test(a)) assumptions.delete(a);
  }
  if(!unknownBudget && (patch.budgetVat==='included' || patch.budgetVat==='excluded')) state.budgetVat=patch.budgetVat;
  if(/(?:be|\+)\s*pvm/.test(t) || (amount && /koki[aą] suma be pvm/.test(priorQuestions) && !/su\s*pvm/.test(t))) state.budgetVat='excluded';
  if (state.budgetVat === 'included') state.questions.push('Nurodyta suma su PVM. Kokią sumą be PVM skirti planui?');
  if (typeof patch.duration === 'number' && patch.duration > 0) {
    b.duration=patch.duration;
    for(const a of assumptions) if(/10 sekundžių/.test(a)) assumptions.delete(a);
  }
  b.assumptions=[...assumptions];
  if(!b.client) state.questions.push('Kuriam klientui ruošiamas planas?');
  if(!b.city) state.questions.push('Kuriame mieste ar miestuose planuojama reklama?');
  if(!b.from || !b.to) state.questions.push('Kurią savaitę arba kuriomis datomis planuojama kampanija?');
  if(!b.budget) state.questions.push('Koks biudžetas be PVM? Jei nežinai, pasiūlysime pradinį variantą.');
  if(!state.questions.length) try { validateBrief(b,today); } catch(e) { state.questions.push(e instanceof Error ? e.message : 'Patikslinkite užklausą.'); }
  state.questions=[...new Set(state.questions)];
  return state;
}
