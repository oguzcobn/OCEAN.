# OCEAN. — Mimari (Adım 0 keşfi, 2026-12-05)

## Yığın
- React 19 + TypeScript + Vite 8 + Tailwind 4 + three.js 0.187.
- Yaklaşık 22.500 satır. `@google/genai` ve `express` package.json'da var ama `src` içinde kullanılmıyor.
- Kaynak: bu repo (`oguzcobn/OCEAN.`).
- Yayın: `oguzcobn/baba.` reposunda `games/ocean/` klasörü. İçinde `game.js` (tek parça, esbuild ~1,2 MB), `game.css` ve `index.html` var. Vite çıktısıyla aynı dosya adlarını kullanmıyor, bu yüzden bir dağıtım betiği gerekiyor (Adım 1).

## Katmanlar
- `src/main.tsx` → `src/App.tsx`: React kabuğu, engine durumunu state'e aktarır.
- `src/components/UserInterface.tsx` (1.806 satır): Bütün HUD ve ayar panelleri (alt dock, Ayarlar, Sea Trends paneli).
- `src/components/FloatingDiagnosticPanel.tsx`: Tanı paneli.
- `src/engine/OceanEngine.ts`: Merkez sınıf. Bütün sistemleri kurar. `requestAnimationFrame` → `tick` → `stepSimulation(dt)` → `render`. Dt en fazla 0,05 s ile sınırlı; sabit adımlı fizik yok.

## Motor sistemleri (src/engine)
| Alan | Dosyalar |
|---|---|
| Dalga | FFTCompute, SpectrumGenerator, WaveCascades, SeaStatePresets, OceanGeometry, WaterMaterial |
| Köpük / iz | FoamSimulation, WakeSimulation, WakeTurbulenceField, HullSpraySystem |
| Fizik | BuoyancyPhysics |
| Tekneler | ZodiacBoatSystem, WoodenLaunchSystem, CargoShipSystem, HelmsmanRagdollSystem |
| Çevre | AtmosphereSystem, WeatherSystem, ScreenSpaceWeatherSystem, UnderwaterRenderer, WindFieldController |
| Dünya | NavigationBuoySystem, MarineWildlifeSystem |
| Diğer | CameraController, AudioSystem, PerformanceManager (kalite profilleri, dinamik çözünürlük, yazılım GL tespiti), ValidationTools (`runValidationSuite`) |

## Oyun katmanının bağlanacağı yerler (public API)
- **Su sorguları (CPU tarafında, GPU okuması yok):** `getWaterHeight(x,z)`, `getWaterNormal`, `getWaterVelocity`, `getWaterDisplacement`, `sampleWindAt`.
- **Deniz durumu:** `getSeaState` / `setSeaState`.
- **Zaman:** `setManualTimeOfDay`, `setAutoTimeOfDay`, `setTimeOfDaySpeed`.
- **Kamera:** `setCameraMode`, `setCameraHeight`, `setCameraFov`.
- **Kalite:** `setQualityLevel`, `setDynamicRenderScale`.
- **Tekne:** `selectVessel`, `getVesselControls` / `updateVesselControls`.
- **Doğrulama ve görüntü:** `runValidationSuite`, `captureScreenshot`.
- **Eksik:** Engine'in `tick` döngüsüne dışarıdan sistem eklemek için bir kanca yok. Adım 1'de `engine.addSystem({update(dt)})` gibi tek bir kanca eklenecek.

## Kalıcılık / deterministik yapı
- localStorage yalnızca MarineWildlife ve SeaStatePresets'te kullanılıyor. Genel bir kayıt sistemi yok.
- Bazı sistemler seed kullanıyor (buoys, wildlife, foam, cascades...). Dünya için tek bir global seed yok.

## Oyun katmanı (Adım 1-2a)
- `src/game/`: `GameModeManager` (ekran/mod/aktif kayıt), `SaveManager` (localStorage `ocean.save.v1`, sürümlü şema, global `worldSeed`).
- `src/game/world/`: `WorldManager` → `WorldLayout` (seed → adalar, koylar, POI) → `TerrainField` (analitik yükseklik) → `WorldStreamer` (500 m parça, 4 LOD, zaman bütçeli) → `TerrainChunkBuilder` + `Vegetation` (instancing). Malzemelere `hazeMaterial` ile mesafe pusu.
- `src/game/world/structures/`: `StructurePlanner` (POI → marina/fener/iskele/şamandıra planı + arazi dolgu/tarama + bitki yasak alanları) → `StructureManager` (`StructureMeshes` birleştirilmiş geometri, `BuoySystem` dalgaya senkron instanced şamandıralar, `NavLights` tek draw call ışık parlamaları, `LighthouseLight` dönen ışınlar). Sıra: düzen → arazi alanı → yapı planı → `field.pads/clearings` → streaming.
- Motor kancaları (motor mantığı değişmeden): `addSystem/removeSystem` (tick sonunda `update(dt)`), `getRenderContext()` (sahne, kamera, `horizonColor`, `sunDirection`, `sunColor`).
- Hata ayıklama: `window.__OCEAN_ENGINE__`, `window.__OCEAN_WORLD__`.
