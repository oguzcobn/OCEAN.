# OCEAN. 2.13.10-rc.1 — Stage 13F: Mega Yacht

Taban: Neon 2.13.9-rc.1. Orijinal sekiz tekne ve beş NPC korunur. Yeni id `mega_yacht`; 80 m gövde, 13.8 m genişlik, 3.9 m tasarım draftı, 1,650,000 kg tasarım kütlesi, 24 dengelenmiş kaldırma kuvveti hücresi, 9.25 m/s hız tavanı (~18 kt). Tasarım parametreleri kurgusal oyun kalibrasyonudur, gerçek gemi sertifikasyonu değildir. 160,000 L yakıt ve 850 L/h seyir değeri yalnızca metadata.

- Bağımsız gövde kesitleri ve kapalı geometri; beş dış güverte seviyesi, teraslar, havuz temsili, köprüüstü, çift uydu kubbesi, dönen radar, çift şaft/pervane/dümen, iki gösterge ve seyir fenerleri. Havuz gerçek akışkan değil; kabin gezilemez.
- Tekneye özel itki, atalet, sönümleme, rüzgâr, ses, takip kamerası, kıç izi ve dokuzuncu su maskesi. Mevcut sekiz tekne parametreleri korunur. Tekne modeli ilk seçimde oluşturulur; oyun kapanışında kaynak temizliği. Çift bağımsız gaz, baş itici, dinamik stabilizatör, yakıt ekonomisi veya sertifikalı CFD yoktur.
- Navigasyon: 41.5 m yarı boy (güvenlik payı ve platform dahil), 7.35 m yarıçap, 4.6 m asgari derinlik; daha sık boyuna örnekleme; genişlik için engel grid'ine ek pay. Sığ/engelli konumda seçim reddedilir; küçük tekneyle açık suya çıkıp tekrar seçin. Özel mega yat iskelesi inşa edilmemiştir.

## Yerel doğrulama
11/11 saf test, 5/5 navigasyon (minimal Euler mock, gerçek terrain ve yapı verisi), 25/25 sentetik integratör (açık math mock), 3/3 sahne grafiği mock, önceki 195 CPU/navigasyon kontrolü ve world-check, 50 eski integratör mock kontrolü, 20 izole Mesa GLES shader kontrolü. 120 TS/TSX dosya transpile sözdizimi kontrolü. Tam lint TS2688 (vite/client eksik); gerçek Three.js, Vite ve tarayıcı çalıştırılmadı. 194 mesh mock ölçümüdür; gerçek triangle count, görsel kalite ve donanım performansı doğrulanmadı. QA PNG'leri kaynak arşive dahil edilmemiştir. Önceki QA kanıtları değiştirilmemiştir.

## Neon
STAGE13F_GEMINI_NEON_PROMPT.txt talimatlarını izleyin. Önceki sürümlerin eksik donanım testlerini ve uzun seyir kontrolünü açık bırakın. Standart mobil ilk kare 13D→13E 2665.5→3121.8 ms (~17.1% artış); 13F'de aynı protokol ile takip edin. Canlı BABA. sitesini değiştirmeyin. 13G veya ekonomi aşamasına geçmeyin.
