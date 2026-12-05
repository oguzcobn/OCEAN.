#!/usr/bin/env node
/**
 * OCEAN. -> oguzcobn/baba. reposundaki games/ocean/ için dağıtım betiği.
 * `npm run deploy:baba` (= `vite build` + bu betik) ile çalıştırılır.
 *
 * Vite çıktısı hash'li tek parça dosyalar üretir (dist/assets/index-HASH.js/.css),
 * oysa baba./games/ocean sabit dosya adları bekler: game.js, game.css, index.html.
 * Bu betik build çıktısını bu sabit adlara kopyalar.
 *
 * Hedef yol: BABA_REPO_PATH ortam değişkeni (yerel baba. checkout'u), verilmezse
 * proje kökünün yanındaki "../baba." varsayılır. Betik yalnızca dosya kopyalar;
 * commit/push işini kasıtlı olarak yapmaz — baba. reposunda elle yapılmalı.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const distDir = join(projectRoot, 'dist');
const distAssetsDir = join(distDir, 'assets');

const babaRepoPath = process.env.BABA_REPO_PATH
  ? resolve(process.env.BABA_REPO_PATH)
  : resolve(projectRoot, '..', 'baba.');
const targetDir = join(babaRepoPath, 'games', 'ocean');

function fail(msg) {
  console.error(`[deploy:baba] HATA: ${msg}`);
  process.exit(1);
}

if (!existsSync(distDir)) {
  fail('dist/ bulunamadı. "npm run build" önce çalışmalı (deploy:baba zaten build adımını içerir).');
}
if (!existsSync(babaRepoPath)) {
  fail(
    `baba. reposu bulunamadı: ${babaRepoPath}\n` +
      '  BABA_REPO_PATH ortam değişkeniyle yerel baba. checkout yolunu belirtin, ör:\n' +
      '  BABA_REPO_PATH=/path/to/baba. npm run deploy:baba'
  );
}

const assetFiles = existsSync(distAssetsDir) ? readdirSync(distAssetsDir) : [];
const jsFile = assetFiles.find((f) => f.startsWith('index-') && f.endsWith('.js'));
const cssFile = assetFiles.find((f) => f.startsWith('index-') && f.endsWith('.css'));

if (!jsFile) fail('dist/assets içinde index-*.js bulunamadı (build tek parça çıktı vermiyor olabilir).');
if (!cssFile) fail('dist/assets içinde index-*.css bulunamadı.');

mkdirSync(targetDir, { recursive: true });

copyFileSync(join(distAssetsDir, jsFile), join(targetDir, 'game.js'));
copyFileSync(join(distAssetsDir, cssFile), join(targetDir, 'game.css'));
console.log(`[deploy:baba] game.js  <- dist/assets/${jsFile}`);
console.log(`[deploy:baba] game.css <- dist/assets/${cssFile}`);

// public/ kaynaklı diğer statik varlıklar (ör. assets/aistudio/*.png) — mevcutsa kopyala.
for (const entry of assetFiles) {
  if (entry === jsFile || entry === cssFile) continue;
  cpSync(join(distAssetsDir, entry), join(targetDir, 'assets', entry), {
    recursive: true,
    force: true,
  });
}

const indexPath = join(targetDir, 'index.html');
if (!existsSync(indexPath)) {
  writeFileSync(
    indexPath,
    `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <title>OCEAN. — Photorealistic Ocean Simulation Engine</title>
    <link rel="stylesheet" href="./game.css" />
  </head>
  <body class="bg-[#05090F] text-[#F4F7FA] antialiased overflow-hidden select-none">
    <div id="root"></div>
    <script type="module" src="./game.js"></script>
  </body>
</html>
`
  );
  console.log('[deploy:baba] index.html oluşturuldu (hedefte yoktu).');
} else {
  console.log('[deploy:baba] index.html korundu (mevcut dosyaya dokunulmadı).');
}

console.log(`[deploy:baba] Tamamlandı -> ${targetDir}`);
console.log('[deploy:baba] Not: commit/push bu betiğin dışında — baba. reposunda elle yapılmalı.');
