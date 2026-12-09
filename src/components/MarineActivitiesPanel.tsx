import {useState} from 'react';
import {FISH, marineLog, type FishingSession, type FishId} from '../game/MarineActivities';
import type {SaveGame} from '../game/types';
import type {WorldLayout} from '../game/world/types';
interface Props {save:SaveGame;layout:WorldLayout;session:Readonly<FishingSession>|null; fishingReason?:string; diveName?:string; paused:boolean; diving:boolean; depth?:number; onCast:()=>void;onReel:()=>void;onCancel:()=>void;onDive:()=>void;onSurvey:()=>void;onSurface:()=>void;onReturnBoat:()=>void;onDepth:(delta:number)=>void;onMove:(forward:number,right:number)=>void;}
export function MarineActivitiesPanel(p:Props) {
  const [open,setOpen]=useState(false), log=marineLog(p.save), s=p.session;
  const ready=!!s&&s.elapsed>=s.wait;
  return <div className="my-2 border-b border-white/15 pb-2">
    <button type="button" aria-expanded={open} className="w-full rounded bg-slate-800 px-2 py-2 text-left" onClick={()=>setOpen(v=>!v)}>Balıkçılık ve dalış</button>
    {open&&<div className="space-y-3 pt-2" data-testid="marine-activities">
      <section className="rounded border border-white/10 p-2">
        <p className="font-semibold text-teal-200">Balıkçılık</p>
        <p className="my-1 text-slate-300">Kıyıda dur, oltanı at. Yakalanan balık kayıt defterine eklenir; süre baskısı yok.</p>
        {!s?<><button type="button" data-testid="fish-cast" disabled={!!p.fishingReason} onClick={p.onCast} className="rounded bg-teal-800 px-2 py-2 disabled:opacity-40">Olta at</button>{p.fishingReason&&<p className="mt-1 text-slate-400">{p.fishingReason}</p>}</>:<>
          <p role="status" data-testid="fish-status">{p.paused?'Duraklatıldı':ready?'Balık oltada!':'Balık bekleniyor…'}</p>
          <progress className="my-2 w-full" value={s.elapsed} max={s.wait} aria-label="Balıkçılık ilerlemesi"/>
          <button type="button" data-testid="fish-reel" disabled={!ready||p.paused||!!p.fishingReason} onClick={p.onReel} className="mr-2 rounded bg-teal-800 px-2 py-2 disabled:opacity-40">Oltayı çek</button>
          <button type="button" onClick={p.onCancel} className="underline">Oltayı topla</button></>}
        <div className="mt-2 grid grid-cols-2 gap-1">{(Object.keys(FISH) as FishId[]).map(id=><span key={id}>{FISH[id]} · {log.catches[id]}</span>)}</div>
      </section>
      <section className="rounded border border-white/10 p-2">
        <p className="font-semibold text-teal-200">Su altı keşfi</p>
        <p className="my-1 text-slate-300">Koy yakınında kamerayla dalış yap. WASD ile hareket et, Q/E ile derinliği değiştir. 1,5–12 m derinlikte gözlem kaydet.</p>
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={p.onDive} className="rounded bg-slate-700 px-2 py-2">Dalış kamerası</button>
          <button type="button" disabled={!p.diving} onClick={()=>p.onDepth(-1)} className="rounded bg-slate-700 px-2 py-2 disabled:opacity-40">Derine</button>
          <button type="button" disabled={!p.diving} onClick={()=>p.onDepth(1)} className="rounded bg-slate-700 px-2 py-2 disabled:opacity-40">Yukarı</button>
          <button type="button" onClick={p.onSurface} className="rounded bg-slate-700 px-2 py-2">Yüzeye dön</button>
          <button type="button" onClick={p.onReturnBoat} className="rounded bg-slate-700 px-2 py-2">Tekneye dön</button>
        </div>
        <div className="mt-1 flex flex-wrap gap-1" aria-label="Dalış hareketi">
          {([[1,0,'İleri'],[-1,0,'Geri'],[0,-1,'Sol'],[0,1,'Sağ']] as const).map(([f,r,label])=><button key={label} type="button" disabled={!p.diving||p.paused} onClick={()=>p.onMove(f,r)} className="rounded bg-slate-700 px-2 py-2 disabled:opacity-40">{label}</button>)}
        </div>
        {p.diving&&p.depth!==undefined&&<p className="mt-1 text-teal-200">Kamera derinliği · {Math.max(0,p.depth).toFixed(1)} m</p>}
        <button type="button" data-testid="dive-survey" disabled={!p.diveName} onClick={p.onSurvey} className="mt-2 rounded bg-teal-800 px-2 py-2 disabled:opacity-40">Gözlemi kaydet</button>
        <p className="my-1">{p.diveName??'Keşif için bir koya yaklaş ve uygun derinliğe in.'}</p>
        <p>Keşfedilen su altı alanı · {log.surveyed.length}</p>
        {log.surveyed.map(id=><p key={id} className="text-teal-300">✓ {p.layout.pois.find(x=>x.id===id)?.name??id}</p>)}
      </section>
      <p className="text-slate-400">Rahatlatıcı oyun aktivitesi; gerçek balıkçılık veya dalış simülasyonu değildir. XP ve para yok.</p>
    </div>}
  </div>;
}
