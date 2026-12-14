# Spellwake art

Python and SVG generators for the logo, icons and launcher art. Everything is drawn here; no outside art.

```bash
./fonts.sh                      # once: Cinzel (SIL Open Font License) from google/fonts, plus static weights
pip install fonttools pillow
python3 scene.py                # out/: logo.svg, icon.svg, icon-512.png, library-cover.jpg, banner-wide.jpg, logo-sheet.png
python3 -c "import scene; scene.repo_icons('../../packages/client/public')"   # app icons, hero.jpg, logo files
```

Needs Node with Playwright (for `shot.js`, which renders the SVG pages to PNG and JPEG).

- `build.py`: the three marks (A Wake Crest is the one in use, B Sigil Card, C S Monogram) and the wordmark as paths.
- `scene.py`: cover (1600 × 900), wide banner (2400 × 700), icons and the logo sheet.
- `textpath.py`: turns text into SVG paths, so the SVG logo needs no font.

Palette: night `#0b0c22`, indigo `#2b2470`, wake teal `#43e3d0`, gold `#f2c75c` to `#b9781f`.
