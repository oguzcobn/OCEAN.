# OCEAN. 2.2.1-rc.1 — EXTREME PERFORMANCE ENGINE | Gerçek QA & Benchmark Raporu

**Tarih:** 8 Aralık 2026  
**Sürüm Durumu:** **`2.2.1-rc.1` (Release Candidate)** — Donanım GPU (60 FPS masaüstü) ve fiziksel mobil cihaz (30 FPS mobil) doğrulamaları bu headless SwiftShader ortamında yapılamadığından sürüm bilinçli olarak **RC** bırakılmıştır.  
**Kapsam:** Aşama 02 (Performans Telemetrisi, Adaptif Çözünürlük, Tek Döngü / Sekme Duraklatma ve 2.1.0 ↔ 2.2.0 Gerçek Karşılaştırması)  
**Canlı Dağıtım (`deploy:baba` / push):** Yapılmadı (canlı BABA. sitesi değiştirilmedi)

---

## 1. P0 — Doğrulama Komutları (Gerçek Çalışma Ortamı)

Bağımlılıklar `bun.lock` dosyasına uygun olarak `bun install --frozen-lockfile` (187 paket) ile kuruldu; çalışma ortamı Node.js `v22.14.0` + Chromium headless shell (`SwiftShader Vulkan WebGL2`) ile doğrulandı.

| Komut | Sonuç | Kapsam / Detay |
|---|---|---|
| `npm run qa:core` | **BAŞARILI (çıkış: 0)** | `tsc --noEmit` (0 hata), `qa:stage01` (**8/8**), `qa:stage02` (**11/11**), `qa:world` (**5/5 seed**), `vite build` (`1.719` modül, `487 ms`) |
| `npm run qa:browser` | **BAŞARILI (çıkış: 0)** | Masaüstü (`1280×720`) & Mobil (`390×844`), `seed=42`, `12 POI`, `65 chunk`, `108.876` dünya üçgeni, `0 pageerror` |
| `npm run qa:performance` | **BAŞARILI (çıkış: 0)** | Masaüstü & Mobil, sabit ve dinamik ölçekte **4 × 120 karelik tam ölçüm penceresi**, `0 hata`, sentetik sekme gizleme/devam doğrulaması `PASS`, `stage02-performance.json` üretildi |

---

## 2. P1 — Darboğaz Ölçümü ve Optimizasyon Kararı

Gerçek profilleme ve kod denetimi sonuçları:

- **CPU Simülasyon Yükü (`lastSimulationCpuMs`):** Masaüstünde **6.7–8.5 ms**, mobilde **7.3–9.3 ms** (`OceanEngine.stepSimulation` içinde kare başına `new THREE.*` veya `Float32Array` bellek tahsisi yok; `FrameHistory` O(1) tahsissiz `Float64Array` halka tamponu).
- **CPU Render Gönderim Yükü (`lastRenderSubmitCpuMs`):** Masaüstünde **3.8–4.5 ms**, mobilde **1.6–2.4 ms**. Toplam JS/CPU kare maliyeti **~9–12.5 ms/kare** ile 60 FPS (16.67 ms) CPU bütçesinin içindedir.
- **Draw Calls & Geometri:** Masaüstünde `267–309` draw call (`83.392–116.374` üçgen, `188–195` geometri, `54` doku); mobilde `196–221` draw call (`54.984–55.812` üçgen, `171–176` geometri, `50–52` doku).
- **Dünya Streaming:** `world-check.ts` üzerinde 5 seed'in tamamında arazi örnekleme maliyeti **0.54–0.95 µs/nokta**; tarayıcıda `initialCoverage: true`, `pendingJobs: 0`.
- **React Arayüz Güncellemeleri:** `OceanEngine.ts` telemetri callback'i zaten **~4 Hz** (`diagAccum >= 0.25 sn`) olarak sınırlandırılmıştır.
- **Açılış Süresi (`navigationToFirstFrameObservedMs`):** Masaüstünde **3.02 sn** (`firstFrameSubmittedMs: 2.86 sn`), mobilde **2.76 sn** (`firstFrameSubmittedMs: 2.64 sn`) — **< 5 saniye hedefi sağlandı**.
- **Ana Darboğaz:** Bu ortamdaki `619 ms` (masaüstü) ve `340 ms` (mobil) kare aralıklarının ~%98'i **SwiftShader yazılım WebGL2 piksel rasterleştirmesinden** kaynaklanmaktadır. Mevcut `FramePerformance.ts`, `PerformanceManager.ts` ve `OceanEngine.ts` mimarisi zaten sıfır tahsisli ve tek-boyutlandırmalı olduğundan, grafik/fizik riski doğuracak gereksiz kod değişikliği yapılmamıştır.

