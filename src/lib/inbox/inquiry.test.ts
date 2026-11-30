import { describe, it, expect } from 'vitest';
import { normalizeInquiry } from './inquiry';
const full = {client:'Omniva',city:'Vilnius',from:'2026-10-05',to:'2026-10-18',budget:1200,duration:10};
describe('inquiry clarification',()=>{
 it('does not question complete information',()=>expect(normalizeInquiry(full,'2026-09-21').questions).toEqual([]));
 it('asks only for missing budget and duration',()=>{const r=normalizeInquiry({...full,budget:0,duration:0},'2026-09-21');expect(r.questions).toHaveLength(2);expect(r.brief.budget).toBe(0);expect(r.questions.join()).not.toContain('mieste');});
 it('offers defaults only after explicit delegation',()=>{const r=normalizeInquiry({...full,budget:0,duration:0,suggestBudget:true,suggestDuration:true},'2026-09-21');expect(r.questions).toEqual([]);expect(r.brief.budget).toBe(2000);expect(r.brief.duration).toBe(10);expect(r.brief.assumptions).toHaveLength(2);});
 it('never overwrites specified numbers with suggestions',()=>expect(normalizeInquiry({...full,suggestBudget:true,suggestDuration:true},'2026-09-21').brief.budget).toBe(1200));
 it('asks about contradictory facts even when fields exist',()=>expect(normalizeInquiry({...full,uncertainties:['Ar biudžetas su PVM?']},'2026-09-21').questions).toEqual(['Ar biudžetas su PVM?']));
 it('rejects AI-invented budget and delegation absent from source',()=>{const r=normalizeInquiry({...full,budget:2000,suggestBudget:true},'2026-09-21','Klientas Omniva, Vilnius, 2026-10-05 iki 2026-10-18, 10 sekundžių');expect(r.brief.budget).toBe(0);expect(r.questions).toHaveLength(1);});
 it('rejects past or invalid ranges',()=>expect(normalizeInquiry({...full,to:'2026-02-30'},'2026-09-21').questions.length).toBeGreaterThan(0));
});

describe('unknown budget replies',()=>{
 const original='Klientas Omniva, Vilnius, 2026-10-05 iki 2026-10-18, 10 sekundžių';
 for(const answer of ['nzn','nežinau','nežinau biudžeto']) it(`continues after ${answer}`,()=>{
  const r=normalizeInquiry({...full,budget:0},'2026-09-21',`${original}\nSistemos klausimai: Koks biudžetas be PVM?\nPatikslinimas:\n${answer}`);
  expect(r.questions).toEqual([]);expect(r.brief.budget).toBe(2000);expect(r.brief.assumptions).toHaveLength(1);
 });
 it('does not treat the system question as delegation',()=>{
  const r=normalizeInquiry({...full,budget:0,suggestBudget:true},'2026-09-21',`${original}\nSistemos klausimai: Biudžetą gali paprašyti pasiūlyti\nPatikslinimas:\n10 sekundžių`);
  expect(r.brief.budget).toBe(0);
 });
 it('accepts a 5k budget',()=>{
  expect(normalizeInquiry({...full,budget:5000},'2026-09-21',original+', biudžetas 5k').brief.budget).toBe(5000);
 });
});
