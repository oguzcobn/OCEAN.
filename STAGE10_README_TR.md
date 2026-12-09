# OCEAN. 2.10.0-rc.1 — EXPLORATION & MISSIONS

Temel: kullanıcının yüklediği OCEAN_2.9.1-rc.1_STAGE09_SOURCE.zip. Aşama 09 raporundaki 2×5 trafik kontrolü başarılı; 60/30 FPS fiziksel donanım ölçümü açık. Canlı site değiştirilmedi.

## Yeni oynanış
Seyir defterini aç → İsteğe bağlı görevler. Aynı anda bir yeni görev kabul edilebilir. Eski fener/ikmal zinciri bağımsız çalışır. Üç uzak koyu ziyaret (her biri kabulden sonra 140 m içinde; kariyerde 180 XP), fener hatırası (350 m içinde gerçek canvas PNG çekimi; 80 XP), dönüş yükü (ikmal iskelesine palamar, sonra marinaya palamar; 120 XP). ZEN modunda XP/süre baskısı yok. Görev iptal edilebilir, tamamlanan görev tekrar ödül vermez. Eksik coğrafya varsa o görev sunulmaz. Fotoğraf doğrulaması konum ve PNG üretimine dayanır, kadrajda fener tespiti veya görüntü tanıma yapmaz. Yük görevi soyut görev durumudur, fiziksel kargo modeli eklenmedi. Keşif kilometre taşları mevcut keşif listesinden türetilir. Yeni harita çizgisi kuş uçuşu yönüdür, güvenli rota veya otopilot değildir. Yeni POI/ada eklenmedi, mevcut 18 POI kullanılır (seed 42). 

## Mimari ve kayıt
`ExpeditionMissions.ts` saf mantık: doğrulama, görev uygunluğu, hedef, ilerleme ve tekil ödül. `Journal.expedition` isteğe bağlı v2 uzantısı. `ocean.save.v1` ve mevcut v1/v2 göçü değişmedi; önceki geçerli kayıtlara otomatik yeni alan yazılmaz. `GameModeManager` eski ve yeni değişiklikleri tek kayıt işlemine birleştirir; eski görev alanları korunur. `VoyageJournal` yalnızca oyuncu açıkça açtığında görev seçimi sunar. Yeni görevler için geometri/doku/shader/fizik bağımlılığı yok.

## Bu ortamda yapılan kontroller
- 14/14 yeni görev testi (gerçek prosedürel world layout, taklit storage, GameModeManager).
- 86 eski CPU kontrolü ve 5 eski dünya seed kontrolü; trafik testinde Three.js Euler oluşturucusu mock, arazi ve engel hesabı gerçek.
- 12 eski mesh yaşam döngüsü kontrolü: 3 tekne + 6 ekosistem + 3 trafik, **Three.js mock**.
- Mesa GLES izole shader testleri 18/18 + 2/2.
- 85 TS/TSX dosyası TypeScript transpileModule, 0 sözdizimi hatası. Yeni görev/kayıt modülleri strict TypeScript 5.x tip kontrolü başarılı. Tüm proje typecheck/build henüz yapılmadı.
- Yeni tarayıcı betiği node --check başarılı, çalıştırılmadı. Proje bağımlılıkları ve gerçek WebGL tarayıcısı bu çalışma ortamında mevcut değil.
- 333 giriş dosyasından 6 değişti, 327 birebir korundu; hiçbir dosya silinmedi. Yeni kaynaklar ve dokümanlar eklendi. Tüm src/engine ve world kaynakları byte düzeyinde aynı.

## Neon doğrulaması
Bun lock dosyası ile kurulum, `npm run qa:core`, `npm run preview -- --host 127.0.0.1 --port 4173`, ayrı terminalde `npm run qa:missions`. Playwright ve Chromium önceki QA ortamı gibi mevcut olmalı. Bu betik iki viewport'ta farklı modlarda beş kontrol planlar; debug konumlandırma ile uzun seyri atlar, gerçek palamar UI ve PNG indirme olayını kullanır. Test sırasında gerçek seyir ile debug testi ayrı raporlanmalı. Eski tüm tarayıcı regresyonları da çalıştırılmalı. `qa:stage04:integration` eski TS compiler API gerektirirse önceki rapordaki TS 5.8.3 yolu kullanılmalı. İzole shader testleri libEGL yoksa ATLANDI olarak raporlanmalı. Donanım GPU ve fiziksel mobil FPS ölçülmeden başarılı ilan edilmemeli. 

Claude kullanılmadı. BABA. canlı siteye dağıtım yasak. Aşama 11'e geçme.
