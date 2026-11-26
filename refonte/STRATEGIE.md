# Stratégie : marché, licence, revenus et partie serveur (2026-11-26)

## Décisions (2026-11-26)

- **Licence AGPL-3.0-only** : `LICENSE` (texte officiel), `NOTICE` (HyperFrames Apache-2.0, assets), champ
  `license` des `package.json`, section du README.
- **Positionnement : le studio des agences** (clients, chartes par client, relecture en ligne à leur marque).
- **Revenu : commission sur l'usage via notre API**, partage en ligne compris.
- **Hébergement : la stack `infra`** (Dokploy, Cloudflare) : le bucket R2 européen et son token limité sont créés par
  le manifest. Brouillon validé : `cloud/manifest.draft.yaml`.

Complète `PRODUIT.md`. Les faits viennent d'une recherche web du 26 novembre 2026 (sources en fin de document) ;
ce qui relève du jugement est signalé.

## 1. Le marché est-il saturé ? Oui, et le concurrent direct est l'auteur du moteur

**HeyGen vend déjà « HyperFrames Studio (Desktop) »**, sorti début octobre 2026 :
- un agent tourne sur le poste et construit la vidéo, sur l'abonnement IA de la personne (Claude Code, Codex,
  OpenCode, Copilot…) ;
- timeline, commentaires sur l'aperçu, storyboard avant le rendu complet ;
- kits de marque créés depuis une URL, plus de 900 templates ;
- rendu local gratuit et illimité ;
- gratuit, ou Pro à 25 $/mois.

HeyGen propose aussi un connecteur MCP pour Claude.ai et ChatGPT, et le dépôt HyperFrames compte environ 90 000
étoiles. Autour : OpenEdit (VEED), OpenMontage, OpenChatCut, tous gratuits ; Canva, Synthesia (4 Md$ de
valorisation), Creatify, Jitter côté fermé.

**Conséquence (jugement).** « Un agent qui fait des vidéos HTML en local sur ton abonnement Claude » ne se vend plus :
HeyGen le donne. Nos arguments de base (local, abonnement personnel, sortie éditable, kit de marque, essai avant
rendu) ne différencient plus. Ce qui reste libre d'après la recherche :

1. **Les agences et la relecture client en marque blanche** : rien chez HeyGen sur la validation client.
2. **Les campagnes multi-formats** (vidéo, carrousel, image) : pas de carrousel chez HeyGen.
3. **La marque qui apprend des retours** : leur kit de marque est statique.
4. **La conversation guidée** pour non-spécialistes (cartes, essai, recettes), face à une interface d'éditeur.
5. **L'indépendance vis-à-vis de HeyGen** : leur studio exige un compte HeyGen.

**Positionnement proposé : « le studio des agences et des équipes marketing »**, pas « un studio HyperFrames de
plus ».

## 2. Licence : open source, selon ta règle

Ta règle : marché saturé → open source. Il l'est, donc open source. Le dépôt GitHub est **public mais sans
licence** (donc juridiquement « tous droits réservés ») : il faut en choisir une.

| Option | Ce qu'elle permet aux autres | Ce qu'elle te garde | Mon avis |
| --- | --- | --- | --- |
| **AGPL-3.0** | Utiliser, modifier, revendre, **à condition de publier leurs sources**, même pour un service en ligne | Tu restes le seul à pouvoir vendre une version fermée (tu détiens les droits ; un accord de contribution sera nécessaire pour le code des autres) | **Recommandé** : vrai open source (OSI), et un concurrent qui héberge ton Studio doit tout publier. |
| Apache-2.0 / MIT | Tout, y compris un clone commercial fermé | Rien | À éviter : HeyGen ou un autre peut tout reprendre. |
| FSL-1.1 (Sentry) | Tout sauf un usage concurrent pendant 2 ans, puis Apache | Le monopole commercial 2 ans | Pas open source au sens strict (OSI) ; c'est le « seuls nous pouvons commercialiser » si tu changes d'avis. |

