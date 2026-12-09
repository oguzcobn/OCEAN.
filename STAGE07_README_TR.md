# OCEAN. 2.7.0-rc.1 — ATMOSPHERE & WEATHER
Taban: kullanıcının 2.6.1-rc.1 kaynak ZIP'i. BABA. canlı siteye dokunulmadı.

## Uygulanan kod
- `WeatherDynamics.ts`: tüm yumuşatılan deniz durumu alanları için tamamlanma kontrolü, döngüsel saat, sınırlı ve kesintisiz yağmur/sis/spray hareket integralleri. 30/60/120 Hz testleri.
- `SeaStatePresets.ts`: 23:00 → 01:00 gibi gece geçişleri en kısa yol; 14 eski preset ve varsayılan aynı. İki yeni preset (Morning Mist, Passing Shower), mevcut Calm Mediterranean dalga spektrumunu kullanır. Hava parametreleri sanatsal oyun değerleridir.
- `OceanEngine.ts`: tüm interpolasyon alanları hedefe yaklaşmadan geçişi tamamlamaz; gerçek `simDt` dünya hava efektlerine iletilir; `getWeatherTransition()` tanı amaçlı salt-okunur kopya.
- `WeatherSystem.ts`: yağmur, spray, sis adveksiyonu anlık hız × geçmiş zaman yerine hız integrali. Büyük/negatif dünya koordinatlarında doğru mod; seed hız çarpanları 1/256 hassasiyetli; görsel parçacık kaynakları dispose edilir. Yağmur/spray/sis sayısı değiştirilmedi.
- `ScreenSpaceWeatherSystem.ts`: ters smoothstep sınırları GLSL tanımlı biçime getirildi; parallax katsayısı nicemlenerek 256 periyotlu wrap; simülasyon hızı 0 iken hareket fazları ilerlemez. Yoğunluk yumuşatması gerçek zamana bağlı kalır.
- Yeni gölge, doku, ışık, render pass veya bağımlılık yok. Yeni volumetrik bulut motoru ve otomatik hava takvimi eklenmedi. Mevcut bulut/atmosfer shader'ı korundu.

## Kontroller
- 11/11 yeni CPU testi, 16×16×3 = 768 yönlü preset çifti/frekans kontrolü (aynı preset dahil).
- 2/2 izole yağmur/sis GLES3 derleme-bağlama testi (Mesa llvmpipe).
- Önceki 51 CPU kontrolü, 5 seed dünya üretimi, 5+5+3 mock entegrasyon kontrolü ve 18 izole shader testi geçti.
- 76 TS/TSX dosyası global TypeScript ile transpile edildi, 0 sözdizimi hatası. Bu tam tsc typecheck değildir; three dahil bağımlılıklar yerel ortamda yok. Tam build ve 8 yeni Playwright hava senaryosu çalıştırılmadı.
- Eski 14 preset metni ve orijinal motor/dünya/fizik dosyaları hash/byte düzeyinde kontrol edildi. Önceki QA verileri geçmiş sürümlere aittir; yeni sürüm için canlı test olarak yorumlanmamalıdır.

## Neon doğrulaması
`bun install --frozen-lockfile`, `npm run qa:core`, `npm run preview -- --host 127.0.0.1 --port 4173`. Ayrı terminalde Playwright kurulumu olan ortamda `npm run qa:weather`, `npm run qa:visual`, `npm run qa:performance`, `npm run qa:vessels`, `npm run qa:maritime`, `npm run qa:world:browser`, `npm run qa:browser`. Mesa EGL varsa `npm run qa:weather:shaders` ve `npm run qa:shaders`.
Yeni tarayıcı betiği, gece yarısı geçişi/sis, yağmur, rüzgâr değişimi ve berrak havaya dönüşü iki viewport'ta test eder. Yazılımsal GPU çok yavaşsa zaman aşımı gerekebilir; test kriterlerini gevşetme. Ekran görüntüleri elle incelenmeli; shader hatası olmaması tek başına görsel onay değildir. `qa-results/stage07-weather/stage07-weather.json` çıktısını paylaş.
