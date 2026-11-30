import { describe, expect, it } from 'vitest';
import { buildInboxPlan, presetGrid, templateQuotes, MAX_GRID_CHANGES, validateBrief, NeedsReview, type Brief, type Candidate } from './planner';

const brief: Brief = { client: 'Testas', city: 'Vilnius', from: '2026-10-05', to: '2026-10-18', budget: 1200, duration: 10, objective: 'Testas', assumptions: [], fullCityPackage: false };
const screens: Candidate[] = Array.from({ length: 5 }, (_, i) => ({ id: String(i), name: `Ekranas ${i}`, city: 'Vilnius', owner: i === 4 ? 'Owexx' : 'Piksel', ots: 100, price: { '0': .672, '151': .336, '181': .32025, '400': .27195 }, rationale: 'Testas' }));
describe('Inbox planner', () => {
  it.each([1200, 2000, 5000])('fits budget %s and preserves owner count policy', budget => {
    const plan = buildInboxPlan({ ...brief, budget }, screens, 'testtoken', 'test-inbox-fixture');
    const price = Number(plan.record.campaign.final_price);
    expect(price).toBeGreaterThan(0); expect(price).toBeLessThanOrEqual(budget*1.03);
    expect(plan.pikselShare).toBeCloseTo(.8);
    const grid = plan.record.campaign.grid as boolean[][];
    expect(grid).toHaveLength(7);
    grid.forEach(day => expect(day).toHaveLength(17));
    const base=presetGrid(plan.planning.preset);
    const differences=grid.flat().filter((cell,i)=>cell!==base.flat()[i]).length;
    expect(differences).toBeLessThanOrEqual(MAX_GRID_CHANGES);
    for (let day = 5; day < 7; day++) for (let h = 0; h < 17; h++) if (grid[day][h]) expect(base[day][h]).toBe(true);
    const views = grid.flat().filter(Boolean).length * 2 * 30;
    expect(plan.record.screens[0].impressions).toBeCloseTo(views);
    const net = plan.record.screens.reduce((sum, s) => sum + Number(s.net_price), 0);
    expect(price).toBeCloseTo(net * .93); // 5 screens + 2 week discount points
    expect(JSON.parse(JSON.stringify(plan.record)).campaign.grid).toEqual(grid);
  });
  it('rejects unknown, duplicate or wrongly owned selections', () => {
    expect(() => buildInboxPlan(brief, [...screens.slice(0, 4), screens[0]], 'x', 'test-x')).toThrow(NeedsReview);
    expect(() => buildInboxPlan(brief, screens.map(s => ({ ...s, owner: 'Piksel' })), 'x', 'test-x')).toThrow(NeedsReview);
    expect(() => buildInboxPlan(brief, screens.map(s => ({ ...s, price: {} })), 'x', 'test-x')).toThrow(NeedsReview);
  });
  it.each([{ city: '' }, { from: '2026-02-30' }, { from: '2026-09-01' }, { budget: NaN }, { duration: 7 }, { fullCityPackage: true }])('holds ambiguous requests for review: %j', patch => {
    expect(() => validateBrief({ ...brief, ...patch }, '2026-09-21')).toThrow(NeedsReview);
  });
});

it('keeps a valid draft with a visible warning when the flexible owner target differs',()=>{
 const plan=buildInboxPlan({...brief,budget:5000},screens.map(s=>s.owner==='Owexx'?{...s,price:{'0':.01}}:s),'x','test-x');
 expect(plan.pikselShare).toBeGreaterThan(.9);
 expect(plan.record.campaign.final_price).toBeLessThanOrEqual(5000*1.03);
 expect(plan.assumptions.join(' ')).toContain('Techninė apvalinimo prielaida');
});

it('requires at least seven inclusive calendar days',()=>{
 expect(()=>validateBrief({...brief,to:'2026-10-10'},'2026-09-21')).toThrow('7 dienos');
 expect(()=>validateBrief({...brief,to:'2026-10-11'},'2026-09-21')).not.toThrow();
 expect(()=>buildInboxPlan({...brief,to:'2026-10-05'},screens,'x','test-x')).toThrow('7 dienos');
});

it('matches the calculator base templates',()=>{
 expect(presetGrid('Max').flat().filter(Boolean)).toHaveLength(119);
 expect(presetGrid('Medi').flat().filter(Boolean)).toHaveLength(60);
 expect(presetGrid('Min')[0].map(Number)).toEqual([0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1]);
 expect(presetGrid('Min')[1].map(Number)).toEqual([1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0]);
});
it.each(['Max','Medi','Min'] as const)('keeps exact %s template when it matches BU',preset=>{
 const budget=templateQuotes(brief,screens).find(q=>q.preset===preset)!.price;
 const plan=buildInboxPlan({...brief,budget},screens,'x','test-x');
 expect(plan.planning.preset).toBe(preset);expect(plan.planning.adjustments).toEqual([]);
 expect(plan.planning.budgetDelta).toBe(0);expect(plan.record.campaign.intensity).toBe(preset);
});
it('refuses to carve a small-budget plan out of many template hours',()=>{
 expect(()=>buildInboxPlan({...brief,budget:100},screens,'x','test-x')).toThrow(NeedsReview);
});

it('allows a small overrun when an unchanged template is closer',()=>{
 const price=templateQuotes(brief,screens).find(q=>q.preset==='Medi')!.price;
 const budget=price*.999;
 const plan=buildInboxPlan({...brief,budget},screens,'x','test-x');
 expect(plan.planning.adjustments).toEqual([]);
 expect(plan.planning.budgetDelta).toBeGreaterThan(0);
 expect(Number(plan.record.campaign.final_price)).toBeLessThanOrEqual(budget*1.03);
});

it('quotes only the explicit screen without a target budget using Medi',()=>{
 const b={...brief,client:'OP Corporate Bank',from:'2026-10-19',to:'2026-11-09',budget:0,requestedScreens:[{city:'Vilnius',name:'Panorama'}]};
 const plan=buildInboxPlan(b,[{...screens[4],name:'Panorama'}],'op-test','test-op');
 expect(plan.record.screens).toHaveLength(1);expect(plan.planning.preset).toBe('Medi');expect(plan.planning.budget).toBeNull();expect(plan.planning.adjustments).toEqual([]);expect(plan.record.campaign.final_price).toBeGreaterThan(0);
});
