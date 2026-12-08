# À LA DOPAMINE — V9.29 : fusion multisource et création de segments

## Objet

La séance personnelle issue d'un fichier d'origine (Garmin FIT, puis d'autres fabricants après vérification) constitue la référence. Strava apporte uniquement des compléments privés identifiés. Ne jamais injecter les données de l'API Strava dans le Coach IA ou le moteur de segments. Le GPS et les relevés FIT originaux restent inchangés.

## Gestion des doublons

- Rapprochement **en lecture seule** par compte, date, discipline, heure de début, distance et durée.
- Une ambiguïté (plusieurs candidats) empêche le regroupement automatique ; pas d'effacement SQL.
- Les lignes originales et IDs Supabase restent conservés. Une seule ligne canonique alimente les surfaces de bilan, XP, calendrier, historique et trophées adaptées.
- Les compléments Strava sont présentés séparément et ne remplacent pas les mesures Garmin.
- Les tests couvrent les 9 paires du 4 au 8 décembre 2026.
- Les autres plateformes sont prévues par le contrat de source, mais leurs connecteurs/RPC restent à développer.

## Fil Dopamine

- Le rapprochement peut réunir les publications personnelles liées au même effort, **sans détruire ni réécrire** les posts historiques ou interactions.
- Likes affichés avec utilisateurs uniques ; commentaires des posts liés restent visibles.
- Suppression désactivée sur les groupes de publications pour éviter une suppression partielle des interactions.
- Le serveur et ses RLS conservent l'autorité sur les autorisations de partage.
- SQL `sql/2026-12-09_fil_dopamine_preference_v929.sql` : rétablit la RPC de préférence `dopamine_set_feed_auto_v924` si les tables et vérifications existantes sont compatibles. **Elle ne crée pas de publications automatiquement** : le déclencheur/worker de diffusion automatique reste à développer et tester.

## Espace de création de segment

- En entrant dans l'onglet « Créer un segment », la carte passe en espace plein écran sans commandes de sauvegarde/suppression de séance.
- Si des champs de la fiche ont été modifiés dans l'interface, le passage au segment est bloqué ; enregistrer ou annuler puis rouvrir l'activité.
- Une commande « Retour à mon activité » permet de revenir, avec confirmation si une portion n'a pas été soumise.
- Les actions de modification, suppression et fermeture de séance sont bloquées en mode segment même si la CSS ne charge pas.
- La création des segments jumelés A → B et B → A conserve les vérifications et la validation déjà existantes. Aucune séance, distance ou XP ne doit être ajouté.
- Le serveur actuel `dcs_submit_garmin_pair_v927` accepte pour le moment les FIT Garmin originaux, même si le moteur client est préparé pour d'autres fichiers personnels.

## Avant toute fusion avec main

1. Exporter le JSON de sauvegarde du compte.
2. Prévisualiser le déploiement Vercel de la branche.
3. Vérifier 9 paires dans le diagnostic multisource ; confirmer les totaux (environ 43,84 km ne doivent plus être comptés deux fois).
4. Tester l'historique, les XP, les trophées et le calendrier après F5, en comparant avec la version précédente.
5. Ouvrir une activité Garmin avec GPS, modifier un champ sans sauvegarder : l'entrée en mode segment doit être refusée.
6. Rouvrir sans changement, entrer dans l'espace segment, sélectionner des points puis revenir. Aucun bouton « Supprimer cette séance » ou « Enregistrer la séance » ne doit apparaître.
7. Vérifier que la soumission d'un segment demande explicitement confirmation et n'ajoute pas d'XP.
8. Vérifier le Fil (une activité affichée, likes et commentaires conservés, aucune publication automatique nouvelle).
9. Installer et tester séparément la fonction SQL du Fil dans Supabase si nécessaire, sans activer d'automatisme sans validation.
10. Ne fusionner sur `main` qu'après la validation de la prévisualisation.

**Aucune correction SQL destructive, suppression de doublon ou déploiement de production n'est effectué par cette branche.**
