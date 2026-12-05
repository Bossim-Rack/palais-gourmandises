// Assemble api/dist/worker.js : le moteur (api/src/moteur.js) + le code Apps Script de chaque appli de la famille,
// chacune enfermée dans sa propre fonction (aucune variable partagée entre applis).
// La liste des applis est dans api/applis.json : { "confiserie": "../serveur/Code.js", ... } (chemins relatifs à api/).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dossierApi = path.join(racine, 'api');
const applis = JSON.parse(fs.readFileSync(path.join(dossierApi, 'applis.json'), 'utf8'));
const SERVICES = ['SpreadsheetApp', 'PropertiesService', 'CacheService', 'LockService', 'Session', 'Logger', 'Utilities', 'ScriptApp', 'ContentService', 'HtmlService', 'MailApp', 'UrlFetchApp'];

let sortie = fs.readFileSync(path.join(dossierApi, 'src/moteur.js'), 'utf8') + '\n// ======================= applis de la famille =======================\nconst APPLIS = {};\n';
for (const [nom, fichiers] of Object.entries(applis)) {
  if (!/^[a-z][a-z0-9-]*$/.test(nom)) throw new Error('Nom d\'appli invalide (minuscules, chiffres, tirets) : ' + nom);
  const code = [].concat(fichiers).map(f => fs.readFileSync(path.resolve(dossierApi, f), 'utf8')).join('\n');
  const fonctions = [...new Set([...code.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]))];
  if (!fonctions.includes('doPost')) throw new Error('« ' + nom + ' » n\'a pas de fonction doPost.');
  sortie += '\n// ----- ' + nom + ' -----\nAPPLIS[' + JSON.stringify(nom) + '] = function (G) {\n' +
    '  const { ' + SERVICES.join(', ') + ' } = G;\n' + code + '\n' +
    '  return { doPost, doGet: typeof doGet === \'function\' ? doGet : () => ContentService.createTextOutput(JSON.stringify({ ok: true, data: ' + JSON.stringify(nom) + ' })),\n' +
    '    __props: () => PropertiesService.getScriptProperties().getProperties(),\n' +
    '    __fonctions: { ' + fonctions.map(f => f + ': typeof ' + f + ' === \'function\' ? ' + f + ' : undefined').join(', ') + ' } };\n};\n';
}
fs.mkdirSync(path.join(dossierApi, 'dist'), { recursive: true });
fs.writeFileSync(path.join(dossierApi, 'dist/worker.js'), sortie);
console.log('✓ api/dist/worker.js prêt (' + Math.round(sortie.length / 1024) + ' Ko) — applis : ' + Object.keys(applis).join(', '));
