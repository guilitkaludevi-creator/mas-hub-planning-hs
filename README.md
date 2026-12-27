# MAS Hub — Planning & Heures Sup

Application web mobile (PWA) au design **Liquid Glass** combinant :

1. **Planning MAS temps réel** (synchronisé avec SharePoint via Power Automate & centralisé dans Cloud Firestore `planning-mas-sjd`) :
   - Vues journalière, hebdomadaire et mensuelle.
   - Recherche par professionnel et épinglage « Mon planning ».
   - Répartition équitable A / B sur cycle de 6 semaines (pauses différenciées `M2a` 13h00–14h00 / `M2b` 13h30–14h30).
   - Titulaires absents / en maladie / en formation affichés avec leurs horaires **en gris** ; vacataires inscrits affichés comme actifs.
2. **Gestion des Heures Sup (ChronoGlace)** (Cloud Firestore `heures-sup-bce94` / `heures-sup-db`) :
   - Publication de créneaux HS, candidatures et suivi collaborateur.
   - Revalidation collaborateur/admin, signature d'engagement et export Octime.
3. **Tableau de bord Admin unifié (`Bilan RH`)** :
   - **Compteur d'heures sup par professionnel** (validées Octime vs prévues/en attente, incluant les dossiers archivés Octime, excluant les refus et `no_show`, filtrable par année, mois et unité).
   - Compteurs titulaires (`AM`, `F`, `CP`, `ABS`, `RCF`, `MT`, `EF/EM`, `PV`, `HS`).
   - Compteur de vacataires distincts sollicités et export CSV unifié.

## Ponts temps réel entre les deux modules
- Bandeau d'offres HS ouvertes et alerte HS planifiée directement dans la vue journalière du Planning.
- Bouton Admin « Proposer en HS » sur un titulaire absent grisé pour pré-remplir une offre ChronoGlace.
- Statut réel du planning SharePoint affiché sur les cartes d'offres côté collaborateur.

## Développement local

```bash
npm install
npm run dev
```

## Vérification & build

```bash
npx tsc --noEmit
npm test
npm run build
```

## Déploiement GitHub Pages
Le projet utilise `base: './'` et des chemins relatifs (`public/.nojekyll`). Le dossier `dist/` est publié sur la branche `gh-pages`.

## Confidentialité
- Aucun fichier Excel de planning ni URL Power Automate secrète (`sig=`) n'est versionné dans ce dépôt.
- Les données en temps réel sont lues depuis les bases Firestore sécurisées.
