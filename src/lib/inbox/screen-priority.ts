import {screenCity,normalizeCity} from './owner-policy';
export const CITY_PRIORITY_IDS:Record<string,string[]>={
 'klaipėda':['xo277if08fzzm13','cgh8utxq0mixy3m','262zil0965t4rh1'],
 'panevėžys':['6uw3r74x369w7x2','d1j7r55xm5cp99b','7a3hcv0msk3v0ef','853f8yr79vdag2p','u3zcf01iy9glj1l'],
 'šiauliai':['ofdknx7qoj2t27u','d9ve1athq5al5is'],
};
export const PRIORITY_DESCRIPTION='Klaipėda: Baltijos, Šilutės, Centras. Panevėžys: RYO, Klaipėdos, Vilniaus, Centras, Maxima. Šiauliai: Rūta, Dubijos. Konkrečiai prašomi ekranai turi pirmenybę. Ekranai identifikuojami pagal miestą ir katalogo ID.';
export type RequestedScreen={city:string;name:string;id?:string};
export function normalizeRequests(value:unknown):RequestedScreen[] {
 if(!Array.isArray(value)) return [];
 return value.filter((s):s is RequestedScreen=>!!s && typeof s==='object' && typeof s.city==='string' && typeof s.name==='string' && !!s.city.trim() && !!s.name.trim()).map(s=>({city:s.city.trim().slice(0,80),name:s.name.trim().slice(0,180),...(typeof s.id==='string'?{id:s.id}: {})}));
}
const plain=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
export function resolveRequest<T extends {id:string;name:string;city:string;city_display?:string}>(request:RequestedScreen,catalog:T[]):T|undefined {
 const matches=catalog.filter(s=>screenCity(s)===normalizeCity(request.city) && (request.id?s.id===request.id:plain(s.name)===plain(request.name)));
 return matches.length===1?matches[0]:undefined;
}
export function prioritizeCity<T extends {id:string;city:string;city_display?:string}>(screens:T[],explicitIds:string[]=[]):T[] {
 const score=(s:T)=>{const explicit=explicitIds.indexOf(s.id);if(explicit>=0) return explicit;
  const order=CITY_PRIORITY_IDS[screenCity(s)]||[];const index=order.indexOf(s.id);
  return explicitIds.length+(index<0?1000:index);
 };
 return [...screens].sort((a,b)=>score(a)-score(b));
}
