import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('openai',()=>({default:class {chat={completions:{create:m.create}}}}));
vi.mock('@/config',()=>({config:{pocketbase:{url:'https://catalog.test'}}}));
vi.mock('@/lib/reklamos-planas-data',()=>({toCampaignScreen:(r:unknown)=>r}));
import {chooseScreens,analyzeTurn,normalizeMailDefaults} from './ai';
import {advanceConversation} from './conversation';
const state=advanceConversation(undefined,{client:'Testas',cities:['Vilnius','Kaunas'],budget:2000},'49 savaitė','2026-09-21');
const screens=Array.from({length:7},(_,i)=>({id:String(i),name:`Ekranas ${i}`,city:i===3?'Kaunas':'Vilnius',partner:i>=5?'o':'p',ots:100,price:{'0':.672,'151':.336,'181':.32025,'400':.27195}}));
beforeEach(()=>{
 vi.resetAllMocks();m.create.mockResolvedValue({choices:[{message:{content:JSON.stringify({screens:screens.map(s=>({id:s.id}))})}}]});
 vi.stubGlobal('fetch',vi.fn(async (url:string)=>({ok:true,json:async()=>({items:url.includes('/partners/')?[{id:'p',name:'Piksel'},{id:'o',name:'Owexx'}]:screens,totalPages:1})})));
});
afterEach(()=>vi.unstubAllGlobals());
it('includes each requested city and selects distinct catalog screens for the budget',async()=>{
 const selected=await chooseScreens(state.brief);
 expect(new Set(selected.map(s=>s.id)).size).toBe(selected.length);
 expect(new Set(selected.map(s=>s.city))).toEqual(new Set(['Vilnius','Kaunas']));
});
it('preserves previous screens for budget-only revisions',async()=>{
 const ids=['0','1','2','3','5'];expect((await chooseScreens({...state.brief,budget:600},ids)).map(s=>s.id)).toEqual(ids);
 expect(m.create).not.toHaveBeenCalled();
});
it('passes agreed state separately and applies only new facts',async()=>{
 m.create.mockResolvedValue({choices:[{message:{content:'{"budget":1200}'}}]});
 const result=await analyzeTurn('iki 1200 eur','2026-09-21',state);
 expect(result.brief.budget).toBe(1200);expect(result.brief.city).toBe('Vilnius, Kaunas');expect(result.brief.from).toBe('2026-11-30');
 const sent=JSON.parse(m.create.mock.calls[0][0].messages[1].content);
 expect(sent.message).toBe('iki 1200 eur');expect(sent.agreed).toEqual(state.brief);expect(sent.conversation).toBeUndefined();
});
it('does not silently omit a city absent from the catalog',async()=>{
 await expect(chooseScreens({...state.brief,city:'Vilnius, Klaipėda'})).rejects.toThrow('Klaipėda');
});
it('selects a third owner in another city without requiring Piksel or Owexx',async()=>{
 const local=[{...screens[0],id:'third',city:'Klaipėda',partner:'third'}];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,json:async()=>({items:url.includes('/partners/')?[{id:'third',name:'Other owner'}]:local,totalPages:1})})));
 const selected=await chooseScreens({...state.brief,city:'Klaipėda',budget:500});
 expect(selected.map(s=>s.owner)).toEqual(['Other owner']);
});
it('rejects Kaunas when no Piksel screen is available',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,json:async()=>({items:url.includes('/partners/')?[{id:'o',name:'Owexx'}]:[{...screens[0],city:'Kaunas',partner:'o'}],totalPages:1})})));
 await expect(chooseScreens({...state.brief,city:'Kaunas'})).rejects.toThrow('Kaunas');
});

it('allocates by filtered catalog counts before budget and owner selection',async()=>{
 const catalog=[...Array.from({length:14},(_,i)=>({...screens[0],id:`v${i}`,city:'Vilnius',partner:i<10?'p':'o'})),...Array.from({length:14},(_,i)=>({...screens[0],id:`k${i}`,city:'Kaunas',partner:i===0?'p':'o'})),...Array.from({length:3},(_,i)=>({...screens[0],id:`c${i}`,city:'Klaipėda',partner:'o'})),...['Nordika','Kalvarijų','Outlet'].map((name,i)=>({...screens[0],id:`excluded${i}`,city:'Vilnius',name,partner:'p'}))];
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,json:async()=>({items:url.includes('/partners/')?[{id:'p',name:'Piksel'},{id:'o',name:'Owexx'}]:catalog,totalPages:1})})));
 m.create.mockResolvedValue({choices:[{message:{content:JSON.stringify({screens:catalog.map(s=>({id:s.id}))})}}]});
 const selected=await chooseScreens({...state.brief,city:'Vilnius, Kaunas, Klaipėda'});
 const {allocateCities}=await import('./city-allocation');
 expect(['Vilnius','Kaunas','Klaipėda'].map(c=>selected.filter(s=>s.city===c).length)).toEqual(allocateCities([14,14,3],selected.length));
 expect(selected.some(s=>s.id.startsWith('excluded'))).toBe(false);
 const sent=JSON.parse(m.create.mock.calls[0][0].messages[1].content);
 expect(sent.catalog.some((s:{id:string})=>s.id.startsWith('excluded'))).toBe(false);
 expect(selected[0].selectionNotes?.join(' ')).toContain('Vilnius 14');
});

it('overrides AI ranking with city priorities and honors an explicit screen request',async()=>{
 const ids=['262zil0965t4rh1','cgh8utxq0mixy3m','xo277if08fzzm13'];
 const names=['Centras','Šilutės','Baltijos'];
 const catalog=ids.map((id,i)=>({...screens[0],id,name:names[i],city:'Klaipėda',partner:'o'}));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,json:async()=>({items:url.includes('/partners/')?[{id:'o',name:'Owexx'}]:catalog,totalPages:1})})));
 m.create.mockResolvedValue({choices:[{message:{content:JSON.stringify({screens:catalog.map(s=>({id:s.id}))})}}]});
 const brief={...state.brief,city:'Klaipėda',budget:500};
 const automatic=await chooseScreens(brief);
 expect(automatic[0].id).toBe('xo277if08fzzm13');
 const explicit=await chooseScreens({...brief,requestedScreens:[{city:'Klaipėda',name:'Centras'}]});
 expect(explicit[0].id).toBe('262zil0965t4rh1');
});

it.each(['2026-10-06','2027-10-06'])('infers OP dates and 10 seconds from received date %s',received=>{
 const b={...state.brief,assumptions:[],budget:0};normalizeMailDefaults(b,'OP Corporate Bank: spalio 19 - lapkričio 9',received);
 expect(b.from).toBe(received.slice(0,4)+'-10-19');expect(b.to).toBe(received.slice(0,4)+'-11-09');expect(b.duration).toBe(10);
});

it('keeps only explicitly requested Panorama without a budget',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>({ok:true,json:async()=>({items:url.includes('/partners/')?[{id:'o',name:'Owexx'}]:[{...screens[0],name:'Panorama',partner:'o'}],totalPages:1})})));
 const selected=await chooseScreens({...state.brief,city:'Vilnius',budget:0,requestedScreens:[{city:'Vilnius',name:'Panorama'}]});expect(selected.map(s=>s.name)).toEqual(['Panorama']);expect(m.create).not.toHaveBeenCalled();
});