**Choisi : AGPL-3.0-only.** La licence Apache-2.0 de HyperFrames est conservée dans `NOTICE`.

## 3. Modèle de revenus : la commission sur l'usage, et c'est tout

- **L'app est gratuite.** Qui a son abonnement Claude ou sa propre clé ne paie rien.
- **Qui ne veut pas gérer de clé passe par l'API Studio** : un compte, des crédits achetés par carte, et une
  commission sur chaque appel. Ce qui passe par l'API :
  - les modèles d'IA (texte, via OpenRouter en amont) ;
  - les voix, les images, les plans vidéo (fal) ;
  - le **partage en ligne** (stockage et diffusion des vidéos, page de relecture) ;
  - plus tard, le rendu dans le cloud.
- **Ordres de grandeur constatés** (recherche) : Zed prend +10 % sur les tokens, OpenRouter 5,5 % sur l'achat de
  crédits, Kilo Code et OpenCode Zen 0 % de marge, HeyGen facture le rendu cloud 0,10 $/min.

**Risque (jugement).** À 5-10 % sur l'IA seule, le revenu reste faible pour un développeur seul, d'autant que les
utilisateurs avancés viendront avec leur abonnement Claude. Le levier est le **partage en ligne et la relecture
client** : les agences en ont besoin, c'est facturable à l'usage (Go stockés, vues), et ça ne se contourne pas avec
une clé personnelle. Proposition : une marge de 10 à 20 % sur l'IA, le stockage et la diffusion au prix coûtant plus
une marge, un petit quota gratuit pour essayer le partage.

## 4. La partie serveur : « Studio Cloud »

Le poste continue de tout fabriquer. Le serveur ne sert qu'à **trois choses** : les comptes et les crédits, le proxy
d'IA, le partage.

```
App de bureau ──HTTPS + jeton de compte──▶ Studio Cloud (API)
   │                                         ├─ Comptes, équipes            Postgres
   │                                         ├─ Crédits, journal d'usage    Postgres + Stripe (paiement, recharge)
   │                                         ├─ Proxy IA (OpenRouter, fal, voix) ── commission appliquée ici
   │                                         └─ Partage et relecture ───── S3 (vidéos, miniatures, fichiers)
   │                                                  │
   └──── envoi direct du MP4 par URL signée ─────────▶ S3 ◀──── page de relecture publique (lien, mot de passe, expiration)
                                                              commentaires horodatés ──▶ API ──SSE──▶ conversation sur le poste
```

| Brique | Choix proposé | Remarques |
| --- | --- | --- |
| API | NestJS, comme `apps/api` | L'ancien mode serveur (Postgres, S3/MinIO, file BullMQ, lien magique) a été retiré au commit `9ed1bc3` : il se **récupère dans l'historique git** au lieu de s'écrire de zéro. |
| Comptes | Lien magique par e-mail, équipes (organisation, membres, rôles) | La marque et les relectures se partagent dans l'équipe. |
| Crédits | Journal d'usage en base (une ligne par appel, coût amont et prix facturé), solde par équipe | Paiement Stripe : achat de packs et recharge automatique. Les détails Stripe se valident avec le skill `stripe-best-practices` au moment de coder. |
| Proxy IA | Le proxy local actuel (jeton par job, clé jamais vue par l'agent) déplacé sur le serveur | Plafond par équipe, refus clair quand le solde est vide. |
| Stockage | **Cloudflare R2, juridiction UE**, créé par la stack infra (`buckets.shares` du manifest) avec un token qui n'accède qu'à ce bucket ; l'API reçoit `S3_*` | Pas de frais de sortie, important pour la vidéo. Envoi et lecture par URL signées (l'app de bureau envoie depuis Node : pas de CORS à régler ; la page de relecture lit par `<video src>` signé). Durée de conservation réglable, suppression à la demande. |
| Page de relecture | Page publique légère : lecteur, commentaires horodatés, approbation, logo de l'agence, filigrane | Remplace le fichier HTML autonome de la maquette 12 ; le fichier reste en option hors ligne. |
| Synchronisation | SSE vers l'app : un commentaire de la cliente arrive dans la conversation | Les messages A2UI peuvent porter les cartes « retours reçus ». |
| Hébergement | **La stack infra** : un projet Dokploy `studio`, staging sur `develop` et production manuelle sur `main`, Postgres sauvegardé chaque nuit vers R2, e-mails par Resend (liens magiques), DNS et HTTPS automatiques | Brouillon `cloud/manifest.draft.yaml`, validé par `infra/scripts/validate-manifest.py`. À placer dans `.deploy/` seulement quand l'API cloud existera. Le rendu reste sur le poste. |
| Domaine des agences | v1 : `review.<domaine Studio>/r/…` avec le logo de l'agence. Plus tard : le domaine de l'agence (`relecture.atelier-lumen.fr`, maquettes 12 et 13) | Le domaine personnalisé demande des certificats à la volée, absents de la stack infra aujourd'hui (Cloudflare for SaaS ou Traefik) : à étudier. |

