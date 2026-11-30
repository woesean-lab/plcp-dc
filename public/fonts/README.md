# Application fonts

Self-hosted normal-style WOFF2 subsets from Google Fonts:

| Family | Weights | Version | Usage |
| --- | --- | --- | --- |
| Inter Variable | 100–900 (variable) | v20 | Body text and controls |
| Inter Tight | 100–900 (variable) | v9 | Headings |
| IBM Plex Mono | 400, 500, 600, 700 (static) | v23 | Code and technical values |

Each family includes Latin and Latin Extended subsets for Turkish characters.
`src/fonts.css` retains the source Unicode ranges and uses `font-display: swap`.
The app serves these files itself; no Google Fonts request is needed at runtime.

All site headings retain the shared weight of 800. `Inter Variable` is the local
CSS family alias for the official Inter variable font files.

Sources: [Inter and Inter Tight CSS](https://fonts.googleapis.com/css2?family=Inter:wght@100..900&family=Inter+Tight:wght@100..900&display=swap), [Inter](https://github.com/google/fonts/tree/main/ofl/inter), [Inter Tight](https://github.com/google/fonts/tree/main/ofl/intertight), [IBM Plex Mono](https://github.com/google/fonts/tree/main/ofl/ibmplexmono).

The adjacent `*-OFL.txt` files contain each family's SIL Open Font License.
