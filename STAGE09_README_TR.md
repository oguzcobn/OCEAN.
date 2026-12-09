# OCEAN. 2.9.0-rc.1 — HARBORS & MARITIME TRAFFIC
Girdi: OCEAN_2.8.1-rc.1_STAGE08_SOURCE.zip. Önceki tüm dosyalar ve QA arşivleri korunur. Canlı dağıtım yapılmadı.

## Gerçek değişiklikler
- `TrafficDynamics.ts`: saf deterministik rota üretimi, ana 3 rotanın başlangıç parametrelerini koruyan bağımsız iki ek açık deniz yaklaşım rotası; güvenli yer yoksa ekleme yok. 4 m aralıklı mevcut statik liman çarpışma denetimi, dairesel rota sınırları arasında en az 25 m boşluk. Yeni rota başlangıç alanından en az 300 m uzakta. Maksimum 5 tekne.
- Limana bakan rota sektöründe hız 0.5–1 katsayısıyla yumuşak değişir. Oyuncu teknesinin boyutuna göre ileri mesafe ve yakınlık kontrolü, kademeli fren ve yeniden hızlanma. İlerleme mevcut NPC hızından ve en fazla 0.125 s adımdan hesaplanır. Bunlar oyun davranışı, COLREG veya gerçek gemi navigasyonu doğrulaması değil.
- `BoatTraffic.ts`: 3 mevcut model tipinin geometrileri paylaşılır; çarpışma kapsülü uzatılır; teşhis verisi ve idempotent dispose. Ek iki mesh için en çok iki ek görünür draw call beklenir; gerçek GPU ölçümü yapılmadı. Yeni doku, ışık, shader veya bağımlılık yok.
- `WorldManager.ts`: aktif tekne türü ile NPC yol verme, simülasyonun güncel hızıyla NPC hareketi, getTrafficStats(). `OceanEngine.ts` sadece getSimulationSpeed() erişim metoduyla değişti; ekosistem culling düzeltmesi dahil önceki motor korunur.
- NPC tekneler mevcut liman bağlama yerlerine girmez; tam yanaşma/liman içi AI, yükleme-boşaltma ve yeni liman yapıları bu sürüme dahil değil. Mevcut oyuncu yanaşma ve görev sistemi korunur. Örneklemeli rota güvenliği her olası durumda çarpışmasızlık garantisi değildir.

## Yerel doğrulama
- Yeni 12/12 CPU rota, hız, kapsül, zaman adımı testi; 5 seed'de 25 rota, 15 eski ana rota birebir korunuyor. Gerçek TerrainField, StructurePlanner, HarborNavigation.blocked çalıştı; sadece import edilen Euler kurucusu mock.
- Yeni 3/3 nesne yaşam döngüsü kontrolü, Three.js primitifleri mock; gerçek geometri doğrulaması bekliyor.
- Önceki 74 CPU kontrolü, 5 dünya seed'i, 10 mock motor/fizik entegrasyonu ve 9 mock eski nesne testi, 20 izole Mesa GLES shader kontrolü geçti. Toplam 133 kontrol; tümü ayrı sınıflandırılmıştır. 83 TS/TSX sözdizimi kontrolü geçti. Tam tsc/build çalıştırılmadı; bağımlılıklar mevcut değil.
- Kullanıcının önceki QA JSON'unda 2 viewport x 5 ekosistem kontrolü başarılı, 4 x 120 kare performans penceresi mevcut, fpsVerified=false. Bunlar Aşama 08'e aittir, Aşama 09 testi değildir.

## Neon
`bun install --frozen-lockfile`; `npm run qa:core`; yerel preview sunucusunda `npm run qa:traffic`. Yeni tarayıcı betiği 2 viewport x 5 kontrol, debug konum ve kontrollü trafik adımı kullanır; doğal sürüş ve görsel inceleme ayrıca yapılmalı. Önceki testleri koru. `STAGE09_GEMINI_NEON_PROMPT.txt` içeriğini uygula. Canlıya yayınlama.
