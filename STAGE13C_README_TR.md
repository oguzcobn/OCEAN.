# OCEAN. 2.13.4-rc.1 — Stage 13C: Fishing Vessel
Taban: OCEAN_2.13.3-rc.1_STAGE13B_SOURCE.zip (SHA-256 1a7c27407559377df33f15be850ba505738c0d884a195d94d8c01fceaf37d422). 13B QA 42/42 sentetik su senaryosu; gerçek uzun seyir ve fiziksel donanım ölçümü açık.

## İçerik
- 18 m × 5.4 m özgün deplasman gövdesi, 48 t oyun tasarım kütlesi, 1.9 m tasarım su çekimi, 6.2 m/s hız tavanı (~12 kt), 14 hücre, 47 kN itki, 125 kNm dümen momenti; katsayılar simülasyon başlangıç değerleridir, gerçek tekne mühendislik onayı değildir.
- Kıç çalışma güvertesi, önde köprüüstü, iki ağ makarası, kıç gantry, balık ambarı kapağı ve kasalar, radar, pervane, dümen, göstergeler, seyir fenerleri. Ağ ekipmanı statik görsel; fiziksel ağ, toplu av, kargo kütlesi veya gerçek yük ekonomisi yok.
- Lazy model, tek aktif oyuncu gövdesi, yeni doku/ışık/render geçişi/bağımlılık yok. Yeni su maskesi 6, yeni gövde boyutuna özel kamera, wake, spray, liman açıklığı, trafik yarıçapı, rüzgâr/motor profili. Küçük tekne planing kuvveti bu deplasman gövdesinde devre dışı. Sadece yeni tekne ve mevcut sloop simDt kullanır; eski zamanlama korunur.
- Mevcut balıkçılık menüsünde 3–80 m, ≤1.5 kt, düşük gaz, yüzey ve cruise kapalı koşulları korunarak yeni tekne de olta atabilir. Önceki dört balık türü, kayıt şeması, tekil ödül ve XP/para vermeme aynen korunur. 6000 kg ambar, 5200 L yakıt ve tüketim metadata'sı ileride ekonomi için; aktif kapasite/yakıt mekaniği değil.
- Eski 5 tekne katalog sırası korunur. NPC 5 kapasite. Stage13B katalog regresyonu ilk 5 kaydı kontrol edecek şekilde genişletildi; Stage13C altı ID'yi kontrol eder.

## Yerel doğrulama (ChatGPT ortamı)
- 105 TS/TSX transpile sözdizimi, 0 tanı; 164/164 CPU/seed kontrolü (Stage09 hafif Three mock Euler ile, kayıt testleri taklit storage ile); 13A/B/C 11/11 model/rüzgâr mock kontrolü (yeni 3/3); 20/20 Mesa izole shader kontrolü, yeni su dalı compile/link dahil. Yeni profil strict tsc başarılı. Tam tsc vite/client eksik; diğer modüllerin strict kontrolünde three tipleri eksik. Gerçek Three, tarayıcı ve Vite build doğrulanmadı. Mock üçgen sayısı yaklaşık; gerçek Three istatistiği yeniden ölçülmeli.
- `npm run qa:stage13c`, `npm run qa:stage13c:mesh`, `npm run qa:fishing-vessel` tanımlandı, qa:core'a CPU/mesh eklendi. Yeni tarayıcı betiği gerçek UI, debug açık su konumu, 30 sentetik integratör testi, balık tutma, kayıt, eski tekne geçişi, engel reddini kontrol eder. Henüz çalıştırılmadı. İleri/geri seyir, manevra, fırtına, düşük hız, uzun seyir, kulaklık ve gerçek GPU doğrulanmalıdır.
- Kaynak arşivine QA PNG dahil edilmedi. Mevcut raporlar korunur. Canlı BABA. değiştirilmedi, Claude kullanılmadı.
