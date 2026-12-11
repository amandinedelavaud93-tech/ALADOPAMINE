# À LA DOPAMINE — V9.42 (branche de test)

Cette branche est issue de l'index complet V9.40.5 du dépôt GitHub. Elle ne modifie pas le déploiement Vercel automatiquement.

## Installation

1. Sauvegarder `index.html` actuel sur GitHub.
2. **Avant de remplacer l'index**, exécuter `sql/2026-12-11_segments_admin_propre_mobile_v942.sql` dans Supabase SQL Editor (après les migrations de segments existantes).
3. Dans Supabase > Authentication > Users, relever l'UUID du compte connecté et vérifier dans `public.dopamine_segment_reviewers` que la valeur du champ `role` est `admin` pour celui qui doit approuver ses propres segments. Les rôles `moderator` et `validator` ne peuvent PAS approuver leurs propres segments.
4. Mettre ensuite le nouvel `index.html` dans la branche `main` GitHub lorsque vous avez choisi de publier et laisser Vercel construire.
5. Se reconnecter, tester sur ordinateur et téléphone : file de contrôle classique, propositions aller-retour A→B/B→A, approuver, demander correction, refuser, modifier le nom d'un sens. Vérifier également l'audit SQL.

## Modifications visuelles

- Tableau de bord : 1 à 7 modules, largeur 1/2/3 colonnes, engrenage général et détails supplémentaires sur les grandes cartes (préférences locales propres au compte/navigateur).
- Accueil : couleurs distinctes pour ajouter, planifier, générer et gérer les plans.
- Bilan : un sélecteur commun Semaine/Mois/Année pour objectifs et volumes, couleurs des sports plus lisibles, historique élargi, météo et terrain dans la zone date/heure.
- Trophées : lauriers progressifs des rangs; **pas de faux pourcentages de rareté ou de top 1 %** (agrégats de sportifs éligibles à construire).
- Calendrier : fiche visuelle même sans séance sélectionnée, 1 quête personnelle et 1 quête commune visibles chaque semaine, actions pour gérer les plans.
- Fil Dopamine : ses propres publications et records visibles dans Mes amis, Conseils Dopamine avant Mes groupes.

## Important : limitations non vérifiées

- L'index et le SQL ont été vérifiés statiquement, mais aucun essai authentifié sur les deux comptes Supabase ni test tactile réel n'a été exécuté ici.
- L'auto-publication après import Garmin, le partage social enrichi photo/GPS et les statistiques communautaires de classement ne sont **pas** validés par cette migration.
- Le bouton « Modifier le nom de ce sens » corrige le titre d'une proposition en attente. Il ne modifie pas le tracé GPS ni sa distance, qui nécessitent les procédures d'édition et d'homologation adaptées.
- Les décisions de segment ne doivent être considérées comme enregistrées qu'après la réponse Supabase et une actualisation réussie.
