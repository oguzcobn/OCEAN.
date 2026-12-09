# OCEAN. 2.3.1-rc.1 — PHOTOREALISTIC OCEAN ENGINE | Gerçek QA & Görsel Karşılaştırma Raporu

**Tarih:** 8 Aralık 2026  
**Sürüm Durumu:** **`2.3.1-rc.1` (Release Candidate)** — Donanım GPU 60 FPS, fiziksel mobil 30 FPS ve Mesa `libEGL.so.1` izole GLES3 shader testi bu headless SwiftShader ortamında çalıştırılamadığından sürüm bilinçli olarak **RC** bırakılmıştır.  
**Kapsam:** Aşama 03 (`WaterOpticsGLSL.ts`, `WaterMaterial.ts`, `AtmosphereSystem.ts`), 6 optik senaryoda `2.2.1-rc.1 ↔ 2.3` masaüstü/mobil A/B görsel karşılaştırması ve performans korunumu  
**Canlı Dağıtım (`deploy:baba` / push):** Yapılmadı (canlı BABA. sitesi değiştirilmedi; Aşama 04'e geçilmedi)

---

## 1. P0 — Doğrulama Komutları

Bağımlılıklar `bun.lock` dosyasına uygun olarak `bun install --frozen-lockfile` (187 paket) ile kuruldu; çalışma ortamı Node.js `v22.14.0` + Chromium headless shell (`SwiftShader Vulkan WebGL2`) ile doğrulandı.

| Komut | Sonuç | Detay |
|---|---|---|
| `npm run qa:core` | **BAŞARILI (çıkış: 0)** | `tsc --noEmit` (0 hata), `qa:stage01` (**8/8**), `qa:stage02` (**11/11**), `qa:world` (**5/5 seed**), `vite build` (`1.720` modül, `750 ms`) |
| `npm run qa:shaders` | **ATLANDI** | Bu VM ortamında Linux Mesa `libEGL.so.1` kütüphanesi yok (`STAGE03_README_TR.md` talimatına göre atlandı olarak raporlandı). Tüm gerçek shader'lar canlı Chromium WebGL2'de 0 GLSL hatasıyla derlenip bağlandı. |
| `npm run qa:browser` | **BAŞARILI (çıkış: 0)** | Masaüstü (`1280×720`) ve Mobil (`390×844`), `seed=42`, `12 POI`, `65 chunk`, `108.876` dünya üçgeni, `0 pageerror` |
| `npm run qa:visual` | **12/12 SAHNE YAKALANDI** | `2.3` ve `2.2.1-rc.1` baseline için 6 senaryo × 2 viewport = 24 ekran görüntüsü; `0` shader/WebGL/JS hatası *(çıkış kodu 1 yalnızca sandbox proxy'sinin harici Google Fonts `ERR_CERT_AUTHORITY_INVALID` konsol uyarısından kaynaklandı)* |
| `npm run qa:performance` | **BAŞARILI (çıkış: 0)** | Masaüstü & Mobil, sabit ve dinamik ölçekte **4 × 120 karelik tam pencere**, `0` hata, sekme gizleme/devam `PASS` |

---

## 2. P1 — Fotogerçekçi Su Sistemleri Doğrulaması

ChatGPT tarafından geliştirilen `src/engine/WaterOpticsGLSL.ts`, `src/engine/WaterMaterial.ts` ve `src/engine/AtmosphereSystem.ts` dosyaları eksiksiz korundu; FFT dalga motoru, dalga geometrisi, tekne fiziği, dünya, limanlar, NPC tekneler, keşifler, görevler ve kayıtlar değiştirilmedi.

Canlı tarayıcıda 6 senaryo boyunca doğrulanan optik bileşenler:
- **Fresnel yansımaları & atmosfer-ufuk tutarlılığı:** Güneşli Akdeniz, gün batımı ve gece sahnelerinde gökyüzü-ufuk geçişi ve grazing-angle yansımaları tutarlı, keskin bantlanma veya siyah kenar yok.
- **GGX güneş parıltıları (`golden-hour`):** Dalga eğimleri boyunca temiz güneş yolu parıltısı; aşırı parlama (`>=254` piksel) yalnızca güneş diski merkezinde `%0.16` (masaüstü) / `%0.58` (mobil).
- **Ay ışığı yansımaları (`moonlight`):** 2.3'te gece ufuk görünürlüğü ve ay yansıması belirgin biçimde iyileşti (`Luma 47.8 → 50.5` masaüstü, `43.3 → 45.2` mobil).
- **Dalga yüzeyinde ışık geçirgenliği & köpük (`storm`):** 3.5 m dalga yüksekliğinde tepe geçirgenliği (subsurface scattering) ve beyaz köpükler bozulma olmadan işlendi.
- **Derinliğe bağlı renkler, kumlu taban & caustics (`shallow-tropical`):** 4 m derinlikte turkuaz sığ su, kumlu taban ve caustics dengeli; `0.00%` siyah piksel, `0.00%` aşırı parlama.
- **Su altı & Snell penceresi (`underwater`):** 8 m derinlikte su altı hacim rengi ve yüzey kırılması hatasız; `0.00%` siyah piksel, `0` shader hatası.
- **Tekne izleri:** Zodyak bot arkasında köpük ve izler korundu.

---

## 3. P2 — Görsel Karşılaştırma Benchmark'ı (`2.2.1-rc.1` vs `2.3`)

Her iki sürüm aynı yerel makinede, aynı `seed=42`, aynı kamera modları, aynı hava/saat ön ayarları, aynı kalite profili (`low`, `renderScale=0.75`) ve aynı çözünürlüklerde (`960×540` masaüstü, `292×633` mobil) yakalandı.

| Senaryo | Masaüstü MAE (0–255) | Masaüstü Luma (`2.2 → 2.3`) | Mobil MAE (0–255) | Mobil Luma (`2.2 → 2.3`) | Siyah Piksel (2.3) | Aşırı Parlama `>=254` (2.3) |
|---|---|---|---|---|---|---|
| 1. Güneşli Akdeniz (`12:00`) | 0.05 | 172.7 → 172.8 | 0.01 | 158.9 → 158.9 | %0.00 | %0.00 |
| 2. Gün Batımı (`18:00`) | 0.75 | 188.0 → 187.1 | 0.63 | 183.7 → 183.1 | %0.00 | %0.16 / %0.58 |
| 3. Tropik Sığ Su (`4 m`, `11:00`) | 0.86 | 185.1 → 184.3 | 0.54 | 163.9 → 163.4 | %0.00 | %0.00 |
| 4. Fırtınalı Açık Deniz (`Hs 3.5 m`) | 0.64 | 117.3 → 118.1 | 0.27 | 116.9 → 117.3 | %0.00 | %0.00 |
| 5. Ay Işığında Gece (`01:00`) | **2.56** | **47.8 → 50.5** | **3.05** | **43.3 → 45.2** | %0.00 | %0.00 |
| 6. Su Altı / Snell (`8 m`, `12:00`) | 0.00 | 150.8 → 150.8 | 0.70 | 144.2 → 144.3 | %0.00 | %0.00 |

*(Not: Tüm sahnelerde `NaN`, siyah kare, shader derleme hatası veya görsel bozulma gözlenmedi; görsel değişiklik için kod müdahalesi gerekmedi.)*

---

## 4. P3 — Performans Korunumu (`2.2.1-rc.1` vs `2.3.1-rc.1`)

> **Yazılım WebGL2 Uyarısı:** Aşağıdaki ölçümler `SwiftShader Vulkan` yazılım rasterleştiricisi üzerinde alınmıştır; **gerçek ekran kartı (donanım GPU) veya fiziksel mobil FPS performansı değildir.**

| Metrik (`npm run qa:performance`, `adaptive=false`) | 2.2.1-rc.1 Masaüstü | 2.3.1-rc.1 Masaüstü | 2.2.1-rc.1 Mobil (390×844) | 2.3.1-rc.1 Mobil (390×844) |
|---|---|---|---|---|
| **Açılış (gözlenen ilk kare)** | 3.021 ms | **2.947 ms** | 2.762 ms | **2.816 ms** |
| **Ortalama Kare Süresi / FPS** | 619.24 ms / 1.61 FPS | 636.93 ms / 1.57 FPS | 340.09 ms / 2.94 FPS | **338.58 ms / 2.95 FPS** |
| **P95 / P99 Frame Time** | 661.4 / 679.2 ms | 658.2 / 775.4 ms | 377.6 / 383.8 ms | 387.0 / 420.1 ms |
| **CPU Simülasyon / Render Gönderim** | 7.9 / 4.5 ms | **6.7 / 4.2 ms** | 7.3 / 2.4 ms | 8.8 / 1.6 ms |
| **Draw Calls / Üçgen** | 267 / 104.628 | **267 / 104.628** | 196 / 54.984 | 202 / 55.176 |
| **Geometri / Doku Sayısı** | 192 / 54 | **192 / 54** | 172 / 50 | **172 / 50** |
| **Gerçek GPU Süresi (`gpuTimeMs`)** | `null` | `null` | `null` | `null` |
| **Sekme Gizleme / Devam Etme** | `PASS` | `PASS` | `PASS` | `PASS` |

Yeni render geçişi veya ek doku eklenmediği (`drawCalls: 267`, `textures: 54`, `geometries: 192` birebir aynı) ve performans motorunun korunduğu doğrulandı.

---

## 5. RC Kalma Gerekçesi ve Yerel Çalıştırma

Sürüm aşağıdaki doğrulanmamış donanım kapıları nedeniyle **`2.3.1-rc.1`** olarak bırakılmıştır:
- Fiziksel GPU (60 FPS masaüstü) ve fiziksel mobil cihaz (30 FPS mobil) performansı ölçülmemiştir (`fpsVerified: false`).
- Linux Mesa `libEGL.so.1` bu VM'de bulunmadığından `npm run qa:shaders` izole GLES3 betiği atlanmıştır.

Yerel önizleme ve gerçek donanım doğrulaması için:
```bash
cd OCEAN_2.3_SOURCE
bun install --frozen-lockfile
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
# Ayrı terminalde (görünür Chromium / gerçek GPU ile):
OCEAN_HEADLESS=0 npm run qa:visual
OCEAN_HEADLESS=0 npm run qa:performance
```
