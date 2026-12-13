# Kcal — app de gestion des calories

Web-app installable (PWA) qui reprend le Google Sheet « Kcal » : journée **Repos / Prise / Régime**,
**3 ou 4 repas**, matin / midi / 16h **glucidique ou lipidique**, soir **sans glucides** qui sert de **tampon**.

- 100 % hors ligne une fois installée, données stockées **sur le téléphone** (aucun compte, aucun serveur).
- Sauvegarde / restauration : Réglages → Exporter / Importer (fichier JSON, à mettre sur Drive par ex.).

## Tester sur le PC

```
node tools/serve.mjs
```
puis ouvrir http://localhost:5173

## Installer sur le Samsung (Android)

Une PWA doit être servie en **HTTPS** : il faut mettre ce dossier en ligne sur un hébergeur statique gratuit
(GitHub Pages, Netlify, Cloudflare Pages…). Seul le code est en ligne ; tes repas restent sur le téléphone.

1. Ouvrir l'adresse du site dans **Chrome** sur le téléphone.
2. Menu ⋮ → **Ajouter à l'écran d'accueil** → **Installer**.
3. L'icône « Kcal » apparaît : l'app s'ouvre en plein écran, sans barre de navigateur.

Mises à jour : après avoir republié le site, l'app se met à jour au 2ᵉ lancement.
Pour forcer, changer `CACHE = 'kcal-vX'` dans `sw.js`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `styles.css`, `app.js` | l'application |
| `foods-seed.js` | les 130 aliments importés du Sheet (base de départ) |
| `manifest.webmanifest`, `sw.js`, `icons/` | installation Android + hors ligne |
| `tools/serve.mjs` | serveur local de test |
| `tools/make-icons.mjs` | régénère les icônes |

## Logique de calcul

- **Objectif du jour** = maintenance (2100) ; Prise = +500 ; Régime = −250 ; + ajustement du jour (±50).
- **Protéines** = poids × 2,2 g/kg, réparties au prorata des kcal de chaque repas.
- **Répartition des kcal** : 4 repas = matin 30 %, midi 25 %, 16h 20 %, soir = reste ; 3 repas = 35 / 35 / reste.
- **Repas glucidique** : 15 % des kcal en lipides, le reste en glucides. **Lipidique** : 5 % en glucides, le reste en lipides.
- **Soir (tampon)** = objectif du jour − ce qui a été mangé aux autres repas (ou leur valeur prévue s'ils ne sont pas encore saisis).

Tous ces paramètres sont modifiables dans **Réglages**.
