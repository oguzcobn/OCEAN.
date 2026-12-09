import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {DamenSpec, damenDeckY, damenHalfBeam, damenKeel} from './DamenFleet';

/** Procedural Damen fleet model: one generator, per-vessel spec (hull form, colours, superstructure tiers, equipment). */
export class DamenVesselModel {
  readonly group = new THREE.Group();
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly nav: THREE.MeshStandardMaterial[] = [];
  private readonly radars: THREE.Object3D[] = [];
  private readonly props: THREE.Object3D[] = [];
  private readonly procedural = new THREE.Group();
  private glbRoot: THREE.Object3D | null = null;
  private disposed = false;

  constructor(readonly spec: DamenSpec) {
    this.group.name = spec.name;
    this.group.add(this.procedural);
    this.buildHull();
    this.buildDeckAndTiers();
    this.buildParts();
    this.buildNavLights();
    if (spec.glb) this.loadGlb();
  }

  private mat(color: string | number, roughness = .5, metalness = .15, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
    const m = new THREE.MeshStandardMaterial({color, roughness, metalness, ...extra});
    this.materials.add(m);
    return m;
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.procedural) {
    this.geometries.add(g);
    const o = new THREE.Mesh(g, m);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  private box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) {
    const o = this.mesh(new THREE.BoxGeometry(w, h, d), m, parent);
    o.position.set(x, y, z);
    return o;
  }
  private cyl(r0: number, r1: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 12, parent?: THREE.Object3D) {
    const o = this.mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m, parent);
    o.position.set(x, y, z);
    return o;
  }
  private z(u: number) { return u * this.spec.length / 2; }
  private w(z: number) {
    const s = this.spec;
    return s.cat ? s.cat.offset + s.cat.demi * damenHalfBeam(s, z) / (s.beam / 2) : damenHalfBeam(s, z);
  }

  /** Lofted hull with vertex-coloured antifouling, boot top, topsides and sheer band. */
  private buildHull() {
    const s = this.spec, h = s.length / 2;
    const stations: number[] = [];
    for (let i = 0; i <= 48; i++) stations.push(-h + i / 48 * 2 * h);
    const col = (c: string) => new THREE.Color(c);
    const cBottom = col(s.bottom), cBoot = col(s.boot ?? s.bottom), cHull = col(s.hull), cTop = col(s.topBand ?? s.hull);
    const bootTop = Math.max(.12, s.draft * .12), p = s.form === 'planing' ? 1.25 : s.form === 'barge' ? 10 : 3.6;
    const build = (halfBeam: (z: number) => number, xOff: number, keelScale: number) => {
      const pos: number[] = [], colr: number[] = [], idx: number[] = [];
      let ring = 0;
      for (const z of stations) {
        const w = Math.max(.01, halfBeam(z)), top = damenDeckY(s, z), d = Math.max(.05, damenKeel(s, z) * keelScale);
        const yb = s.form === 'planing' ? Math.min(.1, top * .1) : s.form === 'barge' ? -d * .85 : -d * .42;
        const upper = [top, top - Math.min(.35, top * .12), (top + bootTop) / 2, bootTop, -.02].map((y, i) => Math.max(y, yb + .02 * (5 - i)));
        const half: [number, number][] = upper.map(y => [w, y]);
        for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI / 2; half.push([w * Math.cos(a) ** (2 / p), yb - (d + yb) * Math.sin(a) ** (2 / p)]); }
        const pts = [...half.map(([x, y]) => [-x, y]), ...half.slice(0, -1).reverse()];
        ring = pts.length;
        for (const [x, y] of pts) {
          pos.push(x + xOff, y, z);
          const c = y < -.03 ? cBottom : y < bootTop + .01 ? cBoot : y > top - Math.min(.35, top * .12) - .01 ? cTop : cHull;
          colr.push(c.r, c.g, c.b);
        }
      }
      for (let j = 0; j < stations.length - 1; j++) for (let k = 0; k < ring - 1; k++) {
        const a = j * ring + k, b = a + 1, c = b + ring, d = a + ring;
        idx.push(a, c, b, a, d, c);
      }
      const last = (stations.length - 1) * ring;
      for (let k = 1; k < ring - 1; k++) { idx.push(0, k, k + 1); idx.push(last, last + k + 1, last + k); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const hullMat = this.mat('#ffffff', .42, .2, {vertexColors: true, side: THREE.DoubleSide});
    if (s.cat) {
      const demi = (z: number) => s.cat!.demi * damenHalfBeam(s, z) / (s.beam / 2);
      for (const sign of [-1, 1]) this.mesh(build(demi, sign * s.cat.offset, 1), hullMat);
      const wet = s.freeboard - 1.3, len = s.length * .82;
      const g = new THREE.BoxGeometry(2 * (s.cat.offset + s.cat.demi * .9), s.freeboard - wet, len);
      const m = this.mesh(g, this.mat(s.hull, .45, .2));
      m.position.set(0, (s.freeboard + wet) / 2, -s.length * .06);
    } else this.mesh(build(z => damenHalfBeam(s, z), 0, 1), hullMat);
  }

  private buildDeckAndTiers() {
    const s = this.spec, h = s.length / 2;
    const deckMat = this.mat(s.deck, .8, .05);
    // Deck surface strip following sheer.
    const pos: number[] = [], idx: number[] = [], n = 32;
    for (let i = 0; i <= n; i++) {
      const z = -h * .995 + i / n * h * 1.99, w = Math.max(.01, this.w(z)) * .985, y = damenDeckY(s, z) + .02;
      pos.push(-w, y, z, w, y, z);
      if (i) idx.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.mesh(g, deckMat);
    const glass = this.mat('#1b2631', .12, .7, {envMapIntensity: 1.4});
    let prevTop = -Infinity, prevZ: [number, number] = [0, 0];
    for (const t of s.tiers) {
      const z0 = this.z(t.z0), z1 = this.z(t.z1);
      let wmin = Infinity;
      for (let i = 0; i <= 6; i++) wmin = Math.min(wmin, this.w(z0 + (z1 - z0) * i / 6));
      const width = Math.max(.6, wmin * 2 * t.w);
      const deckAt = Math.max(damenDeckY(s, z0), damenDeckY(s, z1));
      const base = z0 < prevZ[1] && z1 > prevZ[0] && prevTop > -Infinity ? prevTop : deckAt;
      const body = this.prism(width, t.h, z0, z1, base, (t.rake ?? 0) * t.h * .6);
      this.mesh(body, this.mat(t.color, .38, .12));
      if (t.glass) {
        // Window band below the roof line; slightly proud of the walls so it reads on all four faces.
        const gh = t.h * Math.min(.42, .18 + t.glass * .3), gy = base + t.h * .82 - gh, r = (t.rake ?? 0) * t.h * .6;
        const gl = this.prism(width * 1.02, gh, z0 - .03, z1 + .03 - r * (gy - base) / t.h, gy, r * gh / t.h);
        this.mesh(gl, glass);
      }
      if (t.band) this.box(width * 1.01, Math.min(.35, t.h * .15), z1 - z0, this.mat(t.band, .4, .1), 0, base + .2, (z0 + z1) / 2);
      prevTop = base + t.h; prevZ = [z0, z1];
    }
  }

  /** Box with raked front face (bow side, +Z). */
  private prism(w: number, h: number, z0: number, z1: number, y0: number, rake: number) {
    const x = w / 2, zt = Math.max(z0 + .1, z1 - rake);
    const v = [[-x, y0, z0], [x, y0, z0], [x, y0, z1], [-x, y0, z1], [-x, y0 + h, z0], [x, y0 + h, z0], [x, y0 + h, zt], [-x, y0 + h, zt]];
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]];
    const pos: number[] = [], c = [0, y0 + h / 2, (z0 + z1) / 2];
    for (const tri of f) {
      // Outward winding: flip any triangle whose normal faces the prism centre.
      const [a, b2, d] = tri.map(i => v[i]);
      const e1 = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const m = [(a[0] + b2[0] + d[0]) / 3 - c[0], (a[1] + b2[1] + d[1]) / 3 - c[1], (a[2] + b2[2] + d[2]) / 3 - c[2]];
      pos.push(...(n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? [a, d, b2] : [a, b2, d]).flat());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  private topOfTiers() {
    const s = this.spec;
    if (!s.tiers.length) return {y: damenDeckY(s, 0) + 2, z: 0, w: 1};
    let y = damenDeckY(s, this.z(s.tiers[0].z0));
    for (const t of s.tiers) y = Math.max(y, damenDeckY(s, this.z(t.z0))) ;
    let top = 0, prev = -Infinity;
    for (const t of s.tiers) { const base = prev > -Infinity ? prev : y; prev = base + t.h; top = prev; }
    const t = s.tiers[s.tiers.length - 1];
    return {y: top, z: this.z((t.z0 + t.z1) / 2), w: this.w(this.z((t.z0 + t.z1) / 2)) * t.w};
  }

  private buildParts() {
    const s = this.spec, h = s.length / 2, L = s.length, top = this.topOfTiers();
    const steel = this.mat('#9aa3ab', .45, .55), dark = this.mat('#22262b', .6, .3), white = this.mat('#eef1f4', .4, .1);
    const accent = this.mat(s.accent ?? '#f37021', .45, .15), yellow = this.mat('#f2b705', .45, .2), black = this.mat('#151719', .7, .2);
    const deckY = (z: number) => damenDeckY(s, z);
    const scale = Math.max(1, L / 30);
    for (const part of s.parts) {
      if (part === 'outboards') for (const x of [-.55, .55]) {
        const tz = -h - .35;
        this.box(.55, .9, .7, black, x, deckY(-h) - .1, tz);
        this.box(.18, 1.1, .3, dark, x, deckY(-h) - 1.05, tz + .05);
        const prop = this.cyl(.18, .18, .06, steel, x, -.55, tz + .02, 8); prop.rotation.x = Math.PI / 2; this.props.push(prop);
      }
      if (part === 'fenders') {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, z = Math.cos(a) * h * .985, side = Math.sin(a) >= 0 ? 1 : -1, w = this.w(z); pts.push(new THREE.Vector3(side * (w + .12 * scale), deckY(z) - .35 * scale, z)); }
        this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 120, .22 * scale, 8, true), black);
      }
      if (part === 'sarStripes') for (const side of [-1, 1]) for (const [u, c] of [[.12, white], [.2, accent], [.26, white]] as const) {
        const z0 = this.z(u), z1 = z0 + L * .03, y0 = .15, y1 = deckY(z0) - .15, sk = L * .05;
        const quad = [[z0 + sk, y0], [z1 + sk, y0], [z1, y1], [z0, y1]].map(([z, y]) => [side * (this.w(z) + .03), y, z]);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...quad[0], ...quad[1], ...quad[2], ...quad[0], ...quad[2], ...quad[3]], 3));
        g.computeVertexNormals();
        this.mesh(g, this.mat((c as THREE.MeshStandardMaterial).color.getStyle(), .4, .1, {side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2}));
      }
      if (part === 'sideStripe') for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 20; i++) { const z = -h * .98 + i / 20 * h * 1.9; pts.push(new THREE.Vector3(side * (this.w(z) + .02), deckY(z) - .28, z)); }
        this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, .05, 4), accent);
      }
      if (part === 'mast' || part === 'radarMast') {
        const mh = Math.max(2.2, L * .09), mz = top.z - (part === 'mast' ? 0 : top.w * .2);
        this.cyl(.08 * scale, .12 * scale, mh, white, 0, top.y + mh / 2, mz, 8);
        this.box(top.w * 1.1, .12 * scale, .3 * scale, white, 0, top.y + mh * .7, mz);
        if (part === 'radarMast') {
          const r = new THREE.Group(); r.position.set(0, top.y + mh * .7 + .25 * scale, mz); this.procedural.add(r);
          this.box(Math.max(1.4, L * .05), .12 * scale, .25 * scale, dark, 0, 0, 0, r); this.radars.push(r);
          this.mesh(new THREE.SphereGeometry(.22 * scale, 10, 8), white).position.set(top.w * .5, top.y + mh * .72, mz - .4);
        }
      }
      if (part === 'funnel') {
        const fz = top.z - L * .06, fh = Math.max(2, L * .06);
        const f = this.box(top.w * .55, fh, L * .045, s.like === 'feeder' ? accent : white, 0, top.y - 1.2 + fh / 2, fz);
        f.rotation.x = -.12;
        this.box(top.w * .56, fh * .18, L * .046, black, 0, top.y - 1.2 + fh * .92, fz - .1);
      }
      if (part === 'knuckleCrane' || part === 'davitCrane') {
        const cz = part === 'davitCrane' ? -h * .55 : -h * .45, cx = this.w(cz) * .6, ch = Math.max(1.6, L * .07);
        const base = deckY(cz);
        this.cyl(.35 * scale, .45 * scale, ch, yellow, cx, base + ch / 2, cz, 10);
        const b1 = this.box(.45 * scale, .45 * scale, L * .16, yellow, cx, base + ch, cz + L * .06); b1.rotation.x = -.5;
        const b2 = this.box(.35 * scale, .35 * scale, L * .12, yellow, cx, base + ch + L * .05, cz + L * .16); b2.rotation.x = .35;
      }
      if (part === 'cargoCranes') for (const u of [.42, -.18]) {
        const cz = this.z(u), base = deckY(cz), ch = L * .09;
        this.cyl(.9, 1.1, ch, dark, this.w(cz) * .95, base + ch / 2, cz, 12);
        const jib = this.box(.7, .7, L * .2, dark, this.w(cz) * .55, base + ch * 1.15, cz - L * .07); jib.rotation.set(-.55, .15, 0);
      }
      if (part === 'hatches') for (let u = -.64; u < .74; u += .135) {
        const cz = this.z(u + .06), w = this.w(cz) * 1.6;
        this.box(w, .9, L * .062, this.mat(s.hull, .5, .25), 0, deckY(cz) + .45, cz);
      }
      if (part === 'tankDeck') {
        for (const x of [-1.6, -.6, .6, 1.6]) { const p = this.cyl(.18, .18, L * .62, steel, x, deckY(0) + .5, this.z(.06), 8); p.rotation.x = Math.PI / 2; }
        const cw = this.box(1.4, .15, L * .62, steel, 0, deckY(0) + 1.4, this.z(.06));
        cw.castShadow = false;
        for (let u = -.55; u < .7; u += .2) this.box(2.4, .8, 1.4, white, 0, deckY(this.z(u)) + .4, this.z(u));
      }
      if (part === 'rescueBoat') {
        const z = top.z - L * .03, x = top.w + 1.1 * Math.min(2, scale);
        const b = this.box(1.6 * Math.min(2, scale), 1.1 * Math.min(2, scale), 4.5 * Math.min(2, scale), this.mat('#f26a1b', .5, .1), x, top.y - 2.5, z);
        b.rotation.z = .05;
      }
      if (part === 'aftDeckRail' || part === 'bulwark') {
        const hgt = part === 'bulwark' ? Math.max(.9, L * .02) : .9, m = part === 'bulwark' ? this.mat(s.hull, .45, .2) : steel;
        for (const side of [-1, 1]) {
          const pts: THREE.Vector3[] = [];
          const zEnd = part === 'bulwark' ? h * .95 : 0;
          for (let i = 0; i <= 16; i++) { const z = -h * .97 + i / 16 * (zEnd + h * .97); pts.push(new THREE.Vector3(side * this.w(z) * .97, deckY(z) + hgt, z)); }
          if (part === 'bulwark') {
            const pos: number[] = [];
            for (let i = 0; i < pts.length - 1; i++) {
              const a = pts[i], b = pts[i + 1];
              pos.push(a.x, a.y - hgt, a.z, b.x, b.y - hgt, b.z, b.x, b.y, b.z, a.x, a.y - hgt, a.z, b.x, b.y, b.z, a.x, a.y, a.z);
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
            this.mesh(g, this.mat(s.hull, .45, .2, {side: THREE.DoubleSide}));
          } else this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, .04, 4), m);
        }
      }
      if (part === 'fireMonitors') for (const x of [-.6, .6]) {
        const mm = this.cyl(.12 * scale, .16 * scale, .9, this.mat('#c81e25', .4, .3), x * top.w, top.y + .45, top.z + .3, 8); mm.rotation.x = .9;
      }
      if (part === 'towWinch') { const wch = this.cyl(.7 * scale, .7 * scale, s.beam * .35, dark, 0, deckY(-h * .5) + .8 * scale, -h * .5, 14); wch.rotation.z = Math.PI / 2; }
      if (part === 'openDeck') this.box(this.w(-h * .3) * 1.85, .25, h * 1.12, this.mat('#a99579', .85, .05), 0, deckY(-h * .3) + .14, -h * .38);
      if (part === 'aFrame') for (const x of [-1, 1]) { const a = this.box(.14, 2.2, .14, steel, x * this.w(-h) * .7, deckY(-h) + 1.1, -h * .95); a.rotation.x = -.3; }
    }
  }

  private buildNavLights() {
    const s = this.spec, h = s.length / 2, top = this.topOfTiers();
    const light = (c: string, x: number, y: number, z: number) => {
      const m = this.mat(c, .3, 0, {emissive: new THREE.Color(c), emissiveIntensity: 0});
      this.nav.push(m);
      this.mesh(new THREE.SphereGeometry(Math.max(.08, s.length * .004), 8, 6), m).position.set(x, y, z);
    };
    const y = s.tiers.length ? top.y - .4 : damenDeckY(s, 0) + 1.2, x = Math.max(.5, top.w);
    light('#ff2a2a', -x, y, top.z); light('#2aff6a', x, y, top.z);
    light('#ffffff', 0, y + Math.max(2, s.length * .09), top.z);
    light('#ffffff', 0, damenDeckY(s, -h) + .6, -h + .2);
  }

  private loadGlb() {
    const g = this.spec.glb!;
    const url = (import.meta.env?.BASE_URL ?? './') + g.url;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(url, gltf => {
      if (this.disposed) { gltf.scene.traverse(o => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).geometry.dispose(); } }); return; }
      const pivot = new THREE.Group();
      pivot.rotation.y = g.yaw;
      gltf.scene.position.set(...g.offset);
      gltf.scene.scale.setScalar(g.scale);
      pivot.add(gltf.scene);
      gltf.scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.receiveShadow = true;
        this.geometries.add(m.geometry);
        for (const mm of Array.isArray(m.material) ? m.material : [m.material]) this.materials.add(mm);
      });
      this.group.add(pivot);
      this.glbRoot = pivot;
      this.procedural.visible = false;
    }, undefined, () => { /* keep procedural stand-in if the asset is unavailable */ });
  }

  updateVisuals(dt: number, speed: number, throttle: number, _rudder: number, sun: number) {
    if (this.disposed) return;
    for (const r of this.radars) r.rotation.y += dt * 2.6;
    for (const p of this.props) p.rotation.y += dt * (4 + Math.abs(throttle) * 40) * Math.sign(throttle || speed || 1);
    const on = sun < 4 ? 2.2 : 0;
    for (const m of this.nav) m.emissiveIntensity = on;
  }

  getDebugState() { return {name: this.spec.name, glbLoaded: !!this.glbRoot, disposed: this.disposed}; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  }
}
