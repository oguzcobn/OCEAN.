# OCEAN. 2.13.12 RC1 — Offshore Patrol 50

Taban: 2.13.11-rc.1 Stage 13F. Yeni tekne ID `patrol_vessel`; katalog sırasının sonuna eklenmiştir. 50 × 9 m, 320 t, 2.6 m draft, 3.2 m minimum navigasyon derinliği, 20 kaldırma kuvveti hücresi, 800 kN toplam nominal itki, 15.43 m/s hız tavanı. 44.000 L yakıt kapasitesi yalnızca metadata. Kurgusal oyun kalibrasyonu; gerçek mühendislik sertifikası değildir.

Tamamen prosedürel, özgün dalga yaran dar baş, antrasit/beyaz/turuncu dış yüzeyler, kademeli köprüüstü, çalışma güvertesi ve görsel kurtarma ekipmanı. Harici referans görüntüsü, logo, üretici adı, gerçek model etiketi, CAD/texture kopyası yok. Üç şaft, üç dümen, iki gösterge, dönen radar ve gece seyir fenerleri. Üç şaft ortak gaz ve dümen kontrolünde; fizik toplam itkiyi kullanır. Gezilebilir iç mekân, bağımsız üç motor kontrolü, gerçek kurtarma operasyonu, aktif yakıt tüketimi veya ekonomi yok.

Yerel QA: 11 saf kontrol, 5 navigasyon (Euler mock + gerçek terrain/obstacles), 26 üretim integratör/step senaryosu (matematik mock ve sentetik su), 3 scene mock, 20 izole Mesa GLES kontrolü. Önceki 16 saf CPU paketi, dünya, 3 navigasyon ve 75 integratör mock senaryosu geçti. 125 TS/TSX sözdizimi hatasız; tam lint Vite tipleri ve Three.js eksikliği nedeniyle bloke. Modelin gerçek Three.js/render, UI ve fiziksel cihaz doğrulaması henüz yok. 60 Hz tam gaz sentetik su 15.334 m/s; gerçek deniz denemesi değildir.

Neon: STAGE13G_GEMINI_NEON_PROMPT.txt. Eski dokuz tekne ve beş NPC korunur; canlı siteye yayınlama yok.
