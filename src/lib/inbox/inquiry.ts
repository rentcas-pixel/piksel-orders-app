import { normalizeRequests } from './screen-priority';
import { validateBrief, type Brief } from './planner';
export type InquiryAnalysis = { brief: Brief; questions: string[] };
export function normalizeInquiry(r: Record<string, unknown>, today: string, source?: string): InquiryAnalysis {
  if (source !== undefined) {
    r = { ...r };
    // System questions provide context, but are never user permission to suggest values.
    const userText = source.replace(/Sistemos klausimai:[\s\S]*?\nPatikslinimas:\n/g, '\n');
    const lastTurn = source.split('\nPatikslinimas:\n').at(-1) || '';
    const lastQuestion = source.match(/Sistemos klausimai:([^\n]*)/g)?.at(-1) || '';
    const unknown = /(?:nzn|ne[zž]inau|ne[zž]inom|neai[sš]ku|nenustatyt|nenurodyt)/i;
    const unknownBudget = /(?:nzn|ne[zž]inau|ne[zž]inom).{0,25}biud[zž]et|biud[zž]et.{0,25}(?:nzn|ne[zž]inau|ne[zž]inom|neai[sš]ku|nenustatyt|nenurodyt)/i.test(lastTurn)
      || (unknown.test(lastTurn.trim()) && lastTurn.trim().length < 35 && /biud[zž]et/i.test(lastQuestion) && !/trukm/i.test(lastQuestion));
    const generalDelegation = /ne[zž]inau[, .]*(?:pasi[uū]lyk|parink)|savo nuo[zž]i[uū]ra/i.test(userText);
    const budgetDelegation = unknownBudget || (/pasi[uū]lyk|parink/i.test(lastTurn) && /biud[zž]et/i.test(lastQuestion) && !/trukm/i.test(lastQuestion)) || generalDelegation || /biud[zž]et.{0,35}(?:pasi[uū]lyk|parink)|(?:pasi[uū]lyk|parink).{0,35}biud[zž]et/i.test(userText);
    const durationDelegation = generalDelegation || /trukm.{0,35}(?:pasi[uū]lyk|parink)|(?:pasi[uū]lyk|parink).{0,35}trukm/i.test(userText);
    r.suggestBudget = budgetDelegation;
    if (unknownBudget) r.budget = 0;
    if (!durationDelegation) r.suggestDuration = false;
    const numbers = (userText.match(/\d[\d \u00a0]*(?:[.,]\d{1,2})?/g) || []).map(n => Number(n.replace(/[ \u00a0]/g,'').replace(',','.')));
    for (const match of userText.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:k\b|t[uū]kst)/gi)) numbers.push(Number(match[1].replace(',','.')) * 1000);
    if (!/(?:biud[zž]et|eur|€|kaina|sum[aą])/i.test(userText) || !numbers.includes(Number(r.budget))) r.budget = 0;
    if (!/(?:sekund|sek\b|\d+\s*s\b|trukm)/i.test(userText)) r.duration = 0;
  }
  const brief: Brief = { client: String(r.client || '').slice(0,180), city: String(r.city || '').slice(0,80), from: String(r.from || ''), to: String(r.to || ''), budget: Number(r.budget) || 0, duration: Number(r.duration) || 0, objective: String(r.objective || '').slice(0,1500), assumptions: [], fullCityPackage: r.fullCityPackage === true, requestedScreens:normalizeRequests(r.requestedScreens), requestedScreenNames:Array.isArray(r.requestedScreenNames)?r.requestedScreenNames.filter((n):n is string=>typeof n==='string' && ['Nordika','Kalvarijų','Outlet'].includes(n)):[] };
  if (r.suggestBudget === true && !brief.budget) { brief.budget=2000; brief.assumptions.push('Pagal prašymą siūlomas 2 000 € biudžetas be PVM.'); }
  if (r.suggestDuration === true && !brief.duration) { brief.duration=10; brief.assumptions.push('Pagal prašymą siūlomas 10 sekundžių klipas.'); }
  const questions = Array.isArray(r.uncertainties) ? r.uncertainties.filter((q): q is string => typeof q === 'string' && q.length > 0).slice(0,5).map(q=>q.slice(0,300)) : [];
  if (!brief.client.trim()) questions.push('Kuriam klientui ruošiamas planas?');
  if (!brief.city.trim()) questions.push('Kuriame mieste planuojama reklama?');
  if (!brief.from || !brief.to) questions.push('Kokia kampanijos pradžios ir pabaigos data (su metais)?');
  if (!brief.budget) questions.push('Koks biudžetas be PVM? Jei nežinai, parašyk „nežinau“ – pasiūlysime pradinį biudžetą.');
  if (!brief.duration) questions.push('Kokia klipo trukmė sekundėmis? Jei nežinai, gali paprašyti pasiūlyti.');
  if (!questions.length) try { validateBrief(brief,today); } catch(e) { questions.push(e instanceof Error ? e.message : 'Patikslinkite užklausą.'); }
  return { brief, questions: [...new Set(questions)] };
}
