# OCEAN. 2.4.0-rc.1 — MARITIME PHYSICS ENGINE
Girdi: OCEAN. 2.3.1-rc.1. Yeni oyun motoru değil; mevcut BuoyancyPhysics üzerine sınırlı değişiklik.

- MaritimeDynamics.ts: üç tekne için ayarlanabilir birinci dereceden gaz/dümen tepkisi (saniye): Zodiac 0.16/0.12, ahşap tekne 0.32/0.22, yük gemisi 0.85/0.55. Bunlar gerçek gemi katsayıları değil, oyun hissi için başlangıç ayarlarıdır.
- BuoyancyPhysics.ts: mevcut 60 Hz üst sınırındaki eşit alt-adımlar korunur; gaz ve dümen her alt-adımda güncellenir. Fren derhal nötr; tekne gizlenince, taşınınca ve değişince aktüatör sıfırlanır. Geçersiz dt ve komutlar filtrelenir. Görsel model ve telemetri son uygulanan gazı kullanır.
- Durgun ve güçsüz tekne dümen torku sıfır; akış/prop wash ile sınırlı, sıfır çevresinde sürekli işaretli dümen otoritesi. Tam akış kazancı öncekiyle aynı. Basitleştirilmiş oyun modeli, MMG veya CFD doğrulaması değildir.
- Sabit kare başı heave telemetrisi, hava durumu sönümü ve suya dönüş düzeltmesi 60 Hz referansından zamana bağlı hale getirildi.
- FFT, su shader, dalga örnekleme, tekne kütleleri, kaldırma kuvveti geometrisi, liman navigasyonu, kayıt, görev, dünya ve mevcut grafik/ses motorlarına dokunulmadı.

## Çalıştırma
`bun install --frozen-lockfile` (önceki kilit dosyası korunur)
`npm run qa:core` / `npm run qa:stage04:integration` / `npm run qa:shaders`
`npm run preview -- --host 127.0.0.1 --port 4173` (build ardından)
Ayrı terminal: `npm run qa:maritime`, `npm run qa:browser`, `npm run qa:performance`, `npm run qa:visual`.
Playwright tarayıcı testleri için gerekirse ayrı ortamda Playwright ve Chromium kur. Canlı URL kullanma.
`qa:maritime`: 3 gövde × 3 örnekleme hızı (30/60/120) × 3 sentetik su senaryosu = 27 izole gerçek integrator testi. Sonuçlar finite, quaternion ve mevcut hız sınırlarını kontrol eder; rota ve heave metrikleri raporlanır. Tam oynanış testi veya gemi sertifikası değildir.

## Doğrulama
Bu ortamda 12 yeni CPU, 5 yeni mock step, 8 kayıt, 11 performans, 5 dünya seed, 5 eski mock render, 18 izole GLES3 shader kontrolü geçti. 66 TS/TSX dosyası transpile edildi, sözdizimi hatası yok. Tam TypeScript/Vite, Playwright gerçek integrator, fiziksel cihaz FPS, gerçek oyun sürüşü ve ses testleri bekliyor. Önceki QA raporları tarihsel kayıt; 2.4 ölçümü değildir. Aşama 04 RC.

## Kaynaklar
- Fossen, Marine Craft Model: https://www.fossen.biz/html/marineCraftModel.html
- Yasukawa & Yoshimura, MMG standard method: https://doi.org/10.1007/s00773-014-0293-y
- MARIN rudder mathematical model: https://doi.org/10.3233/ISP-240004
Yalnızca modelleme prensipleri (gövde/itki/dümen ayrımı, akışa bağlı dümen); katsayılar oyun için seçildi.
