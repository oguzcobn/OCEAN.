# OCEAN. 2.14.0-rc.1 — Captain Career & Economy

Temel: kullanıcının doğrulanmış 2.13.15-rc.1 Stage 13H kaynak arşivi (SHA-256 `cd993ce6a74b13f9d8626467891ed75deaa743a98249f3369491bb9afde06a6d`). 11 gemi modeli, 5 NPC, FFT, atmosfer ve dünya dosyaları değiştirilmedi. Yeni bağımlılık yok; bun.lock aynı.

## Oynanış
- Ana Menü → Kaptan Kariyeri: yeni kayıt 15.000 KR (kurgusal kredi), tam depolu Zodiac. Eski kariyer v1/v2 kaydı XP/seed/görevlerini korur; Seyir defteri → Kariyer ekonomisini başlat ile etkinleştirilir. Eski kayıt otomatik değiştirilmez.
- Seyir defteri → Kaptan işletmesi: bütçe, seçili tekne, yakıt, bakım, mesafe, sözleşme, gelir ve gider; Tekne pazarı ve filom ile 11 tekneye fiyat/seviye şartlarıyla erişim.
- Marina veya ikmal POI'sinin 600 m yakınında güvenli açık deniz alanında dur: <=1 kt, nötr gerçekleşen gaz, simülasyon çalışır, gemi boyutuna/draftına göre navigasyon açık. Servis noktaları ayrı terminal veya fiziksel iskele değildir. Özellikle 150 m gemi küçük iskeleye yanaştırılmaz.
- Sözleşme al → yükü teslim al → diğer servis bölgesine git → teslim et. Tek gemiye bağlı mantıksal yük; teslimat +125 XP ve tekneye özel KR; ters rota tekrar alınabilir. İptal ödülsüz; yük alındıktan sonra tekne değiştirme engellenir. Seyir defterinde hedef ve kuş uçuşu yön görünür. Eski görevler ve XP ödülleri ayrı kalır.
- Yakıt 3 KR/L, cüzdana göre kısmi dolum; bakım maliyeti eksik kondisyon ve bakım sınıfına bağlı. Gerçekleşen motor gazı/azimut yüküyle yakıt ve kullanım aşınması; gaz yokken motor yakıtı tüketilmez. Modelleme zamanının .05 sn fizik adımı üst sınırı kullanılır. Yakıt bitince motor itişi sıfır; %25 kondisyon altında %35 gaz sınırı. Yelken kuvveti bağımsızdır. Acil destek %5 depo, mevcut bütçeden mümkün olan bedel düşülür, gelir yaratmaz. Yeni olta avı kariyerde +120 KR; eski toplam avlar geriye dönük ödüllendirilmez.
- ZEN / laboratuvar ekonomi kısıtı yok. `ocean.save.v1` son aktif kayıt olarak korunur, `.career` ve `.zen` anahtarları ayrı mod snapshotlarıdır. Menüde ve pagehide/visibilitychange'de bekleyen ekonomi kaydı yazılır; seyirde ~5 fizik saniyesinde checkpoint. Tam konum ve yön kaydedilmez, ekonomi kariyerine yeniden girişte güvenli açık su başlangıcı seçilir. Yük, seçili gemi, kaynaklar, XP ve keşifler korunur. Tarayıcı yerel kayıt, sunucu/multiplayer güvenliği değil.

## Kapsam sınırları
Fiyatlar ve ödüller kurgusal, gerçek piyasa verisi değil. Yakıt eğrileri sadeleştirilmiş. Ticari yükün fiziksel ağırlığı, konteyner yükleme vinci, bağımsız terminal/liman şirketi inşası, fiziksel çekme operasyonu, aktif ticari ağ avcılığı, gelir vergisi, gerçek para veya multiplayer yok. Bakım mekanik aşınmayı soyutlar; arıza/hasar animasyonu yok. Bu aşama işleyen ekonomi çekirdeği + arayüzdür.

## Yerel testler
- `qa:stage14` 22/22 CPU/mocked storage; gerçek deterministik dünya geometrisi.
- `qa:stage14:navigation` 110/110; 5 seed × 2 servis bölgesi × 11 gemi, gerçek arazi/çarpışma kodu, matematik mock, dinamik trafik ve rota sürüşü dahil değil.
- `qa:stage14:propulsion` 5/5; üretim step/integrateBody metotları, sentetik su, matematik mock; gerçek Three.js değil.
- Önceki 18 CPU paketi, world, ses grafiği mock, loop ve step mock başarılı (cpu.log). Önceki 13D–13H integratör 127/127 matematik mock; izole Mesa EGL su/hava 20/20. 135 TS/TSX dosyası sözdizimi başarılı. Tam tip/derleme yok: `vite/client` ve `three` bağımlılıkları bu ortamda mevcut değil.
- 13H performans açığı: aktif feeder ilk kare desktop 6420 ms, mobile emülasyon 5085.8 ms; hedef 5000 ms, Stage 17 açık. Donanım GPU/physical mobile/long voyage hâlâ açık.
- Playwright `qa:career` betiği eklendi ve sözdizimi kontrol edildi; gerçek tarayıcı çalıştırılmadı. Gerçek QA Neon'da yapılmalı. Önceki kanıt dosyaları değiştirilmedi.
