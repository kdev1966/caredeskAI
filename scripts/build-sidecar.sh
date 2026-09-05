#!/usr/bin/env bash
# Compile le moteur d'inference et le place la ou Tauri l'attend — tache B.3.
#
#   scripts/build-sidecar.sh [triplet-cible]
#
# `bundle.externalBin` attend un binaire nomme avec le TRIPLET CIBLE ; Tauri le
# retire au moment de l'empaquetage. Sans ce suffixe, le bundle echoue sans
# expliquer pourquoi.
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CIBLE="${1:-$(rustc --print host-tuple)}"
DEST="$RACINE/src-tauri/binaries"

# LE DRAPEAU QUI VAUT UN FACTEUR QUATRE.
#
# Les noyaux quantifies de candle sont gates derriere `target_feature`. Compile
# sans, le binaire retombe sur un chemin scalaire : mesure le 2026-09-04,
# 1,81 jetons/s contre 7,94. Rien ne le signale a l'execution — d'ou la mention
# `avx` dans la poignee de main du moteur.
#
# Ces drapeaux restent ICI et non dans .cargo/config.toml : une entree
# [target.*] s'appliquerait aussi a l'application, et CareDesk Lite se mettrait
# a exiger un processeur Haswell (2013) sans aucune raison.
export RUSTFLAGS="${RUSTFLAGS:--C target-feature=+avx2,+fma,+f16c}"

echo "compilation du moteur"
echo "  cible     $CIBLE"
echo "  drapeaux  $RUSTFLAGS"
cargo build --release -p caredesk-infer --target "$CIBLE"

EXT=""; [[ "$CIBLE" == *windows* ]] && EXT=".exe"
SRC="$RACINE/target/$CIBLE/release/caredesk-infer$EXT"
[[ -f "$SRC" ]] || { echo "binaire introuvable : $SRC" >&2; exit 1; }

mkdir -p "$DEST"
cp "$SRC" "$DEST/caredesk-infer-$CIBLE$EXT"
echo "  → $DEST/caredesk-infer-$CIBLE$EXT  ($(du -h "$SRC" | cut -f1))"
echo
echo "Plancher materiel : ces drapeaux exigent un processeur Haswell (2013) ou"
echo "plus recent. Le moteur est une fonction Pro ; CareDesk Lite n'en depend pas"
echo "et reste compilable sans contrainte."
