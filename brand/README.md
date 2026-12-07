# Avyra identity

The refined mark preserves Avyra's rounded A, play counter, and original gradient.
The play counter is now a continuous rounded shape with clear space above the
lower opening. No generated textures, glow, bevels, or raster tracing are used.

## Deliverables

All final exports are in `exports/`, with matching editable SVG and PNG files.

| File prefix | Use |
| --- | --- |
| `avyra-icon` | Rounded app tile, transparent outside the corners; 2048px master and 16–1024px exports |
| `avyra-icon-solid` | Fully opaque, square PNG for solid-background placements |
| `avyra-mark-gradient` | Standalone gradient mark with a transparent background |
| `avyra-mark-solid` | Single pink ink mark with a transparent background |
| `avyra-mark-white`, `avyra-mark-black` | Monochrome marks |
| `avyra-mark-solid-white` | Pure white standalone mark, transparent background |
| `avyra-wordmark-solid-white` | Pure white horizontal mark + title, transparent background |
| `avyra-stacked-solid-white` | Pure white stacked mark + title, transparent background |
| `avyra-wordmark-light` | Horizontal icon + Avyra title for light backgrounds |
| `avyra-wordmark-dark` | Horizontal icon + Avyra title for dark backgrounds |
| `avyra-stacked-light`, `avyra-stacked-dark` | Stacked icon + title lockups |
| `avyra-android-foreground`, `avyra-android-background` | Separate adaptive icon layers |
| `avyra-brand-preview.png` | Overview of the exported assets |
| `avyra-wordmark-*-solid.png` | Opaque horizontal lockups on light or dark backgrounds |
| `avyra-feature-graphic.png` | Opaque 1024 × 500 store feature graphic |
| `favicon.ico` | Multiple favicon sizes in one file |
| `palette.json` | Original brand colors |

SVG title lettering is outlined from Segoe UI Semibold. No font installation is
needed to display the exports; the font file itself is not distributed.

## App integration

- `app/src/main/assets/Logo.svg`: rounded gradient icon.
- `app/src/main/assets/LogoTransparent.svg`: standalone gradient mark.
- `app/src/main/res/drawable/ic_logo.xml`: tintable in-app mark.
- `app/src/main/res/drawable/ic_notification_logo.xml`: white notification mask.
- `app/src/main/res/drawable/ic_launcher_foreground.xml`: adaptive foreground,
  scaled to fit the launcher safe area; also used by the existing themed icon.
- `app/src/main/res/mipmap-*/ic_launcher*.webp`: five legacy density sizes,
  including round variants.
- `app/src/main/ic_launcher-playstore.png`: opaque 512px store icon, square
  without pre-rounded corners.
- `Logo.png`: transparent horizontal lockup with white lettering for dark backgrounds.
- `AvyraLogo.png`: rounded 1024px icon.

The existing gradient background resources remain the palette authority. The dev
flavor retains its distinct blue launcher background so test builds are recognizable.
Older sources are retained under `source/` for comparison.

## Re-export

Run `python scripts/export_brand.py` with Pillow, fontTools, and Playwright
installed, Chromium available to Playwright, and Windows Segoe UI Semibold
available at `C:/Windows/Fonts/seguisb.ttf`.

The script owns the shared mark geometry and exports every variant from it.
Rendering uses SVG in Chromium, with supersampling and lossless launcher WebP.
Changes to the mark must be made there and re-exported to keep resources aligned.

Palette: plum `#5B173F`, pink `#C93672`, orange `#FF7A45`.
