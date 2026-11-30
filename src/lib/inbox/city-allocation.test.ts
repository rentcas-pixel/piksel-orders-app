import {it,expect} from 'vitest';
import {allocateCities,eligibleByRequest,catalogCityCounts} from './city-allocation';
it.each([[10,[5,4,1]],[12,[6,5,1]],[20,[10,8,2]]])('matches approved 17/14/3 example for %s screens',(total,expected)=>{
 expect(allocateCities([17,14,3],total as number)).toEqual(expected);
});
it('uses post-filter live counts and includes each requested city',()=>{
 expect(allocateCities([14,14,3],10)).toEqual([5,4,1]);
 expect(allocateCities([14,14,3],3)).toEqual([1,1,1]);
 expect(allocateCities([0,14,3],10)).toEqual([]);
 expect(allocateCities([1,2],4)).toEqual([]);
});
it('filters only restricted Vilnius screens unless specifically requested',()=>{
 for(const name of ['Nordika','Kalvarijų','Outlet']) {
  expect(eligibleByRequest({name,city:'Vilnius'})).toBe(false);
  expect(eligibleByRequest({name,city:'Vilnius'},[name])).toBe(true);
  expect(eligibleByRequest({name,city:'Kaunas'})).toBe(true);
 }
 expect(eligibleByRequest({name:'Kalvariju ekranas',city:'Vilnius'})).toBe(false);
 expect(catalogCityCounts(['Vilnius','Kaunas'],[{city:'Vilnius'},{city:'Kaunas'},{city:'Kaunas'}])).toEqual([1,2]);
});
