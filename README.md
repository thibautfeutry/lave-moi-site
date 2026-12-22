# Lave-Moi ! : site vitrine

Landing page du centre de lavage de contenants réemployables Lave-Moi ! (Côte d'Opale), en partenariat avec l'ESAT du Boulonnais.

- `index.html` : la page, HTML/CSS sans framework, fidèle à la charte graphique (Moon Get Heavy, Folks, palette bleu/orange/vert).
- `merci.html` : page affichée après l'envoi du formulaire.
- `assets/` : logo, polices, photos du centre.

## Déploiement

Hébergé sur Netlify : chaque push sur `main` republie le site. Le formulaire de contact passe par Netlify Forms (formulaire `contact`). Les notifications se configurent dans Netlify > Forms > Notifications.

### Attention à la publication manuelle

Publier à la main un ancien déploiement dans Netlify (« Publish deploy ») verrouille la publication automatique : les nouveaux pushs sont construits mais pas mis en ligne. Pour revenir au fonctionnement normal : Deploys → « Start auto publishing ».

## Espace connecté (`/espace/`)

Espace réservé, avec trois rôles : **admin** (Lave-moi), **esat** (compte partagé de l'atelier) et **client**.

- `espace/` : pages HTML/JS sans framework (connexion, admin, atelier ESAT, client). Elles ne contiennent aucune donnée.
- `netlify/functions/api.mjs` : l'API `/api/*`. Chaque appel vérifie le compte (Netlify Identity) et son rôle avant de lire ou d'écrire.
- `netlify/database/migrations/` : schéma de la base Netlify Database (Postgres), appliqué automatiquement à chaque déploiement. Ne jamais modifier une migration déjà déployée : en ajouter une nouvelle.
- Toutes les modifications sont historisées dans la table `journal` (onglet Journal de l'admin).
- Atelier (`netlify/shared/atelier.mjs`) : un lot = un jour + un contenant (n° AAMMJJ-CODE-01). L'atelier ne saisit que le jour même, après validation de la check-list du matin. Stock = lavés − rebuts − prélevés − expédiés, commun par contenant.
- CRM (`netlify/shared/crm.mjs`) : organisations, interlocuteurs, historique horodaté ; chaque changement de statut est tracé automatiquement. Import CSV depuis l'onglet CRM.

Le dépôt est public : **aucune donnée** (contacts, production, clients) ne doit y être commitée.

### Mise en route (une seule fois, dans Netlify)

1. Project configuration → Identity : activer Identity, puis Registration → **Invite only**.
2. Identity → Invite users : s'inviter soi-même, puis sur sa fiche utilisateur ajouter le rôle `admin`.
3. Se connecter sur `/espace/` : les autres comptes s'invitent ensuite depuis l'onglet « Comptes ».

### Crédits Netlify (offre Free : 300 crédits/mois)

Une mise en production coûte 15 crédits ; les deploy previews (pull requests) ne sont pas décomptées. Tester sur la preview et regrouper les mises en production.
