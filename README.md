# Planea

**Le planning de Gantt que toute l'équipe fait vivre.** Planea est une application web de planification collaborative : on construit un diagramme de Gantt et on le tient à jour à plusieurs, en ligne, depuis un ordinateur ou un téléphone.

**[Essayer la démo, sans inscription →](https://planea.mondomaine.fr/demo)** : un projet d'exemple rempli, avec trois coéquipiers fictifs, rien que pour vous et gardé 7 jours.

![Le planning d'un exposé d'histoire préparé à trois, en vue semaine](docs/captures/gantt.png)

## En bref

- **Gantt interactif** : glisser, redimensionner, lier les tâches ; les tâches suivantes se décalent toutes seules. Phases, jalons, avancement, zoom jour / semaine / mois, thème sombre.
- **Navigation rapide** : barre latérale avec tous tes projets, recherche Ctrl K (⌘K sur Mac) pour sauter à un projet, une vue, une tâche ou une action.
- **Kanban** : les mêmes tâches en colonnes À faire / En cours / Terminé, à faire glisser, y compris sur téléphone.
- **Chemin critique et prévu / réalisé** : quelles tâches repoussent la fin du projet si elles prennent du retard, et l'écart avec le planning de départ.
- **Saisie rapide** : `Rédaction 12/12 3j` puis Entrée, tableau éditable au clavier comme un tableur, tâche dessinée à la souris, duplication d'une phase entière.
- **À plusieurs, en direct** : les modifications des autres arrivent sans recharger, on voit qui est connecté et qui modifie quoi.
- **Commentaires et @mentions** sur chaque tâche, avec notifications.
- **Rôles** propriétaire, administrateur, membre, lecteur ; invitations par e-mail ou lien partageable.
- **Exports** Excel, PDF et image, générés dans le navigateur.
- **Tableau de bord** : toutes mes tâches de tous les projets, ce qui est en retard, et où en est chaque projet par rapport au planning.
- **Sécurité dans la base** : chaque règle d'accès est une règle Postgres (RLS), pas un bouton masqué.

| | |
| --- | --- |
| ![Léa modifie une tâche : son avatar et « Léa modifie… » apparaissent en direct](docs/captures/temps-reel.png) | ![Fil de commentaires avec suggestion de @mention](docs/captures/commentaires.png) |
| **Temps réel** : Léa modifie « Partie 1 », Camille le voit aussitôt. | **Commentaires** : taper `@` propose les membres du projet. |
| ![Mes projets et le panneau des notifications](docs/captures/projets-notifications.png) | ![Le même planning en thème sombre](docs/captures/gantt-sombre.png) |
| **Mes projets** et notifications. | **Thème sombre**. |
| ![Export PDF : tableau des tâches et Gantt sur une page A4](docs/captures/export-pdf.png) | <img src="docs/captures/mobile.png" alt="Planea sur un téléphone" width="260"> |
| **Export PDF** pour un client ou un prof. | **Sur téléphone**. |

## Stack

| Brique | Choix |
| --- | --- |
| Front | React 19 + Vite + TypeScript, Tailwind CSS 4, React Router |
| Gantt | SVAR React Gantt (cœur MIT), traduit en français, police d'icônes hébergée avec le site |
| Comptes | Supabase Auth (e-mail + mot de passe, confirmation, mot de passe oublié) |
| Données | Supabase Postgres + Row Level Security |
| Exports | SheetJS (Excel), jsPDF (PDF), canvas (PNG), dans le navigateur |
| Temps réel | Supabase Realtime (canal privé par projet : changements diffusés par la base + présence) |
| E-mails | Brevo (SMTP branché sur Supabase) |
| Hébergement | Fichiers statiques sur OVH mutualisé (`.htaccess` fourni) |

L'application tourne entièrement dans le navigateur. Seule la clé publique `anon` de Supabase est utilisée côté front ; **l'isolement entre équipes est garanti par la base de données** (règles RLS), pas par l'interface.

## Structure

```
supabase/migrations/   Schéma SQL, fonctions et règles RLS
supabase/functions/    Edge Functions (envoi des invitations)
public/.htaccess       Réécriture vers index.html + HTTPS pour OVH
src/auth/              Session, profil, garde des routes
src/components/        Mise en page et composants d'interface
src/pages/             Écrans (connexion, mes projets, projet, profil…)
src/gantt/             Gantt : intégration SVAR, conversion des données, planification
src/lib/               Client Supabase, types, utilitaires, mode démo
src/export/            Exports Excel, PDF et PNG
docs/captures/         Captures d'écran du README
```

## Modèle de données

```
profiles ─┬─< project_members >─── projects ──< invitations, invite_links
          │                           │
          │                           └──< tasks ──< task_dependencies
          │                                  ├──< comments
          │                                  └──< attachments
          └──< notifications          projects ──< activity_log
```

Rôles par projet : **propriétaire**, **administrateur**, **membre**, **lecteur**.

| Action | Propriétaire | Admin | Membre | Lecteur |
| --- | :-: | :-: | :-: | :-: |
| Voir le projet, commenter | ✓ | ✓ | ✓ | ✓ |
| Modifier les tâches, déposer des fichiers | ✓ | ✓ | ✓ | |
| Créer / supprimer des tâches, inviter, retirer | ✓ | ✓ | | |
| Supprimer le projet, transférer la propriété, changer les rôles | ✓ | | | |

Ces règles sont appliquées dans `supabase/migrations/20261203000000_init.sql`.

## Installation

### 1. Supabase

1. Créer un projet sur [supabase.com](https://supabase.com), **région Paris (eu-west-3)**.
2. Dans *SQL Editor*, exécuter **dans l'ordre** les fichiers de `supabase/migrations/`
   (ou `npx supabase link` puis `npx supabase db push`).
3. *Authentication → Sign In / Providers → Email* : activer **Confirm email**.
4. *Authentication → URL Configuration* :
   - Site URL : `https://planea.mondomaine.fr`
   - Redirect URLs : `https://planea.mondomaine.fr/**` et `http://localhost:5173/**`
5. *Authentication → Emails → SMTP Settings* : brancher Brevo (`smtp-relay.brevo.com`, port 587, identifiants SMTP Brevo). Sans SMTP personnalisé, Supabase n'envoie qu'aux membres de l'équipe Supabase, environ 2 e-mails par heure.

### 2. Envoi des invitations (Edge Function + Brevo)

Les invitations par e-mail passent par la fonction `supabase/functions/send-invitation`. Elle agit avec la session de la personne qui invite : ce sont les règles RLS qui décident si elle en a le droit. Aucune clé `service_role` n'est nécessaire.

1. Dans Brevo : valider une adresse d'expédition (*Senders*) et créer une clé API (*SMTP & API → API Keys*).
2. Déclarer les secrets puis déployer :

```bash
npx supabase secrets set BREVO_API_KEY=xkeysib-... MAIL_FROM=planea@mondomaine.fr SITE_URL=https://planea.mondomaine.fr ALLOWED_ORIGINS=https://planea.mondomaine.fr,http://localhost:5173
```

```bash
npx supabase functions deploy send-invitation
```

Si l'e-mail ne part pas (clé absente, quota Brevo atteint), l'invitation est quand même créée et l'interface affiche le lien à transmettre à la main. Chaque personne est limitée à 30 invitations par 24 h pour préserver le quota gratuit de Brevo (300 e-mails par jour).

Tests du gabarit d'e-mail (Deno) :

```bash
npx deno test supabase/functions/_shared/
```

### 3. Front en local

```bash
cp .env.example .env.local   # puis renseigner l'URL et la clé anon
npm install
npm run dev
```

Tests unitaires (conversion des dates, décalage des tâches, contrôle des dépendances) :

```bash
npm test
```

### Notes sur le Gantt

- Les dates de fin sont **incluses** en base (une tâche du 2 au 5 dure 4 jours). SVAR travaille en fin exclusive : la conversion est faite dans `src/gantt/mapping.ts`.
- La version gratuite de SVAR ne décale pas les tâches dépendantes : c'est fait dans `src/gantt/schedule.ts` (dépendances « fin → début », jamais d'avance, seulement des reports, boucles refusées).
- Les dates d'une phase découlent de ses tâches.
- Une dépendance se crée en cliquant sur le rond à droite d'une tâche puis sur le rond à gauche de la suivante.

### Saisir vite un planning

- **Ligne de saisie** au-dessus du Gantt : taper `Rédaction 12/12 3j` puis Entrée. La date et la durée peuvent être écrites dans le nom :
  - date : `12/12`, `12/12/27`, `auj`, `demain`, `lundi`… (sans date, la tâche suit la précédente) ;
  - durée : `3j`, `3 jours`, `2sem` ; `0j` crée un jalon.
- **Tableau** à gauche du Gantt, utilisable comme un tableur :

  | Touche | Effet |
  | --- | --- |
  | Flèches, Début, Fin | changer de cellule |
  | Entrée, F2, double-clic | modifier la cellule |
  | Tab / Maj+Tab | valider et passer à la cellule suivante / précédente |
  | Entrée (pendant la saisie) | valider et descendre d'une ligne |
  | Échap | annuler la saisie |
  | Retour arrière | supprimer la tâche (avec confirmation) |

- **Dessiner une tâche** : cliquer-glisser sur une ligne vide sous les tâches du diagramme.
- **Dupliquer** (bouton, clic droit ou Ctrl+D) : une tâche, ou une phase entière avec ses tâches et les dépendances entre elles.
- **Réorganiser** : glisser une ligne du tableau vers le haut ou vers le bas, y compris dans une autre phase.

### Temps réel

Chaque projet a un canal Realtime **privé** `project:<id>` (migration `20261205000000_realtime.sql`) :

- la base y diffuse elle-même chaque changement de tâche, de dépendance, de membre ou de projet (`realtime.broadcast_changes`) ;
- chaque navigateur y publie sa présence : qui a le projet ouvert, quelle tâche il regarde ou modifie ;
- seules les personnes membres du projet peuvent écouter ce canal ou y publier leur présence (règles RLS sur `realtime.messages`). Les navigateurs ne peuvent pas y envoyer de faux changements.

Dans le tableau de bord Supabase, *Realtime → Settings* : décocher **Allow public access** pour n'autoriser que les canaux privés.

Règle en cas de modification simultanée : la dernière modification enregistrée l'emporte. Une tâche ouverte par quelqu'un d'autre affiche « Léa modifie… », et un bandeau prévient si on la sélectionne. Après une coupure réseau, le planning se resynchronise tout seul au retour de la connexion.

### Commentaires, @mentions et notifications

Migration `20261206000000_comments.sql` :

- chaque tâche a son fil de commentaires : colonne 💬 du tableau (clic ou Entrée), bouton « 💬 Commentaires » ou clic droit. Tous les membres, lecteurs compris, peuvent commenter ;
- taper `@` propose les membres du projet ; la personne mentionnée reçoit une notification (cloche en haut à droite), le responsable de la tâche aussi quand on commente sa tâche. Cliquer sur la notification ouvre directement la tâche et son fil ;
- les notifications sont créées **par la base** (déclencheur), jamais par le navigateur : impossible d'en fabriquer de fausses. Seuls les membres du projet comptent comme mentions, et on garde les 200 dernières notifications par personne ;
- un commentaire ne se modifie pas : son auteur le supprime (le propriétaire et les administrateurs peuvent aussi supprimer ceux des autres) ;
- les commentaires arrivent en direct sur le canal du projet, les notifications sur un canal privé `user:<id>` que seule la personne concernée peut écouter.

Le bouton « Mes tâches » n'affiche que les tâches dont on est responsable (avec leurs phases, pour s'y retrouver).

