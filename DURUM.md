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

## Adım 2a — Dünya: arazi ✅ (2026-12-05)
Adım 2 ikiye bölündü: 2a arazi (bu), 2b marina + deniz feneri + işlevsel şamandıralar.

1. `src/game/world/` (oyun katmanı, motordan ayrı):
   - `rng.ts`, `noise.ts`: seed'li PRNG/hash ve 2B Perlin, fBm, ridged.
   - `WorldLayout.ts`: `worldSeed` → deterministik bölge (~±6,5 km): 1 ana ada (4-5 birleşik parça, zirve 300-460 m, sırtlar), 4-5 küçük ada, 8-10 kayalık adacık; koylar: marina koyu (başlangıca bakan kumsal), gizli koy (dar kanallı, kayalıklarla çevrili lagün, marinanın karşı tarafı), 2 kumlu koy, ikmal adasında iniş koyu. POI listesi: `marina`, `hidden_bay`, `cove`, `lighthouse` (ana adanın en uç burnu), `supply_landing` (marinaya ~2,6 km'deki küçük ada), `island`. Başlangıç çevresi 900 m adasız.
   - `TerrainField.ts`: analitik yükseklik alanı (domain warp + yumuşak birleşim + kumsal/yar eğilimi + sırt/vadi gürültüsü + koy oyma). Saf fonksiyon, ~1 µs/örnek; `WorldManager.heightAt(x,z)` sonraki adımların (çarpışma, kıyı suyu) kullanacağı API.
   - `TerrainChunkBuilder.ts`: 500 m parçalar, 4 LOD (5/10/20/42 m), LOD dikişleri için etek halkası, analitik normaller, köşe renkleri (kum, ıslak kum, kireçtaşı/kaya, maki, kuru ot, zirve).
   - `Vegetation.ts`: servi, fıstık çamı, maki çalısı, kıyı kayaları — tür başına parça başına tek `InstancedMesh`, dünya ızgarasına bağlı deterministik yerleşim, yalnızca <1,5 km'de yüklenir.
   - `WorldStreamer.ts`: mesafeye göre LOD (650/1700/3900 m, %12 histerezis), 15 km'de boşaltma, kare başına zaman bütçeli (ilk yükleme 12 ms, sonra 3 ms) generator işleri; yeni LOD hazır olana kadar eskisi görünür kalır.
   - `hazeMaterial.ts`: dünya malzemelerine okyanus shader'ındaki atmosferik perspektifle aynı formülde mesafe pusu (`horizonColor` + sis/yağmura bağlı yoğunluk).
   - `WorldManager.ts`: `EngineGameSystem`; `setSeed(seed|null)`, `getLayout()`, `heightAt()`, `getStats()`.
2. Motor: yalnızca salt-okunur `getRenderContext()` (sahne, kamera, ufuk/güneş renkleri) eklendi. FFT/köpük/buoyancy/shader'a dokunulmadı.
3. App: dünya yalnızca ZEN/Kariyer ekranlarında aktif kaydın `worldSeed`'iyle kurulur; menü ve Okyanus Laboratuvarı saf okyanus kalır (menüye dönünce dünya serbest bırakılıyor — test edildi).

### Doğrulama (2a)
- `tsc` 0 hata, `vite build` başarılı (1,246 MB / gzip 348 KB; +26 KB).
- `npx tsx scripts/world-check.ts`: 5 seed'de aynı seed → birebir aynı düzen ve yükseklik; tüm POI'ler mevcut ve doğru tarafta (marina/koy/iniş suda, fener karada ve kendi adasında); gizli koy çevresi %97-100 kara; başlangıç alanı en sığ nokta ≈ −56 m. Tümü geçti.
- Tarayıcı (Playwright, swiftshader yazılım GL): konsol hatası yok. Seed 42: 65 arazi parçası, ilk kapsama 2,2 s; yakın bakışta ~222 bin arazi üçgeni + ~5 bin bitki örneği.
- FPS (yalnızca yazılım GL, GERÇEK DEĞİL): menü 2,3 → dünya açıkken 2,1-2,2 (aynı ortamda karşılaştırma; bu ortam Adım 0'daki llvmpipe'tan çok daha yavaş). Gerçek GPU ölçümü Adım 7'de.
- Referans görüntüler (seed 42, 13:00): `docs/baseline/world-seed42-{spawn,marina,hidden-bay,cove,lighthouse,overview}-2026-12-05.jpg`. Spawn görüntüsünde okyanus/tekne/şamandıralar Adım 0 referansıyla aynı; tek fark ufuktaki ana ada.
- Tarayıcı test betikleri: `scripts/browser/world-test.mjs`, `world-views.mjs` (Playwright gerektirir).

### Bilinen sınırlamalar (2a)
- Tekne adaların içinden geçebilir — çarpışma Adım 4'te (`heightAt` hazır; motora tek küçük konum düzeltme API'si için onay alındı).
- Kıyı çizgisi: su ile arazi düz kesişiyor; sığ su, kıyı köpüğü, ıslak kum efekti Adım 3'te.
- Kamera su altındayken adaların su altı kısmı su altı sisi almıyor.
- Bitki örtüsü >1,5 km'de yok (uzakta arazi rengi taşıyor); rüzgârda sallanma yok.
- Gizli koyun iç duvarlarında dik eğimden kaynaklanan hafif dikey şeritlenme var.

