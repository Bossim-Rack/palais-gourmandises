# Palais des gourmandises

Registre de la confiserie : déclarations (ventes, rachats, fabrications, ajustements), registre, réserves calculées,
atelier (recettes, coûts, marges), catalogue et carte PDF, dépenses, contrats, missives, bilans, compagnons,
salaires et primes, loyer et taxe de la semaine.

- **Le site** (dossier `docs/`) est hébergé sur **GitHub Pages**.
- **Le serveur** tourne sur **Cloudflare** : le Worker **« tavernes »** (dossier `api/`), avec la base D1 « tavernes »
  partagée par toute la famille taverne (chaque appli y a ses propres tables, préfixées par son nom).
- L'ancien serveur **Google Apps Script** « an shei » (dossier `serveur/`) reste disponible en secours.

```
docs/            le site (index.html, style.css, app.js, serveur.js, config.js)
serveur/         le serveur Apps Script (Code.js, appsscript.json)
outils/          aperçu local et scripts de publication
_ancien/         l'ancienne interface hébergée chez Google (pour mémoire, n'est plus envoyée)
```

## 1. Essayer sur ton ordinateur

```bash
npm install
npm run apercu
```

Ouvre <http://localhost:8080> : comptes **An-shei**, **Faelix** ou **Méréva** (gestionnaire), mot de passe **0000**.
Les données de test restent dans `.apercu/` (supprime ce dossier pour repartir de zéro).

## 2. Mettre en ligne (une seule fois)

```bash
npm install
npm run serveur:publier
git init -b main && git add -A && git commit -m "Première version"
gh repo create palais-gourmandises --public --source . --push
gh api -X POST repos/Bossim-Rack/palais-gourmandises/pages -f "source[branch]=main" -f "source[path]=/docs"
```

`serveur:publier` crée un **nouveau déploiement** et écrit son adresse dans `docs/config.js`. L'ancien lien continue de
fonctionner (mêmes données) tant que tu ne le supprimes pas.

Le site : **https://bossim-rack.github.io/palais-gourmandises/**

## 3. Au quotidien

| Je modifie… | Commande |
|---|---|
| le site (`docs/`) | `npm run site:publier -- "ce qui a changé"` |
| le serveur (`serveur/`) | `npm run serveur:publier` puis `npm run site:publier` |

## Fonctions réservées à l'éditeur Apps Script

`setup`, `salairesHebdoAuto`, `chargesHebdoAuto`, `bilanHebdoAuto` ne peuvent plus être lancées depuis le site
(les déclencheurs automatiques, eux, fonctionnent toujours).

## Serveur Cloudflare « tavernes » (famille taverne)

Un seul Worker et une seule base D1 pour toutes les tavernes. Le code de chaque appli est son code Apps Script
inchangé (`serveur/Code.js` pour la confiserie) : `api/src/moteur.js` lui fournit des imitations de SpreadsheetApp,
PropertiesService, CacheService, ScriptApp… qui lisent et écrivent dans D1.

- Adresse d'une appli : `https://tavernes.<sous-domaine>.workers.dev/<appli>` (ex. `/confiserie`).
- Tables d'une appli dans la base : `<appli>_lignes` (les onglets), `<appli>_props`, `<appli>_cache`.
- Les déclencheurs du lundi (salaires, loyer et taxe, bilan) sont lancés par **une seule** tâche planifiée (lundi 5 h UTC).
- **Ajouter une taverne** : ajouter une ligne dans `api/applis.json` (`"nom": "chemin/vers/Code.js"`),
  `npm run api:publier`, puis `npm run api:importer -- base.xlsx --appli nom --remote`.

| Je veux… | Commande |
|---|---|
| essayer en local (base de test dans `.apercu-cf/`) | `npm run apercu` → http://localhost:8080 |
| recopier la base Google Sheets (export .xlsx) | `npm run api:importer -- base.xlsx` (local) ou `… --remote` |
| mettre le serveur en ligne | `npm run api:publier` |
| brancher le site sur Cloudflare / revenir à Google | `npm run basculer` / `npm run basculer -- google` |
