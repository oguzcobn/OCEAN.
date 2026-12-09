# OCEAN. 2.11.1-rc.1 — Stage 11 (Fishing & Diving) QA Raporu

- **Sürüm**: `2.11.1-rc.1` (Taban: `OCEAN_2.11.0_RC1_STAGE11_FISHING_DIVING_LIGHT_SOURCE.zip`)
- **Tarih**: 8 Aralık 2026
- **Çalışma Ortamı**: Node `v22.14.0`, Bun `1.4.5` (`bun install --frozen-lockfile`, 187 paket, `bun.lock` değiştirilmedi), Chromium Headless Playwright, WebGL2 `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`
- **Sürüm Durumu**: **RC (`2.11.1-rc.1`)** — Donanım GPU 60 FPS, fiziksel mobil 30 FPS, `gpuTimeMs` ve harici Mesa `libEGL.so.1` izole shader betikleri bu SwiftShader çalışma ortamında doğrulanamadığı için sürüm bilinçli olarak RC bırakılmıştır.

## 1. P0 — Otomatik Doğrulama ve Regresyon Matrisi

| Komut | Kapsam | Sonuç | Not |
| :--- | :--- | :--- | :--- |
| `bun install --frozen-lockfile` | Kilitli bağımlılık kurulumu | **PASS** | 187 paket, `bun.lock` değiştirilmedi |
| `npm run qa:core` (`2.11.1-rc.1`) | `tsc --noEmit` + `stage01`–`stage11` + `stage11:camera` + `qa:world` + `vite build` | **PASS** | 0 TS hatası; `qa:stage11` **12/12**, `qa:stage11:camera` **3/3** (gerçek Three.js `0.187.0` ile), tüm önceki CPU/mesh/dünya testleri PASS; `vite build` 1,734 modül, 562 ms |
| `npm run qa:activities` | Masaüstü (`1280×720`, career) + Mobil (`390×844`, zen) balıkçılık & dalış | **PASS** | 2 viewport × 4/4 kontrol, `errors: []` |
| `npm run qa:missions` | Stage 10 keşif görevleri regresyonu | **PASS** | 2 viewport × 5/5 kontrol, `errors: []` |
| `npm run qa:traffic` | Stage 09 liman & deniz trafiği (5 NPC tekne) | **PASS** | 2 viewport × 5/5 kontrol, `errors: []` |
| `npm run qa:ecosystem` | Stage 08 deniz ekosistemi (balık sürüleri, balinalar) | **PASS** | 2 viewport × 5/5 kontrol, `errors: []` |
| `npm run qa:world:browser` | Stage 05 açık dünya streaming (3 yeni bölge) | **PASS** | 2 viewport × 3 bölge, `errors: []` |
| `npm run qa:maritime` | Stage 04 tekne fiziği (3 tekne × 3 Hz × 3 senaryo) | **PASS** | 27/27 kontrol, `errors: []` |
| `npm run qa:vessels` | Stage 06 tekne detayları ve göstergeler | **PASS** | 6/6 kontrol, `errors: []` |
| `npm run qa:browser` | Stage 01 temel tarayıcı duman testi | **PASS** | 2 viewport, 0 `pageerror` |
| `npm run qa:weather` | Stage 07 hava geçişleri (8 senaryo) | **KOŞULLU (EXIT 1)** | 8/8 senaryo `ok: true`, 0 shader/WebGL/JS hatası; çıkış kodu `1` yalnızca korumalı ortam proxy'sindeki Google Fonts `net::ERR_CERT_AUTHORITY_INVALID` hatasından kaynaklı |
| `npm run qa:visual` | Stage 03 görsel yakalamalar (12 sahne) | **KOŞULLU (EXIT 1)** | 12/12 sahne yakalandı, 0 shader/WebGL/JS hatası; çıkış kodu `1` yalnızca Google Fonts `net::ERR_CERT_AUTHORITY_INVALID` kaynaklı |
| `npm run qa:performance` | 120 karelik pencere (`adaptive=false/true`, `seed=42`) | **PASS (Yazılım WebGL)** | `fpsVerified: false`, `gpuTimeMs: null` (SwiftShader donanım GPU değildir) |
| `npm run qa:shaders` | İzole Mesa EGL su shader derleme testi | **ATLANDI (EXIT 1)** | `OSError: libEGL.so.1: cannot open shared object file` (canlı Chromium WebGL2 tüm shader'ları 0 hatayla derledi) |
| `npm run qa:weather:shaders` | İzole Mesa EGL hava/atmosfer shader testi | **ATLANDI (EXIT 1)** | `OSError: libEGL.so.1: cannot open shared object file` (canlı Chromium WebGL2 tüm shader'ları 0 hatayla derledi) |

## 2. P1 — Balıkçılık Sistemi Doğrulaması (`MarineActivities.ts` & `MarineActivitiesPanel.tsx`)

- **Modüller korundu**: `MarineActivities.ts` ve `MarineActivitiesPanel.tsx` değişiklikleri bozulmadan korundu.
- **Dört balık türü**: `Sardalya`, `Levrek`, `Çipura`, `Uskumru` — seed/konum/derinlik tabanlı deterministik karşılaşma mantığı `qa:stage11` (12/12) ile doğrulandı.
- **Tarayıcı akışları (`qa:activities` + ek tarayıcı testleri)**:
  - **Olta atma & duraklatma**: Açık tıklama (`Olta at`) sonrası simülasyon duraklatıldığında (`simulationSpeed: 0`) durum `Duraklatıldı` olarak güncellendi ve ilerleme çubuğu 1.5 sn boyunca sabit kaldı.
  - **Simülasyon süresi ve tekil ödül**: 5–10 **simülasyon saniyesi** (gerçek zaman değil) sonunda `Oltayı çek` ile tam 1 balık kaydedildi; aynı oturum ikinci kez ödül vermedi.
  - **İptal ve güvenlik kapıları**: `Oltayı topla` düğmesi oturumu kayıt yazmadan kapattı (`cancelViaButton: true`); gaz verildiğinde (`throttle: 0.5`) oturum otomatik iptal oldu (`cancelViaThrottle: true`); `cargo_ship` seçiliyken `Olta at` devre dışı kaldı (`cargoShipBlocked: true`); `mahogany_launch` ile uygun koşullarda etkinleşti (`mahoganyAllowed: true`).
  - **Kalıcılık ve modlar**: Menüye dönüş ve yeniden yüklemede `journal.marine`, `journal.expedition` ve `journal.mission` korundu. Kariyer (`250 XP` değişmedi) ve ZEN (`career?.xp === undefined`) modlarında balıkçılık tamamen isteğe bağlı kaldı ve XP/para vermedi.
- **Kapsam dürüstlüğü**: Mevcut sistemde fiziksel olta modeli, olta ipi veya balık yakalama/çekme 3B animasyonu bulunmaz; balık kayıtları ekosistemdeki canlı mesh bireylerine bağlı değildir.

## 3. P2 — Su Altı Keşif (Dalış) Doğrulaması

- **Gerçek kamera ve koy gözlemi (`qa:activities` + ek tarayıcı testleri)**:
  - `Dalış kamerası` düğmesiyle su altı kamerasına geçildi (`Kamera derinliği · 3.0 m`), `Sedir Koyu` gözlemi tek seferde kaydedildi (`✓ Sedir Koyu`) ve tekrar kayıt düğmesi devre dışı kaldı (`disabled: true`).
  - **Panel hareket ve derinlik düğmeleri**: `İleri` (800 ms sönümlü geçişte `+1.58 m`), `Derine` (`-0.53 m`) ve `Yukarı` (`+0.28 m`) düğmeleri kamera konumunu gerçek zamanlı güncelledi.
  - **Klavye kontrolleri (WASD + Q/E)**: Canvas odaklandığında `KeyW` (`+0.71 m`), `KeyQ` (`-0.29 m`) ve `KeyE` (`+0.13 m`) kamera hareketini doğruladı.
  - **Tekneye dönüş**: `Tekneye dön` düğmesi kamerayı tekrar tekne takip konumuna (`y: +0.78 m`) döndürdü.
  - **Taban/yüzey sınırları ve reddetme kuralları**: `qa:stage11` (12/12) ve `qa:stage11:camera` (3/3, gerçek Three.js ile) kara, sığ su (`< 1.5 m`), derinlik üst sınırı (`> 12 m`), deniz tabanı boşluğu (`< 0.75 m`) ve uzak kamera (`> 100 m`) reddetme kurallarını doğruladı.
  - **Görsel doğrulama**: `1280-fishing.png`, `1280-dive.png`, `390-fishing.png` ve `390-dive.png` ekran görüntüleri incelendi; su altı balık sürüleri, su altı gölgelendirmesi, caustics ve mobil/masaüstü arayüz yerleşimi temiz doğrulandı.

## 4. P3 — Performans Karşılaştırması (`2.10.1-rc.1` → `2.11.1-rc.1`)

Tüm ölçümler aynı koşullarda (`seed=42`, `adaptive=false`, `renderScale=0.75`, **SwiftShader Vulkan yazılım WebGL2**) alınmıştır. **SwiftShader sonuçları donanım GPU FPS'si değildir (`fpsVerified: false`, `gpuTimeMs: null`).**

### Standart Açılış ve 120 Karelik Benchmark

| Profil | Sürüm | İlk Kare (`firstFrameSubmittedMs`) | Ort. Kare / FPS | P95 / P99 (ms) | CPU Sim / Render (ms) | Draw Calls / Üçgen | Geometri / Doku |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Masaüstü (`1280×720`) | `2.10.1-rc.1` | 2,909.2 ms | 642.47 ms / 1.56 FPS | 673.3 / 829.9 | 6.7 / 2.0 | 273 / 105,248 | 194 / 54 |
| Masaüstü (`1280×720`) | `2.11.1-rc.1` | 2,947.5 ms | 615.75 ms / 1.62 FPS | 657.3 / 778.5 | 6.8 / 2.4 | 274 / 105,348 | 194 / 54 |
| Mobil (`390×844`) | `2.10.1-rc.1` | 2,695.0 ms | 371.63 ms / 2.69 FPS | 392.5 / 439.4 | 10.5 / 3.3 | 207 / 55,812 | 174 / 50 |
| Mobil (`390×844`) | `2.11.1-rc.1` | 2,809.1 ms | 346.08 ms / 2.89 FPS | 393.9 / 507.2 | 6.6 / 3.7 | 209 / 55,896 | 174 / 50 |

### Aktif Balıkçılık ve Dalış Sırasında Ölçülen Değerler (`2.11.1-rc.1`, Sedir Koyu)

| Senaryo | Ort. Kare / FPS | CPU Sim / Render (ms) | Draw Calls | Üçgen | Geometri / Doku | JS Heap (Kullanılan / Toplam) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Masaüstü — Aktif Balıkçılık | 698.9 ms / 1.43 FPS | 17.6 / 3.5 | 228 | 79,162 | 211 / 54 | 26.32 / 45.20 MB |
| Masaüstü — Su Altı Dalış | 676.2 ms / 1.48 FPS | 13.2 / 2.5 | 273 | 271,697 | 297 / 59 | 26.32 / 45.20 MB |
| Mobil — Aktif Balıkçılık | 452.9 ms / 2.21 FPS | 13.4 / 2.7 | 223 | 54,042 | 190 / 50 | 29.75 / 45.20 MB |
| Mobil — Su Altı Dalış | 426.6 ms / 2.34 FPS | 10.5 / 2.5 | 59 | 120,318 | 214 / 50 | 29.75 / 45.20 MB |

## 5. Mutlak Kurallar ve Paket Doğrulaması

- FFT motoru, su shader'ları, tekne fizikleri, 16 atmosfer profili, 3 tekne, 5 NPC tekne, ekosistem, görevler, eski kayıtlar ve dünya değiştirilmedi.
- Yeni bağımlılık eklenmedi; `bun.lock` korundu.
- Canlı `BABA.` sitesine dokunulmadı; Aşama 12'ye geçilmedi; Claude kullanılmadı.
- **Paket Boyutu ve SHA-256**:
  - `OCEAN_2.11.1-rc.1_STAGE11_SOURCE.zip`: **9.37 MiB** (213 dosya, `< 15 MiB` hedefine uygun, 46 QA PNG'si hariç) — `31ba04197f760a3c08404ed4b6f7b75ae96800dc8f2cee7d84e42baa9741890b`
  - `OCEAN_2.11.1-rc.1_SCREENSHOTS.zip`: **14.51 MiB** (46 PNG) — `12a88e01193c82b0753caf9a1dd215f92629e3a5e05fc900d0ca2f4df0d4001b`
  - `stage11-activities.json`: `cf8b627c9f1f5762b4634dced01f44fa3b56422c7a750e2be7b620ac1a34d4a6`
  - `stage11-performance.json`: `4ce0d228d2ef38ca35b66ea8f1bb259bd217eae987876d98b2cd83ff22db2ce0`
