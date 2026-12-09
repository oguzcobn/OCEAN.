# Damen filosu (2.14.0-rc.1+damen.1)

10 oynanabilir Damen teknesi, kullanıcının verdiği referans görsellerden (ve CSD450 için kendi GLB modelinden) eklendi.

- Veri ve fizik profili: `src/engine/DamenFleet.ts` (boyutlar, renkler, üst yapı katları, ekipman, ekonomi; en yakın mevcut sınıftan benzerlik ölçeklemesi + seyir denemesiyle itki kalibrasyonu `trim`).
- Model: `src/engine/DamenVesselSystem.ts` (ortak prosedürel gövde/üst yapı üreticisi; CSD450 `public/models/csd450.glb`, orijinal 90 MB → meshopt + webp 3.3 MB).
- Su kesiti: `WaterMaterial` mod 12 (aynı parametrik yarı genişlik yasası, katamaran desteği).
- Tekneler: HWB 1003, SAR 1605 FRP, FCS 2710 SAR (katamaran), CSD450, ASD Tug 3313 FF, LL 5814, OST 120, PSV 5000, Combi Tanker 5800, Combi Freighter 8200.
- Ölçüler Damen tip adlandırmasından (LLBB) veya tahmindir; oyun parametresidir, mühendislik verisi değildir. CSD450 gerçekte kendinden tahrikli değildir; oyunda 4 kn yardımcı itici verildi.
- QA: `npm run qa:damen` (gerçek sahne, UI'dan seçim, 10 teknenin hız/dönüş/kararlılık denemesi; `DAMEN_MOBILE=1` mobil görünüm).
