# OCEAN. 2.4.1-rc.1 — MARITIME PHYSICS ENGINE | Gerçek QA & Benchmark Raporu

**Tarih:** 8 Aralık 2026  
**Sürüm Durumu:** **`2.4.1-rc.1` (Release Candidate)** — Donanım GPU 60 FPS, fiziksel mobil cihaz 30 FPS, Mesa `libEGL.so.1` izole shader testi ve gerçek ses çıkışı bu headless SwiftShader ortamında doğrulanamadığından sürüm bilinçli olarak **RC** bırakılmıştır.  
**Kapsam:** Aşama 04 (`MaritimeDynamics.ts`, `BuoyancyPhysics.ts`), 27 fizik laboratuvarı senaryosu, canlı oyun sistem testleri ve `2.3.1-rc.1 ↔ 2.4` gerçek karşılaştırması  
**Canlı Dağıtım (`deploy:baba` / push):** Yapılmadı (canlı BABA. sitesi değiştirilmedi; Aşama 05'e geçilmedi)

> **Modelleme Notu:** `MaritimeDynamics.ts` içindeki aktüatör zaman sabitleri (Zodiac `0.16/0.12 sn`, Mahogany `0.32/0.22 sn`, Cargo Ship `0.85/0.55 sn`) ve hidrodinamik parametreler oyun içi sürüş hissi katsayılarıdır; doğrulanmış gerçek gemi deneme verisi (MMG/CFD sertifikasyonu) değildir.

---

## 1. P0 — Doğrulama Komutları

Bağımlılıklar `bun.lock` dosyasına uygun olarak `bun install --frozen-lockfile` (187 paket) ile kuruldu; çalışma ortamı Node.js `v22.14.0` + Chromium headless shell (`SwiftShader Vulkan WebGL2`) ile doğrulandı.

| Komut | Sonuç | Detay |
|---|---|---|
| `npm run qa:core` | **BAŞARILI (çıkış: 0)** | `tsc --noEmit` (0 hata), `qa:stage01` (**8/8**), `qa:stage02` (**11/11**), `qa:stage04` (**12/12**), `qa:world` (**5/5 seed**), `vite build` (`1.721` modül, `606 ms`) |
| `npm run qa:stage04:integration` | **BAŞARILI (TS 5.8.3 ile 5/5)** | Projedeki `typescript@7.0.2` (tsgo) eski `ts.ScriptTarget.Latest` API'sini sunmadığından varsayılan çalıştırma hata verdi; dış dizindeki `typescript@5.8.3` (`OCEAN_TYPESCRIPT_PATH`) ile **5/5** kontrol geçti. |
| `npm run qa:shaders` | **ATLANDI** | Bu VM'de Linux Mesa `libEGL.so.1` kütüphanesi yok. Tüm shader'lar canlı Chromium WebGL2'de 0 GLSL hatasıyla çalıştı. |
| `npm run qa:maritime` | **BAŞARILI (27/27, çıkış: 0)** | 3 tekne × 3 frekans (`30/60/120 Hz`) × 3 senaryo (`calm/turn/swell`), `errors: []`, tüm 27 senaryoda `maxNormError = 2.22e-16` |
| `npm run qa:browser` | **BAŞARILI (çıkış: 0)** | Masaüstü (`1280×720`) ve Mobil (`390×844`), `seed=42`, `12 POI`, `65 chunk`, `108.876` dünya üçgeni, `0 pageerror` |
| `npm run qa:performance` | **BAŞARILI (çıkış: 0)** | Masaüstü & Mobil **4 × 120 karelik tam pencere**, `0` hata, sekme gizleme/devam `PASS`, açılış `< 5 sn` (`2.94 sn` masaüstü, `2.77 sn` mobil) |
| `npm run qa:visual` | **12/12 SAHNE YAKALANDI** | 6 optik senaryo × 2 viewport, `0` shader/WebGL/JS hatası *(yalnızca sandbox proxy harici Google Fonts sertifika uyarısı)* |

---

## 2. P1 & P4 — Üç Tekne Karakteri ve `2.3.1-rc.1 ↔ 2.4` Benchmark

Aynı tarayıcı, aynı kontrol dizisi ve aynı sakin su koşullarında (`dt = 1/60 s`) gerçek `BuoyancyPhysics.step()` integratörüyle ölçüldü:

| Tekne & Metrik | 2.3.1-rc.1 | 2.4.1-rc.1 | Değişim / Karakter Doğrulaması |
|---|---|---|---|
| **Zodiac** — 2. sn / 5. sn hız | 3.59 / 4.48 m/s | **3.45 / 4.47 m/s** | Hafif, çevik, sportif tepki (0.16 sn gaz) |
| **Zodiac** — Maks. hız / Geri / Cruise (`0.5`) | 4.55 / 1.67 / 2.62 m/s | **4.55 (8.8 kt) / 1.42 / 2.61 m/s** | Maksimum hız korundu, geri/cruise kontrollü |
| **Zodiac** — Fren durma / Dönüş yarıçapı | 0.93 sn / 4.2 m | **0.93 sn / 4.2 m** (`0.584 rad/s`) | Anında nötr + fren sönümü korundu |
| **Zodiac** — Fizik işlem süresi | 63.1 µs/adım | **65.0 µs/adım** (`0.065 ms/kare`) | İhmal edilebilir CPU farkı |
| **Mahogany** — 2. sn / 5. sn hız | 4.52 / 6.29 m/s | **4.06 / 6.22 m/s** | Dengeli, yumuşak gaz rampası (0.32 sn gaz) |
| **Mahogany** — Maks. hız / Geri / Cruise (`0.5`) | 6.58 / 2.34 / 3.64 m/s | **6.58 (12.8 kt) / 1.96 / 3.58 m/s** | Konforlu ivmelenme, maksimum hız korundu |
| **Mahogany** — Fren durma / Dönüş yarıçapı | 1.08 sn / 7.8 m | **1.08 sn / 7.8 m** (`0.478 rad/s`) | Orta genişlikte akıcı dönüş |
| **Mahogany** — Fizik işlem süresi | 37.8 µs/adım | **40.6 µs/adım** (`0.041 ms/kare`) | İhmal edilebilir CPU farkı |
| **Cargo Ship** — 2. sn / 5. sn hız | 1.93 / 3.71 m/s | **1.25 / 3.29 m/s** | **%35 daha ağır ve gerçekçi kalkış gecikmesi** (0.85 sn gaz) |
| **Cargo Ship** — Maks. hız / Geri / Cruise (`0.5`) | 5.41 / 1.41 / 2.10 m/s | **5.37 (10.4 kt) / 0.99 / 1.75 m/s** | Ağır gemi yüksek atalet karakteri |
| **Cargo Ship** — Fren durma / Dönüş yarıçapı | 2.32 sn / 25.8 m | **2.32 sn / 25.3 m** (`0.132 rad/s`) | Geniş dönüş dairesi (Zodiac'ın ~6 katı) |
| **Cargo Ship** — Fizik işlem süresi | 9.9 µs/adım | **8.6 µs/adım** (`0.009 ms/kare`) | Ek yük yok |

---

## 3. P2 — Deniz Durumu Hareketi (`Pitch / Roll / Heave`)

Sakin (`A=0.12 m`), orta (`A=0.60 m`) ve fırtınalı (`A=1.75 m`, ~`Hs 3.5 m`) dalgalarda 8 sn sürüş (`throttle=0.4`, `rudder=0.15`):

| Deniz Durumu | Zodiac (`Pitch / Roll / Heave`) | Mahogany (`Pitch / Roll / Heave`) | Cargo Ship (`Pitch / Roll / Heave`) | Sayısal Durum |
|---|---|---|---|---|
| **Sakin Deniz** | `1.2° / 0.6° / 0.17 m` | `1.2° / 0.5° / 0.16 m` | `0.8° / 0.0° / 0.08 m` | Tümü `finite`, ani sıçrama yok |
| **Orta Dalga** | `7.3° / 2.4° / 0.65 m` | `7.0° / 1.7° / 0.64 m` | `3.1° / 0.2° / 0.40 m` | Tümü `finite`, `2.3.1` ile uyumlu |
| **Fırtınalı Deniz** | `18.8° / 5.8° / 1.81 m` | `17.8° / 4.3° / 1.80 m` | `8.2° / 0.3° / 1.74 m` | Tümü `finite`, devrilme/NaN yok |

---

## 4. P3 — 30/60/120 Hz Kararlılığı ve Gerçek Oyun Sistemi Testleri

- **27 Laboratuvar Senaryosu (`stage04-maritime.json`):** `zodiac`, `mahogany_launch` ve `cargo_ship` için `30 / 60 / 120 Hz` frekanslarında `calm`, `turn`, `swell` senaryoları **27/27 PASS**. Konum sapması 30/60 Hz ile 120 Hz arasında santimetre mertebesinde (`cargo_ship` turn: `-1.628, 13.975` vs `-1.628, 13.967`), kuaterniyon norm hatası `2.22e-16`.
- **Gerçek Oyun İçi Kontroller (`seed=42`):**
  - **ZEN & Kariyer Modları:** Her iki mod `seed=42` ile `initialCoverage: true` olarak yüklendi.
  - **Tekne Değiştirme:** Canlı oyunda `zodiac → mahogany_launch → cargo_ship → zodiac` geçişi hatasız doğrulandı.
  - **Marina Yanaşma & Palamar Bağlama/Çözme:** `35` bağlama yeri (`berthCount: 35`) tespit edildi; bağlama aday algılaması (`candidateFound: true`), palamar bağlama (`mooredOk: true`, `mooredSite: "marina"`) ve çözme (`unmooredOk: true`) doğrulandı.
  - **NPC Tekne Trafiği:** `npcTrafficPresent: true`, `3` aktif NPC teknesi doğrulandı.
  - **İleri/Geri, Fren/Durdurma, Cruise:** Tüm 3 teknede doğrulandı.

---

## 5. Performans Korunumu (`2.3.1-rc.1` vs `2.4.1-rc.1`)

> **Yazılım WebGL2 Uyarısı:** Ölçümler `SwiftShader Vulkan` üzerindedir; **donanım GPU veya fiziksel mobil cihaz FPS performansı değildir.**

| Metrik (`npm run qa:performance`, `adaptive=false`) | 2.3.1-rc.1 Masaüstü | 2.4.1-rc.1 Masaüstü | 2.3.1-rc.1 Mobil | 2.4.1-rc.1 Mobil |
|---|---|---|---|---|
| **Açılış (gözlenen ilk kare)** | 2.947 ms | **2.939 ms** | 2.816 ms | **2.767 ms** |
| **Ortalama Kare Süresi / FPS** | 636.93 ms / 1.57 FPS | **619.50 ms / 1.61 FPS** | 338.58 ms / 2.95 FPS | 345.55 ms / 2.89 FPS |
| **P95 / P99 Frame Time** | 658.2 / 775.4 ms | **650.5 / 739.9 ms** | 387.0 / 420.1 ms | **376.3 / 386.2 ms** |
| **CPU Simülasyon / Render Gönderim** | 6.7 / 4.2 ms | **6.7 / 3.7 ms** | 8.8 / 1.6 ms | **6.6 / 1.3 ms** |
| **Draw Calls / Üçgen / Doku** | 267 / 104.628 / 54 | **267 / 104.628 / 54** | 202 / 55.176 / 50 | **200 / 55.092 / 50** |

---

## 6. RC Kalma Gerekçesi ve Yerel Çalıştırma

Sürüm aşağıdaki doğrulanmamış kritik donanım kapıları nedeniyle **`2.4.1-rc.1`** olarak bırakılmıştır:
- Donanım GPU 60 FPS masaüstü, fiziksel mobil cihaz 30 FPS ve `gpuTimeMs` ölçülmemiştir (`fpsVerified: false`).
- Linux Mesa `libEGL.so.1` bu VM'de bulunmadığından `npm run qa:shaders` atlanmıştır.
- Headless ortamda fiziksel ses çıkışı işitsel olarak doğrulanmamıştır (`AudioSystem.ts` kaynak/derleme düzeyinde korunmuştur).

Yerel önizleme ve donanım testi için:
```bash
cd OCEAN_2.4_SOURCE
bun install --frozen-lockfile
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
# Ayrı terminalde:
npm run qa:maritime
OCEAN_HEADLESS=0 npm run qa:performance
```