**Ce qui ne change pas :** sans compte, l'app marche entièrement en local avec l'abonnement Claude de la personne.
Le compte n'est demandé qu'au premier partage en ligne ou au premier achat de crédits.

## 5. A2UI : spike réussi, on adopte

Voir `spike-a2ui/README.md`. Catalogue à nous dans notre thème, streaming, liaison dans les deux sens, actions qui
reviennent à l'agent, validation qui renvoie les erreurs à l'agent : tout fonctionne avec `@a2ui/react` 0.16.1.
Deux pièges notés (identifiants sans tiret, mises à jour de sous-chemins).

## 6. Plan revu

| Lot | Contenu |
| --- | --- |
| 0 | Maquettes ✓ (15 écrans, positionnement agences, relecture en ligne, compte et crédits), spike A2UI ✓, licence AGPL ✓, manifest infra en brouillon ✓. |
| 1 | Nouvelle coque, premier lancement, mode expert. |
| 2 | Réalisateur + serveur MCP `studio-ui` + fil A2UI dans `apps/web`. |
| 3 | Sources, cadrage, recettes. |
| 4 | Essai d'abord, file « En cours », contrôle qualité. |
| 5 | Marques qui apprennent, styles maison. |
| 6 | **Studio Cloud v1** : comptes, crédits Stripe, proxy IA avec commission. |
| 7 | **Partage et relecture en ligne** : S3, page publique, commentaires synchronisés, marque blanche. |
| 8 | Multi-formats de campagne, Windows, séries. |

## Sources principales

- HyperFrames Studio (HeyGen) : https://hyperframes.heygen.com, https://www.producthunt.com/p/heygen/hyperframes-studio-desktop, revue du 16/11/2026 https://www.bitdoze.com/hyperframes-studio-review/
- Dépôt et connecteur : https://github.com/heygen-com/hyperframes, https://claude.com/plugins/hyperframes
- OpenEdit (VEED) : https://dhl.veed.io/learn/openedit-by-veed · OpenMontage : https://github.com/OpenMontageInc/OpenMontage · OpenChatCut : https://github.com/0xsline/OpenChatCut
- Synthesia : https://techcrunch.com/2026/01/26/synthesia-hits-4b-valuation-lets-employees-cash-in
- Licences : https://www.remotion.dev/docs/license/pricing, https://fsl.software/, https://fair.io/licenses/, https://www.apache.org/licenses/GPL-compatibility.html
- Marges : https://zed.dev/blog/pricing-change-llm-usage-is-now-token-based, https://openrouter.ai/pricing, https://kilo.ai/pricing, https://opencode.ai/docs/zen

Non vérifié : la licence de l'app de bureau de HeyGen, sa disponibilité sous Windows, les prix des hébergeurs S3.
Ceci n'est pas un avis juridique.
