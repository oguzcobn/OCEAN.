# OCEAN. 2.3.0-rc.1 — PHOTOREALISTIC OCEAN ENGINE

Temel: kullanıcının OCEAN_2.2.1-rc.1_STAGE02_SOURCE.zip arşivi. Aşama 02 yazılım testleri başarılı; fiziksel GPU 60 FPS / mobil 30 FPS kapısı hâlâ açık. Bu bir geliştirme adayıdır, canlı yayın değildir.

## Değişiklikler
- WaterOpticsGLSL.ts: mevcut dielektrik Fresnel fonksiyonu bağımsız GLSL kütüphanesine taşındı; giriş kosinüsü sınırlandı, Snell/TIR korundu. GGX doğrudan yansımanın Fresnel'i mikro-yüzey yarı-vektöründe hesaplanıyor; çift lobe bir yarı-vektör paylaşıyor; D paydası iptal hatasına karşı yeniden düzenlendi; ışık/görüş yüzeyin arkasındaysa katkı sıfır.
- WaterMaterial.ts: atmosfer ve yüzey yansıması arasında fiziksel tutarlılık; gecede ay ufuk görünürlüğü, kontrollü ileri saçılma, mevcut caustic soğurumunu kullanan yaklaşık gelen ışık zayıflaması, uzakta köpük detayının yumuşatılması. Ters smoothstep sınırları düzeltildi. Bunlar fiziksel olarak esinlenmiş gerçek zamanlı yaklaşımlar; optik enerji kalibrasyonu ve görsel beğeni henüz doğrulanmadı. Dalga geometri/FFT, kıyı derinliği, gövde su kesiti ve mevcut doku örnekleme sayısı değiştirilmedi.
- AtmosphereSystem.ts: ortak gökyüzü/yansıma GLSL'de negatif tabanlı pow yerine kare, ters smoothstep yerine tamamlayıcı düzgün geçiş, yükselti clamp. Atmosferin TS motor mantığı değiştirilmedi.
- Önceki QA raporları tarihi kanıttır. Yeni QA raporlarında package.json sürümü okunur.

## Doğrulama
- 18/18 Mesa llvmpipe yazılım OpenGL ES 3.2: iki gerçek shader çiftinin compile/link'i ve 16 piksel readback sayısal kontrolü. Three.js standart deklarasyonları harness'te sağlanır; tonemapping/colorspace chunk'ları bu izole testte çıkarılır. Bu tam Three.js/WebGL entegrasyon testi değildir.
- 8/8 kayıt + görev, 11/11 performans CPU, 5/5 dünya seed'i, 5/5 mevcut taklit edilmiş render döngüsü kontrolleri. Kaynakların TypeScript 5.8.3 ile sözdizimsel transpile kontrolü: 64 dosya, 0 sözdizimi tanısı. Tam tip denetimi veya Vite build değildir.
- Chromium yerel EGL başlatamadı; proje bağımlılıkları yok. Görsel karşılaştırma, gerçek tarayıcı render, gerçek donanım FPS ve gerçek mobil cihaz bekliyor.

## Neon
1. bun install --frozen-lockfile
2. npm run qa:core
3. Linux Mesa varsa npm run qa:shaders (yoksa atlandı olarak raporla)
4. npm run preview -- --host 127.0.0.1 --port 4173 (önce build)
5. Ayrı terminal: npm run qa:browser; npm run qa:visual; npm run qa:performance
6. 2.2.1-rc.1'i ayrı yerel portta aç. Aynı stage03-visual.mjs betiğini, OCEAN_QA_URL ve ayrı OCEAN_QA_OUT kullanarak karşılaştırma için çalıştır. Betik laboratuvarda 6 optik sahneyi masaüstü/mobil viewport'ta yakalar, otomatik görsel kalite onayı vermez. A/B için kamera/dalga fazı, render profili ve piksel çözünürlüğünü eşitle; farklılıkları kayda al. ZEN kıyı, seyir, görev ve liman testlerini ayrıca yap.
7. Tam browser/build doğrulanmadan sürümü stable yapma. Donanım FPS ölçülmediyse raporla. Canlıya deploy etme.

Kaynaklar: Khronos GLSL smoothstep spec (https://github.com/KhronosGroup/OpenGL-Refpages/blob/main/gl4/smoothstep.xml); OpenPBR microfacet Fresnel (https://github.com/AcademySoftwareFoundation/OpenPBR/blob/main/index.html). Yeni shader lobe karışımı görsel bir yaklaşımdır, tam fiziksel BRDF sertifikasyonu değildir.
