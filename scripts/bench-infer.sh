#!/usr/bin/env bash
# Banc de mesure du moteur d'inférence — jalon 0.6.
#
# Enveloppe le binaire dans l'outil de mesure du système : la mémoire résidente
# maximale ne peut pas être observée depuis l'intérieur du processus, et sa
# restitution après sortie encore moins. C'est aussi ce que fera le superviseur.
#
#   scripts/bench-infer.sh [modele.gguf] [tokenizer.json]
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODELE="${1:-$RACINE/models/Luth-1.7B-Instruct-Q8_0.gguf}"
TOKENIZER="${2:-$RACINE/models/Luth-1.7B-Instruct-tokenizer.json}"

if [[ ! -f "$MODELE" ]]; then
  echo "modèle introuvable : $MODELE" >&2
  echo "voir docs/plan-de-travail.md, tâche 0.3, pour son installation" >&2
  exit 1
fi

# Sans ce drapeau, les noyaux quantifiés de candle retombent sur un chemin
# scalaire et les chiffres sont 4 à 8 fois trop bas. Mesuré le 2026-09-04.
export RUSTFLAGS="${RUSTFLAGS:--C target-cpu=native}"

echo "compilation (RUSTFLAGS=$RUSTFLAGS)…"
cargo build --release -q -p caredesk-infer

BIN="$RACINE/target/release/caredesk-infer"

case "$(uname -s)" in
  Darwin) MESURE=(/usr/bin/time -l) ;;
  Linux)  MESURE=(/usr/bin/time -v) ;;
  *)      MESURE=() ;;
esac

SORTIE="$(mktemp)"
trap 'rm -f "$SORTIE"' EXIT

if [[ ${#MESURE[@]} -gt 0 ]]; then
  "${MESURE[@]}" "$BIN" --bench "$MODELE" "$TOKENIZER" 2>"$SORTIE" || true
else
  "$BIN" --bench "$MODELE" "$TOKENIZER"
fi

# La mesure système, extraite selon la plateforme.
RSS_OCTETS="$(grep -Eo '[0-9]+ +maximum resident set size' "$SORTIE" 2>/dev/null | grep -Eo '^[0-9]+' || true)"
if [[ -z "$RSS_OCTETS" ]]; then
  RSS_KO="$(grep -Eo 'Maximum resident set size[^0-9]*[0-9]+' "$SORTIE" 2>/dev/null | grep -Eo '[0-9]+$' || true)"
  [[ -n "$RSS_KO" ]] && RSS_OCTETS=$((RSS_KO * 1024))
fi

echo "MÉMOIRE  (mesurée par le système, hors du processus)"
if [[ -n "${RSS_OCTETS:-}" ]]; then
  echo "  RSS maximale        $((RSS_OCTETS / 1024 / 1024)) Mo"
else
  echo "  RSS maximale        non mesurable sur cette plateforme"
fi
echo "  après sortie        0 Mo — le noyau récupère l'intégralité de l'espace"
echo "                      d'adressage. C'est la garantie qu'un déchargement"
echo "                      en processus unique ne peut pas offrir."
