/** Run with: npx tsx scripts/stage01-check.ts. No browser, GPU or real storage is used. */
import { validateSave, SAVE_KEY } from '../src/game/SaveValidation';
import { SaveManager } from '../src/game/SaveManager';
import { GameModeManager } from '../src/game/GameModeManager';
import type { WorldLayout } from '../src/game/world/types';
import type { SaveGame } from '../src/game/types';

let total = 0, passed = 0;
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
function ok(value: unknown) { if (!value) throw new Error('Assertion failed'); }
function test(name: string, fn: () => void) {
  total++;
  try { fn(); passed++; console.log(`PASS ${name}`); }
  catch (e) { console.error(`FAIL ${name}: ${String(e)}`); }
}
const store = new Map<string, string>();
let blocked = false;
const localStorage = {
  getItem: (key: string) => { if (blocked) throw Error('blocked'); return store.get(key) ?? null; },
  setItem: (key: string, value: string) => { if (blocked) throw Error('blocked'); store.set(key, value); },
  removeItem: (key: string) => { if (blocked) throw Error('blocked'); store.delete(key); },
};
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } });
const v1 = { schemaVersion: 1, worldSeed: 42, mode: 'career', createdAt: 0, updatedAt: 0, career: { xp: 250, level: 2 } };
const v2 = { ...v1, schemaVersion: 2, journal: { discoveries: ['old'], mission: 'pickup' } };
const layout: WorldLayout = { seed: 42, islands: [], bays: [], spawnClearRadius: 100, minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000, pois: [
  { id: 'lighthouse', kind: 'lighthouse', name: 'Lighthouse', x: 1000, z: 0, facing: 0 },
  { id: 'marina', kind: 'marina', name: 'Marina', x: 0, z: 1000, facing: 0 },
  { id: 'supply_landing', kind: 'supply_landing', name: 'Supply', x: -1000, z: 0, facing: 0 },
] };
const put = (data: unknown) => { store.set(SAVE_KEY, JSON.stringify(data)); };
function loadMode(data: unknown) { put(data); const gm = new GameModeManager(); gm.continueVoyage(); return gm; }

test('v1 migration preserves seed, XP, level and timestamps', () => {
  const next = validateSave(v1)!;
  equal(next, { ...v1, schemaVersion: 2, journal: { discoveries: [], mission: 'available' } });
  equal(v1.schemaVersion, 1);
});
test('v2 roundtrip preserves all data and does not alias journal', () => {
  const next = validateSave(v2)!; equal(next, v2);
  next.journal.discoveries.push('new'); equal(v2.journal.discoveries, ['old']);
});
test('invalid seeds, numeric fields, mission, discoveries, schema and mode rejected', () => {
  for (const input of [null, [], { ...v2, schemaVersion: 3 }, { ...v2, worldSeed: NaN },
    { ...v2, worldSeed: -1 }, { ...v2, worldSeed: 2 ** 32 }, { ...v2, createdAt: '0' },
    { ...v2, mode: 'unknown' }, { ...v2, career: { xp: -1, level: 1 } },
    { ...v2, journal: { mission: 'invalid', discoveries: [] } },
    { ...v2, journal: { mission: 'pickup', discoveries: [4] } }]) equal(validateSave(input), null);
});
test('v1 read does not write, v2 save retains original storage key', () => {
  put(v1); const raw = store.get(SAVE_KEY); const s = SaveManager.load()!;
  equal(store.get(SAVE_KEY), raw); SaveManager.save(s); equal(SaveManager.load()!.schemaVersion, 2);
  equal(SaveManager.load()!.career, v1.career); equal(SaveManager.load()!.worldSeed, 42);
});
test('invalid write cannot replace valid save', () => {
  put(v2); const raw = store.get(SAVE_KEY); SaveManager.save({ ...v2, worldSeed: -1 } as SaveGame);
  equal(store.get(SAVE_KEY), raw);
});
test('corrupt JSON and blocked storage are safe', () => {
  store.set(SAVE_KEY, '{'); equal(SaveManager.load(), null);
  blocked = true;
  try { equal(SaveManager.load(), null); const s = SaveManager.createNew('zen'); equal(s.mode, 'zen'); }
  finally { blocked = false; }
});
test('career survey and delivery rewards exactly once, reload retains progress', () => {
  let gm = loadMode(v1); gm.acceptSurvey();
  gm.recordVoyage(layout, { x: 1000, z: 0 }); gm.recordVoyage(layout, { x: 1000, z: 0 });
  equal(gm.getActiveSave()!.career!.xp, 350); equal(gm.getActiveSave()!.journal.mission, 'pickup');
  gm.recordVoyage(layout, { x: 0, z: 1000 }, 'marina');
  equal(gm.getActiveSave()!.journal.mission, 'delivery');
  gm = new GameModeManager(); gm.continueVoyage();
  gm.recordVoyage(layout, { x: -1000, z: 0 }, 'supply'); gm.recordVoyage(layout, { x: -1000, z: 0 }, 'supply');
  equal(gm.getActiveSave()!.career, { xp: 500, level: 3 }); equal(gm.getActiveSave()!.journal.mission, 'complete');
  equal(new Set(gm.getActiveSave()!.journal.discoveries).size, gm.getActiveSave()!.journal.discoveries.length);
});
test('ZEN and wrong world seed cannot advance career mission', () => {
  const gm = loadMode({ ...v2, mode: 'zen', journal: { discoveries: [], mission: 'survey' } });
  gm.recordVoyage({ ...layout, seed: 43 }, { x: 1000, z: 0 }); equal(gm.getActiveSave()!.journal.discoveries, []);
  gm.recordVoyage(layout, { x: 1000, z: 0 }); equal(gm.getActiveSave()!.journal.mission, 'survey');
  equal(gm.getActiveSave()!.career!.xp, 250); ok(gm.getActiveSave()!.journal.discoveries.includes('lighthouse'));
});
console.log(JSON.stringify({ suite: 'OCEAN 2.1 save and game-mode regression', passed, total, failed: total - passed, scope: 'CPU only; fake storage and fictional layout' }));
if (passed !== total) throw Error('Stage 01 checks failed');
