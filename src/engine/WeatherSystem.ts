import * as THREE from 'three';
import { SeaStateParameters } from './types';
import { WeatherMotion, quantizeParallax, wrap } from './WeatherDynamics';

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _rainTint = new THREE.Color(0xc8d8e6);
const _sprayTint = new THREE.Color(0xeef6fc);
const _mistTint = new THREE.Color(0xd2e0ea);

/**
 * GPU-Instanced Weather & Atmospheric Particle System:
 * - Wind-slanted rain streaks scaled dynamically by rainIntensity
 * - Breaking-wave spray droplets blown downwind in rough & stormy seas
 * - Low-lying drifting sea mist sheets hugging wave troughs in high winds
 */
export class WeatherSystem {
  public readonly group: THREE.Group;

  private readonly motion = new WeatherMotion();
  private rainMesh: THREE.InstancedMesh;
  private rainCount: number;
  private rainSeeds: Float32Array;

  private sprayMesh: THREE.InstancedMesh;
  private sprayCount: number;
  private spraySeeds: Float32Array;

  private mistMesh: THREE.InstancedMesh;
  private mistCount = 28;
  private mistSeeds: Float32Array;
  private mistMat: THREE.MeshBasicMaterial;
  private rainMat: THREE.MeshBasicMaterial;
  private sprayMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, maxParticles = 1600) {
    this.group = new THREE.Group();
    this.group.name = 'WeatherParticlesGroup';
    scene.add(this.group);

    this.rainCount = Math.min(1800, Math.max(240, Math.floor(maxParticles * 0.6)));
    this.sprayCount = Math.min(900, Math.max(120, Math.floor(maxParticles * 0.35)));

    // 1. Rain streaks
    const rainGeo = new THREE.PlaneGeometry(0.024, 0.92);
    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0xd4e4f2,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, this.rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.group.add(this.rainMesh);

    this.rainSeeds = new Float32Array(this.rainCount * 4);
    let seed = 31337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < this.rainCount; i++) {
      this.rainSeeds[i * 4 + 0] = (rand() - 0.5) * 48; // x
      this.rainSeeds[i * 4 + 1] = rand() * 24; // y
      this.rainSeeds[i * 4 + 2] = (rand() - 0.5) * 48; // z
      this.rainSeeds[i * 4 + 3] = quantizeParallax(0.75 + rand() * 0.6); // speed mult, seamless wrap
    }

    // 2. Wind-blown breaking wave spray droplets
    const sprayGeo = new THREE.IcosahedronGeometry(0.055, 0);
    this.sprayMat = new THREE.MeshBasicMaterial({
      color: 0xeaf4fa,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.sprayMesh = new THREE.InstancedMesh(sprayGeo, this.sprayMat, this.sprayCount);
    this.sprayMesh.frustumCulled = false;
    this.sprayMesh.visible = false;
    this.group.add(this.sprayMesh);

    this.spraySeeds = new Float32Array(this.sprayCount * 4);
    for (let i = 0; i < this.sprayCount; i++) {
      this.spraySeeds[i * 4 + 0] = (rand() - 0.5) * 65;
      this.spraySeeds[i * 4 + 1] = rand(); // lifecycle phase
      this.spraySeeds[i * 4 + 2] = (rand() - 0.5) * 65;
      this.spraySeeds[i * 4 + 3] = 0.6 + rand() * 0.9;
    }

    // 3. Soft procedural sea mist puffs
    const mistTex = this.createMistTexture();
    const mistGeo = new THREE.PlaneGeometry(24, 9);
    this.mistMat = new THREE.MeshBasicMaterial({
      map: mistTex,
      color: 0xd0dfe8,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mistMesh = new THREE.InstancedMesh(mistGeo, this.mistMat, this.mistCount);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.visible = false;
    this.group.add(this.mistMesh);

    this.mistSeeds = new Float32Array(this.mistCount * 3);
    for (let i = 0; i < this.mistCount; i++) {
      this.mistSeeds[i * 3 + 0] = (rand() - 0.5) * 140;
      this.mistSeeds[i * 3 + 1] = 0.8 + rand() * 4.5;
      this.mistSeeds[i * 3 + 2] = (rand() - 0.5) * 140;
    }
  }

  private createMistTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255,255,255,0.45)');
      grad.addColorStop(0.5, 'rgba(235,245,255,0.18)');
      grad.addColorStop(1, 'rgba(220,235,248,0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public update(
    cameraPos: THREE.Vector3,
    cameraQuat: THREE.Quaternion,
    params: SeaStateParameters,
    sunColor: THREE.Color,
    isUnderwater: boolean,
    time: number,
    simDt: number
  ): void {
    this.motion.advance(simDt, params.windSpeed, params.windDirection, params.rainIntensity);
    if (isUnderwater) {
      this.rainMesh.visible = false;
      this.sprayMesh.visible = false;
      this.mistMesh.visible = false;
      return;
    }

    const windRad = (params.windDirection * Math.PI) / 180.0;
    const wx = Math.cos(windRad);
    const wz = Math.sin(windRad);
    const dayLum = THREE.MathUtils.clamp(THREE.MathUtils.smoothstep(params.sunElevation, -8, 25), 0.14, 1.0);

    // 1. Rain streaks
    const rainActive = params.rainIntensity > 0.02;
    this.rainMesh.visible = rainActive;
    if (rainActive) {
      const activeCount = Math.floor(this.rainCount * params.rainIntensity);
      this.rainMesh.count = Math.max(1, activeCount);
      this.rainMat.opacity = (0.16 + params.rainIntensity * 0.28) * dayLum;
      this.rainMat.color.copy(sunColor).lerp(_rainTint, 0.72).multiplyScalar(dayLum);

      const fallSpeed = 22.0 + params.rainIntensity * 8.0;
      const windDrift = params.windSpeed * 0.42;
      _dir.set(wx * windDrift, -fallSpeed, wz * windDrift).normalize();
      _quat.setFromUnitVectors(_up, _dir.negate());

      for (let i = 0; i < activeCount; i++) {
        const sx = this.rainSeeds[i * 4 + 0];
        const sy = this.rainSeeds[i * 4 + 1];
        const sz = this.rainSeeds[i * 4 + 2];
        const spd = this.rainSeeds[i * 4 + 3];

        const rx = cameraPos.x + (wrap(sx + this.motion.rainX * spd - cameraPos.x + 24, 48) - 24);
        const rz = cameraPos.z + (wrap(sz + this.motion.rainZ * spd - cameraPos.z + 24, 48) - 24);
        const ry = Math.max(0.1, cameraPos.y - 4 + wrap(sy - this.motion.rainFall * spd, 24));

        _pos.set(rx, ry, rz);
        _scale.set(1, 0.8 + params.rainIntensity * 0.8, 1);
        _mat4.compose(_pos, _quat, _scale);
        this.rainMesh.setMatrixAt(i, _mat4);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Wave Spray Droplets (active when wind > 9.5 m/s)
    const sprayStrength = THREE.MathUtils.clamp((params.windSpeed - 9.0) / 18.0, 0, 1);
    this.sprayMesh.visible = sprayStrength > 0.03;
    if (this.sprayMesh.visible) {
      const activeSpray = Math.floor(this.sprayCount * sprayStrength);
      this.sprayMesh.count = Math.max(1, activeSpray);
      this.sprayMat.opacity = (0.14 + sprayStrength * 0.34) * dayLum;
      this.sprayMat.color.copy(sunColor).lerp(_sprayTint, 0.78).multiplyScalar(dayLum);

      _quat.identity();
      for (let i = 0; i < activeSpray; i++) {
        const sx = this.spraySeeds[i * 4 + 0];
        const ph = this.spraySeeds[i * 4 + 1];
        const sz = this.spraySeeds[i * 4 + 2];
        const spd = this.spraySeeds[i * 4 + 3];

        const life = (time * 0.45 * spd + ph) % 1.0;
        const px = cameraPos.x + (wrap(sx + this.motion.sprayX - cameraPos.x + 32.5, 65) - 32.5);
        const pz = cameraPos.z + (wrap(sz + this.motion.sprayZ - cameraPos.z + 32.5, 65) - 32.5);
        // Parabolic spray arc rising from wave crests
        const crestH = params.significantWaveHeight * 0.42;
        const py = Math.max(0.05, crestH + Math.sin(life * Math.PI) * (0.8 + sprayStrength * 2.8));
        const sc = Math.sin(life * Math.PI) * (0.6 + sprayStrength * 0.9);

        _pos.set(px, py, pz);
        _scale.set(sc, sc, sc);
        _mat4.compose(_pos, _quat, _scale);
        this.sprayMesh.setMatrixAt(i, _mat4);
      }
      this.sprayMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Drifting Sea Mist
    const mistStrength = THREE.MathUtils.clamp((params.seaMist - 0.22) * 1.1 + sprayStrength * 0.45, 0, 1);
    this.mistMesh.visible = mistStrength > 0.04;
    if (this.mistMesh.visible) {
      this.mistMat.opacity = mistStrength * 0.14 * dayLum;
      this.mistMat.color.copy(sunColor).lerp(_mistTint, 0.72).multiplyScalar(dayLum);

      for (let i = 0; i < this.mistCount; i++) {
        const mx = this.mistSeeds[i * 3 + 0];
        const my = this.mistSeeds[i * 3 + 1];
        const mz = this.mistSeeds[i * 3 + 2];
        const rx = cameraPos.x + (wrap(mx + this.motion.mistX - cameraPos.x + 70, 140) - 70);
        const rz = cameraPos.z + (wrap(mz + this.motion.mistZ - cameraPos.z + 70, 140) - 70);
        const ry = my + params.significantWaveHeight * 0.3;

        _pos.set(rx, ry, rz);
        _scale.set(1.0 + mistStrength * 0.6, 0.8 + mistStrength * 0.4, 1);
        _mat4.compose(_pos, cameraQuat, _scale);
        this.mistMesh.setMatrixAt(i, _mat4);
      }
      this.mistMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.rainMesh.dispose();
    this.sprayMesh.dispose();
    this.mistMesh.dispose();
    this.group.removeFromParent();
    this.rainMesh.geometry.dispose();
    this.rainMat.dispose();
    this.sprayMesh.geometry.dispose();
    this.sprayMat.dispose();
    this.mistMesh.geometry.dispose();
    if (this.mistMat.map) this.mistMat.map.dispose();
    this.mistMat.dispose();
  }
}
