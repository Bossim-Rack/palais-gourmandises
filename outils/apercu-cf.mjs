// Aperçu local avec le vrai serveur Cloudflare (base locale dans .apercu-cf/) : http://localhost:8080
//   npm run apercu                (importe d'abord des données : npm run api:importer -- base.xlsx)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appli = Object.keys(JSON.parse(fs.readFileSync(path.join(racine, 'api/applis.json'), 'utf8')))[0];
execFileSync('node', [path.join(racine, 'outils/construire-api.mjs')], { stdio: 'inherit' });
const w = spawn('npx', ['wrangler', 'dev', '--local', '--persist-to', '../.apercu-cf', '--port', '8787'], { cwd: path.join(racine, 'api'), stdio: 'inherit' });
process.on('SIGINT', () => { w.kill(); process.exit(0); });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); return res.end("window.CONFIG = { api: 'http://127.0.0.1:8787/" + appli + "' };"); }
  const f = path.join(racine, 'docs', p === '/' ? 'index.html' : p);
  if (!f.startsWith(path.join(racine, 'docs')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Introuvable'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(8080, () => console.log('\n✓ Aperçu : http://localhost:8080  (Ctrl+C pour arrêter)\n'));
