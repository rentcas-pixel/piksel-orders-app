import {it,expect} from 'vitest';
import {ownerPolicyError,ownerPolicyNotes,vilniusPikselCount} from './owner-policy';
const screen=(city:string,owner:string)=>({city,owner});
it('rounds Vilnius counts to nearest whole screen',()=>{
 expect([1,3,5,10].map(vilniusPikselCount)).toEqual([1,2,4,7]);
 const screens=[screen('Vilnius','Piksel'),screen('Vilnius','Piksel'),screen('Vilnius','Third owner')];
 expect(ownerPolicyError({city:'Vilnius',fullCityPackage:false},screens)).toBeUndefined();
 expect(ownerPolicyNotes({fullCityPackage:false},screens)[0]).toContain('Techninė');
});
it('allows other owners and cities without Piksel, but requires one in Kaunas',()=>{
 expect(ownerPolicyError({city:'Klaipėda',fullCityPackage:false},[screen('Klaipėda','Third owner')])).toBeUndefined();
 expect(ownerPolicyError({city:'Kaunas',fullCityPackage:false},[screen('Kaunas','Third owner')])).toContain('Piksel');
 expect(ownerPolicyError({city:'Kaunas',fullCityPackage:false},[screen('Kaunas','Piksel')])).toBeUndefined();
});
it('exempts explicitly selected full Vilnius packages and detects missing cities',()=>{
 expect(ownerPolicyError({city:'Vilnius',fullCityPackage:true},[screen('Vilnius','Third owner')])).toBeUndefined();
 expect(ownerPolicyError({city:'Vilnius, Kaunas',fullCityPackage:false},[screen('Vilnius','Piksel')])).toContain('kaunas');
});
