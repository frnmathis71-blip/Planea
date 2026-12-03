# Planea

**Le planning de Gantt que toute l'équipe fait vivre.** Planea est une application web de planification collaborative : on construit un diagramme de Gantt et on le tient à jour à plusieurs, en ligne, depuis un ordinateur ou un téléphone.

> Projet en cours de construction. Voir la [feuille de route](#feuille-de-route).

## Stack

| Brique | Choix |
| --- | --- |
| Front | React 19 + Vite + TypeScript, Tailwind CSS 4, React Router |
| Comptes | Supabase Auth (e-mail + mot de passe, confirmation, mot de passe oublié) |
| Données | Supabase Postgres + Row Level Security |
| Temps réel | Supabase Realtime |
| E-mails | Brevo (SMTP branché sur Supabase) |
| Hébergement | Fichiers statiques sur OVH mutualisé (`.htaccess` fourni) |

L'application tourne entièrement dans le navigateur. Seule la clé publique `anon` de Supabase est utilisée côté front ; **l'isolement entre équipes est garanti par la base de données** (règles RLS), pas par l'interface.

## Structure

```
supabase/migrations/   Schéma SQL, fonctions et règles RLS
public/.htaccess       Réécriture vers index.html + HTTPS pour OVH
src/auth/              Session, profil, garde des routes
src/components/        Mise en page et composants d'interface
src/pages/             Écrans (connexion, mes projets, projet, profil…)
src/lib/               Client Supabase, types, utilitaires
```

## Modèle de données

```
profiles ─┬─< project_members >─── projects ──< invitations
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
2. Dans *SQL Editor*, exécuter le contenu de `supabase/migrations/20261203000000_init.sql`
   (ou `npx supabase link` puis `npx supabase db push`).
3. *Authentication → Sign In / Providers → Email* : activer **Confirm email**.
4. *Authentication → URL Configuration* :
   - Site URL : `https://planea.mondomaine.fr`
   - Redirect URLs : `https://planea.mondomaine.fr/**` et `http://localhost:5173/**`
5. *Authentication → Emails → SMTP Settings* : brancher Brevo (`smtp-relay.brevo.com`, port 587, identifiants SMTP Brevo). Sans SMTP personnalisé, Supabase n'envoie qu'aux membres de l'équipe Supabase, environ 2 e-mails par heure.

### 2. Front en local

```bash
cp .env.example .env.local   # puis renseigner l'URL et la clé anon
npm install
npm run dev
```

### 3. Déploiement sur OVH

```bash
npm run build
```

Envoyer le **contenu** du dossier `dist/` (y compris le fichier caché `.htaccess`) à la racine du sous-domaine, par FTP.

## Feuille de route

**MVP**

- [x] 1. Base du projet : Vite, Tailwind, client Supabase, `.htaccess` OVH
- [x] 2. Inscription, connexion, confirmation d'e-mail, mot de passe oublié
- [x] 3. Page « Mes projets », création, archivage, suppression, profil, règles RLS
- [ ] 4. Invitations par e-mail (Edge Function + Brevo) et gestion des rôles (la base est prête : table, RLS, `accept_invitation`)
- [ ] 5. Gantt interactif (déplacer, redimensionner, dépendances, jalons, avancement)
- [ ] 6. Création rapide de tâches (ligne de saisie, tableau éditable, duplication)
- [ ] 7. Temps réel + avatars des connectés
- [ ] 8. Commentaires et @mentions, filtre « mes tâches »
- [ ] 9. Export Excel et PDF
- [ ] 10. Compte de démo et captures d'écran

**V2 et V3** : voir le cahier des charges (rappels, Kanban, calendrier, livrables, chemin critique, prévu/réalisé, tableau de bord multi-projets, etc.).
