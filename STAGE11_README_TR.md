# OCEAN. 2.11.0-rc.1 — FISHING & DIVING
Taban: kullanıcının doğrulanmış OCEAN_2.10.1-rc.1_STAGE10_SOURCE.zip dosyası. Eski kaynaklar ve lockfile korundu. QA PNG'leri kaynak ZIP dışında bırakılır.

## Oynanış
Seyir defteri > Balıkçılık ve dalış. Zodiac veya Mahogany ile 3–80 m su derinliğinde, <=1.5 knot ve nötr gazda olta at. 5–10 simülasyon saniyesi sonra olta çekilebilir; acele yok. 8 m'den fazla sürüklenme, tekne değiştirme, gaz, uygunsuz derinlik veya dalışta olta iptal edilir. Duraklatıldığında bekleme ilerlemez. Dört kurgusal oyun balık türünün toplamları kaydedilir; geçici olta oturumu menüde kapanır. XP, para, envanter ekonomisi ve fiziksel olta modeli yok.
Koylarda dalış kamerasını kullan; WASD/QE veya paneldeki 3 m yön adımları ve derinlik düğmeleri. Gözlem için gerçek kamera konumu koy merkezinden en fazla 100 m uzak, su yüzeyinin 1.5–12 m altında ve tabanın en az 0.75 m üstünde olmalı. Koy gözlemi bir kez kaydedilir. Yön adımları arazi örneklemesiyle korunur; eski klavye kamerası için tam arazi çarpışması veya dalgıç vücudu/oksijen sistemi eklenmedi. Tekneye dön ile chase kamera geri açılır. Balık kayıtları ekosistemdeki gerçek mesh bireylerine bağlanmaz; balık karşılaşması seed/konum/derinlik tabanlı oyun mantığıdır.

## QA
- qa:stage11: 12 CPU kontrolü (5 seed, 30/60/120 Hz, gerçek TerrainField + mock localStorage).
- qa:stage11:camera: 3 izole CameraController metot kontrolü; yerelde minimal Three.Vector3 stub kullanıldı, Neon gerçek bağımlılıkla yeniden çalıştırmalı.
- qa:activities: masaüstü/kariyer ve mobil/ZEN için debug konum, gerçek UI ve motor tick'leri; tarayıcı testi henüz çalıştırılmadı.
- Önceki 105 CPU/dünya kontrolü geçti (trafik testinde yalnızca Three.Euler stub); 12 mock mesh kontrolü ve 20 Mesa izole shader testi geçti.
- 90 TS/TSX dosyası sözdizimi kontrolü; yeni MarineActivities/SaveValidation strict kontrolü. Tam proje lint, Vite build ve tarayıcı doğrulaması yapılmadı: bağımlılıklar yok (`vite/client`). Donanım FPS, fiziksel mobil ve uzun seyir testleri açık.
- Kaynak ZIP 15 MiB altında tutulmalı. Ekran görüntülerini ayrı arşivle; JSON ve test betiklerini koru.
