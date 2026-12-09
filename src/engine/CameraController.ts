import * as THREE from 'three';
import { CameraMode, CameraSettings } from './types';

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();
const _boatFwd = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();

/**
 * Professional photographic camera controller supporting:
 * - Water-Level (~2.1m above mean sea level, cinematic golden-hour vista)
 * - Drone (high aerial oceanography perspective)
 * - Free-Flight (WASD/QE + pointer drag + touch drag/pinch)
 * - Cinematic (slow sweeping low-altitude camera glide)
 * - Underwater (submerged perspective revealing Snell's window, caustics & god rays)
 * - Optional boat chase tracking when driving the test vessel
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public settings: CameraSettings;

  // Spherical orientation (yaw around Y, pitch around X)
  private yaw: number;
  private pitch: number;
  private targetYaw: number;
  private targetPitch: number;
  private targetPos = new THREE.Vector3();
  private hasActiveTransition = false;

  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPinchDist = 0;

  private keysPressed = new Set<string>();
  private keysJustPressed = new Set<string>();
  private domElement: HTMLElement;
  private cinematicAngle = 0;
  private isBoatDrivingFn: () => boolean;

  // Interactive orbit offsets & smoothed rig state when chase camera is tracking a vessel
  private isChaseActive = false;
  private chaseInitialized = false;
  private chaseOrbitYaw = 0.28;
  private targetChaseOrbitYaw = 0.28;
  private chaseOrbitPitch = 0.12;
  private targetChaseOrbitPitch = 0.12;
  private chaseZoom = 1.0;
  private targetChaseZoom = 1.0;
  private readonly chaseSmoothedFwd = new THREE.Vector3(0, 0, 1);
  private readonly chaseLookTarget = new THREE.Vector3();
  private chaseSmoothedBoatY = 0;
  private chaseSmoothedSurfY = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    isBoatDrivingFn: () => boolean
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.isBoatDrivingFn = isBoatDrivingFn;

    // Default launch perspective: ~2.1m above Mediterranean surface looking toward golden-hour sun path (azimuth 244 deg)
    this.settings = {
      mode: 'water-level',
      height: 2.1,
      fov: 46,
      subtleMotion: true,
      depthOfField: 0.15,
    };

    // Orient toward sun azimuth (~244 deg -> x = sin(244), z = cos(244)) with gentle horizon composition
    const initialYaw = THREE.MathUtils.degToRad(244) - Math.PI;
    this.yaw = initialYaw;
    this.targetYaw = initialYaw;
    this.pitch = -0.045;
    this.targetPitch = -0.045;

    this.camera.position.set(0, this.settings.height, 0);
    this.targetPos.copy(this.camera.position);
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();

    this.bindEvents();
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    // Cancel scripted transitions when user grabs camera directly
    this.hasActiveTransition = false;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sensitivity = 0.0032;
    if (this.isChaseActive) {
      this.targetChaseOrbitYaw -= dx * sensitivity * 1.15;
      this.targetChaseOrbitPitch = THREE.MathUtils.clamp(
        this.targetChaseOrbitPitch + dy * sensitivity * 0.9,
        -0.18,
        0.92
      );
      return;
    }

    this.targetYaw -= dx * sensitivity;
    this.targetPitch = THREE.MathUtils.clamp(
      this.targetPitch - dy * sensitivity,
      -Math.PI * 0.46,
      Math.PI * 0.46
    );
  };

  private onPointerUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.hasActiveTransition = false;
    if (this.isChaseActive) {
      const factor = Math.exp(Math.sign(e.deltaY) * 0.1);
      this.targetChaseZoom = THREE.MathUtils.clamp(this.targetChaseZoom * factor, 0.55, 2.35);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      this.setFov(this.settings.fov + e.deltaY * 0.03);
    } else {
      const deltaH = Math.sign(e.deltaY) * Math.max(0.35, Math.abs(this.targetPos.y) * 0.14);
      const nextY = THREE.MathUtils.clamp(this.targetPos.y + deltaH, -18, 220);
      this.targetPos.y = nextY;
      this.settings.height = nextY;
    }
  };

  private onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      this.lastPinchDist = Math.hypot(dx, dy);
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (this.lastPinchDist > 0) {
        const delta = this.lastPinchDist - dist;
        this.setFov(this.settings.fov + delta * 0.08);
      }
      this.lastPinchDist = dist;
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!e.repeat && !this.keysPressed.has(e.code)) {
      this.keysJustPressed.add(e.code);
    }
    this.keysPressed.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysPressed.delete(e.code);
  };

  private bindEvents(): void {
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: false });
    this.domElement.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.domElement.addEventListener('touchmove', this.onTouchMove, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  public setMode(mode: CameraMode, currentWaterDepth = 20): void {
    this.settings.mode = mode;
    this.hasActiveTransition = true;

    switch (mode) {
      case 'water-level':
        this.settings.height = 2.1;
        this.targetPos.set(this.camera.position.x, 2.1, this.camera.position.z);
        this.targetPitch = -0.045;
        this.setFov(46);
        break;
      case 'drone':
        this.settings.height = 38;
        this.targetPos.set(this.camera.position.x, 38, this.camera.position.z);
        this.targetPitch = -0.34;
        this.setFov(52);
        break;
      case 'free-flight':
        this.settings.height = Math.max(4.5, this.camera.position.y);
        this.targetPos.set(this.camera.position.x, this.settings.height, this.camera.position.z);
        this.setFov(56);
        break;
      case 'cinematic':
        this.settings.height = 5.5;
        this.targetPos.set(this.camera.position.x, 5.5, this.camera.position.z);
        this.targetPitch = -0.075;
        this.setFov(38);
        break;
      case 'underwater': {
        const diveDepth = -Math.min(Math.max(2.6, currentWaterDepth * 0.42), 6.5);
        this.settings.height = diveDepth;
        this.targetPos.set(this.camera.position.x, diveDepth, this.camera.position.z);
        this.targetPitch = 0.22; // Look slightly up toward Snell's window and sunlit waves
        this.setFov(62);
        break;
      }
    }
  }

  /** Small touch-friendly movement for the existing underwater camera only. */
  public nudgeDive(forward: number, right: number, floorAt: (x:number,z:number)=>number): boolean {
    if (this.settings.mode !== 'underwater' || this.isBoatDrivingFn() || !Number.isFinite(forward) || !Number.isFinite(right)) return false;
    const len = Math.hypot(forward,right); if (len < 1e-6 || len > 1.001) return false;
    const dx = 3*(-Math.sin(this.yaw)*forward+Math.cos(this.yaw)*right);
    const dz = 3*(-Math.cos(this.yaw)*forward-Math.sin(this.yaw)*right);
    for (const f of [0,1/3,2/3,1]) {
      const floor=floorAt(this.targetPos.x+dx*f,this.targetPos.z+dz*f);
      if(!Number.isFinite(floor)||this.targetPos.y-floor<.75) return false;
    }
    this.targetPos.x += dx; this.targetPos.z += dz; this.hasActiveTransition=false; return true;
  }

  public setHeight(h: number): void {
    const clamped = THREE.MathUtils.clamp(h, -18, 220);
    this.settings.height = clamped;
    this.targetPos.y = clamped;
  }

  public setFov(fov: number): void {
    this.settings.fov = THREE.MathUtils.clamp(fov, 24, 85);
  }

  public setSubtleMotion(enabled: boolean): void {
    this.settings.subtleMotion = enabled;
  }

  public resetChaseOrbit(yaw = 0.28, pitch = 0.12, zoom = 1.0): void {
    this.targetChaseOrbitYaw = yaw;
    this.targetChaseOrbitPitch = pitch;
    this.targetChaseZoom = zoom;
  }

  public snapChaseCamera(
    chaseBoatPos: THREE.Vector3,
    chaseBoatQuat: THREE.Quaternion,
    surfaceHeight: number,
    chaseConfig: {
      back: number;
      height: number;
      side?: number;
      lookAhead: number;
      lookY: number;
    }
  ): void {
    this.isChaseActive = true;
    this.chaseOrbitYaw = this.targetChaseOrbitYaw;
    this.chaseOrbitPitch = this.targetChaseOrbitPitch;
    this.chaseZoom = this.targetChaseZoom;

    _boatFwd.set(0, 0, 1).applyQuaternion(chaseBoatQuat);
    _boatFwd.y = 0;
    if (_boatFwd.lengthSq() > 1e-4) _boatFwd.normalize();
    else _boatFwd.set(0, 0, 1);
    _right.crossVectors(_up, _boatFwd).normalize();

    const baseDist = Math.hypot(chaseConfig.back, chaseConfig.side ?? 0) * this.chaseZoom;
    const baseAngle = Math.atan2(chaseConfig.side ?? 0, -chaseConfig.back);
    const orbitAngle = baseAngle + this.chaseOrbitYaw;
    const pitchScale = Math.cos(this.chaseOrbitPitch);
    const desiredBack = Math.cos(orbitAngle) * baseDist * pitchScale;
    const desiredSide = Math.sin(orbitAngle) * baseDist * pitchScale;
    const desiredH = (chaseConfig.height + Math.sin(this.chaseOrbitPitch) * baseDist * 0.62) * this.chaseZoom;

    this.camera.position
      .copy(chaseBoatPos)
      .addScaledVector(_boatFwd, desiredBack)
      .addScaledVector(_right, desiredSide);
    this.camera.position.y = Math.max(surfaceHeight + 1.5, chaseBoatPos.y + desiredH);

    _lookTarget.copy(chaseBoatPos).addScaledVector(_boatFwd, chaseConfig.lookAhead);
    _lookTarget.y += chaseConfig.lookY;
    this.camera.lookAt(_lookTarget);
    this.targetPos.copy(this.camera.position);

    this.chaseSmoothedFwd.copy(_boatFwd);
    this.chaseLookTarget.copy(_lookTarget);
    this.chaseSmoothedBoatY = chaseBoatPos.y;
    this.chaseSmoothedSurfY = surfaceHeight;
    this.chaseInitialized = true;
  }

  public update(
    dt: number,
    time: number,
    surfaceHeightAtCam: number,
    chaseBoatPos: THREE.Vector3 | null,
    chaseBoatQuat: THREE.Quaternion | null,
    waterDepth: number,
    chaseConfig?: {
      back: number;
      height: number;
      side?: number;
      lookAhead: number;
      lookY: number;
      customLookTarget?: THREE.Vector3 | null;
    }
  ): void {
    const clampedDt = Math.min(0.05, dt);

    // Smooth FOV damping
    if (Math.abs(this.camera.fov - this.settings.fov) > 0.02) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.settings.fov, 6.5, clampedDt);
      this.camera.updateProjectionMatrix();
    }

    // Optional vessel trailing / interactive orbit chase camera
    this.isChaseActive = Boolean(chaseBoatPos && chaseBoatQuat && !chaseConfig?.customLookTarget);
    if (chaseBoatPos && chaseBoatQuat) {
      const cfg = chaseConfig ?? { back: 15.5, height: 5.2, side: 0, lookAhead: 5.0, lookY: 1.1 };
      _boatFwd.set(0, 0, 1).applyQuaternion(chaseBoatQuat);
      _boatFwd.y = 0;
      if (_boatFwd.lengthSq() > 1e-4) _boatFwd.normalize();
      else _boatFwd.set(0, 0, 1);

      if (!this.chaseInitialized) {
        this.chaseSmoothedFwd.copy(_boatFwd);
        this.chaseSmoothedBoatY = chaseBoatPos.y;
        this.chaseSmoothedSurfY = surfaceHeightAtCam;
        this.chaseLookTarget.copy(chaseBoatPos).addScaledVector(_boatFwd, cfg.lookAhead);
        this.chaseLookTarget.y += cfg.lookY;
        this.chaseInitialized = true;
      } else {
        // Exponentially smooth horizontal heading, boat elevation, and camera wave clearance
        // so high-frequency chop & yaw micro-oscillations never shudder the chase frame
        const fwdAlpha = 1.0 - Math.exp(-5.5 * clampedDt);
        this.chaseSmoothedFwd.lerp(_boatFwd, fwdAlpha);
        this.chaseSmoothedFwd.y = 0;
        if (this.chaseSmoothedFwd.lengthSq() > 1e-4) this.chaseSmoothedFwd.normalize();
        else this.chaseSmoothedFwd.copy(_boatFwd);

        this.chaseSmoothedBoatY = THREE.MathUtils.damp(this.chaseSmoothedBoatY, chaseBoatPos.y, 6.2, clampedDt);
        this.chaseSmoothedSurfY = THREE.MathUtils.damp(this.chaseSmoothedSurfY, surfaceHeightAtCam, 3.8, clampedDt);
      }

      _right.crossVectors(_up, this.chaseSmoothedFwd).normalize();

      if (cfg.customLookTarget) {
        _desiredPos
          .copy(chaseBoatPos)
          .addScaledVector(this.chaseSmoothedFwd, -cfg.back)
          .addScaledVector(_right, cfg.side ?? 0);
        _desiredPos.y = this.chaseSmoothedBoatY + cfg.height;
      } else {
        this.chaseOrbitYaw = THREE.MathUtils.damp(this.chaseOrbitYaw, this.targetChaseOrbitYaw, 8.0, clampedDt);
        this.chaseOrbitPitch = THREE.MathUtils.damp(this.chaseOrbitPitch, this.targetChaseOrbitPitch, 8.0, clampedDt);
        this.chaseZoom = THREE.MathUtils.damp(this.chaseZoom, this.targetChaseZoom, 7.0, clampedDt);

        const baseDist = Math.hypot(cfg.back, cfg.side ?? 0) * this.chaseZoom;
        const baseAngle = Math.atan2(cfg.side ?? 0, -cfg.back);
        const orbitAngle = baseAngle + this.chaseOrbitYaw;
        const pitchScale = Math.cos(this.chaseOrbitPitch);
        const offsetFwd = Math.cos(orbitAngle) * baseDist * pitchScale;
        const offsetSide = Math.sin(orbitAngle) * baseDist * pitchScale;
        const offsetH = (cfg.height + Math.sin(this.chaseOrbitPitch) * baseDist * 0.62) * this.chaseZoom;

        _desiredPos
          .set(chaseBoatPos.x, this.chaseSmoothedBoatY, chaseBoatPos.z)
          .addScaledVector(this.chaseSmoothedFwd, offsetFwd)
          .addScaledVector(_right, offsetSide);
        _desiredPos.y += offsetH;
      }

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _desiredPos.x, 7.2, clampedDt);
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        Math.max(this.chaseSmoothedSurfY + 1.35, _desiredPos.y),
        5.2,
        clampedDt
      );
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _desiredPos.z, 7.2, clampedDt);

      if (cfg.customLookTarget) {
        _lookTarget.lerpVectors(chaseBoatPos, cfg.customLookTarget, 0.55);
        _lookTarget.y = Math.max(this.chaseSmoothedSurfY - 0.1, _lookTarget.y + 0.35);
      } else {
        _lookTarget
          .set(chaseBoatPos.x, this.chaseSmoothedBoatY, chaseBoatPos.z)
          .addScaledVector(this.chaseSmoothedFwd, cfg.lookAhead);
        _lookTarget.y += cfg.lookY;
      }

      // Smooth lookAt target cohesively with camera translation to eliminate relative vessel shimmer
      this.chaseLookTarget.x = THREE.MathUtils.damp(this.chaseLookTarget.x, _lookTarget.x, 12.0, clampedDt);
      this.chaseLookTarget.y = THREE.MathUtils.damp(this.chaseLookTarget.y, _lookTarget.y, 7.5, clampedDt);
      this.chaseLookTarget.z = THREE.MathUtils.damp(this.chaseLookTarget.z, _lookTarget.z, 12.0, clampedDt);

      this.camera.lookAt(this.chaseLookTarget);
      this.targetPos.copy(this.camera.position);
      return;
    } else {
      this.chaseInitialized = false;
    }

    // Cinematic gentle sweeping glide
    if (this.settings.mode === 'cinematic' && !this.isDragging) {
      this.cinematicAngle += clampedDt * 0.055;
      this.targetYaw += clampedDt * 0.045;
      this.targetPos.x += Math.sin(this.cinematicAngle) * clampedDt * 2.2;
      this.targetPos.z += Math.cos(this.cinematicAngle) * clampedDt * 2.2;
      this.targetPos.y = this.settings.height + Math.sin(time * 0.4) * 0.65;
    }

    // Keyboard Free-Flight / Drone / Underwater navigation (disabled while driving boat so WASD steers helm)
    if (!this.isBoatDrivingFn()) {
      const baseSpeed = this.settings.mode === 'drone' ? 28 : this.settings.mode === 'underwater' ? 6.5 : 12;
      const boost = this.keysPressed.has('ShiftLeft') || this.keysPressed.has('ShiftRight') ? 2.4 : 1.0;
      const moveDist = baseSpeed * boost * clampedDt;

      _fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
      _right.crossVectors(_fwd, _up).normalize();

      let moved = false;
      if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) {
        this.targetPos.addScaledVector(_fwd, moveDist);
        moved = true;
      }
      if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) {
        this.targetPos.addScaledVector(_fwd, -moveDist);
        moved = true;
      }
      if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) {
        this.targetPos.addScaledVector(_right, moveDist);
        moved = true;
      }
      if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) {
        this.targetPos.addScaledVector(_right, -moveDist);
        moved = true;
      }
      if (this.keysPressed.has('KeyE') || this.keysPressed.has('Space')) {
        this.targetPos.y = THREE.MathUtils.clamp(this.targetPos.y + moveDist * 0.7, -Math.min(waterDepth - 0.8, 18), 220);
        this.settings.height = this.targetPos.y;
        moved = true;
      }
      if (this.keysPressed.has('KeyQ') || this.keysPressed.has('KeyC')) {
        this.targetPos.y = THREE.MathUtils.clamp(this.targetPos.y - moveDist * 0.7, -Math.min(waterDepth - 0.8, 18), 220);
        this.settings.height = this.targetPos.y;
        moved = true;
      }
      if (moved) {
        this.hasActiveTransition = false;
      }
    }

    // Keep camera above seabed floor if seabed is shallow
    const minFloor = -Math.max(1.2, waterDepth - 0.75);
    if (this.targetPos.y < minFloor) {
      this.targetPos.y = minFloor;
    }

    // In water-level mode, keep camera safely riding slightly above passing large swells so waves don't clip lens unintentionally
    let targetY = this.targetPos.y;
    if (this.settings.mode === 'water-level' && this.settings.height > 0.3) {
      targetY = Math.max(this.targetPos.y, surfaceHeightAtCam + 1.15);
    }

    // Exponential damping for cinema-grade smoothness
    const dampLambda = this.hasActiveTransition ? 3.8 : 7.5;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.targetPos.x, dampLambda, clampedDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, dampLambda, clampedDt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.targetPos.z, dampLambda, clampedDt);

    this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 9.0, clampedDt);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 9.0, clampedDt);

    if (
      this.hasActiveTransition &&
      Math.abs(this.camera.position.y - targetY) < 0.05 &&
      Math.abs(this.pitch - this.targetPitch) < 0.005
    ) {
      this.hasActiveTransition = false;
    }

    // Subtle organic camera breath / boat-deck sway
    let rollOffset = 0;
    let pitchOffset = 0;
    let yBreath = 0;
    if (this.settings.subtleMotion) {
      const swayScale = this.settings.mode === 'water-level' ? 1.0 : 0.45;
      rollOffset = Math.sin(time * 0.52) * 0.0065 * swayScale;
      pitchOffset = Math.cos(time * 0.38) * 0.0045 * swayScale;
      yBreath = Math.sin(time * 0.72) * 0.06 * swayScale;
    }

    this.camera.position.y += yBreath * clampedDt * 2.0;
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch + pitchOffset, this.yaw, rollOffset);
  }

  public getHorizontalForward(out: THREE.Vector3): THREE.Vector3 {
    out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    return out;
  }

  public getHelmKeys(): { throttle: number; rudder: number } {
    let throttle = 0;
    let rudder = 0;
    if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) throttle += 1;
    if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) throttle -= 0.65;
    if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) rudder -= 1;
    if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) rudder += 1;
    return { throttle, rudder };
  }

  public isSpacePressed(): boolean {
    return this.keysPressed.has('Space');
  }

  public consumeKey(code: string): boolean {
    if (this.keysJustPressed.has(code)) {
      this.keysJustPressed.delete(code);
      return true;
    }
    return false;
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
    this.domElement.removeEventListener('touchstart', this.onTouchStart);
    this.domElement.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }
}