## Adım 2b — Dünya: yapılar ve seyir işaretleri ✅ (2026-12-05)
`src/game/world/structures/` (tamamen oyun katmanı; motora yeni dokunuş yok — su sorguları mevcut public `getWaterHeight/getWaterNormal` ile):
1. `StructurePlanner.ts` — POI'lerden deterministik saf veri planı:
   - **Marina:** 90-150 m beton rıhtım (kıyı çizgisinde düşey duvar, babalar, lambalar), 3-4 kazıklı ahşap iskele, iskelelerin iki yanında 32-36 bağlama yeri (`Berth`: konum + baş yönü), rıhtım merkezli ~125°'lik kavisli taş dalgakıran (instanced moloz taşlar + taç duvarı), mendirek ucunda fener kulesi, liman ofisi + bayrak, yamaçta ~20-40 beyaz/krem Ege evi (düz çatı veya kiremit kırma çatı, mavi panjurlar).
   - **Zemin düzenlemeleri:** `TerrainField`'e `pads` (döndürülmüş dikdörtgen dolgu/tarama) ve `clearings` (bitki yasak alanı) eklendi. Marina havuzu −4,5 m'ye taranır, rıhtım arkası +1,45 m'ye doldurulur; fener tabanı düzleştirilir; ikmal iskelesi önü −3,2 m. Arazi bu düzenlemelerle üretilir → yapı ve arazi tutarlı.
   - **Deniz feneri:** burunda 17 m beyaz kule, galeri, fener odası, kırmızı kubbe, bekçi evi.
   - **İkmal iskelesi:** 40 m ahşap iskele, uç ışığı, depo kulübesi, sandıklar, 1 bağlama yeri.
   - **IALA A seyir işaretleri (13):** 7 kardinal (adacıkların güvenli tarafına göre K/D/G/B — doğru renk bantları ve tepe işaretleri), marina girişinde yanal (mendirek ucunun karşıt rengi; limana girerken sancak yeşil / iskele kırmızı geometriden hesaplanır), güvenli su yaklaşma şamandırası, mendirek feneri, iskele feneri, deniz feneri.
   - **Işık karakterleri:** Q W · Q(3) W 10s · Q(6)+LFl W 15s · Q(9) W 15s · Fl R/G 4s · LFl W 10s · Fl G/R 5s · Fl G 3s · Fl(2) W 10s.
2. `BuoySystem.ts` — tür başına tek `InstancedMesh`; her şamandıra okyanus yüzeyine senkron (yükseklik + dalga eğimine göre yatma, yumuşatılmış); <2,5 km her kare, <8 km 4 karede bir, ötesi 12 karede bir güncellenir.
3. `NavLights.ts` — tüm seyir/sokak/ev ışığı parlamaları tek `THREE.Points` + tek draw call (gerçek `PointLight` yok). Uzakta sabit piksel boyutu, yakında fiziksel boyut.
4. `LighthouseLight.ts` — 54° aralıklı iki dönen hacimsel ışın, 10 s'de tam tur → gözlemciye Fl(2) W 10s olarak görünür (çakma, ışın hizasından hesaplanıyor); fener odası gece yanar.
5. `StructureMeshes.ts` — yapı primitifleri 600 m kümelerde birleştirilir (küme başına 1 draw call).
6. Gece faktörü güneş yüksekliğinden: ışıklar güneş ~7°'nin altına inince yanmaya başlar.
7. `WorldManager`: `getNavMarks()`, `getBerths()`, `getStructurePlan()`, `getNightFactor()` — Adım 4 (yanaşma), 6 (harita/görev) için hazır.

