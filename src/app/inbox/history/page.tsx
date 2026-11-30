'use client';
import {useEffect,useState} from 'react';
export default function HistorySourcePage(){
 const [order,setOrder]=useState<{id:string;client:string;agency:string;from:string;to:string;price:number;screens:string[]} | null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get('order');void fetch(`/api/email/inbox?order=${encodeURIComponent(id || '')}`).then(async r=>{const d=await r.json();if(!r.ok) throw new Error(d.error);setOrder(d.order);}).catch(e=>setError(e.message));},[]);
 return <main className="mx-auto max-w-3xl space-y-4 p-8"><a href="/inbox">← Planavimo asistentas</a><h1 className="text-2xl font-semibold">Ankstesnio užsakymo šaltinis</h1>{error?<p role="alert">{error}</p>:order?<><h2>{order.client} · {order.agency}</h2><p>{order.from}–{order.to}</p><p>{order.price.toLocaleString('lt-LT')} € be PVM</p><ul>{order.screens.map(s=><li key={s}>{s}</li>)}</ul><p className="text-sm text-gray-500">Užsakymas {order.id}. Tik peržiūra. Istorinė kaina nėra naujo pasiūlymo kaina.</p></>:<p>Kraunama…</p>}</main>;
}
