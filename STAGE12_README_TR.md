# OCEAN. 2.12.0-rc.1 — IMMERSIVE AUDIO

Taban: kullanıcının OCEAN_2.11.1-rc.1_STAGE11_SOURCE.zip paketi. Arşiv SHA-256 değeri önceki raporla eşleşti. Sahne, fizik, FFT, kayıt şeması, görev ve aktivite motorları korunuyor. Yeni bağımlılık yok. Canlı dağıtım yapılmadı.

## Uygulama
- AudioDynamics.ts: üç tekne için sentezlenmiş motor frekansları, hava/irtifa/derinlik/mesafe hedefleri, sağ-sol pan, deterministik çapraz geçişli gürültü tamponları.
- AudioSystem.ts: altı gürültü katmanı (dalga, köpük, rüzgâr, yağmur, su altı, liman), iki motor osilatörü, ana lowpass ve dinamik kompresör. Üç ortak tampon, ses açılmadan kaynak oluşturulmaz. Kademeli ana ses seviyesi; duraklatma, gizli sekme ve WebGL kaybında ses susturulur (sürekli döngüler arka planda çalışabilir, sessizlik kaynak askıya alma değildir). Ses kapatma ve yeniden açma; eşzamanlı açma, başlatma hatası, dispose ve ses tamponu temizliği. Sıçrama sesleri en çok dört eşzamanlı ve 0.18 ses saniyesi tetik aralığı ile aynı pembe gürültü tamponunu kullanır.
- OceanEngine.ts: güncel kamera yönü, gerçek seçili tekne, gaz, uzaklık ve su altı durumu; görünürlük ve context-loss ses kapısı. Yunus sıçramalarında stereo konum. App.tsx: en yakın marina/ikmal noktası (260 m içinde); başlatma hatası bildirimi.
- Bu sesler prosedürel sentezdir, ölçülmüş motor/hidrofon kaydı, tam 3B HRTF veya gerçek martı/liman insan sesi değildir. Liman katmanı hafif filtreli ortam gürültüsüdür. Grafik veya fizik değişmedi. Simülasyon durduğunda ana ses kademeli sıfırlanır. Mobil tarayıcıda açık kullanıcı etkileşimi gereklidir.

## Yerel testler
- 11/11 saf ses parametreleri; 8/8 mock AudioContext grafik/yaşam döngüsü.
- 117 önceki CPU/dünya kontrolü (Stage09 rota testi için Euler yer tutucusu; gerçek arazi ve engel planı); 12 önceki mock mesh; 10 mock render/fizik entegrasyonu; 3 izole mock kamera metodu; 20 izole Mesa GLES shader kontrolü. Toplam 181 kapsamı sınırlı kontrol; gerçek tarayıcı veya fiziksel ses doğrulaması değildir.
- 93 TS/TSX dosyası sözdizimi geçti. AudioDynamics ve AudioSystem DOM tipleriyle strict kontrol edildi (types.ts içindeki Three tipleri için yer tutucu). Tam proje tip kontrolü TS2688 vite/client eksik; node_modules kurulmadığı için Vite ve Playwright testleri çalıştırılmadı.
- `npm run qa:stage12`, `npm run qa:stage12:audio` (mock), `npm run qa:audio` (gerçek tarayıcı, yerel preview gerektirir). Tarayıcı betiği hazır ama burada yürütülmedi. Master çıkış RMS ölçümü fiziksel hoparlör testi değildir. Gerçek dinleme, GPU FPS, fiziksel mobil ve uzun seyir doğrulanmadı.

## Çalıştırma
`bun install --frozen-lockfile`; `npm run dev` (localhost:3000). Oyun içinde Deniz Sesi ikonuna bas. Kulaklık ses seviyesini düşükten başlat. Üç tekne, farklı hava, limana yakınlaşma, su altı, duraklatma, sekme değişimi, ses seviyesi ve tekrar açma durumlarını karşılaştır.
