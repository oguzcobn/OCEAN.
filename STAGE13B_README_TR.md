# OCEAN. 2.13.2-rc.1 — Stage 13B: Sailing Yacht

Taban: Neon tarafından doğrulanmış OCEAN_2.13.1-rc.1_STAGE13A_SOURCE.zip. Yeni 15 m sloop (`sloop`), mevcut dört oyuncu teknesi ve beş NPC korunur. Canlı dağıtım yok.

## Kullanım
Tekneler menüsünden Yelkenli seç. Derinlik ve açıklık yetersizse daha açık suya çık. W/S yardımcı motor, A/D dümen. Dalga & Hava bölümünden iskota trimi, Oto-Trim, Yelkenleri aç/topla. Yelkenler varsayılan olarak açık; laboratuvar önizlemesiyle bağımsız. Yelken açıkken sıfır gazda rüzgâr tahriki oluşur; motor sesi yalnızca gaz verildiğinde oluşur. Rüzgâr doğrudan önden geldiğinde görünür rüzgâr açısı 30° içinde pozitif yelken tahriki yoktur; 42°'ye kadar yumuşak geçiş. Yelkenleri toplamak rüzgârın çıplak gövdeye etkisini kaldırmaz. Space mevcut sürüklenme freni; yelkenli duraklatıldığında yeni fizik adımı ilerlemez.

## Tasarım
15 m uzunluk, 4.4 m genişlik, 2.35 m nominal draft, 14.5 t kütle, 86 m² sabit referans yelken alanı, 7.2 m/s hız sınırı (~14 kt; ölçülmüş azami hız değil), 12 kaldırma hücresi, 300 L ileride kullanılacak yakıt kapasitesi. 21 kN yelken kuvveti sınırı, alçak ağırlık merkezi, yanal su direnci, yardımcı motor, özgün gövde/omurga/dümen, iki kamberli yelken, direk ve arma, göstergeler, seyir fenerleri. Yelken açısı yumuşatılır. Yelken toplama görseli bezlerin gizlenmesidir; fiziksel halat/reef, gerçek kumaş simülasyonu veya bağımsız flok iskotası yok. Aerodinamik çözüm mevcut WindFieldController'ın oyun yaklaşımıdır, gerçek kutup diyagramı veya tekne mühendisliği doğrulaması değildir. Derinlik/engel kapsülü 2.5 m emniyet draftı ve 7.8 m yarı uzunlukla kontrol edilir. Liman köprü/direk yüksekliği çarpışması modellenmez. Su maskesine beşinci dal eklendi; FFT ve eski dört maske dalı korundu. Yeni ses profili sentezdir. Ekonomi henüz aktif değil.

## Yerel QA
- 12/12 yeni saf geometri/parametre testi; önceki CPU testleri ve beş dünya seed'i dahil 152/152 kapsamlı kontrol (Stage09, gerçek rota kodu + mock Euler).
- 5/5 yeni model/rüzgâr çözücüsü kontrolü: gerçek kaynak kodu, mock Three.js nesne/vektörleri; gerçek GPU veya Three.js entegrasyonu değil.
- 33 önceki mock nesne/yaşam döngüsü/fizik/ses kontrolü; 20/20 izole Mesa GLSL ES testi. Kamera testi bu tur yeniden çalıştırılmadı.
- 101 TS/TSX sözdizimi kontrolü, 0 tanı. Tam tsc/Vite çalıştırılamadı (`vite/client` eksik). Gerçek tarayıcı testi hazırlanmıştır fakat yürütülmemiştir. Önceki QA dosyaları aynen bırakıldı; yeni yerel loglar `qa-results/stage13b-local/` altında.
- Stage13A katalog testi artık ilk dört kimliği ve sırayı kontrol eder; Stage13B testi beş kimliğin tam listesini kontrol eder. Eski doğrulamalar kaldırılmadı.
- Donanım FPS, fiziksel mobil, kulaklık, uzun gerçek seyir ve modelin görsel kalitesi açık. Aşama 13C'ye geçme.
