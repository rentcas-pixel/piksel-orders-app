import { describe,it,expect } from 'vitest';
import { advanceConversation, isoWeekRange, type ConversationState } from './conversation';
const today='2026-09-21';
const first=()=>advanceConversation(undefined,{client:'Testinis klientas',cities:['Vilnius','Kaunas'],budget:5000},'Vilnius, Kaunas, 49W, biudžetas 5k',today);
describe('structured planning conversation',()=>{
 it('calculates full ISO weeks deterministically',()=>{
  expect(isoWeekRange(2026,49)).toEqual({from:'2026-11-30',to:'2026-12-06'});
  expect(isoWeekRange(2026,41,42)).toEqual({from:'2026-10-05',to:'2026-10-18'});
  expect(()=>isoWeekRange(2025,53)).toThrow();
 });
 it('does not ask about known weeks and uses a transparent duration suggestion',()=>{
  const s=first();expect(s.questions).toEqual([]);expect(s.brief.budget).toBe(5000);expect(s.brief.duration).toBe(10);expect(s.brief.city).toBe('Vilnius, Kaunas');
 });
 it('preserves agreed facts across unrelated replies and null model fields',()=>{
  const s=first();const r=advanceConversation(s,{client:'',budget:0,from:null},'ačiū',today);
  expect(r.brief).toEqual(s.brief);expect(s.brief.budget).toBe(5000);
 });
 it.each(['biudžeto neturiu','BU nežinau','biudžetas nežinomas','biudžeto nėra'])('offers budget for %s without losing other facts',text=>{
  const s=advanceConversation(first(),{},text,today);expect(s.budgetMode).toBe('suggested');expect(s.brief.budget).toBe(2000);expect(s.questions).toEqual([]);
  expect(s.brief.from).toBe('2026-11-30');expect(s.brief.city).toBe('Vilnius, Kaunas');
 });
 it('understands a short reply in question context, then remembers the suggestion',()=>{
  const s=advanceConversation(undefined,{client:'Testas',cities:['Vilnius']},'49 savaitė',today);
  const r=advanceConversation(s,{},'nzn',today);expect(r.brief.budget).toBe(2000);
  expect(advanceConversation(r,{},'10s visada',today).questions).toEqual([]);
 });
 it('applies budget-only and city-only revisions without deleting other facts',()=>{
  const s=advanceConversation(first(),{},'biudžetas iki 1200',today);
  const r=advanceConversation(s,{cities:['Vilnius']},'tik Vilnius',today);
  expect(r.brief.budget).toBe(1200);expect(r.brief.city).toBe('Vilnius');expect(r.brief.from).toBe('2026-11-30');expect(r.brief.client).toBe('Testinis klientas');
 });
 it('corrects a legacy one-day plan to the entire requested week',()=>{
  const old=first();old.brief.from=old.brief.to='2026-11-27';
  const r=advanceConversation(old,{},'Reikia visos 49 savaitės',today);
  expect(r.questions).toEqual([]);expect(r.brief.to).toBe('2026-12-06');
 });
 it('rejects under-seven-day dates and accepts exactly a week',()=>{
  const s=advanceConversation(first(),{from:'2026-12-01',to:'2026-12-03'},'nuo gruodžio 1 iki 3',today);
  expect(s.questions.join()).toContain('7 dienos');
  expect(advanceConversation(s,{to:'2026-12-07'},'iki gruodžio 7',today).questions).toEqual([]);
 });
 it('survives JSON persistence and keeps future revisions independent',()=>{
  const s=JSON.parse(JSON.stringify(first())) as ConversationState;
  advanceConversation(s,{budget:1000},'1000 EUR',today);
  expect(s.brief.budget).toBe(5000);
 });
});

it('retains VAT clarification through unrelated answers',()=>{
 const s=advanceConversation(first(),{budgetVat:'included'},'biudžetas 1200 su PVM',today);
 expect(s.questions.join()).toContain('su PVM');
 const r=advanceConversation(s,{},'10s',today);expect(r.questions.join()).toContain('su PVM');
 expect(advanceConversation(r,{},'1200 be PVM',today).questions).toEqual([]);
});
it('recognizes grouped amounts without turning a budget into a year',()=>{
 expect(advanceConversation(first(),{},'biudžetas 1 200,50',today).brief.budget).toBe(1200.50);
 const s=advanceConversation(undefined,{client:'Testas',city:'Vilnius'},'49 savaitė, biudžetas 2000',today);
 expect(s.questions).toEqual([]);expect(s.brief.from).toBe('2026-11-30');
});
it('honors an explicit ISO week year',()=>{
 const s=advanceConversation(first(),{},'2027 m. 49 savaitė',today);
 expect(s.brief.from).toBe('2027-12-06');expect(s.brief.to).toBe('2027-12-12');
});

it('understands dates 46 and retains the agency across replies',()=>{
 const s=advanceConversation(undefined,{client:'Maxima',agency:'Media House',city:'Vilnius',budget:5000},'Domina datos 46','2026-09-21');
 expect(s.brief.from).toBe('2026-11-09');expect(s.brief.to).toBe('2026-11-15');
 expect(advanceConversation(s,{},'biudžeto nežinau','2026-09-21').brief.agency).toBe('Media House');
});