---

## 3. P2 — Grafik ve Oynanış Koruma Doğrulaması

- FFT motoru (`FFTCompute.ts`), dalga modeli (`WaveCascades.ts`, `SpectrumGenerator.ts`), su shader'ları (`WaterMaterial.ts`), kaldırma kuvveti (`BuoyancyPhysics.ts`), köpük/iz/su altı/atmosfer/hava/ses/dünya/görev/kayıt dosyaları **hiç değiştirilmeden** korundu.
- **2.1.0 ↔ 2.2.0 Görsel Eşdeğerlik (`seed=42`, `ZEN`, aynı kamera/hava):**
  - Masaüstü (`1280×720`): **MAE = 1.48 / 255**, ±25 px içinde **%98.7**, ortalama RGB `[163.9, 179.9, 183.3]` vs `[164.0, 179.8, 183.3]`.
  - Mobil (`390×844`): **MAE = 1.87 / 255**, ±25 px içinde **%98.4**, ortalama RGB `[162.7, 168.8, 169.8]` vs `[162.7, 168.8, 169.8]`.

---

## 4. P3 — Adaptif Performans, Framebuffer ve Yaşam Döngüsü Doğrulaması

- **Gerçek WebGL2 Framebuffer Boyutu Değişimi (`gl.drawingBufferWidth` × `gl.drawingBufferHeight`):**
  - `low` (`scale: 0.75`): `960 × 540` (raporla birebir eşleşti)
  - `medium` (`scale: 0.85`): `1088 × 612` (tek `setDrawingBufferSize` çağrısıyla gerçek framebuffer büyüdü)
  - `high` (yazılım GL üst sınırı `0.85`): `1088 × 612`
  - `low` geri dönüş (`scale: 0.75`): `960 × 540`
  - *(Not: `AdaptiveRenderScale`, yazılım GL üzerinde önceki ölçek korumasını (`<= 0.85`) bilerek korur; dinamik ölçek düşürme/toparlanma kuralları 11/11 CPU testinde doğrulanmıştır.)*
- **Sekme Gizleme / Devam Etme:** `document.hidden = true` olduğunda `renderedFrames` 500 ms boyunca `0` kare ilerledi (`paused: true`, `simStoppedWhileHidden: true`); tekrar görünür olduğunda güvenli şekilde devam etti (`resumed: true`).
- **Sızıntı Koruması:** `OceanEngine.ts` içinde tek `frameHandle` kilidi (`if (!this.canRender() || this.frameHandle !== null) return`), `cancelScheduledFrame()` ile RAF/timeout temizliği ve `releaseFrameSync()` ile WebGL2 `WebGLSync` fence silme yolu korundu.

---

## 5. P4 — Gerçek Karşılaştırma Benchmark'ı (2.1.0 vs 2.2.0 / 2.2.1-rc.1)

