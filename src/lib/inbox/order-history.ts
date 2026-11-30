import { getOrdersServer } from '@/lib/pocketbase-server';
export type HistoryQuery={client?:string;agency?:string;from?:string;to?:string};
export async function findOrderHistory(query:HistoryQuery) {
  const clauses:string[]=[];
  for(const field of ['client','agency'] as const) {
    const value=query[field]?.trim();
    if(value && value.length<=180) clauses.push(`${field} ~ ${JSON.stringify(value)}`);
  }
  if(!clauses.length) throw new Error('Nurodykite klientą arba agentūrą, kurios užsakymų ieškoti.');
  for(const field of ['from','to'] as const) if(query[field]) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(query[field]!)) throw new Error('Netinkama istorijos data.');
    clauses.push(`${field==='from'?'to':'from'} ${field==='from'?'>=':'<='} ${JSON.stringify(query[field])}`);
  }
  const result=await getOrdersServer({filter:clauses.join(' && '),perPage:30,sort:'-from',fields:'id,client,agency,from,to,final_price,approved,intensity,screens,details',timeoutMs:15000});
  return {totalMatches:result.totalItems,truncated:result.totalPages>1,orders:result.items.filter(o=>!o.id.startsWith('test-') && !o.details?.isTest).map(o=>({id:o.id,client:o.client,agency:o.agency,from:o.from,to:o.to,price:o.final_price,approved:o.approved,intensity:o.intensity || '',screens:o.details?.plan?.screenNames || o.screens || [],href:`/inbox/history?order=${encodeURIComponent(o.id)}`}))};
}
