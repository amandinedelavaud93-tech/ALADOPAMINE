# À LA DOPAMINE — Travail V9.68 (P0 / P1 / P2)

Branche de travail uniquement, **pas de déploiement sur main**.

## Intégré dans index.html

- P0 : L'onglet PR lit directement les passages du sportif homologués en base (pas de dépendance à l'autorisation de publication publique).
- P0 : Nouvelle option de consentement explicite et révocable aux classements automatiques ; désactivée par défaut. Publication server-side après installation du SQL V9.68. Les traces GPS détaillées restent privées.
- P0 : Vérification systématique des nombres de relevés horodatés et de positions GPS en cas de complément Garmin détaillé + GPS, entre le FIT analysé et ce qui est relu dans Supabase. Une divergence bloque la confirmation et la signale.
- P1 : Fin du regroupement de 4 notifications de records en un seul élément.
- P1 : Les noms de segments de « Mes segments publiés » ouvrent leur fiche/carte ; suppression du bouton « Voir sur la carte » redondant.
- P1 : Un dossier déjà approuvé ne conserve pas le titre périmé « Nouveau segment à valider » après relecture du statut.
- P2 : Affichage plus large sur ordinateur, listes plus compactes, textes et contrastes renforcés, import Garmin plus lisible.

## Étape SQL manuelle obligatoire

Exécuter et vérifier `sql/2026-12-15_v968_pr_automatiques_controle_fit.sql` dans Supabase **avant** de déployer le nouvel index.
Ce script crée un champ de consentement et des triggers. **Aucun chrono n'est publié à l'installation** : l'utilisateur doit cocher l'option et enregistrer dans son profil.

## Ce qui reste à développer et tester

- P0 : Supprimer le goulot d'étranglement du worker Vercel : `vercel.json` est toujours planifié **une fois par jour**, avec `MAX_WORK=6`. Choisir une fréquence compatible avec l'abonnement Vercel et mettre en place une stratégie de traitement/backfill durable de tous les anciens FIT sans doublons. Ne pas modifier le cron en aveugle.
- P0 : Vérifier sur des FIT réels longs (pauses, GPS partiel, 50 000+ points, 8 Mo, plusieurs activités) et comparer les résultats à Garmin.
- P1 : Examiner les notifications « paire Garmin » sans `segment_id` qui peuvent ouvrir une fiche privée au lieu de la fiche du segment publié, et vérifier les droits RLS avec un vrai compte créateur et modérateur.
- P1 : Harmoniser toutes les vues publiées/privées de segments sans masquer des données existantes par du CSS.
- P2 : Audit des pages Trophées, Bilan, Calendrier et du Fil Dopamine sur mobile et desktop.

## Cas de recette obligatoires

1. Compte privé + segment approuvé + FIT homologué => PR personnel visible, RAD/RDM/RDF/ADL non publics.
2. Compte public sans accord automatique => PR visible et pas de publication automatique.
3. Compte public + option « participer » + consentement V9.68 => anciens et nouveaux chronos homologués publics, publication sans clic par fiche.
4. Retrait de l'autorisation V9.68 => chronos retirés du classement, PR privés conservés.
5. Nouvelle sortie FIT avec relevés conservés => mêmes nombres de relevés/GPS à la source et dans Supabase, sinon erreur explicite.
6. Quatre événements de segment => quatre notifications individuelles, chaque « Voir le segment » mène au bon segment.
7. Mobile : tous les boutons d'administration, création et consultation restent accessibles.

## Précautions

Ne pas remplacer la production sans exécuter le SQL, puis tester sur un environnement de préproduction et plusieurs comptes. La vérification statique des scripts ne remplace pas les tests de bout en bout avec Supabase et Vercel.
