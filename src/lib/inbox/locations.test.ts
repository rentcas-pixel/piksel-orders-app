import {it,expect} from 'vitest';
import {verifiedLocations,nearestLocation} from './locations';
const place={client:'Testas',name:'Parduotuvė',address:'Testo g.',latitude:54.7,longitude:25.3,sourceUrl:'https://example.org/stores',checkedAt:'2026-09-01'};
it('uses only recent sourced locations for the exact client',()=>{
 expect(verifiedLocations([place,{...place,client:'Kitas'},{...place,sourceUrl:''},{...place,checkedAt:'2020-01-01'}],'testas',new Date('2026-09-21'))).toEqual([place]);
});
it('does not turn missing screen coordinates into a proximity claim',()=>{
 expect(nearestLocation(null,null,[place])).toBeNull();expect(nearestLocation('',25,[place])).toBeNull();
 expect(nearestLocation(54.7,25.3,[place])?.km).toBe(0);
 expect(nearestLocation(54.71,25.3,[place])?.km).toBeGreaterThan(1);
});
