# OCEAN. 2.12.1-rc.1 — Stage 12 (Immersive Audio) QA Raporu

- **Sürüm**: `2.12.1-rc.1` (Taban: `OCEAN_2.12.0_RC1_STAGE12_IMMERSIVE_AUDIO_LIGHT_SOURCE.zip`)
- **Tarih**: 8 Aralık 2026
- **Çalışma Ortamı**: Node `v22.14.0`, Bun `1.4.5` (`bun install --frozen-lockfile`, 187 paket, `bun.lock` değiştirilmedi), Chromium Headless Playwright, WebGL2 `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`
- **Sürüm Durumu**: **RC (`2.12.1-rc.1`)** — Gerçek fiziksel hoparlör/kulaklık dinleme doğrulaması, donanım GPU 60 FPS, fiziksel mobil 30 FPS, `gpuTimeMs` ve harici Mesa `libEGL.so.1` izole shader betikleri bu headless SwiftShader çalışma ortamında doğrulanamadığı için sürüm bilinçli olarak RC bırakılmıştır.

## 1. P0 — Otomatik Doğrulama ve Regresyon Matrisi

| Komut | Kapsam | Sonuç | Not |
| :--- | :--- | :--- | :--- |
| `bun install --frozen-lockfile` | Kilitli bağımlılık kurulumu | **PASS** | 187 paket, `bun.lock` değiştirilmedi |
| `npm run qa:core` (`2.12.1-rc.1`) | `tsc --noEmit` + `stage01`–`stage12` + `stage12:audio` + `qa:world` + `vite build` | **PASS** | 0 TS hatası; `qa:stage12` **11/11**, `qa:stage12:audio` **8/8**, tüm önceki CPU/mesh/kamera/dünya testleri PASS; `vite build` 1,735 modül, 563 ms |
| `npm run qa:audio` (`2.12.1-rc.1`) | Masaüstü (`1280×720`) + Mobil (`390×844`) gerçek tarayıcı Web Audio grafiği ve RMS | **PASS** | 2 viewport × 9/9 kontrol, `errors: []` |
| `npm run qa:activities` | Stage 11 balıkçılık & dalış | **PASS** | 2 viewport × 4/4 kontrol, `errors: []` |
| `npm run qa:missions` | Stage 10 keşif görevleri | **PASS** | 2 viewport × 5/5 kontrol, `errors: []` |
| `npm run qa:traffic` | Stage 09 liman & 5 NPC tekne | **PASS** | 2 viewport × 5/5 kontrol, `errors: []` |
| `npm run qa:ecosystem` | Stage 08 deniz ekosistemi | **PASS** | 2 viewport × 5/5 kontrol, `errors: []` |
| `npm run qa:world:browser` | Stage 05 açık dünya streaming | **PASS** | 2 viewport × 3 bölge, `errors: []` |
| `npm run qa:maritime` | Stage 04 tekne fiziği | **PASS** | 27/27 kontrol, `errors: []` |
| `npm run qa:vessels` | Stage 06 tekne detayları & göstergeler | **PASS** | 6/6 kontrol, `errors: []` |
| `npm run qa:browser` | Stage 01 temel tarayıcı duman testi | **PASS** | 2 viewport, 0 `pageerror` |
| `npm run qa:weather` | Stage 07 hava geçişleri (8 senaryo) | **KOŞULLU (EXIT 1)** | 8/8 senaryo `ok: true`, 0 shader/WebGL/JS hatası; çıkış kodu `1` yalnızca korumalı ortam proxy'sindeki Google Fonts `net::ERR_CERT_AUTHORITY_INVALID` kaynaklı |
| `npm run qa:visual` | Stage 03 görsel yakalamalar (12 sahne) | **KOŞULLU (EXIT 1)** | 12/12 sahne yakalandı, 0 shader/WebGL/JS hatası; çıkış kodu `1` yalnızca Google Fonts `net::ERR_CERT_AUTHORITY_INVALID` kaynaklı |
| `npm run qa:performance` | 120 karelik pencere (Ses Kapalı + Ses Açık, `seed=42`) | **PASS (Yazılım WebGL)** | `fpsVerified: false`, `gpuTimeMs: null` (SwiftShader donanım GPU değildir) |
| `npm run qa:shaders` | İzole Mesa EGL su shader derleme | **ATLANDI (EXIT 1)** | `OSError: libEGL.so.1: cannot open shared object file` (canlı Chromium WebGL2 tüm shader'ları 0 hatayla derledi) |
| `npm run qa:weather:shaders` | İzole Mesa EGL hava/atmosfer shader | **ATLANDI (EXIT 1)** | `OSError: libEGL.so.1: cannot open shared object file` (canlı Chromium WebGL2 tüm shader'ları 0 hatayla derledi) |

## 2. P1 — Immersive Audio Doğrulaması (`AudioDynamics.ts` & `AudioSystem.ts`)

- **Modüller korundu**: `AudioDynamics.ts` ve `AudioSystem.ts` grafiği (6 sürekli gürültü döngüsü, 2 motor osilatörü, 3 ortak deterministik gürültü tamponu, ana lowpass, dinamik kompresör ve maks. 4 eşzamanlı sıçrama sesi sınırı) değiştirilmeden korundu.
- **Kullanıcı tıklamasıyla başlatma ve autoplay koruması**: Sayfa açılışında `contextState: 'none'` (otomatik grafik yok); `Deniz Sesi` düğmesine gerçek tıklama ile `contextState: 'running'`, `loops: 6`, `oscillators: 2`, `enabled: true` doğrulandı.
- **Master ses sinyali RMS ölçümü**:
  - Masaüstü (`1280×720`): `audibleRms: 0.02044` → susturulunca `mutedRms: 0`
  - Mobil (`390×844`): `audibleRms: 0.02060` → susturulunca `mutedRms: 0`
  - Ses seviyesi ölçekleme: `setVolume(0.2)` (`target: 0.2`, `rms: 0.00698`) → `setVolume(0.9)` (`target: 0.9`, `rms: 0.03039`) monoton artış doğrulandı.
- **Üç tekne motor profilleri, gaz, mesafe ve stereo pan**:
  - Motor frekans sırası (`throttle: 0.8`, `dist: 5 m`): Zodiac (`87.6 Hz`, filter `248 Hz`) > Mahogany (`76.6 Hz`, filter `221 Hz`) > Cargo Ship (`41.4 Hz`, filter `150 Hz`).
  - Gaz ve mesafe değişimi: Zodiac rölanti (`46.0 Hz`) → tam gaz (`92.8 Hz`); `5 m` kazanç (`0.0558`) → `80 m` kazanç (`0.00797`); sol/sağ stereo pan (`-0.5` / `+0.5` ve `-0.6` / `+0.7`).
- **Hava, liman ve su altı geçişleri**:
  - Yüzeyde (`windSpeed: 15`, `Hs: 2`, `rain: 0.8`, liman `30 m`): `wave: 0.393`, `foam: 0.189`, `wind: 0.216`, `rain: 0.272`, `harbor: 0.0939` (`harborPan: 0.7`), `busHz: 18000`.
  - Su altında (`y: -3 m`): `busHz: 850`, `under: 0.5`, `wave/foam/wind/rain/harbor: 0`, motor filtresi `95 Hz`.
- **Sıçrama sınırı ve yaşam döngüsü**:
  - 50 ardışık `playSplash(0.8)` çağrısında eşzamanlı ses sayısı `<= 4` sınırında kaldı.
  - Simülasyon duraklatma (`simulationSpeed: 0` → `paused: true`, `masterTarget: 0`), gizli sekme (`document.hidden = true` → `renderBlocked: true`, `masterTarget: 0`), `webglcontextlost` / `webglcontextrestored` kapısı ve çift `dispose()` (`contextState: 'none'`, `loops + oscillators + voices === 0`, `disposed: true`) doğrulandı.
- **Kapsam dürüstlüğü**: Bu sesler prosedürel Web Audio sentezidir; gerçek kaydedilmiş motor, hidrofon veya martı/insan sesi değildir. Headless tarayıcıda gerçek hoparlör veya kulaklık dinlemesi yapılmamıştır.

## 3. P2 — Performans Karşılaştırması (`2.11.1-rc.1` → `2.12.1-rc.1`, Ses Kapalı vs Ses Açık)

Tüm ölçümler `seed=42`, `adaptive=false`, `renderScale=0.75`, 120 karelik pencere altında **SwiftShader Vulkan yazılım WebGL2** ile alınmıştır (**donanım ekran kartı performansı değildir**, `fpsVerified: false`, `gpuTimeMs: null`):

| Profil | Sürüm / Durum | Ort. Kare / FPS | P95 / P99 (ms) | CPU Sim / Render (ms) | Draw Calls / Üçgen | JS Heap (MB) | Temizlik |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Masaüstü (`1280×720`) | `2.11.1-rc.1` (Ses Kapalı) | 615.75 ms / 1.62 FPS | 657.3 / 778.5 | 6.8 / 2.4 | 274 / 105,348 | — | — |
| Masaüstü (`1280×720`) | `2.12.1-rc.1` (Ses Kapalı) | 616.63 ms / 1.62 FPS | 655.0 / 807.2 | 6.6 / 4.5 | 273 / 105,248 | — | — |
| Masaüstü (`1280×720`) | `2.12.1-rc.1` (Ses Açık: 6 loop, 2 osc) | 634.27 ms / 1.58 FPS | 690.0 / 855.4 | 14.6 / 4.2 | 273 / 105,248 | 28.04 / 29.75 | `cleanupOk: true` |
| Mobil (`390×844`) | `2.11.1-rc.1` (Ses Kapalı) | 346.08 ms / 2.89 FPS | 393.9 / 507.2 | 6.6 / 3.7 | 209 / 55,896 | — | — |
| Mobil (`390×844`) | `2.12.1-rc.1` (Ses Kapalı) | 347.98 ms / 2.87 FPS | 386.2 / 387.3 | 6.8 / 1.8 | 203 / 55,704 | — | — |
| Mobil (`390×844`) | `2.12.1-rc.1` (Ses Açık: 6 loop, 2 osc) | 358.68 ms / 2.79 FPS | 382.4 / 387.3 | 7.3 / 2.2 | 203 / 55,704 | 28.04 / 31.57 | `cleanupOk: true` |

## 4. Fiziksel Cihaz ve Kulaklık Manuel Dinleme Kontrol Listesi

Yerel ortamda `bun install --frozen-lockfile && npm run build && npm run preview -- --host 127.0.0.1 --port 4173` çalıştırıp düşük kulaklık ses seviyesinden başlayarak şunları dinleyin:
1. Sayfa ilk açıldığında ses çalmadığını, `Deniz Sesi` düğmesine tıklandığında yumuşak yükseldiğini doğrulayın.
2. Zodiac, Mahogany ve Cargo Ship arasında geçiş yapıp gazı artırdıkça motor tonunun ve mesafe azalımının temiz değiştiğini, rahatsız edici patlama/clipping olmadığını kontrol edin.
3. Kamerayı teknenin soluna/sağına döndürerek stereo pan yönünü doğrulayın.
4. Sakin deniz, fırtına ve yağmur profilleri arasında geçiş yapın; marinaya yaklaşınca hafif liman ortam katmanını dinleyin.
5. Su altı dalış kamerasına geçip 850 Hz alçak geçiren boğuk akustik geçişini ve yüzeye çıkınca açılmasını dinleyin.
6. Simülasyonu duraklatın, başka sekmeye geçip geri dönün, sesi kapatıp tekrar açın; takılı kalan osilatör veya gürültü olmadığını doğrulayın.

## 5. Mutlak Kurallar ve Paket Doğrulaması

- FFT motoru, su shader'ları, tekne fizikleri, 16 atmosfer profili, 3 tekne, 5 NPC, dünya, ekosistem, balıkçılık, dalış, görevler ve kayıtlar korundu.
- Yeni bağımlılık eklenmedi; `bun.lock` değiştirilmedi; canlı `BABA.` sitesine dokunulmadı; Aşama 13'e geçilmedi; Claude kullanılmadı.
- **Paket Boyutu ve SHA-256**:
  - `OCEAN_2.12.1-rc.1_STAGE12_SOURCE.zip`: **9.39 MiB** (225 dosya, `< 15 MiB` hedefi sağlandı, 46 QA PNG'si hariç) — `5adccda14be460f4bc3fd14d8e628652959060144c264a616fc007ee30f85893`
  - `OCEAN_2.12.1-rc.1_SCREENSHOTS.zip`: **14.61 MiB** (46 PNG) — `e064a4ee1b25a3819c8b28dc36edea1c659f58e33386738e9c8b08636cf56c24`
  - `stage12-audio.json`: `05d195e36b20ca2520c995451c71038217190274a6fbe238d052388ca6b4fc6d`
  - `stage12-performance.json`: `6d144ed94f3454e748bcdcff02b9f3642f282c68ef7ed00389b86a02320665a7`
