import * as THREE from 'three';
import { TerrainField } from './TerrainField';

// Local bathymetric tile, 4 m spacing. Blend the outer margin back to deep water.
export class CoastalDepth {
  readonly size = 128;
  readonly span = this.size * 4;
  readonly origin = new THREE.Vector2(Infinity, Infinity);
  readonly pixels = new Uint8Array(this.size ** 2);
  readonly texture = new THREE.DataTexture(this.pixels, this.size, this.size, THREE.RedFormat);
  constructor() {
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
  }
  update(field: TerrainField, x: number, z: number) {
    const ox = Math.floor(x / 32) * 32 - this.span / 2;
    const oz = Math.floor(z / 32) * 32 - this.span / 2;
    if (ox === this.origin.x && oz === this.origin.y) return;
    this.origin.set(ox, oz);
    for (let j = 0; j < this.size; j++) for (let i = 0; i < this.size; i++) {
      const h = field.height(ox + (i + .5) * 4, oz + (j + .5) * 4);
      this.pixels[j * this.size + i] = Math.round(255 * THREE.MathUtils.clamp(-h / 32, 0, 1));
    }
    this.texture.needsUpdate = true;
  }
}
