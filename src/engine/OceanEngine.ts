import * as THREE from 'three';
import { AtmosphereSystem } from './AtmosphereSystem';
import { AudioSystem } from './AudioSystem';
import { BuoyancyPhysics } from './BuoyancyPhysics';
import { CameraController } from './CameraController';
import { probeWebGPU } from './FFTCompute';
import { FoamSimulation } from './FoamSimulation';
import { HullSpraySystem } from './HullSpraySystem';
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
  private frameHandle = 0;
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
    this.renderer.setPixelRatio(dpr * initialScale);
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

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

    // Start simulation loop
    this.lastPerfNow = performance.now();
    this.scheduleNextFrame();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.cascades.updateSpectrumIfNeeded(this.currentSeaState, true);
  };

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const profile = QUALITY_PROFILES[this.qualityLevel];
    const scale = this.performanceManager.getEffectiveRenderScale(profile.renderScale);
    const dpr = this.performanceManager.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr * scale);
    this.renderer.setSize(w, h, false);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameHandle = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameHandle = window.setTimeout(cb, 80);
      }
    };
    this.frameHandle = window.setTimeout(poll, 6);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.performanceManager.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameHandle = window.requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDtMs = now - this.lastPerfNow;
    this.lastPerfNow = now;
    const realDt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));

    this.performanceManager.recordFrame(rawDtMs);

    if (!this.contextLost) {
      this.stepSimulation(realDt);
      this.renderer.render(this.scene, this.camera);
    }

    this.scheduleNextFrame();
  };

  private stepSimulation(realDt: number): void {
    // 1. Smoothly blend sea-state preset transitions or advance automated diurnal clock
    if (this.isBlendingSeaState) {
      const alpha = 1.0 - Math.exp(-realDt * 2.1);
      this.currentSeaState = blendSeaState(this.currentSeaState, this.targetSeaState, alpha);

      const windDirDelta = Math.abs(
        ((((this.currentSeaState.windDirection - this.targetSeaState.windDirection) % 360) + 540) %
          360) -
          180
      );
      const diff =
        Math.abs(this.currentSeaState.windSpeed - this.targetSeaState.windSpeed) +
        windDirDelta * 0.05 +
        Math.abs(this.currentSeaState.significantWaveHeight - this.targetSeaState.significantWaveHeight) +
        Math.abs(this.currentSeaState.sunElevation - this.targetSeaState.sunElevation) +
        Math.abs(this.currentSeaState.cloudCoverage - this.targetSeaState.cloudCoverage) +
        Math.abs(this.currentSeaState.rainIntensity - this.targetSeaState.rainIntensity) +
        Math.abs(this.currentSeaState.waterClarity - this.targetSeaState.waterClarity);

      if (diff < 0.015) {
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

    const effectiveThrottle = this.buoyancy.step(
      realDt,
      waveSampler,
      activeControls,
      this.currentSeaState,
      brakeEngaged,
      this.windField,
      this.simTime
    );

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
      const transomZ = isCargo ? -17.85 : isLaunch ? -3.05 : -2.06;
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
        isCargo ? 17.5 : isLaunch ? 3.1 : 2.4,
        isCargo ? 4.2 : isLaunch ? 1.05 : 0.96,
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
    if (slamIntensity > 0.18) {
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

    const activeChaseConfig =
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

    // 9. Weather Particles (World-Space Spray/Rain + Screen-Space Rain & Fog Overlay)
    this.weather.update(
      this.camera.position,
      this.camera.quaternion,
      this.currentSeaState,
      this.atmosphere.sunColor,
      this.underwater.isUnderwater,
      this.simTime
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
    const hullCutoutMode: 1 | 2 | 3 =
      this.vesselControls.selectedVesselId === 'cargo_ship'
        ? 3
        : this.vesselControls.selectedVesselId === 'mahogany_launch'
          ? 2
          : 1;
    this.waterMaterial.setHullCutouts(
      this.buoyancy.zodiac.active,
      this.buoyancy.zodiac.mesh,
      hullCutoutMode
    );

    // 11. Procedural Ocean & Gentle Outboard Soundscape
    const camToBoatDist = this.camera.position.distanceTo(this.buoyancy.zodiac.position);
    this.audio.update(
      realDt,
      this.currentSeaState,
      this.camera.position.y - surfAtCam.height,
      this.underwater.isUnderwater,
      this.buoyancy.zodiac.active ? effectiveThrottle : 0,
      camToBoatDist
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
        this.audio.playSplash(soundInt);
        this.wildlifeAudioCooldown = 0.28;
      }
    }
  };

  public getWaterHeight(x: number, z: number, time = this.simTime): number {
    return this.cascades.sampleWaveAt(x, z, time, this.currentSeaState.choppiness, _tempSample).height;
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
      return out.copy(sample.velocity);
    }
    return sample.velocity.clone();
  }

  public getWaterDisplacement(x: number, z: number, time = this.simTime): THREE.Vector3 {
    return this.cascades.sampleWaveAt(x, z, time, this.currentSeaState.choppiness).displacement;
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
    this.cameraController.setMode(mode, this.currentSeaState.waterDepth);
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
    this.qualityLevel = resolvedLevel;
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

  public getVesselControls(): VesselControlsState {
    return { ...this.vesselControls };
  }

  public selectVessel(id: VesselId): void {
    this.buoyancy.setSelectedVessel(id);
    this.vesselControls = {
      ...this.vesselControls,
      selectedVesselId: id,
      vesselVisible: true,
      drivingVessel: true,
      chaseCamera: true,
    };
    this.cameraController.resetChaseOrbit(
      id === 'cargo_ship' ? 0.28 : 0.20,
      id === 'cargo_ship' ? 0.10 : 0.08,
      1.0
    );
  }

  public updateVesselControls(patch: Partial<VesselControlsState>): void {
    if (patch.selectedVesselId && patch.selectedVesselId !== this.vesselControls.selectedVesselId) {
      this.buoyancy.setSelectedVessel(patch.selectedVesselId);
    }
    this.vesselControls = { ...this.vesselControls, ...patch };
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

  public getMarineWildlifeVisible(): boolean {
    return this.wildlife.isVisible();
  }

  public setMarineWildlifeVisible(visible: boolean): void {
    this.wildlife.setVisible(visible);
  }

  public async toggleAudio(): Promise<AudioSettings> {
    if (!this.audio.settings.enabled) {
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
    this.disposed = true;
    this.gameSystems.clear();
    window.cancelAnimationFrame(this.frameHandle);
    window.clearTimeout(this.frameHandle);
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
    this.wildlife.dispose();
    this.hullSpray.dispose();
    this.webGpuDevice?.destroy();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
