// Recopie la base Google Sheets d'une appli dans la base D1 « tavernes ».
// Dans Google Sheets : Fichier → Télécharger → Microsoft Excel (.xlsx), puis :
//   npm run api:importer -- base.xlsx                 → base de l'aperçu local
//   npm run api:importer -- base.xlsx --remote        → vraie base en ligne
//   (option --appli <nom> si le dossier contient plusieurs applis ; par défaut la première de api/applis.json)
//   (option --prop CLE=valeur, répétable : propriétés de script à reprendre, ex. --prop LOYER_HEBDO=500 --prop TAXE_PCT=10)
// ATTENTION : remplace toutes les données de cette appli dans la base visée (les autres applis ne sont pas touchées).
// Les mots de passe restent valables ; les sessions en cours sont fermées (chacun se reconnecte).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const fichier = args.find((a, i) => !a.startsWith('--') && !['--appli', '--prop'].includes(args[i - 1]));
const distant = args.includes('--remote');
const applis = Object.keys(JSON.parse(fs.readFileSync(path.join(racine, 'api/applis.json'), 'utf8')));
const appli = args.includes('--appli') ? args[args.indexOf('--appli') + 1] : applis[0];
if (!fichier || !applis.includes(appli)) { console.error('Usage : npm run api:importer -- base.xlsx [--remote] [--appli ' + applis.join('|') + ']'); process.exit(1); }

const XLSX = (await import('xlsx')).default;
const cl = XLSX.read(fs.readFileSync(fichier), { type: 'buffer', cellDates: false, cellNF: true });
// une date du tableur (heure de Paris) → instant exact
function heureParis(serie) {
  const mur = Math.round((serie - 25569) * 86400000);   // heure « au mur », écrite comme si c'était de l'UTC
  const p = {};
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(mur)).forEach(x => { p[x.type] = x.value; });
  const vu = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return mur - (vu - mur);
}
const valeur = c => {
  if (!c || c.v == null) return '';
  if (c.t === 'n' && c.z && XLSX.SSF.is_date(c.z)) return { $d: heureParis(c.v) };
  if (c.t === 'd') return { $d: c.v.getTime() };
  if (c.t === 'e') return '';
  return c.v;
};
const T = '"' + appli + '_lignes"';
const sql = [
  'CREATE TABLE IF NOT EXISTS ' + T + ' (rid INTEGER PRIMARY KEY, feuille TEXT NOT NULL, pos REAL NOT NULL, v TEXT NOT NULL);',
  'CREATE INDEX IF NOT EXISTS "' + appli + '_lignes_ordre" ON ' + T + ' (feuille, pos, rid);',
  'CREATE TABLE IF NOT EXISTS "' + appli + '_props" (k TEXT PRIMARY KEY, v TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS "' + appli + '_cache" (k TEXT PRIMARY KEY, v TEXT NOT NULL, fin INTEGER NOT NULL);',
  'DELETE FROM ' + T + ';',
  'DELETE FROM "' + appli + '_cache";',
  // propriétés de script : DB_ID (la base est « ouverte »), et celles passées avec --prop CLE=valeur
  'INSERT OR REPLACE INTO "' + appli + '_props" (k, v) VALUES (\'DB_ID\', \'d1\');'
];
args.forEach((a, i) => { if (a === '--prop' && /^[^=]+=/.test(args[i + 1] || '')) { const [k, ...v] = args[i + 1].split('='); sql.push('INSERT OR REPLACE INTO "' + appli + '_props" (k, v) VALUES (' + "'" + k.replace(/'/g, "''") + "', '" + v.join('=').replace(/'/g, "''") + "');"); } });
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
let total = 0;
for (const nom of cl.SheetNames) {
  const f = cl.Sheets[nom];
  if (!f['!ref']) continue;
  const z = XLSX.utils.decode_range(f['!ref']);
  const lignes = [];
  for (let r = z.s.r; r <= z.e.r; r++) {
    const l = [];
    for (let c = 0; c <= z.e.c; c++) l.push(valeur(f[XLSX.utils.encode_cell({ r, c })]));
    while (l.length && l[l.length - 1] === '') l.pop();
    lignes.push(l);
  }
  while (lignes.length && !lignes[lignes.length - 1].length) lignes.pop();
  lignes.forEach((l, i) => { if (l.length) sql.push('INSERT INTO ' + T + ' (feuille, pos, v) VALUES (' + q(nom) + ', ' + (i + 1) + ', ' + q(JSON.stringify(l)) + ');'); });
  console.log('  ' + nom.padEnd(34) + Math.max(0, lignes.length - 1) + ' ligne(s)');
  total += lignes.length;
}
fs.writeFileSync(path.join(racine, 'api/import.sql'), sql.join('\n') + '\n');
console.log('✓ api/import.sql écrit (' + total + ' lignes, appli « ' + appli + ' »)');
execFileSync('npx', ['wrangler', 'd1', 'execute', 'tavernes', distant ? '--remote' : '--local', ...(distant ? [] : ['--persist-to', '../.apercu-cf']), '--file', 'import.sql', '-y'],
  { cwd: path.join(racine, 'api'), stdio: 'inherit' });
console.log(distant ? '✓ Données recopiées dans la base en ligne.' : '✓ Données recopiées dans la base de l\'aperçu local.');
console.log('  Pense à refaire dans l\'appli (gestionnaire) : loyer et taxe, et les versements automatiques (salaires, charges, bilan).');
