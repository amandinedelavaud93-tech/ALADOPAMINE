# À LA DOPAMINE • préparation Garmin • 23 décembre 2026

## Candidature

Projet individuel français en test. Confirmer l’éligibilité et les coordonnées de l’éditeur auprès de Garmin. Prévision déclarée de 100 à 1 000 utilisateurs sur douze mois. Activity en premier. Training et Courses envisagées pour publier les séances et parcours demandés. Health envisagée pour la récupération, avec autorisation distincte. Aucune API Business n’est active.

## Inventaire statique

- index.html charge des ressources de jsDelivr, cdnjs et unpkg. Ces requêtes exposent notamment IP et agent utilisateur. Contrôler aussi les images distantes, les liens Google et les recherches de communes via geo.api.gouv.fr.
- Vercel sert le site et les fonctions. Supabase assure authentification, sessions, mesures et sauvegarde. Confirmer régions, journaux, sous-traitants, rotation des sauvegardes et mécanismes de transfert. Ne pas placer d’activité ni de secret sur GitHub.
- Météo Open-Meteo (date et position arrondie), tuiles OpenStreetMap (zone consultée), relief IGN via api/segments/elevation.js (coordonnées), réseau routier via api/terrain998.mjs (zones vers Overpass et IGN). Une zone peut permettre une réidentification. Tester les flux sur environnement de recette et obtenir les permissions Garmin avant de les étendre aux données Business.
- api/garmin/personal.js reste limité au compte de test. L’intégration Strava est distincte. Le Coach observé effectue des calculs locaux. Aucun appel de modèle externe identifié dans les chemins examinés. Vérifier les autres traitements serveur, les journaux et la configuration réelle. La fonction origin écarte les sources garmin_business du circuit personnel. Ne jamais convertir ces événements en imports FIT directs pour contourner ce filtre.

## Recette et activation

Les pages restent en relecture. Valider les finalités, bases, consentements explicites, garanties, effacement et dates de purge. Pas de durée minimale présumée. Tester /privacy.html anonymement en production après publication autorisée. Vérifier les mentions de provenance Garmin dans chaque vue.

Le module lib/garmin-business.mjs est indépendant des routes publiques. Les interfaces auth, provider et store sont à relier au serveur et au contrat partenaire après approbation. Vérifier session et intention récente, OAuth avec état à usage unique, coffre serveur, révocation, authenticité des notifications et reprise sur erreur. Ne jamais réutiliser la clé Personal. Le SQL crée uniquement un schéma de préparation pour les tests. Ne pas appliquer en production. Une liaison révoquée doit être purgée avec sa file avant réassociation. Vérifier la liaison active à chaque lecture et avant toute écriture. Aucun événement ne crédite de distance ou XP. Un candidat exige encore un contrôle des fichiers, du fuseau et des correspondances par compte. Une ambiguïté reste à examiner.

Les demandes de droits par courriel exigent un traitement humain. Avant automatisation, inventorier fichiers, comptes, sauvegardes, historiques, publications, segments et dérivés. Révoquer les accès et purger les dépendances avant suppression Auth, avec vérification d’identité et traçabilité minimale. Ne pas promettre un effacement depuis le navigateur.

Tests depuis la racine avec Node et PGlite en dépendance de développement isolée
- node --test tests/business.test.mjs
- node tests/stage.cjs

Références de contrôle
- https://developer.garmin.com/gc-developer-program/
- https://www.cnil.fr/fr/passer-laction/rgpd-les-premieres-etapes
