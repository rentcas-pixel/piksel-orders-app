// Ownership constraints apply to screen counts, never to quoted value.
export const normalizeCity = (city: string) => city.trim().toLocaleLowerCase('lt');
export const policyCities = (city: string) => [...new Set(city.split(/[,;/]|\s+ir\s+/i).map(normalizeCity).filter(Boolean))];
export const isPiksel = (s: {owner:string}) => s.owner.trim().toLowerCase() === 'piksel';
export const screenCity = (s: {city:string;city_display?:string}) => normalizeCity(s.city_display || s.city);
export const vilniusPikselCount = (total:number) => Math.round(total * .7);
export function ownerPolicyError(brief:{city:string;fullCityPackage:boolean},screens:{owner:string;city:string;city_display?:string}[]) {
  for(const city of policyCities(brief.city)) {
    const local=screens.filter(s=>screenCity(s)===city);
    if(!local.length) return `Mieste ${city} nerastas tinkamas katalogo ekranas.`;
    const piksel=local.filter(isPiksel).length;
    if(city==='vilnius' && !brief.fullCityPackage && piksel!==vilniusPikselCount(local.length)) return 'Vilniuje Piksel ekranų skaičius turi sudaryti artimiausią galimą 70 % proporciją.';
    if(city==='kaunas' && piksel<1) return 'Kaune reikia bent vieno Piksel ekrano.';
  }
  return undefined;
}
export function ownerPolicyNotes(brief:{fullCityPackage:boolean},screens:{owner:string;city:string;city_display?:string}[]) {
  const local=screens.filter(s=>screenCity(s)==='vilnius');
  if(!local.length || brief.fullCityPackage) return [];
  const count=local.filter(isPiksel).length;
  return [`Vilnius: ${count}/${local.length} ekranų yra Piksel (${Math.round(count/local.length*100)} %). Tikslas – 70 % ekranų skaičiaus.${count/local.length!==.7?' Techninė apvalinimo prielaida: artimiausias sveikas Piksel ekranų skaičius.':''}`];
}
