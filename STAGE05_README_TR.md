# OCEAN. 2.5.0-rc.1 — PROCEDURAL OPEN WORLD

Girdi: kullanıcının gönderdiği OCEAN. 2.4.1-rc.1 kaynak ZIP'i ve Stage 04 QA raporu. Önceki fizik raporu 27 ayrı senaryoda PASS, hatasız; gerçek GPU/FPS ve fiziksel mobil cihaz halen doğrulanmadı. Kaynak kod, önceki ChatGPT Stage 04 paketiyle `src/` düzeyinde aynı. Canlı site değiştirilmedi; Claude kullanılmadı.

## Değişiklikler
- `WorldLayout.ts`: orijinal algoritma `generateLegacyWorldLayout` olarak korunur; `generateWorldLayout` yeni bölgeleri bağımsız alt-seed'lerle ekler. Eski RNG sırası, koordinatlar, POI kimlikleri ve kayıt şeması değişmez.
- `WorldRegions.ts`: Sedir Adası/Sedir Koyu, Kızıl Burun/Kayalık Koy, İnci Adası/İnci Lagünü (açık koy). Üç yeni ada, üç yeni koy, altı POI; yalnızca koylar keşfedilebilir mevcut günlük mantığıyla. Mevcut harita sınır kutusu, ada ve koy sınırları etrafında 500 m ayrım aranır. Koy yaklaşımı üç çizgide 4 m örnek aralığı ve en az 3.5 m derinlik ile kontrol edilir; sonraki yerleşimler için yaklaşım alanı da korunur. Arama sınırlıdır; uygun site bulunmazsa bölge zorla eklenmez. Bu oyun geometrisi kontrolüdür, denizcilik güvenlik garantisi değildir.
- `RegionAppearance.ts`, `TerrainField.ts`, `TerrainChunkBuilder.ts`: bölgeye bağlı bitki yoğunluğu ve vertex renk paleti (sRGB → doğrusal çalışma uzayı). Sedir: daha yeşil, Kızıl Burun: kızıl kayalık, İnci: açık kumlu kıyı. Eski bölgede aynı yükseklik, kayalık ve bitki değerleri; eski renk formülü korunur. Yeni doku/malzeme/render geçişi yok; mevcut instanced bitki varlıkları kullanılır (yeni ağaç türü yok).
- `ChunkIndex.ts`, `WorldStreamer.ts`: boş dikdörtgen taraması yerine ada sınırlarıyla kesişen hücrelerin sıralı ve tekilleştirilmiş listesi. Eski chunk streaming davranışı korunur. Yeni bölge chunk'ları 6 km altında yüklenir, 7.5 km veya daha uzakta boşaltılır; yaklaşırken mevcut LOD ve zaman bütçesi kullanılır. Ek telemetri: `extensionChunks`, `extensionLoaded`. Uzakta belirme/LOD kalitesi gerçek oyunda ayrıca kontrol edilmeli.
- `VoyageJournal.tsx`: geçersiz seçili hedefin görevi maskelemesini engeller; mevcut haritaya ait benzersiz keşif sayısını gösterir. Kaydı değiştirmez. Yeni bölgeler mevcut günlükte otomatik görünür.
- `scripts/stage05-check.ts`: 11 CPU regresyon kontrolü, 27 seed.
- `scripts/browser/stage05-world.mjs`: 2 viewport × 3 yeni koy; test amaçlı tekne konumlandırma, gerçek streaming, keşif, uzaklaşma, menü temizliği ve devam eden kayıt. Test betiği yeni ve henüz çalıştırılmadı.

## Yerel doğrulama
- 11/11 Stage 05 CPU, 27 seed, 24.300 eski harita örneği, 81 koy yaklaşımı, eski yapı planlarının birebir eşleşmesi.
- Bağımsız önceki kaynak karşılaştırması: 27 orijinal layout ve 2.700 eski yükseklik örneği aynı (önceki aşamanın derlenmiş saf TS modülüyle).
- 8/8 kayıt/görev, 11/11 performans, 12/12 fizik, 5/5 eski dünya seed'i, 5/5 eski render loop mock, 5/5 eski fizik mock, 18/18 izole Mesa GLES shader regresyonu. Test kapsamları farklıdır; sayıları gerçek oyun içi test olarak sunma.
- 70 TS/TSX sözdizimi kontrolü; yeni saf dünya modülleri `tsc --noEmit` tip kontrolü. Browser betiği Node sözdizimi başarılı.
- Bu ortamda tam proje bağımlılıkları mevcut değil: tam Vite build, gerçek tarayıcı, görsel kalite, donanım FPS, mobil ve ses doğrulaması bekliyor.
- Seed 42: ada 14→17, koy 5→8, POI 12→18. 65 eski arazi chunk adayı +25 yeni aday (başlangıçta yüklenmesi gereken yeni chunk 0; bu gerçek render sayımı değil, CPU hesaplaması).

## Neon doğrulaması
`bun install --frozen-lockfile`, `npm run qa:core`, `npm run qa:shaders` (EGL yoksa atlandı olarak raporla), `npm run qa:stage04:integration` ve `npm run qa:maritime`. TypeScript 7 API uyumsuzluğu nedeniyle eski mock betikleri için önceki rapordaki TS 5.8.3 compiler API yolu gerekebilir (`OCEAN_TYPESCRIPT_PATH`); bağımlılık kilidini değiştirme. Yerel önizleme: `npm run preview -- --host 127.0.0.1 --port 4173`. Playwright mevcutsa `npm run qa:browser`, `npm run qa:world:browser`, `npm run qa:visual`, `npm run qa:performance`. `qa:world:browser` sadece yerel URL kabul eder. Görselleri eski sürüm ile aynı seed/kamera/kalite altında karşılaştır; başlangıç bölgesinin korunmasını ve yeni bölgelerin görünümünü test et. Gerçek sürüş ile de koylara yaklaş (debug taşıma tek başına oynanış doğrulaması değildir). Performans karşılaştırmasını aynı ortam ve aynı ölçüm yöntemiyle yap.

## Sınırlar
Mevcut heightfield, üstü kapalı gerçek deniz mağaraları/oyuklar için uygun değildir. Bu aşamada gerçek mağara, yeni liman, yeni tekne, yeni görev zinciri veya sınırsız dünya üretimi eklenmedi. Bunları sonraki ayrı aşamalara bırak. Üç açık deniz bölgesi uzaktadır; mevcut gemi hızlarıyla uzun seyir gerektirir. Harita/koy paletleri tasarım amaçlıdır, gerçek coğrafya değildir. Fizik/FFT/shader/kayıt dosyaları korunmuştur. Canlı siteye deploy/push yapılmayacak; Stage 06'ya geçme. Donanım FPS veya başka kritik kapı doğrulanmadıysa RC olarak bırak.
