# OCEAN. — Proje Durumu

Plan: Phase 01 "Living World". Adımlar: 0 keşif → 1 oyun iskeleti → 2 dünya → 3 kıyı suyu → 4 tekne etkileşimi → 5 NPC trafiği → 6 keşif/görevler → 7 performans/mobil → 8 son test ve rapor.
Her yeni oturum önce bu dosyayı ve `MIMARI.md`'yi okur.

## Adım 0 — Keşif ve temel ölçüm ✅ (2026-12-05)
- `npm i --legacy-peer-deps` gerekiyor (vite 8 ile esbuild peer çakışması var).
- `tsc --noEmit`: 0 hata.
- `vite build`: başarılı, tek parça çıktı 1,21 MB (gzip 336 KB). 500 KB uyarısı veriyor.
- Referans ekran görüntüleri: `docs/baseline/desktop-2026-12-05.jpg` (1920×1080) ve `docs/baseline/mobile-2026-12-05.jpg` (Pixel 7). Varsayılan sahne: Zodyak Bot, gün batımı, Hs ≈ 0,58 m, rüzgâr 5,5 m/s.
- FPS: Sadece yazılımla çizim ortamında (llvmpipe, GPU yok) ölçüldü. Masaüstü 17,8 FPS, mobil görünüm 38,5 FPS. **Bu rakamlar gerçek performans değil.** Gerçek ölçüm kullanıcının cihazında yapılacak.
- Konsol:
  - 1 adet 404 (eksik kaynak; kaynağı belirlenecek).
  - "No available adapters": WebGPU denemesi başarısız, WebGL'e düşüyor. Normal.
  - "GPU stall due to ReadPixels": Kaynak kodda readPixels yok. three.js'in içinden geliyor olabilir (PMREM veya yazılım GL). Gerçek GPU'da kontrol edilecek.

## Bilinen eksikler / riskler
- Sabit adımlı fizik yok (yalnızca dt sınırlaması var).
- Engine döngüsüne oyun sistemi eklemek için kanca yok.
- Genel kayıt sistemi ve global dünya seed'i yok.
- `UserInterface.tsx` çok büyük (1.806 satır). Yeni menüler ayrı bileşen olarak yazılacak.
- Mobil: "Sea Trends" paneli açılışta ekranın üçte birini kaplıyor.
- Kullanılmayan bağımlılıklar: `@google/genai`, `express`.

## Sıradaki: Adım 1 — Oyun iskeleti
1. `src/game/` klasörü: GameModeManager, SaveManager (localStorage, sürümlü şema), engine'e `addSystem` kancası, global seed.
2. Ana menü: Devam Et, Yeni Yolculuk, ZEN, Kaptan Kariyeri, Okyanus Laboratuvarı (mevcut bütün ayarlar), Ayarlar.
3. Sade oyun HUD'u. Sea Trends paneli varsayılan olarak kapalı.
4. `baba./games/ocean` için dağıtım betiği (`npm run deploy:baba`).