### Exports

Bouton « Exporter » au-dessus du planning, pour tous les rôles. Tout est généré **dans le navigateur**, sans serveur ; les bibliothèques ne sont chargées qu'au premier export.

- **Excel** (SheetJS) : feuille *Planning* (n°, tâche, type, dates en vraies dates Excel, durée, responsable, avancement, prédécesseurs, nombre de commentaires, filtres), feuille *Projet* (période, avancement global, membres) et feuille *Commentaires*.
- **PDF** (jsPDF, vectoriel) : rapport A4 paysage pour un client ou un prof ; tableau des tâches et Gantt (barres, avancement, jalons, phases, dépendances, ligne « aujourd'hui »), sur plusieurs pages si besoin. L'échelle (jours, semaines, mois) s'adapte à la durée du projet.
- **Image PNG** : le même Gantt en une seule image haute définition, pour un diaporama.

L'avancement d'une phase et l'avancement global sont la moyenne de leurs tâches, pondérée par la durée.

SheetJS s'installe depuis son propre CDN (`cdn.sheetjs.com`) : la version publiée sur npm n'est plus mise à jour.

### Mode démo

Le bouton « Essayer la démo » de l'écran de connexion (et le lien direct `/demo`, à mettre dans un portfolio) ouvre Planea **sans inscription**. Migration `20261207000000_demo.sql`.

- Chaque visiteur reçoit **son propre bac à sable** : une session anonyme Supabase, puis la fonction `create_demo_workspace()` lui crée un exposé d'histoire déjà planifié (phases, jalons, dépendances, commentaires, 2 notifications non lues) et l'ajoute à un second projet, celui de Léa. Les dates suivent le jour de la visite : le planning est toujours « en cours ». Personne ne voit ce que font les autres visiteurs.
- Les coéquipiers fictifs (Léa, Hugo, Mme Durand) sont des comptes **sans mot de passe et bloqués** : impossible de s'y connecter.
- Garde-fous côté base pour les visiteurs : pas d'invitation ni de lien d'invitation, pas de rejoindre un vrai projet par lien, 5 projets au maximum. La fonction d'envoi d'e-mails refuse aussi les comptes anonymes.
- Un bandeau propose de **créer un compte** pour garder son travail : le visiteur saisit son e-mail, le confirme, choisit un mot de passe, et son compte de démo devient un compte normal, projets compris.
- **Nettoyage** : `purge_demo()` supprime les visiteurs non convertis de plus de 7 jours et les projets qui n'ont plus que des coéquipiers fictifs. Elle est programmée chaque nuit (3 h 17) si l'extension `pg_cron` est active au moment de la migration ; sinon, la lancer à la main dans *SQL Editor* : `select public.purge_demo();`.

Pour l'activer :

1. Exécuter la migration `20261207000000_demo.sql` (avant, activer *Database → Extensions → pg_cron* pour la purge automatique).
2. *Authentication → Sign In / Providers* : activer **Allow anonymous sign-ins**. Recommandé : activer aussi un captcha (*Attack Protection*, hCaptcha ou Turnstile) pour éviter la création massive de comptes anonymes.
3. Dans `.env.local` : `VITE_DEMO_ENABLED=true`, puis refaire le build.

Sans ces réglages, le bouton n'apparaît pas et `/demo` affiche « Démo indisponible ».

Cette migration corrige aussi un défaut antérieur : supprimer un compte (ou un projet) échouait quand la personne avait créé ou modifié des tâches, à cause de l'historique des modifications.

Les captures de ce README viennent des données de démo réelles (`docs/captures/`).

### 4. Déploiement sur OVH (SSH + git)

Le site est compilé par GitHub, pas sur le serveur : à chaque mise à jour de la branche principale, l'action `.github/workflows/deploy.yml` lance les tests, fait `npm run build` et publie le contenu de `dist/` (`.htaccess` compris) dans la branche **`deploy`**. Les valeurs publiques de Supabase sont dans `.env.production`.

Une seule fois, sur le serveur (le dossier du site, ici `~/www`, doit être vide) :

```bash
git clone -b deploy https://github.com/frnmathis71-blip/planea.git ~/www
```

Ensuite, après chaque pull request fusionnée (attendre que l'action « Construire le site » soit verte dans l'onglet *Actions*) :

```bash
cd ~/www && git pull
```

La branche `deploy` est réécrite à chaque build : si `git pull` refuse, `git fetch && git reset --hard origin/deploy`.

## Feuille de route

**MVP**

- [x] 1. Base du projet : Vite, Tailwind, client Supabase, `.htaccess` OVH
- [x] 2. Inscription, connexion, confirmation d'e-mail, mot de passe oublié
- [x] 3. Page « Mes projets », création, archivage, suppression, profil, règles RLS
- [x] 4. Invitations par e-mail (Edge Function + Brevo), lien d'invitation partageable, gestion des rôles, retrait de membres, transfert de propriété
- [x] 5. Gantt interactif : déplacer, redimensionner, dépendances avec décalage automatique des tâches suivantes, jalons, phases repliables, avancement, zoom jour/semaine/mois, week-ends grisés, ligne « aujourd'hui », thème sombre
- [x] 6. Création rapide de tâches : ligne de saisie, tableau éditable au clavier, tâche dessinée à la souris, duplication, réorganisation par glisser-déposer
- [x] 7. Temps réel : modifications des autres membres visibles sans recharger, avatars des connectés, « Léa modifie… » sur la tâche en cours de modification
- [x] 8. Commentaires et @mentions, notifications, filtre « mes tâches »
- [x] 9. Export Excel, PDF et image PNG
- [x] 10. Mode démo sans inscription, captures d'écran, README

**V2**

- [x] Tableau de bord multi-projets : mes tâches de tous les projets (en retard, en cours, cette semaine, plus tard) à cocher d'un clic, avancement réel / attendu de chaque projet, prochains jalons
- [x] Vue Kanban : colonnes À faire / En cours / Terminé tirées de l'avancement des tâches (le Gantt et le Kanban restent d'accord), glisser-déposer à la souris, au doigt (appui long) et au clavier, en direct entre membres, ajout rapide et commentaires
- [x] Barre latérale des projets (tiroir sur téléphone) et palette de recherche Ctrl K : projets, vues, tâches et actions au clavier
- [x] Chemin critique (tâches sans marge en rouge, colonne « Marge ») et prévu / réalisé (écart avec les dates d'origine, trait gris des dates prévues sous chaque barre décalée, nouvelle référence pour le propriétaire et les administrateurs)

**Suite de la V2 et V3** : voir le cahier des charges (rappels, Kanban, calendrier, livrables, chemin critique, prévu/réalisé, tableau de bord multi-projets, etc.).