### Doğrulama (2b)
- `tsc` 0 hata, build başarılı (1,271 MB / gzip 357 KB; 2a'ya göre +25 KB).
- `npx tsx scripts/world-check.ts` (5 seed): plan deterministik; marina her seed'de kuruldu; tüm marina bağlama yerleri ≥ 4,5 m derinlikte; ikmal bağlama yeri yeterince derin; tüm yüzen şamandıralar ≥ 3 m derin suda; fener zemini r=6 m'de 0,00 m sapma. Tümü geçti.
- Tarayıcı (seed 42, swiftshader): 10 görünümde konsol hatası yok. Gece görünümünde fener ışını dönüyor, mendirek (yeşil/kırmızı) ve kardinal çakarları görünüyor. Kardinal şamandıra dalgaya oturuyor ve yatıyor.
- Regresyon: Okyanus Laboratuvarı ekranı Adım 0 referansıyla aynı (dünya yok); menüye dönünce dünya ve yapılar serbest bırakılıyor.
- FPS (yazılım GL, GERÇEK DEĞİL): menü 2,2 / dünya 2,1.
- Referans görüntüler: `docs/baseline/world-seed42-{spawn,marina,marina-close,marina-aerial,marina-night,hidden-bay,cove,lighthouse,lighthouse-night,cardinal,overview}-2026-12-05.jpg` (2a görüntüleri 2b zemin düzenlemeleriyle güncellendi).

### Bilinen sınırlamalar (2b)
- Tekne yapıların, şamandıraların ve adaların içinden geçebilir — çarpışma Adım 4.
- Işık parlamalarına pus uygulanmıyor (geceleri uzak ışıklar belki fazla net).
- Işık boyutu için ekran yüksekliği `window.innerHeight × DPR` ile yaklaşık hesaplanıyor (dinamik çözünürlük ölçeği hesaba katılmıyor).
- Evlerin duvarları eğimli zemine gömülerek oturuyor (arazide ev başına düzleştirme yok); dik yamaçlarda ev yerleştirilmiyor.
- Bayrak, ağaçlar, şamandıralar dışında hareketli öğe yok (rüzgârda sallanma yok).

## Sıradaki: Adım 3 — Kıyı suyu
- Sığ su dalga davranışı, kıyı köpüğü, ıslak kum. `WorldManager.heightAt(x,z)` (batimetri) hazır. FFT shader'ına dokunmadan önce/sonra ekran görüntüleriyle karşılaştırılmalı; shader değişikliği gerekirse önce sorulacak.
- Kayıt sistemi tek slot; ana menü "Ayarlar" yalnızca kalite + ses.

## Adım 3 — Kıyı suyu
ZEN ve Kariyer modlarında kameranın çevresindeki 512 m alan 4 m aralıklı batimetriyle örneklenir. Derinlik, yüzey dalgasının genliğini, tekne su sorgularını, taban kırılmasını ve kıyı köpüğünü etkiler. Islanan sahil koyulaşır ve pürüzlülüğü azalır. FFT spektrum hesaplaması değişmedi. Sıradaki adım 4: çarpışma ve yanaşma.

## Adım 4 — Çarpışma ve yanaşma
ZEN ve Kariyer modlarında gövde boyutuna göre sığlık, rıhtım, iskele, mendirek taşları ve dünya şamandıralarıyla temas denetlenir. Teknenin yatay hareketi ve dönüşü boyunca ara konumlar sınanır. Bağlama yerine 5 m içinde, iskeleye paralel (±30°) ve en fazla 0,8 m/s hızla yaklaşınca bağlanma düğmesi görünür. Bağlı tekne dalgayla hareket etmeyi sürdürür. Masaüstü genişliğinde marinaya bağlanma, mobil genişlikte palamar çözme ve hızlı iskele geçişinin engellenmesi seed 42 ile sınandı.

## Adım 5 — NPC trafiği
Başlangıç bölgesinde balıkçı, marina açığında yelkenli ve ikmal iskelesi açığında motorlu tekne için dünya seed'inden bağımsız alt-seed türetilir. Dairesel rotalar kurulurken sığlıklar ve sabit engeller 4 m aralıklarla sınanır. Uygun rota bulunamazsa o tekne oluşturulmaz. Tekneler dalga yüksekliğini ve eğimini izler, önlerindeki oyuncu için yavaşlar. Hareketli gövdeler oyuncunun çarpışma denetimine dahildir. Menüye dönüldüğünde geometri ve malzemeler serbest bırakılır.

Beş seed ile üç teknenin oluşması, hareket, yol verme, tekrar hızlanma ve gövde teması kontrol edildi. Mobil görünümde Kariyere giriş ve menüye dönüş denendi. Sıradaki adım 6: keşif ve görevler.

## Adım 6 — Keşif ve görevler
Seyir defterinde oyuncu, kıyı noktaları ve yaklaşık ada konumları gösterilir. Seçili hedefin pusula yönü ve uzaklığı defter kapalıyken de görünür. ZEN ve Kariyer modlarında kıyı keşifleri kaydedilir. Kariyerde oyuncu fener görevini kabul eder, denizden fenere yaklaşır (+100 XP), marinaya bağlanarak yük alır ve ikmal iskelesine bağlanarak teslim eder (+150 XP). Her 250 XP bir seviye kazandırır. Kayıt anahtarı korunur, v1 kayıtları ilk ilerleme kaydında v2 olarak yazılır.

Tarayıcı testinde seed 42 ile eski bir Kariyer kaydından başlandı. Test tekneyi hedeflerin yakınına taşıdı. Görev kabulü, her iki bağlanma düğmesi, yük alımından sonra sayfa yenileme, mobil görünümde teslim, keşif listesi ve önceki XP'nin korunması doğrulandı. ZEN modunda hedef seçimi ayrıca kontrol edildi. Sıradaki adım 7: performans ve mobil.
