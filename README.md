# Strava Map

Une application à faire tourner **sur ton ordinateur** pour revoir toutes tes sorties (course à pied, vélo, rando…) :

- **Heatmap** : toutes tes sorties sur une même carte, filtrables par dates et par sport.
- **Zones** : choisis un quartier, un bois ou un arrondissement de Paris (ou dessine ta propre zone) et découvre **le pourcentage des rues et chemins que tu as déjà parcourus**, avec la carte de ceux qui restent, filtrable par dates et par sport.

Tes tracés restent sur ton ordinateur : rien n'est envoyé sur Internet.

**Sommaire**

1. [Récupérer son export Strava](#1-récupérer-son-export-strava)
2. [Installer les prérequis](#2-installer-les-prérequis-une-seule-fois) (une seule fois)
3. [Installer l'application](#3-installer-lapplication-une-seule-fois) (une seule fois)
4. [Lancer l'application](#4-lancer-lapplication)
5. [En cas de problème](#en-cas-de-problème)

---

## 1. Récupérer son export Strava

Pas besoin de connecter l'application à Strava ni d'abonnement payant : Strava permet à tout le monde de télécharger gratuitement une archive de toutes ses activités.

1. Sur un **ordinateur**, va sur [strava.com](https://www.strava.com) et connecte-toi (l'application mobile ne propose pas cette option).
2. Clique sur ta photo en haut à droite → **Paramètres**.
3. Dans le menu de gauche : **Mon compte**.
4. Tout en bas : **Télécharger ou supprimer votre compte** → **Commencer**.
5. À l'étape 2, clique sur **Demander votre archive**.
6. Strava t'envoie un **e-mail avec un lien de téléchargement**. Cela peut prendre de quelques minutes à quelques heures.
7. Télécharge le fichier `.zip`. **Ne le décompresse pas** : l'application le lit tel quel.

> Pour ajouter plus tard une seule sortie sans refaire tout l'export : sur la page de l'activité Strava, menu **⋯** → **Exporter GPX**. Les fichiers Garmin (`.fit`) et Komoot (`.gpx`) fonctionnent aussi.

---

## 2. Installer les prérequis (une seule fois)

L'application a besoin de deux logiciels gratuits :

- **Node.js** : fait tourner l'application ;
- **PostgreSQL avec PostGIS** : la base de données où sont rangées tes activités et les cartes des zones.

### Sur macOS

1. **Node.js** : télécharge la version **LTS** sur [nodejs.org](https://nodejs.org/fr/download), ouvre le fichier `.pkg` et suis l'installation.
2. **PostgreSQL** : télécharge **Postgres.app** sur [postgresapp.com](https://postgresapp.com/fr/downloads.html) (PostGIS est déjà inclus).
   - Glisse **Postgres** dans le dossier **Applications**, puis ouvre-le.
   - Clique sur **Initialize** (ou **Initialiser**) : un éléphant apparaît dans la barre des menus, PostgreSQL tourne.
   - Conseillé : dans ses réglages, coche **Démarrer automatiquement à l'ouverture de session**, pour ne plus y penser.

### Sur Windows

1. **Node.js** : télécharge la version **LTS** (fichier `.msi`) sur [nodejs.org](https://nodejs.org/fr/download) et suis l'installation en laissant les options par défaut.
2. **PostgreSQL** : télécharge l'installeur Windows sur [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) (lien « Download the installer », version la plus récente).
   - Laisse les options par défaut (port **5432**, tous les composants cochés, dont **Stack Builder**).
   - L'installeur demande de choisir un **mot de passe** pour l'utilisateur `postgres` : **note-le**, il servira à l'étape 3.
3. **PostGIS** : à la fin de l'installation, **Stack Builder** s'ouvre (sinon : menu Démarrer → *PostgreSQL* → *Application Stack Builder*).
   - Choisis ton serveur PostgreSQL dans la liste → **Suivant**.
   - Déplie **Spatial Extensions**, coche **PostGIS** (la version qui correspond à ton PostgreSQL) → **Suivant**, puis suis l'installation en laissant les options par défaut.

PostgreSQL démarre ensuite tout seul avec Windows.

---

## 3. Installer l'application (une seule fois)

### Récupérer le code

Le code est sur GitHub : <https://github.com/Maleau/strava-map>.

- **Sans Git** : sur cette page, bouton vert **Code** → **Download ZIP**, puis décompresse le dossier où tu veux (par exemple dans *Documents*). Le dossier s'appelle `strava-map-main`.
- **Avec Git** : `git clone https://github.com/Maleau/strava-map.git`.

### Ouvrir un terminal dans le dossier du projet

Le terminal est la fenêtre où l'on tape des commandes. Il faut l'ouvrir **dans le dossier du projet** (celui qui contient ce fichier `README.md`).

- **macOS** : dans le Finder, fais un clic droit sur le dossier du projet → **Services** → **Nouveau terminal au dossier**.
  (Si l'option n'apparaît pas : ouvre l'app **Terminal**, tape `cd ` avec un espace, glisse le dossier dans la fenêtre, puis appuie sur Entrée.)
- **Windows** : ouvre le dossier du projet dans l'Explorateur, clique dans la **barre d'adresse** en haut, tape `cmd` puis Entrée.
  (Utilise bien cette fenêtre « Invite de commandes » plutôt que PowerShell, qui bloque parfois les commandes `npm`.)

### Lancer l'installation

Tape ces deux commandes, l'une après l'autre (Entrée après chacune) :

```bash
npm install
```

```bash
npm run setup
```

- `npm install` télécharge les composants de l'application (une à deux minutes).
- `npm run setup` prépare la base de données. Il pose deux questions :
  - **Utilisateur PostgreSQL** : appuie simplement sur Entrée pour garder la valeur proposée (ton nom d'utilisateur sur macOS, `postgres` sur Windows) ;
  - **Mot de passe** : sur macOS, appuie sur Entrée (Postgres.app n'en a pas) ; sur Windows, tape celui choisi à l'installation de PostgreSQL. Il ne s'affiche pas pendant la frappe, c'est normal.

À la fin, le message **« Tout est prêt »** s'affiche.

---

## 4. Lancer l'application

À chaque fois que tu veux utiliser l'application :

1. Vérifie que PostgreSQL tourne (macOS : l'éléphant est dans la barre des menus ; Windows : rien à faire).
2. Ouvre un terminal dans le dossier du projet (comme ci-dessus) et tape :

   ```bash
   npm run dev
   ```

3. Quand le terminal affiche `Ready`, ouvre ton navigateur sur **<http://localhost:3000>**.
4. La première fois : clique sur **Importer mon export Strava** et dépose le fichier `.zip` récupéré à l'étape 1. L'import se fait dans ton navigateur et prend de quelques secondes à quelques minutes selon le nombre d'activités.

Pour **arrêter** l'application : dans le terminal, appuie sur **Ctrl + C** (sur Mac aussi), ou ferme simplement la fenêtre.

### Utilisation

- **Heatmap** : choisis la période et le sport en haut de la carte. Le mode « Tracés » montre chaque sortie telle quelle. La flèche en haut à droite du panneau le réduit pour dégager la carte. La section **Activités** liste les sorties affichées : cherche par nom ou par date (« 12/03/2025 », « mars 2025 »…), coche ou décoche-les, et clique sur l'une d'elles (ou sur un tracé) pour la voir sur la carte.
- **Zones** : choisis une zone dans la liste ou dessine la tienne. Le premier calcul d'une zone prend de 20 secondes à 2 minutes (les cartes viennent d'OpenStreetMap). Les voies en vert sont faites, les rouges restent à découvrir. Comme sur la heatmap, tu peux choisir la période et le sport (le choix apparaît quand la zone contient plusieurs sports), et réduire le panneau. L'onglet **Activités** liste les sorties passées dans la zone : décoche celles à ne pas compter (ou garde seulement celles d'une recherche) et le pourcentage se met à jour.
- **Noms sur la carte** : décoche cette case (heatmap ou zone) pour masquer les noms de villes, rues et lieux et ne garder que les tracés. Le choix vaut pour toutes les cartes.
- Une voie inaccessible en vrai (chantier, grille fermée…) ? Clique dessus → **Marquer comme inaccessible** : elle ne compte plus dans le pourcentage.
- **Nouvelles sorties** : refais un export Strava et importe-le à nouveau : les activités déjà présentes sont ignorées. Ou importe seulement les fichiers GPX des nouvelles sorties.

### Mettre à jour l'application

Récupère la nouvelle version du code (nouveau ZIP depuis GitHub, ou `git pull` dans le dossier), copie ton fichier `.env.local` dans le nouveau dossier si tu as changé de dossier, puis relance :

```bash
npm install
```

```bash
npm run setup
```

Tes activités sont conservées (elles sont dans PostgreSQL, pas dans le dossier du projet).

---

## En cas de problème

| Message | Solution |
|---|---|
| `npm` n'est pas reconnu / `command not found: npm` | Node.js n'est pas installé, ou le terminal était ouvert avant l'installation : ferme-le et rouvre-le. |
| « PostgreSQL ne répond pas sur localhost » | PostgreSQL n'est pas démarré. macOS : ouvre Postgres.app et clique sur **Start**. Windows : redémarre l'ordinateur ou vérifie l'installation de PostgreSQL. |
| « Utilisateur ou mot de passe PostgreSQL refusé » | Supprime le fichier `.env.local` du dossier du projet, puis relance `npm run setup` avec le bon mot de passe. |
| « PostGIS n'est pas installé » | Windows : refais l'étape PostGIS avec Stack Builder. macOS : vérifie que tu utilises bien Postgres.app. |
| PowerShell : « l'exécution de scripts est désactivée » | Utilise l'**Invite de commandes** (`cmd`) à la place, comme indiqué plus haut. |
| `Port 3000 is in use` | L'application tourne déjà dans un autre terminal : utilise celui-ci, ou ferme-le. |
| Le calcul d'une zone échoue | Les serveurs OpenStreetMap sont parfois saturés : réessaie quelques minutes plus tard. |

---

## Pour les développeurs

Détails techniques (pipeline des zones, matching, schéma de données) : [docs/architecture.md](docs/architecture.md). Conventions et commandes : [CLAUDE.md](CLAUDE.md).

```bash
npm run typecheck && npm run lint && npm test   # vérifications
npm run zones:rebuild -- [slug|id ...]          # reconstruire le réseau des zones après un changement de règles
```

- **Mode démo** : `DEMO_MODE=1` dans `.env.local`, puis `npm run db:seed-demo` (activités fictives). Le lien « Essayer avec des données de démo » apparaît sur l'accueil. Désactivé en production.
- **Connexion Strava (OAuth)** : nécessite un abonnement Strava payant pour l'API. Créer une app sur <https://www.strava.com/settings/api> (Authorization Callback Domain = `localhost`), puis renseigner `STRAVA_CLIENT_ID` et `STRAVA_CLIENT_SECRET` dans `.env.local`.
- **Base Homebrew sur un port dédié** (au lieu de Postgres.app) : `npm run db:start` / `db:stop` utilisent `postgresql@18` de Homebrew avec les données dans `.pgdata/` (port 54329) ; `DATABASE_URL` doit alors pointer vers ce port.
- Le profil local est **unique et sans mot de passe** : ne pas mettre le site en ligne en l'état.
