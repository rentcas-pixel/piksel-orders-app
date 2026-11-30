import {screenCity, normalizeCity} from './owner-policy';
export const restrictedNames=['Nordika','Kalvarijų','Outlet'];
const plain=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
export function eligibleByRequest(screen:{name:string;city:string;city_display?:string},requested:string[]=[]) {
 if(screenCity(screen)!=='vilnius') return true;
 const name=restrictedNames.find(n=>plain(screen.name).includes(plain(n)));
 return !name || requested.some(n=>plain(n)===plain(name));
}
// Technical rounding assumption: largest remainder, at least one screen per requested city.
// Ties follow the requested city order. Counts come from the filtered live catalog.
export function allocateCities(counts:number[],total:number):number[] {
 const sum=counts.reduce((a,b)=>a+b,0);
 if(counts.some(n=>n<1) || total<counts.length || total>sum) return [];
 const targets=counts.map(n=>total*n/sum);
 const result=targets.map(n=>Math.max(1,Math.floor(n)));
 while(result.reduce((a,b)=>a+b,0)<total) {
  let best=-1;
  for(let i=0;i<counts.length;i++) if(result[i]<counts[i] && (best<0 || targets[i]-result[i]>targets[best]-result[best])) best=i;
  if(best<0) return [];result[best]++;
 }
 while(result.reduce((a,b)=>a+b,0)>total) {
  let best=-1;
  for(let i=0;i<counts.length;i++) if(result[i]>1 && (best<0 || result[i]-targets[i]>result[best]-targets[best])) best=i;
  if(best<0) return [];result[best]--;
 }
 return result;
}
export function catalogCityCounts(cities:string[],screens:{city:string;city_display?:string}[]) {
 return cities.map(city=>screens.filter(s=>screenCity(s)===normalizeCity(city)).length);
}
