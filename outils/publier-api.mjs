// Met en ligne le Worker « tavernes » (toutes les applis de api/applis.json) et note son adresse dans api/adresse.txt.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync('node', [path.join(racine, 'outils/construire-api.mjs')], { stdio: 'inherit' });
const r = spawnSync('npx', ['wrangler', 'deploy'], { cwd: path.join(racine, 'api'), encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] });
process.stdout.write(r.stdout || '');
if (r.status !== 0) { console.error('\n✗ La mise en ligne a échoué (voir le message ci-dessus).'); process.exit(1); }
const m = (r.stdout || '').match(/https:\/\/[\w.-]+\.workers\.dev/);
if (m) fs.writeFileSync(path.join(racine, 'api/adresse.txt'), m[0] + '\n');
console.log('\n✓ Serveur des tavernes en ligne : ' + (m ? m[0] : '(adresse non trouvée)'));
if (!/workers\.dev/.test(fs.readFileSync(path.join(racine, 'docs/config.js'), 'utf8'))) console.log('  Le site utilise toujours le serveur Google : « npm run basculer » le branchera sur Cloudflare.');
