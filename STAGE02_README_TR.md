# OCEAN. 2.2.0 — EXTREME PERFORMANCE ENGINE (yayın öncesi kaynak adayı)

## Temel ve kapsam
- Kullanıcının gönderdiği tam 2.1.0 kaynak ZIP'i değişmeden korunur. Yeni proje ondan türetilmiştir. Önceki QA raporu Aşama 01'e aittir, bu sürümün sonucu değildir.
- Mevcut FFT, su shader'ı, spektrum, köpük, kaldırma kuvveti, ada üretimi, yanaşma, tekne trafiği, görev, kayıt, ses ve arayüz dosyaları değiştirilmedi.
- Yeni performans altyapısı varsayılan görüntü profilini değiştirmez. Dinamik Ölçek mevcut kullanıcı seçeneğiyle etkinleştirilir; yazılım GL için önceki ölçek sınırı korunur.
- Canlı BABA. sitesine dağıtım yapılmadı.

## Uygulanan gerçek değişiklikler
1. `FramePerformance.ts`: 120 karelik O(1) toplamlı halka tampon; geçersiz örnek koruması; gerçek uzun kare süreleri; P95/P99 ve en yavaş %1 karelerin ortalama süresinden 1% low FPS. Ölçülmemiş veri `null` döner.
2. Adaptif çözünürlük: 500 ms karar pencereleri, 1 s sürekli yük, 4 s sürekli toparlanma, 1 s bekleme; profilin 0.65–1.0 katı, mevcut mutlak 0.5 alt sınırı. Değişimler yalnızca render tamponuna uygulanır. Manuel profil ve FFT örnek sayısı değişmez.
3. `OceanEngine.ts`: gerçek render tamponu değişimini tek işlemle uygular; aynı ölçülerin tekrar tahsisini engeller. Görünmeyen sekmede ve kayıp WebGL bağlamında render/timer/fence durdurulur. Geri dönüşte zaman örnekleri temizlenir; simülasyon zaman adımı ve mevcut oyun durumu korunur. Boşta ikinci döngü oluşturulmaz.
4. `getPerformanceReport()`: ilk kare CPU gönderim süresi (ağ yüklemesi veya GPU tamamlanma süresi değildir), gerçek kare aralığı metrikleri, son simülasyon CPU süresi ve render gönderim CPU süresi, çizim tamponu boyutu, draw calls, üçgen, geometri ve doku sayaçları. GPU timer ölçümü yapılmadığından null kalır.
5. `stage02-performance.mjs`: yerel önizlemede izole tarayıcı bağlamı, seed 42, masaüstü ve mobil viewport, sabit/dinamik ölçek karşılaştırması; son 120 ölçülen kare aralığı, render sürücüsü, gerçek çizim boyutu, dünya istatistikleri ve sentetik görünürlük olayı kontrolü. Yetersiz örnek başarılı sayılmaz. Mobil viewport fiziksel cihaz değildir.

## Bu ortamda doğrulananlar
- Yeni saf CPU testleri: 11/11.
- Eski kayıt/görev testleri: 8/8.
- Mevcut dünya testleri: 5 seed / 5 seed.
- Kaynak sınıftan çıkarılmış gerçek yöntemlerin mock entegrasyon testleri: 5/5. Bu testler tarayıcı/GPU yerine taklit edilmiş zamanlayıcı, görünürlük ve GL kullanır.
- FramePerformance.ts strict TypeScript kontrolü geçti. 63 TS/TSX dosyası TypeScript transpileModule sözdizimi kontrolünden geçti. Bu tam proje tip denetimi değildir.
- Tam proje lint/build bu ortamda doğrulanamadı: node_modules yok, `npm run lint` TS2688: vite/client bulunamadı. Gerçek WebGL/GPU/FPS ve görsel karşılaştırma yeni sürüm için bekliyor. Performans artışı veya 60 FPS henüz iddia edilmemektedir.

## Gemini Neon / yerel kurulum
```sh
bun install --frozen-lockfile
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
```
İkinci terminalde Playwright mevcutsa:
```sh
npm run qa:browser
npm run qa:performance
```
Playwright yoksa ayrı test ortamına kur; bağımlılık kilidini izinsiz değiştirme. `OCEAN_HEADLESS=0` görünür Chromium açar; gerçek donanım hızlandırması ayrıca sürücüden doğrulanmalı. Test sürücü ve ölçüm pencerelerini raporlar. 120 örneğe ulaşılmadığında zaman aşımı/failure kaydedilir. 60 FPS masaüstü/30 FPS mobil hedefleri ancak uygun fiziksel cihazda yeterli örnekle değerlendirilebilir.

İsteğe bağlı mock tekrar testi: `OCEAN_TYPESCRIPT_PATH=/path/to/typescript node scripts/stage02-loop-check.cjs` (TypeScript 5.8.3 compiler API ile yerelde doğrulandı, projedeki farklı compiler sürümünde bu yardımcı testin çalışması garanti edilmez). 

## Sürüm geçiş kapısı
Tam derleme, eski/yeni regresyonlar, aynı seed ve koşullarda görsel karşılaştırma, gerçek donanım ve fiziksel mobil testleri yapılmadan Aşama 02'yi tam kapatma. Stage03'e geçme. `deploy:baba` çalıştırma. Orijinal kaynak ve 2.1.0 arşivini sakla.
