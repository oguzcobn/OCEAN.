import { damenProfile, isDamenId } from './DamenFleet';
import {FEEDER} from './ContainerFeederProfile';
import { PATROL } from './PatrolVesselProfile';
import type { HarborNavigation } from '../game/world/HarborNavigation';
import * as THREE from 'three';
import { AtmosphereSystem } from './AtmosphereSystem';
import { AudioSystem } from './AudioSystem';
import { distancePan } from './AudioDynamics';
import { BuoyancyPhysics } from './BuoyancyPhysics';
import { MEGAYACHT } from './MegaYachtProfile';
import { SUPERYACHT } from './SuperYachtProfile';
import { TUGBOAT } from './TugboatProfile';
import { FISHING_VESSEL } from './FishingVesselProfile';
import { SAILING_YACHT } from './SailingYachtProfile';
import { MOTOR_YACHT } from './MotorYachtProfile';
import { CameraController } from './CameraController';
import { probeWebGPU } from './FFTCompute';
import { FoamSimulation } from './FoamSimulation';
import { HullSpraySystem } from './HullSpraySystem';
import { MarineEcosystem, type EcosystemHabitat } from './MarineEcosystem';
import { DolphinWaterEvent, MarineWildlifeSystem } from './MarineWildlifeSystem';
import { NavigationBuoySystem } from './NavigationBuoySystem';
import { OceanGeometry } from './OceanGeometry';
import { PerformanceManager, detectSoftwareWebGL } from './PerformanceManager';
import {
  DEFAULT_SEA_STATE,
  QUALITY_PROFILES,
  blendSeaState,
  sanitizeSeaState,
} from './SeaStatePresets';
import { ScreenSpaceWeatherSystem } from './ScreenSpaceWeatherSystem';
import { UnderwaterRenderer } from './UnderwaterRenderer';
import { ValidationTools } from './ValidationTools';
import { WakeSimulation } from './WakeSimulation';
import { WakeFieldOriginUniform, WakeTurbulenceField } from './WakeTurbulenceField';
import { WaterMaterial } from './WaterMaterial';
import { WaveCascades } from './WaveCascades';
import { WeatherSystem } from './WeatherSystem';
import { seaStateSettled } from './WeatherDynamics';
import { WindFieldController } from './WindFieldController';
import {
  AudioSettings,
  CameraMode,
  CameraSettings,
  DiagnosticsSnapshot,
  EngineGameSystem,
  EngineRenderContext,
  QualityLevel,
  SeaConditionSample,
  SeaStateParameters,
  TimeOfDayClockState,
  ValidationReport,
  VesselControlsState,
  VesselId,
  VesselTelemetry,
  WaveSample,
  WindFieldConfig,
  WindSample,
} from './types';

const _camFwd = new THREE.Vector3();
const _boatFwd = new THREE.Vector3();
const _boatRight = new THREE.Vector3();
const _sternPos = new THREE.Vector3();
const _transomOffset = new THREE.Vector3();
const _tempSample: WaveSample = {
  displacement: new THREE.Vector3(),
  height: 0,
  normal: new THREE.Vector3(0, 1, 0),
  velocity: new THREE.Vector3(),
  jacobian: 1,
};
const _wakeFieldMeta: WakeFieldOriginUniform = {
  originX: 0,
  originZ: 0,
  worldSize: 64,
  invWorldSize: 1 / 64,
  texelSize: 1 / 256,
  signedMode: 1,
};
const _diagWindSample: WindSample = {
  velocity: new THREE.Vector3(),
  speed: 0,
  directionDeg: 0,
  gustFactor: 1,
};

const SEA_HISTORY_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const SEA_HISTORY_MAX_POINTS = 620;

const ZODIAC_CHASE_CONFIG = {
  back: 8.6,
  side: 1.8,
  height: 2.65,
  lookAhead: 4.5,
  lookY: 0.65,
};

const LAUNCH_CHASE_CONFIG = {
  back: 10.6,
  side: 2.35,
  height: 3.15,
  lookAhead: 5.5,
  lookY: 0.78,
};

const CARGO_CHASE_CONFIG = {
  back: 46.0,
  side: 14.5,
  height: 14.5,
  lookAhead: 12.0,
  lookY: 3.8,
};

/**
 * OCEAN. — Pure Photorealistic Ocean Simulation & Peaceful Zen Boating Engine.
 * Exposes public wave query API:
 *   - getWaterHeight(x, z, time?)
 *   - getWaterNormal(x, z, time?)
 *   - getWaterVelocity(x, z, time?)
 *   - getWaterDisplacement(x, z, time?)
 *   - getSeaState()
 *   - setSeaState(parameters)
 */
export class OceanEngine {
  harbor: (() => HarborNavigation | null) | undefined;
  // Optional game-layer policy; no effect in ZEN, laboratory or legacy QA.
  careerPolicy?: { allowVessel: (id: VesselId) => boolean; selected: (id: VesselId) => void; power: (id: VesselId) => number; active: () => boolean };
  public restoreCareerVessel(id:VesselId): boolean {
    if(!this.careerPolicy?.active() || !this.careerPolicy.allowVessel(id))return false;
    const nav=this.harbor?.();
    let x=0,z=0;
    if(nav?.blocked(x,z,0,id)){
      let found=false;
      for(let r=100;r<=1000&&!found;r+=100)for(let i=0;i<16&&!found;i++){
        const a=i*Math.PI/8,px=r*Math.sin(a),pz=r*Math.cos(a);
        if(!nav.blocked(px,pz,0,id)){x=px;z=pz;found=true;}
      }
      if(!found)return false;
    }
    this.buoyancy.setSelectedVessel(id);
    this.buoyancy.placeZodiac(new THREE.Vector3(x,0,z),0,this.getWaterHeight(x,z));
    this.buoyancy.zodiac.active=true;this.buoyancy.zodiac.mesh.visible=true;
    this.vesselControls={...this.vesselControls,selectedVesselId:id,vesselVisible:true,drivingVessel:true,chaseCamera:true,throttle:0,rudder:0,cruiseEnabled:false,tugManual:false,tugPortPower:0,tugStarboardPower:0};
    this.cameraController.resetChaseOrbit(.2,.08,1);
    return true;
  }
  audioHarbor?: (x: number, z: number) => { x: number; z: number } | null;
  private harborAngles = new THREE.Euler(0,0,0,'YXZ');
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private performanceManager: PerformanceManager;
  private cascades: WaveCascades;
  private foam: FoamSimulation;
  private oceanGeometry: OceanGeometry;
  private waterMaterial: WaterMaterial;
  private atmosphere: AtmosphereSystem;
  private weather: WeatherSystem;
  private screenWeather: ScreenSpaceWeatherSystem;
  private underwater: UnderwaterRenderer;
  private buoyancy: BuoyancyPhysics;
  private navBuoys: NavigationBuoySystem;
  private wildlife: MarineWildlifeSystem;
  private ecosystem: MarineEcosystem;
  public ecosystemHabitat?: () => EcosystemHabitat | null;
  private hullSpray: HullSpraySystem;
  private wakes: WakeSimulation;
  private wakeField: WakeTurbulenceField;
  private cameraController: CameraController;
  public readonly windField: WindFieldController;
  public readonly audio: AudioSystem;

  private currentSeaState: SeaStateParameters;
  private targetSeaState: SeaStateParameters;
  private isBlendingSeaState = false;
  private spectrumUpdateCooldown = 0;

  private qualityLevel: QualityLevel;
  private webGpuAvailable = false;
  private webGpuDevice: GPUDevice | null = null;
  private supports512FFT = false;

  private vesselControls: VesselControlsState = {
    selectedVesselId: 'zodiac',
    vesselVisible: true,
    drivingVessel: true,
    chaseCamera: true,
    cruiseEnabled: false,
    cruiseThrottle: 0.42,
    throttle: 0,
    rudder: 0,
    seawaterDensity: 1025,
  };

