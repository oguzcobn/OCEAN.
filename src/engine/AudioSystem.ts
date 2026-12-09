import type { AudioSettings, SeaStateParameters, VesselId } from './types';
import {audioTargets,clamp,noiseLoop,wavePhase,MAX_SPLASH_VOICES,SPLASH_INTERVAL,type NoiseColor} from './AudioDynamics';

type Layer={gain:GainNode;filter:BiquadFilterNode;pan?:StereoPannerNode};
type SplashVoice={source:AudioBufferSourceNode;filter:BiquadFilterNode;gain:GainNode;pan?:StereoPannerNode};
export interface AudioScene {vessel:VesselId;boatActive:boolean;boatPan:number;harborDistance:number;harborPan:number;paused:boolean;}
const defaultScene:AudioScene={vessel:'zodiac',boatActive:true,boatPan:0,harborDistance:Infinity,harborPan:0,paused:false};
/** Procedural, gesture-gated Web Audio graph; no external sound assets. */
export class AudioSystem {
  public settings:AudioSettings={enabled:false,muted:false,volume:.6};
  private ctx:AudioContext|null=null;
  private master:GainNode|null=null;
  private bus:BiquadFilterNode|null=null;
  private limiter:DynamicsCompressorNode|null=null;
  private layers:Record<string,Layer>={};
  private sources:AudioBufferSourceNode[]=[];
  private motors:OscillatorNode[]=[];
  private nodes:AudioNode[]=[];
  private voices=new Set<SplashVoice>();
  private pink:AudioBuffer|null=null;
  private phase=0;
  private blocked=false;
  private paused=false;
  private disposed=false;
  private pending:Promise<boolean>|null=null;
  private lastSplash=-Infinity;
  private lastUpdate=-Infinity;
  private target:ReturnType<typeof audioTargets>|null=null;
  private keep<T extends AudioNode>(n:T):T{this.nodes.push(n);return n;}
  private buffer(ctx:AudioContext,sec:number,color:NoiseColor,seed:number){const n=Math.floor(ctx.sampleRate*sec),b=ctx.createBuffer(2,n,ctx.sampleRate);for(let ch=0;ch<2;ch++)b.getChannelData(ch).set(noiseLoop(n,Math.floor(ctx.sampleRate*.08),color,seed+ch*931));return b;}
  private layer(ctx:AudioContext,id:string,type:BiquadFilterType,hz:number,q:number,spatial=false):Layer{
    const filter=this.keep(ctx.createBiquadFilter());filter.type=type;filter.frequency.value=hz;filter.Q.value=q;
    const gain=this.keep(ctx.createGain());gain.gain.value=0;filter.connect(gain);
    const pan=spatial&&typeof ctx.createStereoPanner==='function'?this.keep(ctx.createStereoPanner()):undefined;
    if(pan)gain.connect(pan).connect(this.bus!);else gain.connect(this.bus!);
    return this.layers[id]={gain,filter,pan};
  }
  private loop(ctx:AudioContext,b:AudioBuffer,l:Layer,offset=0){const s=this.keep(ctx.createBufferSource());s.buffer=b;s.loop=true;s.connect(l.filter);this.sources.push(s);s.start(0,offset);}
  private build(ctx:AudioContext){
    this.master=this.keep(ctx.createGain());this.master.gain.value=0;
    this.bus=this.keep(ctx.createBiquadFilter());this.bus.type='lowpass';this.bus.frequency.value=18000;this.bus.Q.value=.707;
    this.limiter=this.keep(ctx.createDynamicsCompressor());this.limiter.threshold.value=-12;this.limiter.knee.value=15;this.limiter.ratio.value=8;this.limiter.attack.value=.008;this.limiter.release.value=.22;
    this.bus.connect(this.limiter).connect(this.master).connect(ctx.destination);
    const brown=this.buffer(ctx,6,'brown',1201),pink=this.buffer(ctx,5,'pink',1202),white=this.buffer(ctx,4,'white',1203);this.pink=pink;
    this.loop(ctx,brown,this.layer(ctx,'wave','lowpass',320,.707));
    this.loop(ctx,pink,this.layer(ctx,'foam','bandpass',1150,.7));
    this.loop(ctx,pink,this.layer(ctx,'wind','bandpass',420,2.4),1.3);
    this.loop(ctx,white,this.layer(ctx,'rain','highpass',2200,.707));
    this.loop(ctx,brown,this.layer(ctx,'under','lowpass',165,1.6),2.1);
    this.loop(ctx,pink,this.layer(ctx,'harbor','bandpass',730,1.1,true),2.6);
    const m=this.layer(ctx,'motor','lowpass',140,.707,true);
    for(const [type,hz] of [['triangle',54],['sine',27]] as const){const o=this.keep(ctx.createOscillator());o.type=type;o.frequency.value=hz;o.connect(m.filter);this.motors.push(o);o.start();}
  }
  public enable():Promise<boolean>{
    if(this.disposed)return Promise.resolve(false);
    if(this.pending)return this.pending;
    const work=this.enableInternal();this.pending=work;void work.then(()=>{if(this.pending===work)this.pending=null;});return work;
  }
  private async enableInternal():Promise<boolean>{
    try{
      if(!this.ctx){const C=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;if(!C)return false;const ctx=new C();this.ctx=ctx;this.build(ctx);}
      const ctx=this.ctx;if(ctx.state!=='running')await ctx.resume();
      if(this.disposed||this.ctx!==ctx)return false;
      if(ctx.state!=='running'){this.releaseGraph();this.settings.enabled=false;return false;}
      this.settings.enabled=true;this.settings.muted=false;this.applyMaster();return true;
    }catch{this.releaseGraph();this.settings.enabled=false;return false;}
  }
  public setMuted(muted:boolean){this.settings.muted=muted;this.applyMaster();}
  public setVolume(volume:number){this.settings.volume=clamp(volume,0,1,this.settings.volume);this.applyMaster();}
  public setRenderBlocked(blocked:boolean){if(this.blocked===blocked)return;this.blocked=blocked;this.applyMaster();}
  private masterTarget(){return this.settings.enabled&&!this.settings.muted&&!this.blocked&&!this.paused?this.settings.volume:0;}
  private applyMaster(){if(this.ctx&&this.master){const t=this.ctx.currentTime;this.master.gain.cancelScheduledValues(t);this.master.gain.setTargetAtTime(this.masterTarget(),t,.06);}}
  public update(dt:number,params:SeaStateParameters,altitude:number,underwater:boolean,motorThrottle=0,boatDistance=10,scene:AudioScene=defaultScene){
    if(this.paused!==scene.paused){this.paused=scene.paused;this.applyMaster();}
    if(!this.ctx||!this.settings.enabled||this.blocked||this.paused)return;
    this.phase=wavePhase(this.phase,dt,params.peakWavePeriod);
    const now=this.ctx.currentTime;if(now-this.lastUpdate<.04)return;this.lastUpdate=now;
    const t=audioTargets({windSpeed:params.windSpeed,waveHeight:params.significantWaveHeight,period:params.peakWavePeriod,foam:params.foamIntensity,rain:params.rainIntensity,altitude,underwater,throttle:motorThrottle,boatDistance,vessel:scene.vessel,boatPan:scene.boatPan,harborDistance:scene.harborDistance,harborPan:scene.harborPan,boatActive:scene.boatActive,phase:this.phase});this.target=t;
    const smooth=(p:AudioParam|undefined,v:number,tau=.12)=>{if(p){p.cancelScheduledValues(now);p.setTargetAtTime(v,now,tau);}};
    for(const [id,g] of Object.entries({wave:t.wave,foam:t.foam,wind:t.wind,rain:t.rain,under:t.under,motor:t.motor,harbor:t.harbor}))smooth(this.layers[id]?.gain.gain,g);
    smooth(this.layers.wave?.filter.frequency,t.waveHz);smooth(this.layers.wind?.filter.frequency,t.windHz);smooth(this.layers.under?.filter.frequency,t.underHz);
    smooth(this.layers.motor?.filter.frequency,t.motorFilter);smooth(this.motors[0]?.frequency,t.motorHz);smooth(this.motors[1]?.frequency,t.motorHz*.5);
    smooth(this.layers.motor?.pan?.pan,t.motorPan);smooth(this.layers.harbor?.pan?.pan,t.harborPan);smooth(this.bus?.frequency,t.busHz,.16);
  }
  public playSplash(intensity=.6,pan=0){
    const ctx=this.ctx;if(!ctx||!this.bus||!this.pink||!this.masterTarget()||ctx.state!=='running'||this.voices.size>=MAX_SPLASH_VOICES)return;
    const now=ctx.currentTime;if(now-this.lastSplash<SPLASH_INTERVAL)return;this.lastSplash=now;
    intensity=clamp(intensity);const dur=.26+intensity*.32;
    const source=ctx.createBufferSource();source.buffer=this.pink;
    const filter=ctx.createBiquadFilter();filter.type='bandpass';filter.frequency.setValueAtTime(920+intensity*650,now);filter.frequency.exponentialRampToValueAtTime(340,now+dur);filter.Q.value=.9;
    const gain=ctx.createGain();gain.gain.setValueAtTime(.001,now);gain.gain.linearRampToValueAtTime(.07+intensity*.18,now+.03);gain.gain.exponentialRampToValueAtTime(.0008,now+dur);
    const p=typeof ctx.createStereoPanner==='function'?ctx.createStereoPanner():undefined;source.connect(filter).connect(gain);if(p){p.pan.value=clamp(pan,-1,1);gain.connect(p).connect(this.bus);}else gain.connect(this.bus);
    const v:SplashVoice={source,filter,gain,pan:p};this.voices.add(v);source.onended=()=>this.removeVoice(v,false);source.start(now);source.stop(now+dur+.02);
  }
  private removeVoice(v:SplashVoice,stop:boolean){if(!this.voices.delete(v))return;v.source.onended=null;if(stop)try{v.source.stop();}catch{}for(const n of [v.source,v.filter,v.gain,v.pan])try{n?.disconnect();}catch{}}
  public getStats(){return {contextState:this.ctx?.state??'none',enabled:this.settings.enabled,muted:this.settings.muted,volume:this.settings.volume,renderBlocked:this.blocked,paused:this.paused,masterTarget:this.masterTarget(),loops:this.sources.length,oscillators:this.motors.length,voices:this.voices.size,target:this.target?{...this.target}:null,disposed:this.disposed};}
  private releaseGraph(){for(const v of [...this.voices])this.removeVoice(v,true);for(const s of [...this.sources,...this.motors])try{s.stop();}catch{}for(const n of this.nodes)try{n.disconnect();}catch{}this.sources=[];this.motors=[];this.nodes=[];this.layers={};this.pink=null;this.master=null;this.bus=null;this.limiter=null;this.lastSplash=-Infinity;this.lastUpdate=-Infinity;this.target=null;const ctx=this.ctx;this.ctx=null;if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});}
  public dispose(){if(this.disposed)return;this.disposed=true;this.settings.enabled=false;this.releaseGraph();}
}