> **Önemli Uyarı:** Aşağıdaki ölçümler aynı yerel makinede **SwiftShader yazılım WebGL2** (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`) üzerinde alınmıştır. **Gerçek ekran kartı (donanım GPU) veya fiziksel mobil cihaz performansı değildir.**

| Metrik (`seed=42`, `ZEN`, `quality=low`) | 2.1.0 Masaüstü | 2.2.1-rc.1 Masaüstü | 2.1.0 Mobil (390×844) | 2.2.1-rc.1 Mobil (390×844) |
|---|---|---|---|---|
| **Açılış (Engine hazır)** | 2.552 ms | 2.524 ms (`1. kare: 2.862 ms`, `gözlenen: 3.021 ms`) | 2.383 ms | 2.385 ms (`1. kare: 2.642 ms`, `gözlenen: 2.762 ms`) |
| **Açılış Hedefi (< 5.000 ms)** | Sağlandı | **Sağlandı (3.02 sn)** | Sağlandı | **Sağlandı (2.76 sn)** |
| **Gerçek Render Çözünürlüğü** | `960 × 540` | `960 × 540` (`scale=0.75`) | `292 × 633` | `292 × 633` (`scale=0.75`) |
| **Ortalama Kare Süresi / FPS** | `154.17 ms` / `6.49 FPS` *(uyarı\*)* | **`619.24 ms` / `1.61 FPS`** *(ham, kıstırmasız)* | `178.95 ms` / `5.59 FPS` *(uyarı\*)* | **`340.09 ms` / `2.94 FPS`** *(ham, kıstırmasız)* |
| **1% Low FPS** | `2.00 FPS` *(500 ms kıstırmalı\*)* | **`1.39 FPS`** *(gerçek en yavaş %1)* | `2.00 FPS` *(500 ms kıstırmalı\*)* | **`2.57 FPS`** *(gerçek en yavaş %1)* |
| **P95 / P99 Frame Time** | `500 / 500 ms` *(kıstırmalı\*)* | **`661.4 / 679.2 ms`** | `390.7 / 500 ms` *(kıstırmalı\*)* | **`377.6 / 383.8 ms`** |
| **CPU Simülasyon / Render Gönderim** | Ölçülmüyor (`null`) | **`6.7–8.5 ms` / `3.8–4.5 ms`** | Ölçülmüyor (`null`) | **`7.3–9.3 ms` / `1.6–2.4 ms`** |
| **Gerçek GPU Süresi (`gpuTimeMs`)** | `null` (desteklenmiyor) | `null` (desteklenmiyor) | `null` (desteklenmiyor) | `null` (desteklenmiyor) |
| **Draw Calls** | `280–300` | `267–309` | `222–240` | `196–221` |
| **JS Bellek (`usedJSHeapSize`)** | `20.64–26.29 MB` | `21.74 MB` | `24.88–26.73 MB` | `26.49 MB` |

*\*2.1.0 Telemetri Sapması Notu:* 2.1.0 sürümündeki eski `PerformanceManager`, tamponu başlangıçta sentetik `16.67 ms` değerleriyle dolduruyor ve uzun kareleri `500 ms` üst sınırıyla kıstırıyordu; bu nedenle SwiftShader üzerinde yapay olarak yüksek `6.49 FPS` ve yapay `500 ms` tavanı gösteriyordu. 2.2.x sürümündeki `FramePerformance.ts` hem sentetik doldurmayı hem de `500 ms` kıstırmasını kaldırarak gerçek, dürüst kare sürelerini ölçmektedir.

---

## 6. RC Kalma Gerekçesi ve Hedef Değerlendirmesi

| Hedef | Durum | Açıklama |
|---|---|---|
| Açılış süresi < 5 saniye | **DOĞRULANDI** | Masaüstü `3.02 sn`, Mobil `2.76 sn` |
| Masaüstü 60 FPS (Donanım GPU) | **ÖLÇÜLMEDİ** | Yalnızca SwiftShader yazılım WebGL2 mevcut (`fpsVerified: false`) |
| Mobil 30 FPS (Fiziksel Cihaz) | **ÖLÇÜLMEDİ** | Fiziksel telefon/tablet GPU'su mevcut değil |
| Gerçek GPU Zamanlayıcı (`gpuTimeMs`) | **ÖLÇÜLMEDİ** | `null` — donanım WebGL timer query yok |

Bu kritik donanım hedefleri henüz fiziksel cihazda ölçülmediği için sürüm **`OCEAN. 2.2.1-rc.1`** olarak bırakılmıştır.

---

## 7. Yerel Önizleme ve Donanım Test Komutları

```bash
cd OCEAN_2.2_SOURCE
bun install --frozen-lockfile
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
# Ayrı terminalde (gerçek GPU penceresiyle):
OCEAN_HEADLESS=0 npm run qa:performance
```
