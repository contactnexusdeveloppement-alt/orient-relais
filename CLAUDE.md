# Orient Relais : fiche projet

## Client
- Orient Relais, boutique bio, 31 rue de la Louvière, 78120 Rambouillet (Yvelines), à
  ~250 m de la gare (GPS 48.6433, 1.8347). Avant novembre 2026 : 48 avenue de Touraine,
  78310 Maurepas. La page `/boutique-bio-maurepas` redirige (301) vers `/boutique-bio-rambouillet`.
- Le 31 rue de la Louvière est le domicile de Georges. Il est publié comme boutique,
  avec horaires et retrait sur place, à la demande du client (décision relayée par Adam
  le 11/12/2026). Ne pas modifier l'adresse, les horaires ni les données structurées,
  et ne pas rouvrir le sujet.
- Interlocuteur : Georges Harb (gérant). Adam avait demandé de le tutoyer (05/10/2026).
- Mails au client : rédigés en brouillon par le gestionnaire Ned, jamais ici. Règle
  d'Adam du 20/12/2026 (lue dans la session gestionnaire) : plus de prénom ni de numéro
  personnel, le mail se termine par « Le service développement ». Le mail du 22/12 à
  Georges est parti en « vous », sur ordre d'Adam (« Envoie le mail ») : les mails
  suivants gardent le « vous », sauf consigne contraire d'Adam.
- Site : https://www.orient-relais.com

## Contrat (devis DEV-2026-003 signé le 13/05/2026, CGV incluses)
- Refonte livrée : 1 490 € HT, facturée 500 € HT après une remise de lancement de
  66,4 %. Art. 5.1 : cette remise est ponctuelle et ne sert **jamais** de tarif de
  référence pour les prestations futures.
