import { Clearing, TerrainPad } from '../types';

/** IALA A (Avrupa/Akdeniz) seyir işaretleri + sabit fener/mendirek ışıkları. */
export type NavMarkKind =
  | 'port'
  | 'starboard'
  | 'safe_water'
  | 'cardinal_n'
  | 'cardinal_e'
  | 'cardinal_s'
  | 'cardinal_w'
  | 'pier_light'
  | 'breakwater_light'
  | 'lighthouse';

export interface LightCharacter {
  /** Seyir kitabı gösterimi, ör. "Fl(2) W 10s", "Q(3) W 10s". */
  code: string;
  period: number;
  /** Periyot içindeki [başlangıç, bitiş] yanma aralıkları (s). */
  on: Array<[number, number]>;
  color: [number, number, number];
}

export interface NavMark {
  id: string;
  kind: NavMarkKind;
  name: string;
  x: number;
  z: number;
  /** true → dalgayla yüzen şamandıra; false → sabit yapı (mendirek/iskele/fener). */
  floating: boolean;
  /** Sabit işaretlerde ışığın deniz seviyesinden yüksekliği (m). */
  lightHeight: number;
  light: LightCharacter;
}

export interface Berth {
  id: string;
  site: 'marina' | 'supply';
  x: number;
  z: number;
  /** Teknenin baş yönü (pusula derecesi, 0 = +z kuzey). */
  headingDeg: number;
}

/** Prosedürel yapı primitifi (dünya koordinatı, eksen hizalı kutu + y etrafında dönüş). */
export interface BoxPrim {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  color: [number, number, number];
  /** 'roof' → dört eğimli kırma çatı (piramit). */
  shape?: 'box' | 'roof' | 'cylinder' | 'cone' | 'coneDown' | 'sphere';
  /** Silindir/koni için üst yarıçap oranı. */
  taper?: number;
}

export interface WarmLight {
  x: number;
  y: number;
  z: number;
}

export interface RubbleStone {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
}

export interface LighthousePlan {
  name: string;
  x: number;
  z: number;
  baseY: number;
  lanternY: number;
  /** Fl(2) W 10s: iki ışın, aralarında açı, tam tur süresi. */
  rotationPeriod: number;
  beamSeparationRad: number;
  rangeM: number;
}

export interface StructurePlan {
  pads: TerrainPad[];
  clearings: Clearing[];
  prims: BoxPrim[];
  rubble: RubbleStone[];
  warmLights: WarmLight[];
  marks: NavMark[];
  berths: Berth[];
  lighthouse: LighthousePlan | null;
  marinaName: string | null;
}
