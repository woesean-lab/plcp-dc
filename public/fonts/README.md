# Application fonts

Self-hosted normal-style variable WOFF2 subsets from Google Fonts:

| Family | Weights | Version | Usage |
| --- | --- | --- | --- |
| DM Sans | 100–1000 | v17 | Body text and controls |
| Space Grotesk | 300–700 | v22 | Headings |
| JetBrains Mono | 100–800 | v24 | Code and technical values |

Each family includes Latin and Latin Extended subsets for Turkish characters.
`src/fonts.css` retains the source Unicode ranges and uses `font-display: swap`.
The app serves these files itself; no Google Fonts request is needed at runtime.

Sources: [Google Fonts CSS API](https://fonts.googleapis.com/css2?family=DM+Sans:wght@100..1000&family=JetBrains+Mono:wght@100..800&family=Space+Grotesk:wght@300..700&display=swap), [DM Sans](https://github.com/google/fonts/tree/main/ofl/dmsans), [Space Grotesk](https://github.com/google/fonts/tree/main/ofl/spacegrotesk), [JetBrains Mono](https://github.com/google/fonts/tree/main/ofl/jetbrainsmono).

The adjacent `*-OFL.txt` files contain each family's SIL Open Font License.
