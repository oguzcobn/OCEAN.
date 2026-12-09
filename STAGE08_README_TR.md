# OCEAN. 2.8.0-rc.1 — LIVING MARINE ECOSYSTEM
Girdi: OCEAN_2.7.1-rc.1_STAGE07_SOURCE.zip. Mevcut motor ve önceki QA çıktıları korunmuştur. Yeni özellikler yalnızca ZEN/kariyer dünyalarında etkin; Laboratuvar ve ana menüde yeni canlılar çizilmez. Eski martı ve yunus motoru değiştirilmedi.

## Uygulama
- EcosystemDynamics.ts: uint32 seed hash, sabit dünya hücreleri, 12 balıklı analitik formasyon, nadir açık deniz balinası, dalgaya göre derinlik ve güvenli arazi mesafesi.
- MarineEcosystem.ts: prosedürel düşük poligonlu gövde ve kuyruk modelleri; 2 balık ve 3 balina InstancedMesh batch. En çok 2 sürü/24 balık ve 1 balina. Maksimum ilave model üçgeni 1.759 (24 × 66 + 175); 5 batch. Bu hesap bir geometri bütçesi, FPS ölçümü değildir. Maksimum 4 sürü adayı ve 3 balina adayı değerlendirilir. Hücre listeleri kamera 8 m hareket ettiğinde yenilenir. Balıklar su altı görünümünde, balina uygun su derinliğinde; yüzey görünümünde yalnızca yüzeye yakınken çizilir. Derinlik ve tekne mesafesi kontrolleri görsel koruma içindir, fiziksel çarpışma modeli değildir. Sınırda ani görünürlük değişimleri ve model görünümü gerçek tarayıcıda kontrol edilmelidir.
- App.tsx ve OceanEngine.ts: dünya seed'i ve terrain sorgusu, mevcut deniz canlıları görünürlük seçeneği, simTime ve su sorgusu, salt-okunur getEcosystemStats(), motor dispose. Menüde yeni canlıların sayımı sıfırlanır; paylaşılan kaynaklar motor kapanırken serbest bırakılır. Yeni kayıt anahtarı/şema yok.

## Testler
Yerel ortam: Node 22.16, mevcut TypeScript compiler API ile transpile (80 TS/TSX dosyası, 0 syntax diagnostic); EcosystemDynamics.ts strict tip kontrolü; 12/12 yeni CPU testi, 6/6 mock Three.js testi. Önceki 62 CPU testi, 5 seed dünya kontrolü, 10 mock render/fizik kontrolü, 3 mock tekne mesh kontrolü, 20 izole Mesa GLES3 shader testi başarılı. Toplam 118 kontrol (farklı test türleri; 5 seed ayrı sayılmıştır). Gerçek Three.js bağımlılıkları kurulu değil: gerçek mesh testleri, tam tsc/Vite build, yeni tarayıcı ve donanım FPS doğrulaması bu ortamda çalıştırılmadı. Mevcut Stage07 raporunda 8 senaryo ok:true ve 2 sertifika hatası vardır. Önceki raporlar bu yeni sürümün tarayıcı testi değildir.

## Çalıştırma
```
bun install --frozen-lockfile
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
# ayrı terminal, Playwright bulunan ortamda:
npm run qa:ecosystem
```
qa:ecosystem yerel önizlemede iki viewport, her birinde 5 kontrol ve iki ekran görüntüsü üretir. Debug kamera/zaman konumu yalnız test amaçlıdır. qa:stage08:mesh gerçek Three.js ile yeniden çalıştırılmalıdır. Diğer test komutları package.json'da korunmuştur. Canlı dağıtım yapmayın. Donanım FPS doğrulanmadıkça RC olarak kalın.
