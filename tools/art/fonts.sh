#!/bin/sh
# Downloads Cinzel (SIL OFL) and makes the static Bold and Black weights the generators use.
set -e
cd "$(dirname "$0")" && mkdir -p fonts && cd fonts
curl -sSLo Cinzel.ttf "https://raw.githubusercontent.com/google/fonts/main/ofl/cinzel/Cinzel%5Bwght%5D.ttf"
python3 -m fontTools.varLib.instancer Cinzel.ttf wght=900 -o Cinzel-Black.ttf -q
python3 -m fontTools.varLib.instancer Cinzel.ttf wght=700 -o Cinzel-Bold.ttf -q
