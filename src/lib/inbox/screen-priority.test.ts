import {it,expect} from 'vitest';
import {CITY_PRIORITY_IDS,prioritizeCity,resolveRequest} from './screen-priority';
it.each(Object.keys(CITY_PRIORITY_IDS))('uses catalog IDs in the priority order for %s',city=>{
 const ids=CITY_PRIORITY_IDS[city];
 const screens=[...ids].reverse().map(id=>({id,city,name:'Centras'}));
 expect(prioritizeCity(screens).map(s=>s.id)).toEqual(ids);
 expect(prioritizeCity(screens,[ids.at(-1)!])[0].id).toBe(ids.at(-1));
 expect(prioritizeCity(screens.filter(s=>s.id!==ids[0]))[0].id).toBe(ids[1]);
});
it('resolves repeating names by city and rejects ambiguous or cross-city IDs',()=>{
 const catalog=[{id:'k',city:'Klaipėda',name:'Centras'},{id:'p',city:'Panevėžys',name:'Centras'}];
 expect(resolveRequest({city:'Klaipėda',name:'Centras'},catalog)?.id).toBe('k');
 expect(resolveRequest({city:'Panevėžys',name:'Centras',id:'k'},catalog)).toBeUndefined();
 expect(resolveRequest({city:'Klaipėda',name:'Centras'},[...catalog,{id:'k2',city:'Klaipėda',name:'Centras'}])).toBeUndefined();
});