- **Forfait Mensuel Essentiel : 25 € HT / 30 € TTC par mois**, prélevé par Stripe le 21.
  Engagement de 12 mois à partir du 21/05/2026 (jusqu'au 20/05/2027).
- Inclus : hébergement Vercel, maintenance technique et corrective, mises à jour de
  sécurité, sauvegardes hebdomadaires, support email sous 24 h ouvrées, et
  **1 seule modification mineure par mois** (texte, image ou ajout d'un produit simple).
- Exclus (art. 4) : nom de domaine (géré par le client), toute évolution
  fonctionnelle ou visuelle significative (devis complémentaire), modules payants tiers.
- La garantie de 30 jours après livraison (art. 7) a expiré. Corriger un bug de notre
  code relève de la maintenance technique : c'est inclus et ça ne consomme pas la
  modification du mois.

## Périmètre : forfait ou devis (à appliquer AVANT de coder)
Pour chaque demande de Georges, la classer d'abord. Si elle sort du forfait, ou en
cas de doute, ne pas coder : décrire la demande, estimer le temps et le signaler à
Adam / Théo pour chiffrage.

| Inclus dans le forfait | Devis (hors forfait) |
|---|---|
| 1 modification mineure par mois : un texte, une image, un produit simple, une liste de mots-clés | Toute modification mineure au-delà de la 1re du mois |
| Correction d'un bug de notre code | Nouvelle page ou nouvelle section de contenu |
| Mises à jour de sécurité et de dépendances | Nouvelle fonctionnalité (checkout, comptes, bannières, transporteur…) |
| Hébergement, sauvegardes, support email | Refonte visuelle d'une page ou d'une section |
| | Rédaction : articles de blog, fiches produits, textes SEO |
| | Intégration d'un service tiers, audit ou stratégie SEO |

- Une modification mineure, c'est un seul sujet et environ 1 h de travail au maximum.
- La période du forfait va du 21 au 20 du mois suivant.
- Le catalogue (produits, prix, stocks, catégories) est géré par le client dans
  WooCommerce depuis la formation au back-office.
- **Décision d'Adam (10/11/2026) : on ne corrige plus rien de notre propre initiative.**
  On traite ce que Georges demande (dans la limite du forfait) et les pannes du site.
  Textes, fiches produits, communication, référencement : validés par le client à la
  recette, sous sa responsabilité. Toute reprise passe par un devis.
- **Devis : ne pas le rédiger dans cette session.** Il se crée en passant par le
  gestionnaire Ned (session de gestion, dépôt `ned-gestion`). Ici, on fournit
  seulement le descriptif technique et l'estimation de temps.

## Registre des modifications mineures
Mettre à jour à chaque intervention demandée par le client.

Les lignes antérieures au 05/10/2026 ont été reconstituées à partir de l'historique git.

| Période | Inclus (1) | Au-delà / hors forfait (non facturé sauf mention) |
|---|---|---|
| 21/05 – 20/06 | Bannière Fête des Mères (27/05) | Système de bannières de campagne + avis de réappro (16/06, évolution) |
| 21/07 – 20/08 | Tarifs livraison + badge Stripe (11/08) | Mots-clés newsletter (12/08), mots-clés Paris (13/08) |
| 21/09 – 20/10 | Mots-clés Alep / Yvelines / cadeaux (28/09) | Commande sans compte (28/09, évolution) ; mots-clés huiles (05/10) ; section SEO page Yvelines (05/10, annoncée comme offerte) |
| 21/10 – 20/11 | Nouvelle adresse de la boutique à Rambouillet sur tout le site (10/11) | Page locale Maurepas réécrite pour Rambouillet + redirection 301 (10/11, évolution) |
| 21/11 – 20/12 | Annonce du marché de Noël de Maurepas, 11-13/12 : bandeau + bloc d'accueil (10/12), liste de produits ajoutée au bloc (11/12, même demande) | Geste commercial décidé par Adam le 11/12 : une petite amélioration de référencement local offerte (~1 h, à faire après le marché) |
| 21/12 – 20/01 | Réservée aux tarifs de livraison (demande du 18/12), pas encore réalisée : voir Points ouverts | |

## Stack
- Next.js 15 (App Router, TypeScript, Tailwind) en front headless, sur Vercel.
- WooCommerce / WordPress hébergé chez OVH : catalogue, commandes, comptes clients.
  L'admin passe par le proxy `/api/wp-proxy` (`/wp-admin`).
- Stripe : PaymentIntent créé côté serveur avec les prix relus dans WooCommerce
  (`app/api/create-payment-intent`), commande WooCommerce créée à partir du paiement
  vérifié (`lib/checkout-order.ts`, `app/api/orders/create`, webhook `app/api/webhooks/stripe`).
- Commande sans compte (invité) active depuis le 28/09/2026.
- Livraison : règles uniques dans `lib/shipping.ts` (Colissimo 7,90 €, Mondial Relay
  4,90 €, Click & Collect gratuit, port offert dès 39 €).
- Rate limit : Upstash si configuré, sinon en mémoire. GA4 chargé seulement après
  consentement cookies.
- Annonces datées (promo, événement) : une entrée dans `components/promo/campaigns.ts`
  suffit. Bandeau sur tout le site, bloc d'accueil si l'entrée porte un `spotlight`,
  retrait automatique à la date de fin (heure de Paris).

## Comptes
- GitHub : organisation `contactnexusdeveloppement-alt` (Ned).
- Vercel : équipe « Nexus' projects » (Ned), projet `orient-relais`. La branche `master`
  part en production à chaque push ; les autres branches donnent une preview.
- WordPress / WooCommerce (OVH) : propriétaire du compte à compléter.
- Stripe : les paiements du site ne passent pas par le compte Stripe de Ned (vérifié le
  05/10/2026) ; compte du client, accès à compléter. Le Stripe de Ned ne sert qu'au
  prélèvement du forfait.

## Commandes
- `npm run dev`, `npm run lint`, `npm test`, `npm run build`.
- Le build a besoin de `WC_CONSUMER_KEY` / `WC_CONSUMER_SECRET` et de `JWT_SECRET`.
  Par défaut, il échoue si WooCommerce ne répond pas (voir SAV-2026-020). Pour
  vérifier qu'il compile avec des valeurs factices :
  `WOO_ALLOW_EMPTY_BUILD=1 npm run build` (listes vides, quelques appels seulement
  au site réel). Cette variable est ignorée sur Vercel : ne pas l'y ajouter.

## Mise en production
- Adam valide le rendu (captures ou prévisualisation) avant tout changement visible sur
  `master`. Son accord peut arriver par le gestionnaire Ned : le lire à la source, dans
  la session gestionnaire, avant de pousser.

## Points ouverts
- Marché de Noël de Maurepas (annonce en ligne jusqu'au 13/12, retrait automatique) :
  en attente de Georges, le nom exact du producteur de miel (« Les Ruchers de
  l'Espoir », non vérifié, non écrit) et un certificat bio pour le miel et les bonbons
  au miel.
- Demande de Georges du 18/12 (mail « pour noel ») : analyse envoyée au gestionnaire le
  21/12, **rien de codé**. Réponse du gestionnaire le 21/12 (règle d'Adam du 20/12 :
  « ce qui est dans son abonnement, on le fait ; ce qui ne l'est pas, on ne le fait
  pas ») :
  - Tarifs de livraison = la modification incluse de la période 21/12 – 20/01, la seule
    jusqu'au 20/01. Colissimo 8,90 € (« sous 48 h »), Mondial Relay 5,90 € fixe
    (« 3 à 5 jours »). Barème au poids (« à partir de ») : hors forfait, refusé.
  - **Ne rien coder avant le « feu vert » du gestionnaire** (réponse de Georges +
    accord d'Adam, à lire à la source). Réponse envoyée à Georges le 22/12. Question
    qui lui est posée : port offert dès 39 € pour les deux transporteurs (comme au
    paiement aujourd'hui) ou non.
  - À changer le moment venu : `lib/shipping.ts`, phrase de `app/faq/page.tsx`,
    `shippingDetails` de `app/produit/[slug]/page.tsx` (« 4.90 »), mention « avec
    Mondial Relay » de `app/boutique/page.tsx`, tests. Les délais sont écrits à la main
    dans 8 fichiers et ne concordent pas entre eux. Changement visible : rendu à faire
    valider par Adam.
  - Google Shopping (Merchant Center, aucune trace dans le code, WordPress ni la boîte
    de Ned), signature Yahoo, Pages Jaunes : hors forfait ou à la charge du client.
  - « Maurepas » : aucune adresse fausse sur le site ni dans le catalogue. Ce qu'il
    voit vient de la fiche Google, qu'il modifie lui-même (voir plus bas).
  - Logo : pas de source vectorielle ; l'original fait 530 × 470 px
    (`public/images/logo-new.png`). Le gestionnaire a joint ses propres JPG au mail.
- Référencement local autour de Rambouillet (demande de Georges du 11/12) : hors
  forfait. À fournir au gestionnaire après le marché : cadrage à partir de l'existant
  et estimation en heures. Ne rien réaliser sans devis signé. Exception décidée par
  Adam le 11/12 : un petit geste offert (~1 h). Proposé au gestionnaire : section
  « Retrouvez-nous sur les marchés des Yvelines » sur `/savon-alep-yvelines`
  (Les Clayes-sous-Bois, Élancourt, Maurepas). L'adresse étant tranchée (voir Client),
  le geste peut aussi s'appuyer sur Rambouillet.
- **SAV-2026-020, pages « introuvables » ou vides + `noindex` quand l'API WooCommerce
  (OVH) échoue.**
  - En production depuis le 11/12 : correctif minimal, pour les fiches seulement
    (commit 5a25bb0, accord d'Adam lu à la source). Retour arrière : déploiement
    `dpl_EkSbicmpCXcshueJkom8BGVUy74g` (commit 12685c5).
  - **Correctif complet (commits 30d609b, 74538e6 et b510c40) : poussé le 22/12 sur
    la branche `claude/wonderful-volta-opldz7` (preview Vercel), pas encore sur
    `master`.** Maintenance incluse dans le forfait, sans changement visible.
    Relecture indépendante du 22/12 : rien de bloquant, cinq points corrigés dans
    b510c40.
    - Le catalogue est chargé une seule fois (`fetchWooProducts`, cache de 5 min).
      Fiches, catégories, produits mis en avant, promotions et pages marques en sont
      déduits (`lib/woo-catalogue.ts`). Catégories et marques : un appel chacune. Tout
      le site ne fait plus que 3 appels différents à OVH, au lieu de 2 ou 3 par page.
    - Une panne (erreur HTTP, réponse 200 qui n'est pas une liste, catalogue vide) lève
      une erreur (`lib/woo-resilience.ts`) : rien n'est mis en cache, la dernière bonne
      liste et la dernière bonne page restent servies. **Ne jamais remettre un
      `return []` ou `return null` dans un `catch` de ces fonctions.**
    - Fiches, marques et catégories ne sont plus générées pendant le build
      (`generateStaticParams` renvoie `[]`) : elles le sont à la première visite.
      Mesuré en local contre un faux WooCommerce : 7 appels et 46 pages par build,
      contre 227 appels et 148 pages avant.
    - Un build échoue si WooCommerce ne répond pas (4 essais par appel) : la
      production reste sur la version en ligne, il suffit de relancer le
      déploiement. Seule exception, le build d'essai demandé par
      `WOO_ALLOW_EMPTY_BUILD=1` (listes vides), ignoré sur Vercel. Le refus est le
      comportement par défaut pour ne dépendre d'aucune variable de Vercel.
    - `vercel.json` + `scripts/vercel-ignore.sh` : pas de build quand seuls des
      fichiers `*.md` ont changé depuis le dernier déploiement réussi de la branche.
      À vérifier au premier push de documentation (déploiement ignoré dans Vercel).
    - Pendant une panne, on n'insiste pas : dès qu'un appel a épuisé ses essais, les
      appels de même nature (catalogue, produit seul, catégories, marques) sont
      refusés sans partir pendant 20 secondes (une minute pendant un build). Les
      pages en ligne restent servies. Mesuré en local : 6 appels pendant une panne,
      contre 22 sans cette pause.
    - Marques : une liste vide, ou un 404 qui ne vient pas de WordPress, est une panne
      dès que des produits portent une marque. Sinon le repli sur l'attribut
      « Marque » ne connaît que Najel et cinq pages marques deviennent introuvables.
    - Différence connue : l'accueil se rafraîchit toutes les 5 min au lieu de 2.
    - Limites connues, non corrigées : aucun délai d'expiration sur les appels à
      WooCommerce (durée réelle des réponses d'OVH non mesurée) ; Next ne garde pas
      en cache une réponse de plus de 2 Mo (le catalogue en est loin en local, à
      surveiller dans les journaux Vercel : « items over 2MB can not be cached ») ;
      le catalogue et les marques ont deux entrées de cache (pages et plan du site).
    - Cas restant, voulu : cache de données vide ET OVH en panne au même moment. Une
      page jamais générée répond alors 500 (erreur passagère, non mise en cache) au
      lieu d'« introuvable » ; les pages déjà générées restent intactes.
    - Essais de panne rejoués en local le 21/12 (erreur 500, réponse 200 sans liste,
      liste vide, cache vide) : toutes les pages gardent leur contenu. Méthode :
      `next build` puis `next start` avec `NEXT_PUBLIC_WOOCOMMERCE_URL` pointé vers un
      faux serveur local (modification de `next.config.ts` à ne pas commiter), et
      `touch -d "20 minutes ago"` sur `.next/cache/fetch-cache` et `.next/server/app`
      pour simuler l'expiration des caches.
  - **Mise en ligne du correctif complet**, en deux temps. Étape 1 faite le 22/12
    (feu vert du gestionnaire) : preview `dpl_2uonPa2812U8im3gUL8oR5QBJhGV`, commit
    b510c40, build réussi en 30 s (46 pages, aucune erreur). Contrôle une requête à
    la fois : accueil 24, boutique 83, 6 marques (Najel 68, Ayur-vana 11, Terra
    Etica 8, Miel Lacourcelle 4, Graine Sauvage 3, Aosa Véritable 1), catégories
    12 / 15 / 19 / 22 / 5 / 5 / 5 / 1 / 1, cinq fiches jamais générées affichées à
    la première visite, plan du site 117 adresses (83 fiches, 9 catégories, 6
    marques). Accueil (mêmes 24 fiches, même ordre) et plan du site identiques à la
    production. Première page générée à la demande : 5 s (le catalogue vient
    d'OVH), les suivantes 0,3 s. **Étape 2 (`master`) : accord d'Adam lu dans la
    session gestionnaire le 22/12 à 18 h 22 (« oui mets le correctif en ligne »),
    mais le push de b510c40 vers `master` a été refusé par le mode automatique de
    la session : il faut l'accord d'Adam dans cette session-ci. Commande prévue :
    `git push origin b510c40:refs/heads/master` (avance rapide depuis 5a25bb0),
    puis contrôle des 98 pages. La documentation suit dans un second push, sans
    build.**
    1. Pousser la branche `claude/wonderful-volta-opldz7` : Vercel construit une
       preview avec le nouveau code (7 ou 8 appels à OVH, pas 227). Y vérifier ce
       qui n'est pas mesurable en local : le build passe, les listes sont complètes,
       une fiche jamais générée s'affiche à la première visite.
    2. Avancer `master` sur le même commit. Avant : relever sur le site l'accueil
       (24 fiches et leur ordre), `/marques/najel` et le plan du site. Après :
       vérifier que le build a réussi, visiter chaque page une requête à la fois,
       comparer les comptes (boutique 83, accueil 24, catégories 12 / 15 / 19 / 22 /
       5 / 5 / 5 / 1 / 1, 6 marques, plan du site 83 fiches + 6 marques).
    Ne pas l'attacher au changement de tarifs : une fois le correctif en ligne, un
    build ne coûte presque plus rien à OVH, et deux déploiements séparés se
    retirent séparément.
  - **Aucun push sans accord, sur aucune branche.** Un push d'une branche qui ne porte
    pas le correctif lance un build de l'ancien code (227 appels, preview comprise,
    mêmes clés WooCommerce) qui abîme la production.
  - Constat de l'agent SAV transmis le 11/12 (22 fiches en noindex, désindexation vue
    dans la Search Console depuis le 26/11) : sa liste est dans `ned-gestion`, à
    recouper quand le gestionnaire l'envoie. Sa demande d'un vrai 404 pour une adresse
    inexistante rejoint le point « URL invalide » plus bas : changement visible
    (indicateur de chargement), accord d'Adam nécessaire.
- **Tâches de fond de WordPress à l'arrêt (relevé par Adam le 22/12 dans WooCommerce :
  « 2040 actions passées en retard », 11 mises à jour en attente dont WooCommerce
  11.0.1).** Rien lancé, rien vérifié sur le site.
  - Cause probable, lue dans le code : WordPress déclenche ses tâches en appelant
    `www.orient-relais.com/wp-cron.php`, qui pointe vers Vercel ; `next.config.ts` ne
    transmet à OVH que `/wp-admin`, `/wp-login.php`, `/wp-json`, `/wp-content` et
    `/wp-includes`. C'est un défaut de notre montage : correction en maintenance.
  - Touché : promotions programmées, statistiques, nettoyage des sessions, mises à
    jour automatiques, sauvegardes si elles passent par une extension. Non touché en
    principe : e-mails de commande et stocks (faits au moment de la commande).
  - À vérifier en premier : comment sont faites les « sauvegardes hebdomadaires » du
    forfait. Les « mises à jour de sécurité » du forfait couvrent ces 11 mises à jour.
  - Correction proposée au gestionnaire, hors période de Noël, 2 à 3 h : sauvegarde
    vérifiée ; tri de l'arriéré (annuler ce qui enverrait des e-mails) ; tâche
    planifiée OVH horaire sur `wp-cron.php` puis `DISABLE_WP_CRON` ; mises à jour une
    par une, WooCommerce en dernier, commande test. Il faut l'accès à l'espace OVH.
- Contrôles sur le site réel : une requête à la fois. L'hébergement OVH ne supporte pas
  les rafales (8 requêtes en parallèle le 11/12 : erreur 500 de l'API et 41 pages en
  `noindex` pendant le test). Pour compter les produits d'une page, compter les
  adresses `/produit/<slug>` distinctes dans le HTML (pas les `href`).
- Fiche Google (Business Profile, CID 11005396459811211730). **Décision d'Adam du
  22/12 (lue dans la session gestionnaire) : Ned ne gère pas la fiche, Georges s'en
  occupe lui-même**, changement d'adresse compris.
  - Georges est propriétaire de la fiche depuis le 05/10/2026 : notification Google
    « Georges Harb est désormais propriétaire du compte Orient Relais » dans la boîte
    de Ned (invitation annoncée sur harbgeorges@yahoo.com ; le compte Google
    réellement utilisé n'apparaît pas dans la notification).
  - Propriétaire principal : très probablement encore le compte de Ned (aucune trace
    d'un transfert, Ned reçoit toujours les messages de la fiche). Le transfert
    prévu au devis reste à faire par Adam : Paramètres de la fiche > Utilisateurs et
    accès. Non vérifiable d'ici.
  - 20/12 : Google a refusé une mise à jour des catégories d'activité (mail « Une
    modification d'information récente a été refusée » dans la boîte de Ned). Auteur
    inconnu, pas cette session.
- En attente de Georges : certificats bio (pour remettre la mention bio sur les
  produits certifiés), livraison Belgique / Luxembourg sur demande (mention retirée),
  cadeau de 5 € dès 39 €
  (bandeau permanent `cadeau-5-39`).
- Déménagement à Rambouillet (10/11), hors site. Fait par Adam le 22/12 : adresse de
  la boutique dans WooCommerce (Réglages > Général) ; le titre du mode de retrait
  (zone France) peut être changé sans effet sur le site, qui ne lit pas les modes
  d'expédition de WooCommerce. Reste à faire par Georges (fiche Google, décision
  d'Adam du 22/12) ou par Adam / Georges :
  adresse de la fiche Google (Google peut redemander une validation),
  adresse d'expédition des comptes Colissimo / Mondial Relay, et nouveau SIRET si
  l'établissement a été transféré (à reporter dans mentions légales, CGV,
  confidentialité). Horaires conservés (lun.-ven. 9 h-18 h), à confirmer.
- Fiches produits WooCommerce (données du catalogue, pas le code) : scan du 10/11/2026,
  environ 60 descriptions sur 83 portent des allégations interdites ou du texte erroné
  (savons « eczéma, psoriasis, antiseptique », huiles essentielles « anti-infectieuse,
  immunité » avec posologie, bloc « barrière épidermique » collé par erreur sur les
  miels et les compléments, « 100 % bio » sur 2 fiches). **Décision d'Adam du 10/11 :
  on ne les modifie pas** (catalogue validé par le client). Réécriture possible sur
  devis uniquement.
- Commande sans compte : aucune commande réelle vérifiée depuis le 28/09 (paiements
  sur le Stripe de Georges, pas celui de Ned). Contrôler dans WooCommerce ou passer
  une commande test.
- Catégorie « Huiles végétales » : à créer dans WooCommerce par le client ; le
  contenu SEO associé est sur devis.
- Page 404 et annonces datées : la page 404 est fabriquée au déploiement et jamais
  régénérée. Après la fin d'une annonce, son bandeau reste dans le code brut de la
  page (le navigateur le retire à l'affichage, vérifié le 22/12 sur `/livraison`) et
  le bandeau permanent y manque, jusqu'au déploiement suivant. Mineur, non corrigé.
- URL invalide (/produit, /categorie, /marques) : HTTP 200 avec une page 404 et
  `noindex`, donc jamais indexée. Cause : le `app/loading.tsx` racine fait partir la
  page en flux avant le notFound(). `htmlLimitedBots` a été testé le 05/10 : sans
  effet. Seule vraie correction : retirer ce loading.tsx (on perd l'indicateur de
  chargement). Impact faible, laissé tel quel.

## À proposer sur devis (rien n'est engagé)
Adam veut proposer un devis à Georges pour ce qui sort du forfait (22/12). Temps
estimés envoyés au gestionnaire le 22/12 ; le prix se décide chez lui.
- Tarif Mondial Relay selon le poids : 6 h (5 à 7), + 2 h si nous saisissons les
  poids. 43 fiches sur 83 ont un poids, dans des unités incohérentes.
- Google Shopping (flux produits + Merchant Center) : 6 à 8 h. Aucun code-barres au
  catalogue ; les fiches à allégations santé seront refusées par Google.
- Mise en conformité des ~60 fiches produits (allégations santé, textes erronés) :
  15 à 20 h.
- Référencement local autour de Rambouillet : 8 à 10 h (étude, deux pages locales,
  liens internes et données structurées). Option : 2 h d'accompagnement sur la fiche
  Google.
- Formule de forfait supérieure (plusieurs modifications par mois).
- Catégorie « Huiles végétales » avec contenu SEO ; articles de blog.

## Contenus : règles (DGCCRF)
Ces règles valent pour ce que nous rédigeons nous-mêmes à l'avenir.
- Bio : seuls les produits dont le nom porte « bio » / « Cosmos Organic » sont
  certifiés (25 sur 83 au 05/10/2026). Jamais de « 100 % bio », « tous nos produits
  sont certifiés », ni de logo AB / Ecocert / Cosmos sans tag exact sur le produit.
- Cosmétiques : aucune allégation thérapeutique (eczéma, psoriasis, acné, mycoses,
  antiseptique…). Compléments alimentaires : aucune allégation santé non autorisée
  (immunité, anti-inflammatoire, digestion, « purifie le sang »…).
- Pas de marque, produit ou pourcentage de laurier qui n'existe pas au catalogue
  (vérifier via `/wp-json/wc/store/v1/products`). Pas de livraison hors de France
  annoncée : le checkout est limité à la France.

## Avis clients : règles
- Jamais d'avis ou de témoignages rédigés par nous : faux avis = pratique commerciale
  trompeuse (art. L121-4 Code de la consommation). Les témoignages inventés de
  l'accueil ont été retirés le 05/10/2026.
- Demandes d'avis toujours neutres : Google interdit de solliciter des avis positifs
  de façon sélective (« si vous êtes satisfait… ») et d'offrir une contrepartie.
