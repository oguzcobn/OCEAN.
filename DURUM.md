# OCEAN. — Proje Durumu

Plan: Phase 01 "Living World". Adımlar: 0 keşif → 1 oyun iskeleti → 2 dünya → 3 kıyı suyu → 4 tekne etkileşimi → 5 NPC trafiği → 6 keşif/görevler → 7 performans/mobil → 8 son test ve rapor.
Her yeni oturum önce bu dosyayı ve `MIMARI.md`'yi okur.

## Adım 0 — Keşif ve temel ölçüm ✅ (2026-12-05)
- `npm i --legacy-peer-deps` gerekiyor (vite 8 ile esbuild peer çakışması var).
- `tsc --noEmit`: 0 hata.
- `vite build`: başarılı, tek parça çıktı 1,21 MB (gzip 336 KB). 500 KB uyarısı veriyor.
- Referans ekran görüntüleri: `docs/baseline/desktop-2026-12-05.jpg` (1920×1080) ve `docs/baseline/mobile-2026-12-05.jpg` (Pixel 7). Varsayılan sahne: Zodyak Bot, gün batımı, Hs ≈ 0,58 m, rüzgâr 5,5 m/s.
- FPS: Sadece yazılımla çizim ortamında (llvmpipe, GPU yok) ölçüldü. Masaüstü 17,8 FPS, mobil görünüm 38,5 FPS. **Bu rakamlar gerçek performans değil.** Gerçek ölçüm kullanıcının cihazında yapılacak.
- Konsol:
  - 1 adet 404 (eksik kaynak; kaynağı belirlenecek).
  - "No available adapters": WebGPU denemesi başarısız, WebGL'e düşüyor. Normal.
  - "GPU stall due to ReadPixels": Kaynak kodda readPixels yok. three.js'in içinden geliyor olabilir (PMREM veya yazılım GL). Gerçek GPU'da kontrol edilecek.

## Bilinen eksikler / riskler
- Sabit adımlı fizik yok (yalnızca dt sınırlaması var).
- Engine döngüsüne oyun sistemi eklemek için kanca yok.
- Genel kayıt sistemi ve global dünya seed'i yok.
- `UserInterface.tsx` çok büyük (1.806 satır). Yeni menüler ayrı bileşen olarak yazılacak.
- Mobil: "Sea Trends" paneli açılışta ekranın üçte birini kaplıyor.
- Kullanılmayan bağımlılıklar: `@google/genai`, `express`.

## Adım 1 — Oyun iskeleti ✅ (2026-12-05, `phase-01` dalı)
1. `src/game/`: `types.ts` (GameMode, AppScreen, sürümlü `SaveGameV1` şeması), `SaveManager` (localStorage, tek slot, `schemaVersion` göçü için hazır), `GameModeManager` (`EngineGameSystem` arayüzünü uygular, ekran durumu + aktif kayıt + global `worldSeed`'i yönetir).
2. `OceanEngine`'e tek kanca: `addSystem(system)` / `removeSystem(system)` — `stepSimulation` sonunda gerçek (duvar saati) `dt` ile çağrılır. Motorun kendisine (FFT/köpük/buoyancy/shader) dokunulmadı; `types.ts`'e yalnızca `EngineGameSystem` arayüzü eklendi.
3. Ana menü (`src/components/MainMenu.tsx`): Devam Et (kayıt yoksa pasif), Yeni Yolculuk (ZEN ile taze başlar), ZEN Modu / Kaptan Kariyeri (o moddan kayıt varsa sürdürür, yoksa yeni başlatır), Okyanus Laboratuvarı (mevcut `UserInterface` — tüm ayarlar, değişmedi), Ayarlar (kalite + ses, menü içinde açılır panel). Sahne menünün arkasında render edilmeye devam ediyor (sinematik giriş).
4. HUD: `diagnosticPanelVisible` varsayılanı `false` yapıldı → Sea Trends paneli artık varsayılan kapalı (mobilde ekranı kaplama sorunu giderildi). Menü dışı ekranlarda sol üstte "Ana Menü" dönüş düğmesi eklendi.
5. Dağıtım: `scripts/deploy-baba.mjs` + `npm run deploy:baba` (`vite build` sonrası). Hash'li `dist/assets/index-*.js/.css` dosyalarını `game.js`/`game.css` olarak `BABA_REPO_PATH/games/ocean/`'a kopyalar, `public/` kaynaklı ek varlıkları (`assets/aistudio/*`) taşır, mevcut `index.html`'e dokunmaz (yoksa oluşturur). Commit/push betiğin dışında bırakıldı — `oguzcobn/baba.`'ya salt okunur bir checkout ile dosya kopyalama doğrulandı, push yapılmadı/yapılmayacak (push erişimi bu repo için değil).

### Doğrulama
- `tsc --noEmit`: 0 hata. `vite build`: başarılı, çıktı boyutu Adım 0'daki ile aynı ölçekte (1,21 MB / gzip 338 KB — tek sistem kancası + menü bileşeninin etkisi ölçülemeyecek kadar küçük).
- Playwright + headless Chrome (software GL, Adım 0'dakiyle aynı yöntem) ile 3 ekran kontrol edildi: ana menü (masaüstü + mobil), ZEN modu, Okyanus Laboratuvarı. Üçünde de konsol hatası/pageerror yok.
- ZEN modu ve Okyanus Laboratuvarı ekranlarında varsayılan sahne (Zodyak Bot, 18:4x gün batımı, Hs 0,58 m, rüzgâr 5,5 m/s) `docs/baseline/desktop-2026-12-05.jpg` ile birebir eşleşti — tek fark Sea Trends panelinin artık kapalı başlaması (kasıtlı, madde 4). Görsel regresyon yok.
- Yeni referans görüntüler: `docs/baseline/menu-desktop-2026-12-05.png`, `menu-mobile-2026-12-05.png`, `zen-desktop-2026-12-05.png`, `laboratory-desktop-2026-12-05.png` (orijinal Adım 0 jpg'leri de korunuyor).

## Sıradaki: Adım 2 — Dünya
- `GameModeManager.getActiveSave()?.worldSeed` henüz hiçbir sistemde kullanılmıyor; dünya üretimi bu seed'e bağlanacak.
- Kayıt sistemi tek slot — çoklu slot gerekirse `SaveManager` genişletilecek.
- Ana menüdeki "Ayarlar" şimdilik yalnızca kalite + ses içeriyor; ileride genişletilebilir.
