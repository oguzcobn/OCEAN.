# OCEAN. 2.1 — CORE ENGINE STABLE
## Aşama 00 + 01: kaynak kurtarma / kayıt güvenliği / regresyon

Bu ZIP **kaynak overlay + otomatik geri-kurma paketi**dir; OCEAN'ın bütün kaynak dosyalarını içermez. GitHub'dan tam arşiv indirme bu çalışma ortamında mümkün olmadı. Betik sabit commit'leri kullanarak tam kaynak projesini oluşturur. Gemini Neon'da internet veya terminal yoksa kullanıcı aşağıdaki işlemi yerel bilgisayarda yapıp hazırlanan kaynak klasörünü ZIP olarak yüklemelidir.

### Önce yedekler
- OCEAN main: `9d871bc3b889b928cc74bd89fc196195fc126e2d` (kaynak motorunun asıl deposu; yeni yedek dalı 403 nedeniyle oluşturulamadı).
- OCEAN phase-01: `913d894ce1056e42cd15b8a16d6b7573edb40beb` (menü, oyun modları, kayıt v1, dünya 2a/2b: adalar, yapılar, seyir işaretleri).
- BABA main snapshot: `08349047dcaabb63a61ef9f71e4483eb481480f8` (canlı oyun dosyaları). `backup/ocean-stage00-2026-12-08` dalı bu commit'ten oluşturuldu.
- Canlı oyun dizini `games/ocean`: index.html, game.js, game.css ve step-03..06.patch. Derlenmiş JS'den TypeScript üretmeye gerek yok.

### Kaynakları hazırla (Python 3.10+, Git)
```sh
python prepare_ocean.py --output prepared
```
Windows'ta `python` yerine gerekirse `py` kullanın. İnternet erişimi olmayan ortamda bu iki arşivi ve yedi BABA dosyasını önce alın:
- https://github.com/oguzcobn/OCEAN./archive/9d871bc3b889b928cc74bd89fc196195fc126e2d.zip
- https://github.com/oguzcobn/OCEAN./archive/913d894ce1056e42cd15b8a16d6b7573edb40beb.zip
- https://github.com/oguzcobn/baba./tree/08349047dcaabb63a61ef9f71e4483eb481480f8/games/ocean
```sh
python prepare_ocean.py --output prepared --main-zip OCEAN-main.zip --phase-zip OCEAN-phase01.zip --live-dir ./games/ocean
```
`prepared/backups/` orijinal arşivleri ve yedi canlı dosyayı saklar. `prepared/OCEAN_2.1_SOURCE/` çalışma projesidir. Var olan dolu hedef dizine yazılmaz. Tüm canlı dosyaların Git blob SHA1 değerleri denetlenir; kaynak arşivlerinde sabit referans dosyaları ve tüm yama öncesi/sonrası blob hash'leri denetlenir. Yama öncesi kaynak, tam commit arşivinden gelir. Yama işlemleri geçmezse proje teslim edilmez; yedekler kalır.

### Karşılaştırma ve kurtarma
| Sistem | main | phase-01 | canlı voyage6 / geri-kurma |
|---|---|---|---|
| FFT, optik, buoyancy, üç tekne, hava/ses | Var | Var | Korunur |
| Menü, ZEN/Kariyer/Lab, SaveManager | Yok | Var | Korunur |
| Adalar, kıyı, marina, fener, işaretler | Yok | Var | Korunur |
| Kıyı suyu ve kıyı köpüğü | Yok | Yok | step-03 |
| Yanaşma, çarpışma | Yok | Yok | step-04 |
| NPC tekne trafiği | Yok | Yok | step-05 |
| Seyir defteri, keşif, ikmal görevi, kayıt v2 | Yok | Yok | step-06 |

Dört yama gerçek kaynak bağlamında bellekte kontrol edildi: sırasıyla 5,5,5,7 dosya değişikliği; toplam 12 benzersiz dosya. Full Vite build veya canlı bundle byte-for-byte eşitliği doğrulanmadı. Motorun mevcut modülleri aynen geri-kurulur; yeni overlay motor koduna dokunmaz.

### Yeni gerçek kod
- `overlay/src/game/SaveValidation.ts`: sürüm, seed, timestamp, mode, XP/level, journal ve keşif elemanları doğrulaması; geçerli v1/v2 içeriği korunur.
- `overlay/src/game/SaveManager.ts`: mevcut API ve `ocean.save.v1` anahtarı korunur. Geçersiz veri diske yazılmaz; localStorage kota/erişim hatasında mevcut bellek fallback'i korunur. Geçersiz kayıt okuması kaydı silmez. Bilerek yeni oyun açma ve tek slot davranışı mevcut sistemle aynıdır.
- `overlay/scripts/stage01-check.ts`: 8 CPU regresyon testi.
- `overlay/scripts/browser/stage01-smoke.mjs`: yerel tarayıcı smoke, masaüstü ve mobil viewport, JSON sonuç dosyası. Playwright gerekir. Henüz çalıştırılmadı.

### Test
Hazırlanan proje içinde mevcut lockfile'a göre bağımlılıkları yükle. Bun kullanılıyorsa `bun install --frozen-lockfile` (gerekirse lockfile uyumluluğunu kontrol et); npm ortamında lockfile politikasını koruyarak yükle. Bu aşama yeni bağımlılık eklemez.
```sh
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
# ayrı terminal (Playwright kurulu olmalı):
npm run qa:browser
```
CPU testleri yerelde, gerçek rekonstre edilmiş `GameModeManager` ve `types` kodu (git blob ön ekleri 89fd1ea ve 24e1433 doğrulandı), yeni iki kayıt modülü ve taklit edilmiş storage/dünya verisiyle çalıştırıldı: 8/8. TypeScript test derlemesinde yalnızca kullanılan dış tipler için minimal yerel tanımlar kullanıldı; tam proje lint/build değildir. Kaynak arşivi ve tüm gerçek yamalar yerelde indirilemedi. Bu nedenle betiğin tam uçtan uca çalışması, Playwright, fizik, GPU FFT, görsel eşdeğerlik ve mobil FPS ayrıca doğrulanmalı.

Neon'a `GEMINI_NEON_PROMPT.txt` dosyasını gönder. Kurulum tamamlandıysa `prepared/OCEAN_2.1_SOURCE` klasörünün ZIP'ini yükle. Geliştirme yalnızca yerel/preview, `deploy:baba` kullanma, push yapma. Aşama 02'ye geçme.