  private simTime = 0;
  private lastPerfNow = 0;
  private frameHandle: number | null = null;
  private frameSync: WebGLSync | null = null;
  private appliedWidth = 0;
  private appliedHeight = 0;
  private appliedPixelRatio = 0;
  private readonly startupAt = performance.now();
  private firstFrameSubmittedMs: number | null = null;
  private renderedFrames = 0;
  private lastSimulationCpuMs: number | null = null;
  private lastRenderSubmitCpuMs: number | null = null;
  private disposed = false;
  private contextLost = false;
  private wildlifeAudioCooldown = 0;
  private resizeObserver: ResizeObserver;

  private onDiagnosticsCallback?: (
    diag: DiagnosticsSnapshot,
    telemetry: VesselTelemetry,
    clock: TimeOfDayClockState,
    seaHistory: SeaConditionSample[]
  ) => void;
  private diagAccum = 0;
  private seaHistory: SeaConditionSample[] = [];
  private lastSeaHistorySampleMs = 0;

  /** Adım 1 kancası: dışarıdan (oyun katmanı) tick döngüsüne sistem eklemek için. */
  private gameSystems: Set<EngineGameSystem> = new Set();

  constructor(
    container: HTMLElement,
    onDiagnostics?: (
      diag: DiagnosticsSnapshot,
      telemetry: VesselTelemetry,
      clock: TimeOfDayClockState,
      seaHistory: SeaConditionSample[]
    ) => void
  ) {
    this.container = container;
    this.onDiagnosticsCallback = onDiagnostics;

    const isSoftwareGl = detectSoftwareWebGL();
    this.performanceManager = new PerformanceManager(isSoftwareGl);
    this.qualityLevel = this.performanceManager.getRecommendedDefaultQuality();
    const profile = QUALITY_PROFILES[this.qualityLevel];

    this.currentSeaState = { ...DEFAULT_SEA_STATE };
    this.targetSeaState = { ...DEFAULT_SEA_STATE };

    // 1. Initialize Renderer (HDR linear light + ACES Filmic tone mapping + software-GL guard)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.currentSeaState.exposure;
    this.renderer.shadowMap.enabled = !isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initialScale = this.performanceManager.getEffectiveRenderScale(profile.renderScale);
    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.appliedWidth = Math.max(1, container.clientWidth || window.innerWidth);
    this.appliedHeight = Math.max(1, container.clientHeight || window.innerHeight);
    this.appliedPixelRatio = dpr * initialScale;
    this.renderer.setDrawingBufferSize(this.appliedWidth, this.appliedHeight, this.appliedPixelRatio);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss/restoration resilience
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // 2. Scene & Photographic Camera
    this.scene = new THREE.Scene();
    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.15, 35000);

    // 3. Ocean & Zen Vessel Subsystems
    this.atmosphere = new AtmosphereSystem(this.scene, this.renderer, isSoftwareGl);
    this.cascades = new WaveCascades(this.renderer, profile.fftSize, this.currentSeaState, false);
    this.foam = new FoamSimulation(this.renderer, Math.min(256, profile.fftSize));
    this.waterMaterial = new WaterMaterial();
    this.oceanGeometry = new OceanGeometry(
      this.waterMaterial.material,
      profile.clipmapGridSize,
      profile.clipmapRings
    );
    this.waterMaterial.setLodOverlapRanges(this.oceanGeometry.lodOverlapRanges);
    this.scene.add(this.oceanGeometry.group);

    this.weather = new WeatherSystem(this.scene, profile.maxParticles);
    this.screenWeather = new ScreenSpaceWeatherSystem(this.scene, profile.maxParticles);
    this.underwater = new UnderwaterRenderer(this.scene, profile.maxParticles);
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.buoyancy = new BuoyancyPhysics(this.scene, maxAniso);
    this.navBuoys = new NavigationBuoySystem(this.scene, maxAniso);
    this.wildlife = new MarineWildlifeSystem(this.scene);
    this.ecosystem = new MarineEcosystem(this.scene);
    this.hullSpray = new HullSpraySystem(
      this.scene,
      Math.max(1200, Math.min(2400, profile.maxParticles))
    );
    this.wakes = new WakeSimulation();
    this.wakeField = new WakeTurbulenceField(
      this.renderer,
      profile.fftSize >= 256 ? 256 : 192,
      64.0
    );
    this.windField = new WindFieldController(this.currentSeaState);
    this.audio = new AudioSystem();

    this.cameraController = new CameraController(
      this.camera,
      this.renderer.domElement,
      () => this.vesselControls.vesselVisible && this.vesselControls.drivingVessel
    );

    // Evaluate initial GPU FFT frame so frame 0 renders live golden-hour swells immediately
    this.cascades.evaluate(0.1, this.currentSeaState.choppiness);
    const initWave = this.cascades.sampleWaveAt(
      0,
      0,
      0.1,
      this.currentSeaState.choppiness,
      _tempSample
    );
    this.buoyancy.placeZodiac(
      new THREE.Vector3(0, 0, 0),
      THREE.MathUtils.degToRad(244),
      initWave.height
    );
    this.navBuoys.update(
      0.016,
      0.1,
      this.currentSeaState.sunElevation,
      this.queryWaterHeight,
      this.queryWaterNormal
    );
    this.recordSeaConditionSample(true);

    // Frame the Zodiac RIB in serene three-quarter chase view toward the golden sun path
    this.cameraController.resetChaseOrbit(0.20, 0.08, 1.0);
    this.cameraController.snapChaseCamera(
      this.buoyancy.zodiac.position,
      this.buoyancy.zodiac.quaternion,
      initWave.height,
      ZODIAC_CHASE_CONFIG
    );

    // Pre-warm shaders on hardware GPUs
    if (!isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Async WebGPU hardware capability probe
    void probeWebGPU().then((probe) => {
      if (this.disposed) {
        probe.device?.destroy();
        return;
      }
      this.webGpuAvailable = probe.supported;
      this.webGpuDevice = probe.device;
      this.supports512FFT = probe.supports512FFT && !isSoftwareGl;
      if (probe.supported && probe.device) {
        void probe.device.lost.then(() => {
          this.webGpuAvailable = false;
          this.webGpuDevice = null;
        });
      }
    });

    // Responsive ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Start a single loop. Do not render hidden tabs or lost contexts.
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.scheduleNextFrame();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.audio?.setRenderBlocked(true);
    this.cancelScheduledFrame();
    this.resetFrameClock();
  };

  private handleContextRestored = () => {
    if (this.disposed) return;
    this.contextLost = false;
    this.audio?.setRenderBlocked(document.hidden);
    this.cascades.updateSpectrumIfNeeded(this.currentSeaState, true);
    this.appliedPixelRatio = 0;
    this.handleResize();
    this.resetFrameClock();
    this.scheduleNextFrame();
  };

  private resetFrameClock(): void {
    this.lastPerfNow = 0;
    this.performanceManager.resetFrameHistory();
  }

  private handleVisibilityChange = () => {
    if (this.disposed) return;
    this.audio?.setRenderBlocked(document.hidden || this.contextLost);
    if (document.hidden) this.cancelScheduledFrame();
    this.resetFrameClock();
    if (!document.hidden) this.scheduleNextFrame();
  };

  private handleResize(): void {
    if (this.disposed || this.contextLost) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const profile = QUALITY_PROFILES[this.qualityLevel];
    const scale = this.performanceManager.getEffectiveRenderScale(profile.renderScale);
    const dpr = this.performanceManager.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const ratio = dpr * scale;
    if (w === this.appliedWidth && h === this.appliedHeight && ratio === this.appliedPixelRatio) return;
    if (this.camera.aspect !== w / h) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    // One buffer resize, not setPixelRatio followed by setSize (two reallocations).
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this.appliedWidth = w;
    this.appliedHeight = h;
    this.appliedPixelRatio = ratio;
  }

