import {readFile} from 'fs/promises';
import path from 'path';
export type VerifiedLocation={client:string;name:string;address:string;latitude:number;longitude:number;sourceUrl:string;checkedAt:string};
export function verifiedLocations(input:unknown,client:string,today=new Date()) : VerifiedLocation[] {
 if(!Array.isArray(input)) return [];
 return input.filter((p):p is VerifiedLocation=>{
  if(!p || typeof p!=='object') return false;
  const age=today.getTime()-Date.parse(p.checkedAt);
  return typeof p.client==='string' && p.client.toLocaleLowerCase('lt').trim()===client.toLocaleLowerCase('lt').trim() && typeof p.name==='string' && typeof p.address==='string' && Number.isFinite(p.latitude) && Math.abs(p.latitude)<=90 && Number.isFinite(p.longitude) && Math.abs(p.longitude)<=180 && typeof p.sourceUrl==='string' && /^https:\/\//.test(p.sourceUrl) && Number.isFinite(age) && age>=0 && age<=180*86400000;
 });
}
export async function loadClientLocations(client:string) {
 try{return verifiedLocations(JSON.parse(await readFile(path.join(process.cwd(),'.data','inbox-client-locations.json'),'utf8')),client);}catch{return [];}
}
export function nearestLocation(latitude:unknown,longitude:unknown,locations:VerifiedLocation[]) {
 if(latitude===null || longitude===null || latitude===undefined || longitude===undefined || latitude==='' || longitude==='') return null;
 const lat=Number(latitude),lon=Number(longitude);if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180) return null;
 const rad=(v:number)=>v*Math.PI/180;
 return locations.map(location=>{const a=Math.sin(rad(location.latitude-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(location.latitude))*Math.sin(rad(location.longitude-lon)/2)**2;return {location,km:6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)))};}).sort((a,b)=>a.km-b.km)[0] || null;
}
