import { useState } from 'react';
import { VESSEL_CATALOG, type VesselId } from '../engine/types';
import type { SaveGame } from '../game/types';
import { economy, FLEET_ECONOMY, FUEL_PRICE, otherSite, type ServiceSite } from '../game/CareerEconomy';
export type CareerAction='buy'|'fuel'|'repair'|'accept'|'pickup'|'deliver'|'cancel'|'rescue';
const fmt=(v:number)=>Math.round(v).toLocaleString('tr-TR');
const siteName=(s:ServiceSite)=>s==='marina'?'Marina açık deniz servis bölgesi':'İkmal açık deniz servis bölgesi';
const btn='rounded bg-slate-700 px-2 py-2 disabled:opacity-40 disabled:cursor-not-allowed';
interface Props {save:SaveGame;site?:ServiceSite;onEnable:()=>void;onAction:(action:CareerAction,id?:VesselId)=>void;onSelect:(id:VesselId)=>void;speed:number;}
export function CareerEconomyPanel({save,site,onEnable,onAction,onSelect,speed}:Props){
 const [open,setOpen]=useState(false),[fleet,setFleet]=useState(false);
 const e=economy(save);
 if(!e)return <div className="my-2 rounded border border-white/15 p-2"><p>Eski kariyer kaydın korunuyor. Ekonomi, mevcut XP ve görevlerini değiştirmeden başlatılır.</p><button data-testid="career-enable" className={btn+' mt-2'} onClick={onEnable}>Kariyer ekonomisini başlat</button></div>;
 const b=e.owned[e.selected]!,p=FLEET_ECONOMY[e.selected],c=e.contract,level=save.career?.level??1;
 return <div className="my-2 border-b border-white/15 pb-2" data-testid="career-economy">
  <button data-testid="career-open" type="button" aria-expanded={open} className="w-full rounded bg-teal-900 px-2 py-2 text-left" onClick={()=>setOpen(!open)}>Kaptan işletmesi · {fmt(e.credits)} KR</button>
  {open&&<div className="space-y-2 pt-2">
   <div className="rounded bg-slate-800 p-2"><p className="font-medium" data-testid="career-wallet">{fmt(e.credits)} KR</p><p>{VESSEL_CATALOG.find(v=>v.id===e.selected)?.name} · {Object.keys(e.owned).length}/11 tekne</p><p data-testid="career-fuel">Yakıt: {b.fuel.toFixed(1)} / {fmt(p.fuel)} L</p><progress className="w-full" value={b.fuel} max={p.fuel}/><p>Bakım: %{b.condition.toFixed(2)} · {(b.distance/1000).toFixed(2)} km</p><p className="text-slate-400">%25 altında motor gücü sınırlanır. Yakıt yoksa motor itişi kesilir.</p></div>
   <p data-testid="career-site" className="text-teal-200">{site?siteName(site):'Marina veya ikmal bölgesinin 600 m yakınında güvenli suda dur (≤1 kt, nötr gaz).'}</p>
   <div className="grid grid-cols-2 gap-1"><button data-testid="career-refuel" className={btn} disabled={!site||b.fuel>=p.fuel||e.credits<FUEL_PRICE} onClick={()=>onAction('fuel')}>Yakıt al · 3 KR/L</button><button data-testid="career-repair" className={btn} disabled={!site||b.condition>=100||e.credits<Math.ceil((100-b.condition)*p.maintenance*12)} onClick={()=>onAction('repair')}>Bakım · {fmt(Math.ceil((100-b.condition)*p.maintenance*12))} KR</button></div>
   {b.fuel<=p.fuel*.005&&<button data-testid="career-rescue" className={btn} disabled={speed>1} onClick={()=>onAction('rescue')}>Acil yakıt desteği · %5 depo</button>}
   <div className="rounded border border-white/15 p-2"><p className="font-semibold">Ticari ikmal sözleşmesi</p><p className="text-slate-300">Açık deniz servis bölgeleri arasında lojistik transfer. Fiziksel konteyner yükleme değildir.</p>{c?<><p data-testid="career-contract">{c.loaded?'Teslim et: '+siteName(otherSite(c.origin)):'Yükü al: '+siteName(c.origin)} · {fmt(FLEET_ECONOMY[c.vessel].reward)} KR</p><div className="flex gap-1 flex-wrap"><button data-testid={c.loaded?'career-deliver':'career-pickup'} className={btn} disabled={e.selected!==c.vessel||site!==(c.loaded?otherSite(c.origin):c.origin)} onClick={()=>onAction(c.loaded?'deliver':'pickup')}>{c.loaded?'Teslim et':'Yükü teslim al'}</button><button data-testid="career-cancel" className={btn} onClick={()=>onAction('cancel')}>İptal</button></div></>:<button data-testid="career-accept" className={btn+' mt-1'} disabled={!site} onClick={()=>onAction('accept')}>Sözleşme al · {fmt(p.reward)} KR +125 XP</button>}</div>
   <p>Sefer: {e.delivered} · Gelir: {fmt(e.earned)} KR · Gider: {fmt(e.spent)} KR</p><p className="text-slate-400">Yeni olta avı: +120 KR. KR kurgusal oyun parasıdır.</p>
   <button data-testid="career-fleet" className={btn+' w-full'} onClick={()=>setFleet(!fleet)}>Tekne pazarı ve filom</button>
   {fleet&&<div className="space-y-1">{VESSEL_CATALOG.map(v=>{const q=FLEET_ECONOMY[v.id],owned=!!e.owned[v.id];return <div key={v.id} className="rounded border border-white/10 p-2"><p>{v.name} · {v.lengthMeters} m</p><p>{owned?'Sahip olundu':`${fmt(q.price)} KR · Seviye ${q.level}`}</p>{owned?<button data-testid={`career-select-${v.id}`} className={btn} disabled={e.selected===v.id||speed>1||!!c?.loaded} onClick={()=>onSelect(v.id)}>Kullan</button>:<button data-testid={`career-buy-${v.id}`} className={btn} disabled={!site||level<q.level||e.credits<q.price} onClick={()=>onAction('buy',v.id)}>Satın al</button>}</div>;})}</div>}
  </div>}
 </div>;
}
