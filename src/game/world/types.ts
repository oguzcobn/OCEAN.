/**
 * OCEAN. — Dünya katmanı tipleri (Adım 2a: arazi).
 * Koordinatlar dünya metresi (x, z), y yukarı; deniz seviyesi y = 0.
 */

export type RegionKind = 'cedar' | 'red_cliffs' | 'pearl';

export type IslandKind = 'main' | 'small' | 'islet';

export interface IslandBlob {
  x: number;
  z: number;
  radius: number;
  peak: number;
  /** Elips oranı (>= 1). */
  stretch: number;
  cosA: number;
  sinA: number;
}

export interface IslandSpec {
  id: string;
  name: string;
  kind: IslandKind;
  /** Present only on additive Stage 05 islands. */
  region?: RegionKind;
  x: number;
  z: number;
  /** Yaklaşık kara yarıçapı (m). */
  radius: number;
  peak: number;
  blobs: IslandBlob[];
  /** + kayalık / − kumsal eğilimi. */
  cliffBias: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type BayKind = 'harbor' | 'cove' | 'hidden';

export interface BaySpec {
  id: string;
  kind: BayKind;
  islandId: string;
  /** İç havuz merkezi. */
  x: number;
  z: number;
  radius: number;
  depth: number;
  /** Gizli koy için dar giriş kanalının denize açılan ucu. */
  entranceX: number;
  entranceZ: number;
  channelHalfWidth: number;
  /** Kıyı geçiş genişliği (m): büyük = yumuşak kumsal, küçük = dik yar. */
  edgeWidth: number;
  /** Koy çevresinde arazinin alçaltıldığı bant (m). 0 = yok. */
  beachWidth: number;
  /** Bandın koy kenarındaki yükseklik çarpanı (0,1 = kumsal, 0,35 = alçak yar). */
  rimLow: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type PoiKind =
  | 'island'
  | 'marina'
  | 'hidden_bay'
  | 'cove'
  | 'lighthouse'
  | 'supply_landing';

export interface PointOfInterest {
  id: string;
  kind: PoiKind;
  name: string;
  x: number;
  z: number;
  /** Denize bakan yön (radyan, atan2(dz, dx)); kıyı noktalarında anlamlı. */
  facing: number;
  islandId?: string;
}

export interface WorldLayout {
  seed: number;
  islands: IslandSpec[];
  bays: BaySpec[];
  pois: PointOfInterest[];
  /** Oyuncunun başladığı, adasız tutulan merkez yarıçapı (m). */
  spawnClearRadius: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TerrainSample {
  height: number;
  /** Optional region, reset on every sample. */
  region?: RegionKind;
  /** 0 kumsal eğilimli … 1 kayalık/yar. */
  cliff: number;
  /** 0..1 bitki örtüsü yoğunluk eğilimi. */
  vegetation: number;
}

/**
 * Yapı zemini: döndürülmüş dikdörtgen bölgede araziyi hedef yüksekliğe yumuşakça çeker
 * (pozitif = dolgu/düzleştirme, negatif = tarama). Marina rıhtımı, fener tabanı vb.
 */
export interface TerrainPad {
  x: number;
  z: number;
  cosA: number;
  sinA: number;
  /** Yerel x (uzunluk) ve z (genişlik) yarı boyutları. */
  halfL: number;
  halfW: number;
  height: number;
  falloff: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Bitki örtüsü/kaya yerleştirilmeyen dairesel alan (yapı alanları). */
export interface Clearing {
  x: number;
  z: number;
  r: number;
}
