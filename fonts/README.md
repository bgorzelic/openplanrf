# Bundled typefaces

The built single-file apps embed these fonts as base64 `@font-face` data so they work offline and the importer's
Content Security Policy (`font-src data:`) holds. Latin subsets only. All three are licensed under the SIL Open Font
License 1.1 and are unmodified; downloaded from Google Fonts on 2026-10-31.

| File | Family | Axes or weight | Google Fonts version | Licence |
| --- | --- | --- | --- | --- |
| `archivo-latin.woff2` | Archivo (Omnibus-Type) | variable: wdth 75–100, wght 500–800 | v25 | OFL-1.1 |
| `ibm-plex-sans-latin.woff2` | IBM Plex Sans (IBM) | variable: wght 100–700 (used 400–600) | v23 | OFL-1.1 |
| `ibm-plex-mono-400-latin.woff2` | IBM Plex Mono (IBM) | 400 | v20 | OFL-1.1 |
| `ibm-plex-mono-500-latin.woff2` | IBM Plex Mono (IBM) | 500 | v20 | OFL-1.1 |

Licence texts: `licenses/Archivo-OFL.txt` and `licenses/IBM-Plex-OFL.txt` in this folder; https://openfontlicense.org/open-font-license-official-text/ ; family pages
https://fonts.google.com/specimen/Archivo , https://fonts.google.com/specimen/IBM+Plex+Sans ,
https://fonts.google.com/specimen/IBM+Plex+Mono (accessed 2026-10-31).

Roles (DESIGN.md): Archivo 600–700 at width 90 for display, IBM Plex Sans 400–600 for body,
IBM Plex Mono for measurements. The build scripts read this folder and replace `/*__FONTS__*/` in each template.
