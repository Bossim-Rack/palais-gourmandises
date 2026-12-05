// Branche le site sur le serveur Cloudflare (« tavernes »), ou le remet sur Google : npm run basculer -- google
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versGoogle = process.argv.includes('google');
const appli = Object.keys(JSON.parse(fs.readFileSync(path.join(racine, 'api/applis.json'), 'utf8')))[0];
let url;
if (versGoogle) url = 'https://script.google.com/macros/s/' + JSON.parse(fs.readFileSync(path.join(racine, 'deploiement.json'), 'utf8')).id + '/exec';
else {
  const f = path.join(racine, 'api/adresse.txt');
  if (!fs.existsSync(f)) { console.error('✗ Le serveur Cloudflare n\'est pas encore en ligne : lance d\'abord « npm run api:publier ».'); process.exit(1); }
  url = fs.readFileSync(f, 'utf8').trim() + '/' + appli;
}
fs.writeFileSync(path.join(racine, 'docs/config.js'), '// Adresse du serveur (« npm run basculer » pour Cloudflare, « npm run basculer -- google » pour revenir à Google).\nwindow.CONFIG = {\n  api: \'' + url + '\'\n};\n');
console.log('✓ docs/config.js → ' + url);
execFileSync('node', [path.join(racine, 'outils/publier-site.mjs'), versGoogle ? 'Retour au serveur Google' : 'Bascule sur le serveur Cloudflare'], { stdio: 'inherit' });
