#!/bin/bash
# Étape « Ignored Build Step » de Vercel (voir vercel.json).
# Code de sortie 0 : Vercel ne construit pas. Code 1 : Vercel construit.
#
# On ne construit pas quand seule la documentation (*.md) a changé depuis le
# dernier déploiement réussi de la branche : chaque build sollicite l'API
# WooCommerce de la boutique (SAV-2026-020). Au moindre doute, on construit.

previous="$VERCEL_GIT_PREVIOUS_SHA"

# Premier déploiement de la branche, ou commit précédent absent de l'historique
# récupéré par Vercel (clone limité aux 10 derniers commits).
if [ -z "$previous" ] || ! git cat-file -e "${previous}^{commit}" 2>/dev/null; then
  echo "Pas de déploiement précédent connu : build."
  exit 1
fi

# Même commit : redéploiement demandé à la main, on construit.
if [ "$(git rev-parse "$previous")" = "$(git rev-parse HEAD)" ]; then
  echo "Redéploiement du même commit : build."
  exit 1
fi

if git diff --quiet "$previous" HEAD -- . ':(exclude)*.md'; then
  echo "Seule la documentation a changé depuis ${previous} : pas de build."
  exit 0
fi

echo "Le code a changé depuis ${previous} : build."
exit 1
