import { economy, otherSite } from '../game/CareerEconomy';
import { useState, type ReactNode } from 'react';
import type { SaveGame } from '../game/types';
import type { WorldLayout } from '../game/world/types';
import type { Berth } from '../game/world/structures/types';
import { EXPEDITIONS, REGION_COVES, availableExpedition, expeditionProgress, expeditionTarget, canTakeExpeditionPhoto, distanceTo, bearingTo, type ExpeditionId } from '../game/ExpeditionMissions';

interface Props {
  layout: WorldLayout; save: SaveGame; boat: { x:number; z:number } | null;
  activities?: ReactNode;
  economyPanel?: ReactNode;
  berths: Berth[]; onAccept: () => void;
  onExpedition: (id: ExpeditionId) => void; onAbandon: () => void; onPhoto: () => void;
}
const tasks = {
  available: 'Fener keşfi', survey: 'Fenerin 350 m yakınına git',
  pickup: 'İkmal yükünü almak için marinaya bağlan',
  delivery: 'Yükü teslim etmek için ikmal iskelesine bağlan',
  complete: 'Fener keşfi ve ikmal seferi tamamlandı',
};

export function VoyageJournal({layout,save,boat,berths,onAccept,onExpedition,onAbandon,onPhoto,activities,economyPanel}: Props) {
  const [open,setOpen] = useState(false);
  const [selected,setSelected] = useState('');
  const [showMissions,setShowMissions] = useState(false);
  const pois = layout.pois.filter(p=>p.kind!=='island');
  const { discoveries,mission } = save.journal;
  const progress = expeditionProgress(save);
  const optionalTarget = expeditionTarget(save,layout);
  const legacyObjective = mission==='survey' ? 'lighthouse' : mission==='pickup' ? 'marina' : mission==='delivery' ? 'supply_landing' : '';
  const contract=economy(save)?.contract;
  const contractSite=contract&&(contract.loaded?otherSite(contract.origin):contract.origin);
  const contractPoi=contractSite&&pois.find(p=>p.kind===(contractSite==='marina'?'marina':'supply_landing'));
  const objective = contractPoi?.id || optionalTarget?.id || legacyObjective;
  const validSelected = pois.some(p=>p.id===selected) ? selected : '';
  const poi = pois.find(p=>p.id===(validSelected || objective));
  const discoveredCount = pois.filter(p=>discoveries.includes(p.id)).length;
  const matchingBerths = poi && poi.id!==contractPoi?.id && (poi.kind==='marina' || poi.kind==='supply_landing') ? berths.filter(b=>b.site===(poi.kind==='marina'?'marina':'supply')) : [];
  const target = matchingBerths.reduce<Berth | undefined>((best,b)=> !best || (boat && distanceTo(boat,b)<distanceTo(boat,best)) ? b : best,undefined) ?? poi;
  let bearing = '';
  if (target && boat) {
    const metres=distanceTo(boat,target);
    bearing = bearingTo(boat,target)+'° · '+
      (metres>=1000 ? (metres/1000).toFixed(1)+' km' : Math.round(metres)+' m');
  }
  const size = 2.1*Math.max(1,...layout.islands.map(i=>Math.max(Math.abs(i.x),Math.abs(i.z))+i.radius),Math.abs(boat?.x??0),Math.abs(boat?.z??0));
  return <section onKeyDown={e=>e.stopPropagation()} aria-label="Seyir defteri" className="fixed left-3 top-12 z-30 max-w-[calc(100vw-1.5rem)] text-xs text-slate-100">
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}
      className="rounded-lg border border-white/20 bg-slate-950/90 px-3 py-2">Seyir defteri · {discoveredCount}/{pois.length}</button>
    {!open && poi && <div className="mt-1 w-fit rounded-lg bg-slate-950/85 px-2 py-1">{poi.name} · {bearing}</div>}
    {open && <div className="mt-1 max-h-[65dvh] w-72 max-w-full overflow-auto rounded-xl border border-white/20 bg-slate-950/95 p-3">
      <svg viewBox={[-size/2,-size/2,size,size].join(' ')} className="h-36 w-full rounded-lg bg-sky-950" role="img" aria-label="Seyir krokisi, kuzey yukarıda">
        {layout.islands.flatMap(i=>i.blobs.map((b,j)=><circle key={i.id+j} cx={b.x} cy={-b.z} r={b.radius} fill="#486e65"/>))}
        {pois.map(p=><circle key={p.id} cx={p.x} cy={-p.z} r={size*.012} fill={p.id===poi?.id?'#fbbf24':discoveries.includes(p.id)?'#5eead4':'#cbd5e1'}/>)}
        {boat && target && <line x1={boat.x} y1={-boat.z} x2={target.x} y2={-target.z} stroke="#fbbf24" strokeWidth={size*.003} strokeDasharray={`${size*.012} ${size*.007}`}/>}
        {boat && <circle cx={boat.x} cy={-boat.z} r={size*.016} fill="white" stroke="#0ea5e9" strokeWidth={size*.005}/>}
      </svg>
      {save.mode==='career' && <div className="my-3 border-b border-white/15 pb-3">
        <p className="text-teal-300">Kaptan · Seviye {save.career?.level??1} · {save.career?.xp??0} XP</p>
        <p className="my-1">{tasks[mission]}</p>
        {mission==='available' && <button className="rounded bg-teal-800 px-3 py-2" onClick={()=>{setSelected('');onAccept();}}>Fener görevini al</button>}
        {legacyObjective && <button className="underline" onClick={()=>setSelected(legacyObjective)}>Ana görev hedefini göster</button>}
      </div>}
      <div className="my-2 border-b border-white/15 pb-2">
        <button type="button" aria-expanded={showMissions} className="w-full rounded bg-slate-800 px-2 py-2 text-left" onClick={()=>setShowMissions(v=>!v)}>İsteğe bağlı görevler · {progress.completed.length}/3</button>
        {progress.active && <div className="mt-2 rounded bg-teal-950/80 p-2" data-testid="expedition-active">
          <p className="font-semibold text-teal-200">{EXPEDITIONS[progress.active].title}</p>
          <p className="my-1">{progress.active==='island_hopping' ? `${progress.visited.length}/${REGION_COVES.length} koy ziyaret edildi` : progress.active==='return_cargo' ? (progress.loaded?'Yük gemide · marinaya bağlan':'İkmal iskelesine bağlan') : 'Fenerin 350 m yakınında fotoğraf çek'}</p>
          {optionalTarget && <button type="button" className="mr-2 underline" onClick={()=>setSelected('')}>Görev hedefine odaklan</button>}
          {progress.active==='lighthouse_photo' && <button type="button" disabled={!canTakeExpeditionPhoto(save,layout,boat)} className="my-1 block rounded bg-teal-800 px-2 py-2 disabled:opacity-40" onClick={onPhoto}>Fotoğraf çek</button>}
          <button type="button" className="text-slate-300 underline" onClick={()=>{onAbandon();setSelected('');}}>Görevi bırak</button>
        </div>}
        {showMissions && <div className="space-y-2 pt-2">
          {(Object.keys(EXPEDITIONS) as ExpeditionId[]).map(id=>{
            const task=EXPEDITIONS[id], completed=progress.completed.includes(id), available=availableExpedition(id,layout);
            return <div key={id} className="rounded border border-white/10 p-2">
              <p className="font-medium">{task.title}{completed?' · Tamamlandı':''}</p>
              <p className="my-1 text-slate-300">{task.description}{save.mode==='career'?` · ${task.xp} XP`:''}</p>
              {!completed && <button type="button" disabled={!!progress.active||!available} className="rounded bg-slate-700 px-2 py-1 disabled:opacity-40" data-testid={`expedition-${id}`} onClick={()=>{setSelected('');onExpedition(id);}}>{available?'Görevi al':'Bu dünyada mevcut değil'}</button>}
            </div>;
          })}
          {save.mode==='zen' && <p className="text-slate-400">Süre sınırı ve XP yok. Dilediğin zaman bırakabilirsin.</p>}
        </div>}
      </div>
      {economyPanel}
      {activities}
      <p className="mb-2 text-teal-200" data-testid="discovery-milestone">{discoveredCount===pois.length && pois.length>0?'Tüm noktalar keşfedildi':discoveredCount>=5?'Kıyı kâşifi':discoveredCount>0?'İlk keşif':'Yeni yolculuk'}</p>
      <label className="mt-2 block">Rota hedefi
        <select className="mt-1 block w-full rounded bg-slate-800 p-2" value={validSelected} onChange={e=>setSelected(e.target.value)}>
          <option value="">{objective?'Görev hedefi':'Hedef seç'}</option>
          {pois.map(p=><option key={p.id} value={p.id}>{discoveries.includes(p.id)?'✓ ':''}{p.name}</option>)}
        </select>
      </label>
      {poi && <p className="mt-2 text-amber-200">{poi.name} · {bearing}</p>}
      {contractPoi&&poi?.id===contractPoi.id&&<p className="mt-1 text-teal-300">Ticari servis alanı: hedefe 600 m içinde güvenli derin suda dur; iskeleye bağlanmak şart değil.</p>}
      {target && <p className="mt-1 text-slate-400">Kesikli çizgi kuş uçuşu yönüdür; güvenli deniz rotası değildir.</p>}
    </div>}
  </section>;
}