  private canRender(): boolean {
    return !this.disposed && !this.contextLost && !document.hidden;
  }

  private releaseFrameSync(): void {
    if (!this.frameSync) return;
    const sync = this.frameSync;
    this.frameSync = null;
    // A lost context has already invalidated its sync objects.
    if (!this.contextLost) (this.renderer.getContext() as WebGL2RenderingContext).deleteSync(sync);
  }

  private cancelScheduledFrame(): void {
    if (this.frameHandle !== null) {
      if (this.performanceManager.isSoftwareGl) window.clearTimeout(this.frameHandle);
      else window.cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.releaseFrameSync();
  }

  private afterDraw(): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.frameSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      this.frameHandle = null;
      if (!this.canRender()) { this.releaseFrameSync(); return; }
      const state = this.frameSync ? gl.getSyncParameter(this.frameSync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameHandle = window.setTimeout(poll, 6);
      } else {
        this.releaseFrameSync();
        this.frameHandle = window.setTimeout(this.tick, 80);
      }
    };
    this.frameHandle = window.setTimeout(poll, 6);
  }

  private scheduleNextFrame(): void {
    if (!this.canRender() || this.frameHandle !== null) return;
    if (this.performanceManager.isSoftwareGl) this.afterDraw();
    else this.frameHandle = window.requestAnimationFrame(this.tick);
  }

  private tick = (): void => {
    this.frameHandle = null;
    if (!this.canRender()) return;
    const now = performance.now();
    const rawDtMs = this.lastPerfNow > 0 ? now - this.lastPerfNow : null;
    this.lastPerfNow = now;
    const realDt = rawDtMs === null ? 1 / 60 : Math.min(0.05, Math.max(0.001, rawDtMs / 1000));
    if (rawDtMs !== null && this.performanceManager.recordFrame(rawDtMs)) this.handleResize();

    const simulationStart = performance.now();
    this.stepSimulation(realDt);
    const submitStart = performance.now();
    this.renderer.render(this.scene, this.camera);
    const submitted = performance.now();
    this.lastSimulationCpuMs = submitStart - simulationStart;
    this.lastRenderSubmitCpuMs = submitted - submitStart;
    this.renderedFrames++;
    if (this.firstFrameSubmittedMs === null) this.firstFrameSubmittedMs = submitted - this.startupAt;
    this.scheduleNextFrame();
  };

  private stepSimulation(realDt: number): void {
    // 1. Smoothly blend sea-state preset transitions or advance automated diurnal clock
    if (this.isBlendingSeaState) {
      const alpha = 1.0 - Math.exp(-realDt * 2.1);
      this.currentSeaState = blendSeaState(this.currentSeaState, this.targetSeaState, alpha);

      if (seaStateSettled(this.currentSeaState, this.targetSeaState)) {
        this.currentSeaState = { ...this.targetSeaState };
        this.isBlendingSeaState = false;
      }

      this.windField.syncFromSeaState(this.currentSeaState);

      this.spectrumUpdateCooldown -= realDt;
      if (this.spectrumUpdateCooldown <= 0 || !this.isBlendingSeaState) {
        this.cascades.updateSpectrumIfNeeded(this.currentSeaState);
        this.spectrumUpdateCooldown = 0.22;
      }
      this.atmosphere.syncFromSeaState(this.currentSeaState, false);
    } else {
      this.atmosphere.advanceClock(realDt, this.currentSeaState);
    }

    const simDt = realDt * this.currentSeaState.simulationSpeed;
    this.simTime += simDt;

    // 2. GPU FFT Evaluation across all 3 disjoint cascades
    this.cascades.evaluate(this.simTime, this.currentSeaState.choppiness);

    // 3. Persistent Advected GPU Foam Simulation
    this.foam.update(this.cascades, this.currentSeaState, simDt);

    // 4. Zodiac RIB Buoyancy Physics, Zen Cruise, Hull Sea Spray & Kelvin Wakes
    const helmKeys = this.cameraController.getHelmKeys();
    const brakeEngaged =
      this.vesselControls.vesselVisible &&
      this.vesselControls.drivingVessel &&
      this.cameraController.isSpacePressed();

    // Pressing Space smoothly disengages Zen Cruise so the boat drifts to rest
    if(brakeEngaged && this.vesselControls.selectedVesselId==='tugboat'){this.vesselControls.tugPortPower=0;this.vesselControls.tugStarboardPower=0;this.vesselControls.throttle=0;this.vesselControls.rudder=0;}
    if (brakeEngaged && this.vesselControls.cruiseEnabled) {
      this.vesselControls.cruiseEnabled = false;
    }

    const activeControls: VesselControlsState = {
      ...this.vesselControls,
      throttle:
        Math.abs(helmKeys.throttle) > 0.01
          ? helmKeys.throttle
          : this.vesselControls.throttle,
      rudder:
        Math.abs(helmKeys.rudder) > 0.01
          ? helmKeys.rudder
          : this.vesselControls.rudder,
    };

    const waveSampler = (x: number, z: number, out?: WaveSample) =>
      this.cascades.sampleWaveAt(x, z, this.simTime, this.currentSeaState.choppiness, out);

    this.cameraController.getHorizontalForward(_camFwd);
    this.buoyancy.syncVisibility(activeControls, this.camera.position, _camFwd, waveSampler);

    const boat = this.buoyancy.zodiac;
    const navigation = boat.active ? this.harbor?.() : null;
    if(activeControls.selectedVesselId==='tugboat' && navigation?.mooredSite){this.vesselControls.tugPortPower=0;this.vesselControls.tugStarboardPower=0;this.vesselControls.throttle=0;this.vesselControls.rudder=0;this.vesselControls.cruiseEnabled=false;}
    const startX = boat.position.x, startZ = boat.position.z;
    const startYaw = navigation ? this.harborAngles.setFromQuaternion(boat.quaternion,'YXZ').y : 0;
    const powerLimit=this.careerPolicy?.power(activeControls.selectedVesselId)??1;
    const effectiveThrottle = this.buoyancy.step(
      (this.careerPolicy?.active() || activeControls.selectedVesselId === 'sloop' || activeControls.selectedVesselId === 'fishing_vessel' || activeControls.selectedVesselId === 'tugboat' || activeControls.selectedVesselId === 'superyacht' || activeControls.selectedVesselId === 'mega_yacht' || activeControls.selectedVesselId === 'patrol_vessel' || activeControls.selectedVesselId === 'container_feeder' || isDamenId(activeControls.selectedVesselId)) ? simDt : realDt,
      waveSampler,
      activeControls,
      this.currentSeaState,
      brakeEngaged || (activeControls.selectedVesselId==='tugboat' && !!navigation?.mooredSite),
      this.windField,
      this.simTime, powerLimit
    );

    navigation?.resolve(boat,activeControls.selectedVesselId,startX,startZ,startYaw);

    // Compute vessel forward/right orientation first so wildlife, wakes & fluid field stay phase-locked
    if (this.buoyancy.zodiac.active) {
      _boatFwd.set(0, 0, 1).applyQuaternion(this.buoyancy.zodiac.quaternion);
      _boatFwd.y = 0;
      if (_boatFwd.lengthSq() > 1e-4) _boatFwd.normalize();
      else _boatFwd.set(0, 0, 1);

      _boatRight.set(1, 0, 0).applyQuaternion(this.buoyancy.zodiac.quaternion);
      _boatRight.y = 0;
      if (_boatRight.lengthSq() > 1e-4) _boatRight.normalize();
      else _boatRight.set(1, 0, 0);
    }

    // 4a. Living Marine & Sky Wildlife (coastal gulls + breaching dolphin pod)
    //     Runs BEFORE wakeField & hullSpray so dolphin ripples, plunge craters & splash crowns render same-frame
    this.wildlifeAudioCooldown = Math.max(0, this.wildlifeAudioCooldown - realDt);
    this.wildlife.update(
      realDt,
      this.simTime,
      this.buoyancy.zodiac.active ? this.buoyancy.zodiac.position : this.camera.position,
      this.buoyancy.zodiac.active ? _boatFwd : null,
      this.queryWaterHeight,
      this.handleWildlifeSplash,
      this.handleWildlifeWaterEvent,
      this.queryWaterNormal,
      this.atmosphere.sunDirection,
      this.atmosphere.sunColor,
      this.underwater.isUnderwater
    );
    const dolphinImpulses = this.wildlife.getFluidImpulses();

    // Compute exact vessel transom world pose, live wave height & Kelvin wake + white foam spray
    if (this.buoyancy.zodiac.active) {
      const isCargo = this.vesselControls.selectedVesselId === 'cargo_ship';
      const isLaunch = this.vesselControls.selectedVesselId === 'mahogany_launch';
      // Exact local transom waterline position (-2.06 m Zodiac, -3.05 m Launch, -17.85 m Cargo Ship)
      const transomZ = damenProfile(this.vesselControls.selectedVesselId) ? damenProfile(this.vesselControls.selectedVesselId)!.transom : this.vesselControls.selectedVesselId === 'container_feeder' ? FEEDER.transom : this.vesselControls.selectedVesselId === 'patrol_vessel' ? PATROL.transom : this.vesselControls.selectedVesselId === 'mega_yacht' ? MEGAYACHT.transom : this.vesselControls.selectedVesselId === 'superyacht' ? SUPERYACHT.transom : this.vesselControls.selectedVesselId === 'tugboat' ? TUGBOAT.transom : this.vesselControls.selectedVesselId === 'fishing_vessel' ? FISHING_VESSEL.transom : this.vesselControls.selectedVesselId === 'sloop' ? SAILING_YACHT.transom : this.vesselControls.selectedVesselId === 'motor_yacht' ? MOTOR_YACHT.transom : isCargo ? -17.85 : isLaunch ? -3.05 : -2.06;
      _transomOffset.set(0, -0.02, transomZ).applyQuaternion(this.buoyancy.zodiac.quaternion);
      _sternPos.copy(this.buoyancy.zodiac.position).add(_transomOffset);

      const transomWave = waveSampler(_sternPos.x, _sternPos.z, _tempSample);
      const transomWaveSteepness =
        Math.hypot(transomWave.normal.x, transomWave.normal.z) /
        Math.max(0.25, transomWave.normal.y);

      const speedMs = Math.hypot(
        this.buoyancy.zodiac.linearVelocity.x,
        this.buoyancy.zodiac.linearVelocity.z
      );

      // Update procedural Kelvin V-wake trail & continuous near-transom anchor
      this.wakes.update(
        realDt,
        true,
        _sternPos,
        _boatFwd,
        speedMs,
        transomWave.height,
        this.currentSeaState.significantWaveHeight,
        effectiveThrottle
      );

      // Update dynamic GPU fluid wake-turbulence field coupled to FFT wave cascades + dolphin impulses
      this.wakeField.update(
        realDt,
        this.simTime,
        this.cascades,
        this.currentSeaState,
        true,
        this.buoyancy.zodiac.position,
        _boatFwd,
        this.buoyancy.zodiac.linearVelocity,
        damenProfile(this.vesselControls.selectedVesselId) ? damenProfile(this.vesselControls.selectedVesselId)!.length/2 - .1 : this.vesselControls.selectedVesselId === 'container_feeder' ? 74.9 : this.vesselControls.selectedVesselId === 'patrol_vessel' ? 24.9 : this.vesselControls.selectedVesselId === 'mega_yacht' ? 39.9 : this.vesselControls.selectedVesselId === 'superyacht' ? 17.45 : this.vesselControls.selectedVesselId === 'tugboat' ? 13.9 : this.vesselControls.selectedVesselId === 'fishing_vessel' ? 8.9 : isCargo ? 17.5 : isLaunch ? 3.1 : 2.4,
        damenProfile(this.vesselControls.selectedVesselId) ? damenProfile(this.vesselControls.selectedVesselId)!.beam/2 : this.vesselControls.selectedVesselId === 'container_feeder' ? 12 : this.vesselControls.selectedVesselId === 'patrol_vessel' ? 4.5 : this.vesselControls.selectedVesselId === 'mega_yacht' ? 6.9 : this.vesselControls.selectedVesselId === 'superyacht' ? 3.8 : this.vesselControls.selectedVesselId === 'tugboat' ? 6.5 : this.vesselControls.selectedVesselId === 'fishing_vessel' ? 2.7 : isCargo ? 4.2 : isLaunch ? 1.05 : 0.96,
        effectiveThrottle,
        activeControls.drivingVessel ? activeControls.rudder : 0,
        this.buoyancy.getRelativeHeaveVelocity(),
        dolphinImpulses
      );

      // Emit GPU-instanced white foam spray & rooster-tail behind the transom
      this.hullSpray.emitTransomWakeSpray(
        realDt,
        this.simTime,
        _sternPos,
        _boatFwd,
        _boatRight,
        speedMs,
        effectiveThrottle,
        activeControls.drivingVessel ? activeControls.rudder : 0,
        transomWave.height,
        transomWaveSteepness,
        this.currentSeaState
      );
    } else {
      this.wakes.update(
        realDt,
        false,
        this.buoyancy.zodiac.position,
        _boatFwd,
        0,
        0,
        this.currentSeaState.significantWaveHeight,
        0
      );
      this.wakeField.update(
        realDt,
        this.simTime,
        this.cascades,
        this.currentSeaState,
        false,
        this.camera.position,
        _boatFwd,
        this.buoyancy.zodiac.linearVelocity,
        2.4,
        0.96,
        0,
        0,
        0,
        dolphinImpulses
      );
    }

    // GPU-Instanced Sea Spray (wave-crest impacts via getWaterHeight + seaState + transom wake)
    const slamIntensity = this.hullSpray.update(
      realDt,
      this.simTime,
      this.currentSeaState,
      this.atmosphere.sunDirection,
      this.atmosphere.sunColor,
      this.underwater.isUnderwater,
      this.buoyancy.buildSplashProbes(waveSampler),
      this.queryWaterHeight
    );
    if (slamIntensity > 0.18 && simDt > 0) {
      this.audio.playSplash(slamIntensity);
    }

    // 4b. Persistent Navigation Buoys (queries getWaterHeight & getWaterNormal directly)
    this.navBuoys.update(
      realDt,
      this.simTime,
      this.currentSeaState.sunElevation,
      this.queryWaterHeight,
      this.queryWaterNormal
    );

    // (4a. Wildlife already updated above prior to WakeTurbulenceField & HullSpraySystem)

    // 5. Camera update (serene interactive chase orbit or free exploration)
    const surfAtCam = this.cascades.sampleWaveAt(
      this.camera.position.x,
      this.camera.position.z,
      this.simTime,
      this.currentSeaState.choppiness,
      _tempSample
    );

    const chaseActive =
      this.vesselControls.vesselVisible &&
      this.vesselControls.chaseCamera;

    const activeChaseConfig = damenProfile(this.vesselControls.selectedVesselId) ? damenProfile(this.vesselControls.selectedVesselId)!.chase : this.vesselControls.selectedVesselId === 'container_feeder' ? FEEDER.chase : this.vesselControls.selectedVesselId === 'patrol_vessel' ? PATROL.chase : this.vesselControls.selectedVesselId === 'mega_yacht' ? MEGAYACHT.chase : this.vesselControls.selectedVesselId === 'superyacht' ? SUPERYACHT.chase : this.vesselControls.selectedVesselId === 'tugboat' ? TUGBOAT.chase : this.vesselControls.selectedVesselId === 'fishing_vessel' ? FISHING_VESSEL.chase : this.vesselControls.selectedVesselId === 'sloop' ? SAILING_YACHT.chase : this.vesselControls.selectedVesselId === 'motor_yacht' ? MOTOR_YACHT.chase :
      this.vesselControls.selectedVesselId === 'cargo_ship'
        ? CARGO_CHASE_CONFIG
        : this.vesselControls.selectedVesselId === 'mahogany_launch'
          ? LAUNCH_CHASE_CONFIG
          : ZODIAC_CHASE_CONFIG;

    this.cameraController.update(
      realDt,
      this.simTime,
      surfAtCam.height,
      chaseActive ? this.buoyancy.zodiac.mesh.position : null,
      chaseActive ? this.buoyancy.zodiac.mesh.quaternion : null,
      this.currentSeaState.waterDepth,
      chaseActive ? activeChaseConfig : undefined
    );

    // 6. Camera-Centered Clipmap Snapping + Per-Tile AABB Frustum Culling
    const maxAmp = Math.max(
      0.5,
      this.currentSeaState.significantWaveHeight + this.currentSeaState.swellHeight
    );
    this.oceanGeometry.updateForCamera(this.camera, maxAmp);

    // 7. Atmosphere, Sky Dome & Lighting Synchronization
    this.atmosphere.update(this.currentSeaState, this.camera.position, this.simTime);
    this.renderer.toneMappingExposure = this.currentSeaState.exposure;

    // 8. Underwater Transition, Caustics, God Rays & Seabed
    const profile = QUALITY_PROFILES[this.qualityLevel];
    this.underwater.update(
      this.scene,
      this.camera.position,
      surfAtCam.height,
      this.cascades,
      this.currentSeaState,
      this.atmosphere.sunDirection,
      this.atmosphere.sunColor,
      profile.causticsEnabled,
      profile.godRaysEnabled,
      this.simTime
    );

    // 8b. Living Marine Ecosystem (after camera & underwater state are current)
    this.ecosystem.update(this.ecosystemHabitat?.() ?? null, this.wildlife.isVisible(),
      this.underwater.isUnderwater, this.camera.position.x, this.camera.position.z,
      this.simTime, this.queryWaterHeight, this.getActiveBoatPosition());

    // 9. Weather Particles (World-Space Spray/Rain + Screen-Space Rain & Fog Overlay)
    this.weather.update(
      this.camera.position,
      this.camera.quaternion,
      this.currentSeaState,
      this.atmosphere.sunColor,
      this.underwater.isUnderwater,
      this.simTime,
      simDt
    );
    this.screenWeather.update(
      realDt,
      this.simTime,
      this.camera,
      this.currentSeaState,
      this.atmosphere.sunColor,
      this.underwater.isUnderwater
    );

    // 10. Water Shader Material Uniforms & Zodiac Cockpit Interior Water Cutout
    this.waterMaterial.update(
      this.cascades,
      this.foam.getFoamTexture(),
      this.foam.foamDetailTexture,
      this.currentSeaState,
      this.atmosphere.sunDirection,
      this.atmosphere.moonDirection,
      this.atmosphere.sunColor,
      this.wakes.getWakePoints(),
      this.underwater.isUnderwater,
      this.simTime,
      this.wakes.getTransomState()
    );
    this.waterMaterial.setWakeTurbulenceField(
      this.wakeField.getTexture(),
      this.wakeField.getUniformMeta(_wakeFieldMeta),
      true
    );
    this.waterMaterial.setCausticsSync(this.underwater.getCausticsSync());
    const hullCutoutMode: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 = isDamenId(this.vesselControls.selectedVesselId) ? 12 : this.vesselControls.selectedVesselId === 'container_feeder' ? 11 : this.vesselControls.selectedVesselId === 'patrol_vessel' ? 10 : this.vesselControls.selectedVesselId === 'mega_yacht' ? 9 : this.vesselControls.selectedVesselId === 'superyacht' ? 8 : this.vesselControls.selectedVesselId === 'tugboat' ? 7 : this.vesselControls.selectedVesselId === 'fishing_vessel' ? 6 : this.vesselControls.selectedVesselId === 'sloop' ? 5 : this.vesselControls.selectedVesselId === 'motor_yacht' ? 4 :
      this.vesselControls.selectedVesselId === 'cargo_ship'
        ? 3
        : this.vesselControls.selectedVesselId === 'mahogany_launch'
          ? 2
          : 1;
    this.waterMaterial.setHullCutouts(
      this.buoyancy.zodiac.active,
      this.buoyancy.zodiac.mesh,
      hullCutoutMode,
      damenProfile(this.vesselControls.selectedVesselId)?.spec
    );

    // 11. Procedural Ocean & Gentle Outboard Soundscape
    const camToBoatDist = this.camera.position.distanceTo(this.buoyancy.zodiac.position);
    const camPos = this.camera.position;
    const q = this.camera.quaternion;
    const rightX = 1 - 2 * (q.y*q.y + q.z*q.z), rightZ = 2 * (q.x*q.z - q.w*q.y);
    const harborSound = this.audio.settings.enabled ? this.audioHarbor?.(camPos.x,camPos.z) : null;
    const harborDx = harborSound ? harborSound.x - camPos.x : 0, harborDz = harborSound ? harborSound.z - camPos.z : 0;
    this.audio.update(
      realDt,
      this.currentSeaState,
      this.camera.position.y - surfAtCam.height,
      this.underwater.isUnderwater,
      this.buoyancy.zodiac.active ? effectiveThrottle : 0,
      camToBoatDist,
      { vessel: activeControls.selectedVesselId, boatActive: boat.active,
        boatPan: distancePan(boat.position.x-camPos.x,boat.position.z-camPos.z,rightX,rightZ),
        harborDistance: harborSound ? Math.hypot(harborDx,harborDz) : Infinity,
        harborPan: distancePan(harborDx,harborDz,rightX,rightZ), paused: simDt <= 0 }
    );

    // 12. Throttled Diagnostics, 10-Minute Sea History & Telemetry Callback (~4 Hz)
    this.recordSeaConditionSample(false);
    this.diagAccum += realDt;
    if (this.onDiagnosticsCallback && this.diagAccum >= 0.25) {
      this.diagAccum = 0;
      const effectiveScale = this.performanceManager.getEffectiveRenderScale(profile.renderScale);
      const diag = this.performanceManager.getSnapshot(
        this.renderer,
        this.webGpuAvailable && this.cascades.fft.supported
          ? 'WebGPU Compute + WebGL2 Render'
          : this.cascades.fft.backendLabel,
        this.webGpuAvailable,
        this.cascades.fft.size,
        effectiveScale,
        this.oceanGeometry.culledTileCount,
        this.oceanGeometry.totalTileCount,
        this.camera.position.y - surfAtCam.height,
        this.underwater.isUnderwater
      );
      const telemetry = this.buoyancy.getTelemetry();
      telemetry.nearestBuoy = this.navBuoys.getNearestBuoyInfo(
        this.buoyancy.zodiac.position.x,
        this.buoyancy.zodiac.position.z
      );
      this.onDiagnosticsCallback(
        diag,
        telemetry,
        this.atmosphere.getClockState(),
        this.seaHistory
      );
    }

    // 13. Adım 1 kancası: oyun katmanı sistemleri (GameModeManager, SaveManager vb.)
    if (this.gameSystems.size > 0) {
      for (const system of this.gameSystems) {
        system.update(realDt);
      }
    }
  }

  /**
   * Computes live meteorological wind speed, combined significant wave height, and
   * composite storm intensity index (0-100%) and appends to the 10-minute rolling buffer.
   */
  private recordSeaConditionSample(force: boolean): void {
    const nowMs = Date.now();
    const minIntervalMs = force ? 250 : 1000;
    if (!force && this.lastSeaHistorySampleMs > 0 && nowMs - this.lastSeaHistorySampleMs < minIntervalMs) {
      return;
    }
    if (force && this.lastSeaHistorySampleMs > 0 && nowMs - this.lastSeaHistorySampleMs < minIntervalMs) {
      // Update latest sample in-place when parameters change rapidly within 250ms
      const last = this.seaHistory[this.seaHistory.length - 1];
      if (last) {
        const computed = this.computeCurrentSeaCondition(nowMs);
        last.timestampMs = computed.timestampMs;
        last.windSpeedMs = computed.windSpeedMs;
        last.waveHeightM = computed.waveHeightM;
        last.stormIntensityPct = computed.stormIntensityPct;
        this.lastSeaHistorySampleMs = nowMs;
        return;
      }
    }

    this.lastSeaHistorySampleMs = nowMs;
    this.seaHistory.push(this.computeCurrentSeaCondition(nowMs));

    const cutoffMs = nowMs - SEA_HISTORY_WINDOW_MS;
    while (
      this.seaHistory.length > 2 &&
      (this.seaHistory[0].timestampMs < cutoffMs || this.seaHistory.length > SEA_HISTORY_MAX_POINTS)
    ) {
      this.seaHistory.shift();
    }
  }

  private computeCurrentSeaCondition(timestampMs: number): SeaConditionSample {
    const s = this.currentSeaState;
    const probePos = this.buoyancy.zodiac.active
      ? this.buoyancy.zodiac.position
      : this.camera.position;
    const wind = this.windField.sampleWindAt(
      probePos.x,
      10,
      probePos.z,
      this.simTime,
      _diagWindSample
    );
    const windSpeedMs = Math.max(0, Number.isFinite(wind.speed) ? wind.speed : s.windSpeed);
    const waveHeightM = Math.max(
      0,
      Math.hypot(s.significantWaveHeight, s.swellHeight)
    );

    // Composite meteorological storm intensity (0..100%) weighted across wind force, sea height, rain & cloud/mist cover
    const windNorm = THREE.MathUtils.clamp((windSpeedMs - 1.5) / 26.5, 0, 1);
    const waveNorm = THREE.MathUtils.clamp((waveHeightM - 0.2) / 6.8, 0, 1);
    const rainNorm = THREE.MathUtils.clamp(s.rainIntensity, 0, 1);
    const skyNorm = THREE.MathUtils.clamp(s.cloudCoverage * 0.65 + s.seaMist * 0.35, 0, 1);
    const stormIntensityPct = THREE.MathUtils.clamp(
      (windNorm * 0.42 + waveNorm * 0.28 + rainNorm * 0.18 + skyNorm * 0.12) * 100,
      0,
      100
    );

    return {
      timestampMs,
      windSpeedMs,
      waveHeightM,
      stormIntensityPct,
    };
  }

  public getSeaConditionHistory(): SeaConditionSample[] {
    return this.seaHistory;
  }

  public clearSeaConditionHistory(): SeaConditionSample[] {
    this.seaHistory = [];
    this.lastSeaHistorySampleMs = 0;
    this.recordSeaConditionSample(true);
    return this.seaHistory;
  }

  // ===========================================================================
  // PUBLIC WAVE QUERY API
  // ===========================================================================

  private queryWaterHeight = (x: number, z: number, time?: number): number =>
    this.getWaterHeight(x, z, time);

  private queryWaterNormal = (
    x: number,
    z: number,
    time?: number,
    out?: THREE.Vector3
  ): THREE.Vector3 => this.getWaterNormal(x, z, time, out);

  private handleWildlifeSplash = (x: number, y: number, z: number, intensity: number): void => {
    this.hullSpray.emitPointSplash(x, y, z, intensity);
  };

  private handleWildlifeWaterEvent = (ev: DolphinWaterEvent): void => {
    this.hullSpray.emitDolphinInteraction(
      ev.kind,
      ev.x,
      ev.y,
      ev.z,
      ev.vx,
      ev.vy,
      ev.vz,
      ev.intensity,
      this.simTime
    );

    if (
      this.currentSeaState.simulationSpeed > 0 &&
      this.wildlifeAudioCooldown <= 0 &&
      (ev.kind === 'plunge_entry' || ev.kind === 'nose_emerge' || ev.kind === 'tail_slap')
    ) {
      const dx = ev.x - this.camera.position.x;
      const dy = ev.y - this.camera.position.y;
      const dz = ev.z - this.camera.position.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 58) {
        const distAtten = THREE.MathUtils.clamp(1.0 - dist / 58, 0.08, 1.0);
        const kindGain = ev.kind === 'plunge_entry' ? 0.65 : ev.kind === 'tail_slap' ? 0.48 : 0.42;
        const soundInt = THREE.MathUtils.clamp(ev.intensity * kindGain * distAtten, 0.10, 0.72);
        const q = this.camera.quaternion;
        this.audio.playSplash(soundInt, distancePan(dx,dz,1-2*(q.y*q.y+q.z*q.z),2*(q.x*q.z-q.w*q.y)));
        this.wildlifeAudioCooldown = 0.28;
      }
    }
  };

  public setCoast(texture: THREE.Texture | null, origin: THREE.Vector2, span: number) {
    const u = this.waterMaterial.material.uniforms;
    u.uCoast.value = texture;
    u.uCoastSpan.value = texture ? span : 0;
    if (texture) u.uCoastOrigin.value.copy(origin);
  }

  private coastalScale(x: number, z: number): number {
    const u = this.waterMaterial.material.uniforms;
    const span = u.uCoastSpan.value;
    if (!span) return 1;
    const a = (x-u.uCoastOrigin.value.x)/span, b = (z-u.uCoastOrigin.value.y)/span;
    const edge = Math.min(a,b,1-a,1-b);
    if (edge <= 0) return 1;
    const {width:n, data} = u.uCoast.value.image;
    const fx = a*n-.5, fy = b*n-.5, i = Math.floor(fx), j = Math.floor(fy);
    const at = (ix:number, iy:number) => data[Math.min(n-1,Math.max(0,iy))*n+Math.min(n-1,Math.max(0,ix))]*32/255;
    const lerp = THREE.MathUtils.lerp;
    const d = lerp(lerp(at(i,j),at(i+1,j),fx-i),lerp(at(i,j+1),at(i+1,j+1),fx-i),fy-j);
    return lerp(.18,1,THREE.MathUtils.smoothstep(lerp(32,d,THREE.MathUtils.smoothstep(edge,0,.12)),0,Math.max(2,3*this.currentSeaState.significantWaveHeight)));
  }

  public getWaterHeight(x: number, z: number, time = this.simTime): number {
    return this.cascades.sampleWaveAt(x, z, time, this.currentSeaState.choppiness, _tempSample).height * this.coastalScale(x,z);
  }

  public getWaterNormal(
    x: number,
    z: number,
    time = this.simTime,
    out?: THREE.Vector3
  ): THREE.Vector3 {
    const sample = this.cascades.sampleWaveAt(
      x,
      z,
      time,
      this.currentSeaState.choppiness,
      _tempSample
    );
    const k = this.coastalScale(x,z);
    sample.normal.set(sample.normal.x*k,sample.normal.y,sample.normal.z*k).normalize();
    if (out) {
      return out.copy(sample.normal);
    }
    return sample.normal.clone();
  }

  public getWaterVelocity(
    x: number,
    z: number,
    time = this.simTime,
    out?: THREE.Vector3
  ): THREE.Vector3 {
    const sample = this.cascades.sampleWaveAt(
      x,
      z,
      time,
      this.currentSeaState.choppiness,
      _tempSample
    );
    if (out) {
      return out.copy(sample.velocity).multiplyScalar(this.coastalScale(x,z));
    }
    return sample.velocity.clone().multiplyScalar(this.coastalScale(x,z));
  }

  public getWaterDisplacement(x: number, z: number, time = this.simTime): THREE.Vector3 {
    return this.cascades.sampleWaveAt(x, z, time, this.currentSeaState.choppiness).displacement.multiplyScalar(this.coastalScale(x,z));
  }

  public sampleWindAt(x: number, y: number, z: number, time = this.simTime): WindSample {
    return this.windField.sampleWindAt(x, y, z, time, {
      velocity: new THREE.Vector3(),
      speed: 0,
      directionDeg: 0,
      gustFactor: 1,
    });
  }

  public getWindFieldConfig(): WindFieldConfig {
    return this.windField.getConfig();
  }

  public updateWindField(patch: Partial<WindFieldConfig>): {
    windConfig: WindFieldConfig;
    seaState: SeaStateParameters;
  } {
    const seaPatch = this.windField.updateConfig(patch);
    if (seaPatch) {
      this.setSeaState(seaPatch, false);
    }
    this.recordSeaConditionSample(true);
    return {
      windConfig: this.windField.getConfig(),
      seaState: this.getSeaState(),
    };
  }

  public getWeatherTransition() {
    return { active: this.isBlendingSeaState, current: { ...this.currentSeaState }, target: { ...this.targetSeaState } };
  }

  /** Current (not target) time multiplier for world traffic. */
  public getVesselTelemetry() { return this.buoyancy.getTelemetry(); }

  public getSimulationSpeed(): number { return this.currentSeaState.simulationSpeed; }

  public getSeaState(): SeaStateParameters {
    return { ...this.targetSeaState };
  }

  public setSeaState(parameters: Partial<SeaStateParameters>, smooth = true): void {
    const merged = sanitizeSeaState({ ...this.targetSeaState, ...parameters });
    this.targetSeaState = merged;
    const hasManualSunAngles =
      ('sunElevation' in parameters || 'sunAzimuth' in parameters) && !('timeOfDay' in parameters);
    if (!smooth) {
      this.currentSeaState = { ...merged };
      this.isBlendingSeaState = false;
      this.windField.syncFromSeaState(this.currentSeaState);
      this.cascades.updateSpectrumIfNeeded(this.currentSeaState);
      if (hasManualSunAngles) {
        this.atmosphere.setAutoCycleEnabled(false);
        this.atmosphere.syncFromSeaState(this.currentSeaState, true);
      } else if ('timeOfDay' in parameters) {
        this.atmosphere.syncFromSeaState(this.currentSeaState, false);
      }
      this.recordSeaConditionSample(true);
    } else {
      this.isBlendingSeaState = true;
      this.spectrumUpdateCooldown = 0;
      this.atmosphere.syncFromSeaState(this.currentSeaState, false);
    }
  }

  public getTimeOfDayClock(): TimeOfDayClockState {
    return this.atmosphere.getClockState();
  }

  public setManualTimeOfDay(hours: number, pauseAutoClock = true): TimeOfDayClockState {
    const interp = this.atmosphere.setManualTimeOfDay(hours, pauseAutoClock);
    this.currentSeaState.timeOfDay = interp.hours;
    this.currentSeaState.sunElevation = interp.sunElevation;
    this.currentSeaState.sunAzimuth = interp.sunAzimuth;
    this.currentSeaState.exposure = interp.exposure;
    this.targetSeaState.timeOfDay = interp.hours;
    this.targetSeaState.sunElevation = interp.sunElevation;
    this.targetSeaState.sunAzimuth = interp.sunAzimuth;
    this.targetSeaState.exposure = interp.exposure;
    return this.atmosphere.getClockState();
  }

  public setAutoTimeOfDay(enabled: boolean): TimeOfDayClockState {
    this.atmosphere.setAutoCycleEnabled(enabled);
    return this.atmosphere.getClockState();
  }

  public setTimeOfDaySpeed(multiplier: number): TimeOfDayClockState {
    this.atmosphere.setCycleSpeedMultiplier(multiplier);
    return this.atmosphere.getClockState();
  }

  // ===========================================================================
  // CAMERA, QUALITY, ZEN VESSEL, AUDIO & VALIDATION CONTROLS
  // ===========================================================================

  public getCameraSettings(): CameraSettings {
    return { ...this.cameraController.settings };
  }

  public setCameraMode(mode: CameraMode): void {
    // Switching explicitly to Drone / Free-Flight / Cinema / Underwater releases chase lock
    this.vesselControls.chaseCamera = false;
    this.vesselControls.drivingVessel = false;
    this.vesselControls.tugPortPower=0;this.vesselControls.tugStarboardPower=0;
    this.cameraController.setMode(mode, this.currentSeaState.waterDepth);
  }

  public nudgeDiveCamera(forward:number,right:number,floorAt:(x:number,z:number)=>number): boolean {
    return this.getSimulationSpeed()>0 && this.cameraController.nudgeDive(forward,right,floorAt);
  }

  public setCameraHeight(height: number): void {
    this.cameraController.setHeight(height);
  }

  public setCameraFov(fov: number): void {
    this.cameraController.setFov(fov);
  }

  public setSubtleCameraMotion(enabled: boolean): void {
    this.cameraController.setSubtleMotion(enabled);
  }

  public resetCameraOrbit(): void {
    this.cameraController.resetChaseOrbit(0.20, 0.08, 1.0);
  }

  public getQualityLevel(): QualityLevel {
    return this.qualityLevel;
  }

  public canUseCinematic512(): boolean {
    return !this.performanceManager.isSoftwareGl && (this.supports512FFT || this.cascades.fft.supported);
  }

  public setQualityLevel(level: QualityLevel): void {
    if (level === this.qualityLevel) return;
    const resolvedLevel: QualityLevel =
      level === 'cinematic' && this.performanceManager.isSoftwareGl ? 'high' : level;
    if (resolvedLevel === this.qualityLevel) return;
    this.qualityLevel = resolvedLevel;
    this.performanceManager.resetFrameHistory(true);
    this.lastPerfNow = 0;
    const profile = QUALITY_PROFILES[resolvedLevel];

    if (profile.fftSize !== this.cascades.fft.size) {
      this.cascades.dispose();
      this.cascades = new WaveCascades(
        this.renderer,
        profile.fftSize,
        this.currentSeaState,
        this.webGpuAvailable
      );
      this.cascades.evaluate(this.simTime, this.currentSeaState.choppiness);
    }

    this.scene.remove(this.oceanGeometry.group);
    this.oceanGeometry.dispose();
    this.oceanGeometry = new OceanGeometry(
      this.waterMaterial.material,
      profile.clipmapGridSize,
      profile.clipmapRings
    );
    this.waterMaterial.setLodOverlapRanges(this.oceanGeometry.lodOverlapRanges);
    this.scene.add(this.oceanGeometry.group);

    this.handleResize();
  }

  public setDynamicRenderScale(enabled: boolean): void {
    this.performanceManager.setDynamicScaleEnabled(enabled);
    this.handleResize();
  }

  /** Measured render-loop intervals, not synthetic FPS or GPU timer results. */
  public getPerformanceReport() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return {
      ...this.performanceManager.getFrameMetrics(),
      quality: this.qualityLevel,
      softwareGl: this.performanceManager.isSoftwareGl,
      renderScale: this.performanceManager.getEffectiveRenderScale(QUALITY_PROFILES[this.qualityLevel].renderScale),
      renderWidth: size.x, renderHeight: size.y,
      renderedFrames: this.renderedFrames,
      firstFrameSubmittedMs: this.firstFrameSubmittedMs,
      lastSimulationCpuMs: this.lastSimulationCpuMs,
      lastRenderSubmitCpuMs: this.lastRenderSubmitCpuMs,
      gpuTimeMs: null,
      hidden: document.hidden, contextLost: this.contextLost,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  public getVesselControls(): VesselControlsState {
    return { ...this.vesselControls };
  }

  private yachtSelectionClear(id: VesselId): boolean {
    const nav=this.harbor?.(); if(!nav)return true;
    const boat=this.buoyancy.zodiac;
    if(boat.active)return !nav.blocked(boat.position.x,boat.position.z,this.harborAngles.setFromQuaternion(boat.quaternion,'YXZ').y,id);
    this.cameraController.getHorizontalForward(_camFwd);
    return !nav.blocked(this.camera.position.x+_camFwd.x*11,this.camera.position.z+_camFwd.z*11,Math.atan2(_camFwd.x,_camFwd.z),id);
  }

  public selectVessel(id: VesselId): boolean {
    if(this.careerPolicy?.active() && (!this.careerPolicy.allowVessel(id) || (id!==this.vesselControls.selectedVesselId && (this.getVesselTelemetry().speedKnots>1 || !this.yachtSelectionClear(id)))))return false;
    if ((id==='motor_yacht'||id==='sloop'||id==='fishing_vessel'||id==='tugboat'||id==='superyacht'||id==='mega_yacht'||id==='patrol_vessel'||id==='container_feeder'||isDamenId(id)) && !this.yachtSelectionClear(id)) return false;
    this.buoyancy.setSelectedVessel(id);
    this.vesselControls = {
      ...this.vesselControls,
      selectedVesselId: id,
      tugManual:false,tugPortPower:0,tugStarboardPower:0,tugPortAngle:0,tugStarboardAngle:0,
      ...((id==='motor_yacht'||id==='sloop'||id==='fishing_vessel'||id==='tugboat'||id==='superyacht'||id==='mega_yacht'||id==='patrol_vessel'||id==='container_feeder'||isDamenId(id)) ? {throttle:0,rudder:0,cruiseEnabled:false} : {}),
      vesselVisible: true,
      drivingVessel: true,
      chaseCamera: true,
    };
    this.cameraController.resetChaseOrbit(
      id === 'cargo_ship' ? 0.28 : 0.20,
      id === 'cargo_ship' ? 0.10 : 0.08,
      1.0
    );
    this.careerPolicy?.selected(id);
    return true;
  }

  public updateVesselControls(patch: Partial<VesselControlsState>): void {
    const target = patch.selectedVesselId ?? this.vesselControls.selectedVesselId;
    if(this.careerPolicy?.active() && (!this.careerPolicy.allowVessel(target) || patch.vesselVisible===false || (target!==this.vesselControls.selectedVesselId && (this.getVesselTelemetry().speedKnots>1 || !this.yachtSelectionClear(target)))))return;
    if ((target==='motor_yacht'||target==='sloop'||target==='fishing_vessel'||target==='tugboat'||target==='superyacht'||target==='mega_yacht'||target==='patrol_vessel'||target==='container_feeder'||isDamenId(target)) && (patch.selectedVesselId!==undefined || (patch.vesselVisible===true && !this.vesselControls.vesselVisible)) && !this.yachtSelectionClear(target)) return;
    if (patch.selectedVesselId && patch.selectedVesselId !== this.vesselControls.selectedVesselId) {
      this.buoyancy.setSelectedVessel(patch.selectedVesselId);
    }
    const changed=target!==this.vesselControls.selectedVesselId;
    this.vesselControls = { ...this.vesselControls, ...patch };
    if(changed||patch.tugManual!==undefined||patch.vesselVisible===false||patch.drivingVessel===false){
      if(changed)this.vesselControls.tugManual=false;
      this.vesselControls.tugPortPower=0;this.vesselControls.tugStarboardPower=0;
      if(target==='tugboat'){this.vesselControls.throttle=0;this.vesselControls.rudder=0;this.vesselControls.cruiseEnabled=false;}
    }
    if(target==='tugboat'&&this.vesselControls.tugManual)this.vesselControls.cruiseEnabled=false;
    if(changed)this.careerPolicy?.selected(target);
    if (!this.vesselControls.vesselVisible) {
      this.vesselControls.drivingVessel = false;
      this.vesselControls.chaseCamera = false;
      this.vesselControls.cruiseEnabled = false;
      this.wakes.clear();
      this.wakeField.clear();
    } else if (patch.chaseCamera === true) {
      this.vesselControls.drivingVessel = true;
    }
  }

  public getNavigationBuoysVisible(): boolean {
    return this.navBuoys.isVisible();
  }

  public getNavigationBuoyCount(): number {
    return this.navBuoys.getBuoyCount();
  }

  public setNavigationBuoysVisible(visible: boolean): void {
    this.navBuoys.setVisible(visible);
  }

  public getEcosystemStats() { return this.ecosystem.getStats(); }

  public getMarineWildlifeVisible(): boolean {
    return this.wildlife.isVisible();
  }

  public setMarineWildlifeVisible(visible: boolean): void {
    this.wildlife.setVisible(visible);
  }

  public async toggleAudio(): Promise<AudioSettings> {
    if (!this.audio.settings.enabled || this.audio.settings.muted || this.audio.getStats().contextState !== 'running') {
      this.audio.setRenderBlocked(document.hidden || this.contextLost);
      await this.audio.enable();
    } else {
      this.audio.setMuted(!this.audio.settings.muted);
    }
    return { ...this.audio.settings };
  }

  public setAudioVolume(vol: number): void {
    this.audio.setVolume(vol);
  }

  public runValidationSuite(): ValidationReport {
    return ValidationTools.runFullSuite(
      this.currentSeaState,
      this.cascades,
      this.buoyancy,
      this.simTime
    );
  }

  /** Renders synchronously right before capturing PNG data URL */
  public captureScreenshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  /**
   * Adım 1 kancası: dış oyun katmanından tick döngüsüne bir sistem ekler.
   * Her sistem, her karede stepSimulation sonunda gerçek dt ile çağrılır.
   * Okyanus motorunun (FFT, köpük, buoyancy, shader) kendisine dokunmaz.
   */
  public addSystem(system: EngineGameSystem): void {
    this.gameSystems.add(system);
  }

  public removeSystem(system: EngineGameSystem): void {
    this.gameSystems.delete(system);
  }

  /** Adım 2: salt-okunur render bağlamı (sahne, kamera, atmosfer renkleri). Motor durumunu değiştirmez. */
  public getActiveBoatPosition(): Readonly<THREE.Vector3> | null {
    return this.buoyancy.zodiac.active ? this.buoyancy.zodiac.position : null;
  }

  public getRenderContext(): EngineRenderContext {
    return {
      scene: this.scene,
      camera: this.camera,
      horizonColor: this.atmosphere.horizonColor,
      sunDirection: this.atmosphere.sunDirection,
      sunColor: this.atmosphere.sunColor,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.gameSystems.clear();
    this.cancelScheduledFrame();
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.cameraController.dispose();
    this.audio.dispose();
    this.cascades.dispose();
    this.foam.dispose();
    this.wakeField.dispose();
    this.oceanGeometry.dispose();
    this.waterMaterial.dispose();
    this.atmosphere.dispose();
    this.weather.dispose();
    this.screenWeather.dispose();
    this.underwater.dispose();
    this.buoyancy.dispose();
    this.navBuoys.dispose();
    this.ecosystem.dispose();
    this.wildlife.dispose();
    this.hullSpray.dispose();
    this.webGpuDevice?.destroy();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
