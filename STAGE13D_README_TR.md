# OCEAN. 2.13.6-rc.1 — Aşama 13D / ASD Römorkör

Taban: kullanıcı tarafından yüklenen `OCEAN_2.13.5-rc.1_STAGE13C_SOURCE.zip` (SHA-256 `0bad4ff6a8f3c52300d85e3e0147de1df1f81e697e1abee5e6b8ae81373f188b`, raporla eşleşiyor).

## Oynanış
- 7. oynanabilir tekne: `tugboat`, 28 m, 13 m genişlik, 480 t kurgusal deplasman. 4,5 m tasarım draftı, 4,7 m liman derinlik koruması, 16 kaldırma hücresi. 6,7 m/s tavan; 760 kN toplam nominal komut itkisi (gerçek bollard-pull sertifikası değildir).
- Tekneler panelinden ASD Römorkör seç. Sığ/engelli konumda seçim reddedilir; açık suya geç. W/S ve A/D ile diferansiyel itki; nötr gazda A/D zıt itki ile dönüş. Bağımsız azimut düğmesi ile iskele/sancak açı ve güç ayarı (0 derece ileri, +/-180 derece geri). Yanal sol/sağ ön ayarları kuvvet-moment karışımını yaklaşık dengeler. Yön hız sınırlı, itki yumuşatılmış; geçişlerde sürüklenme/dönme oluşabilir. Space iki iticiyi durdurur. Palamar bağlıyken itki kapısı, tekne geçişi ve kamera çıkışında manuel güç sıfırlanması.
- Özgün geniş gövde kesitleri, çift azimut/pervane, köprüüstü, radar, çekme vinci, tamponlar, seyir fenerleri, komut göstergeleri, ayrı ses profili, su maskesi, kamera ve iz parametreleri. Vinç görsel; çekme halatı, çekilen gemi, gerçek kavitasyon, propeller wash CFD, tam gezilebilir iç mekân ve yakıt ekonomisi yoktur. Ekonomi için yalnızca metadata.
- Önceki 6 tekne, 5 NPC, su FFT, dünya, aktiviteler, görevler, kayıt anahtarı ve bağımlılıklar korunmuştur. Katalog testi eski altı ID'nin sırasını denetler; yeni test 7 ID'yi doğrular. Liman engel indeksinin koruma payı genişletildi, eski trafik testi yeniden geçti.

## Yerel test kapsamı
- 15/15 saf geometri/itki/aktüatör/metadata/ses kontrolleri.
- 5/5 liman ve trafik kontrolleri (Euler kurucu stub; gerçek statik arazi ve dünya hesaplamaları, beş seed).
- 3/3 model yaşam döngüsü mock kontrolleri (gerçek Three.js henüz kurulmadı).
- 25/25 gerçek kaynak metotları `integrateBody` ve `step` çıkarılarak çalıştırılan sentetik su kontrolleri (21 fizik senaryosu + 4 step kontrolü, açıkça matematik mock ile). Ölçümler `qa-results/stage13d-local-integrator.json` içindedir. 60 Hz, 12 sim-saniye: ileri 5.20 m/s, geri 3.42 m/s, iki yönde ~41.5 derece dönüş ve ~0.02 m yatay kayma; yanal ~4.64 m. Doğrudan integratör hedef vektörleri aktüatör geçişleriyle karıştırılmamalıdır.
- 110 TS/TSX sözdizimi, 18+2 izole OpenGL ES shader kontrolü, önceki CPU/dünya testleri ve mock kontrolleri. Saf modüller strict typecheck (ambient Three tip stub). Tam derleme `vite/client` bulunmadığı için çalışmadı, gerçek tarayıcı ve fiziksel cihaz FPS doğrulanmadı.
- 13C raporunda eksik olan duraklatma metni ve ses kazancı: `qa:fishing-vessel` artık `fish-status` ve ilerleme çubuğunu bekleyerek doğrular; `qa:audio` tüm yedi teknenin gerçek `target.motor` alanının sonlu ve pozitif olmasını ister. Bu yeni tarayıcı kontrolleri henüz çalıştırılmadı. Önceki raporlar ve JSON'lar değiştirilmedi.

## Yerelde çalıştır
```sh
bun install --frozen-lockfile
npm run qa:core
npm run preview -- --host 127.0.0.1 --port 4173
# Ayrı terminalde (Playwright/Chromium mevcut olmalı):
npm run qa:tugboat
```
Ek izole fizik testi: `npm run qa:stage13d:integrator` (TypeScript compiler API gerekir; önceki Neon ortamında olduğu gibi gerekirse TypeScript 5.8.3 yolunu `OCEAN_TYPESCRIPT_PATH` ile ver). Yalnızca bağımlılıksız yerel ortamda açık `OCEAN_QA_MATH_MOCK=1` seçeneği kullanılır; gerçek Three kurulmuşsa onu kullanır.

## Sıradaki
Neon 2.13.7-rc.1 QA sonrası 13E — 35 m Süper Yat. Canlıya yayınlama yok; Claude yok. Kaynak ZIP <15 MiB, QA PNG ayrı ZIP.
