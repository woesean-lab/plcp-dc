# Application fonts

Self-hosted normal-style WOFF2 subsets from Google Fonts:

| Family | Weights | Version | Usage |
| --- | --- | --- | --- |
| Manrope | 200–800 (variable) | v23 | Headings, body text and controls |
| IBM Plex Mono | 400, 500, 600, 700 (static) | v23 | Code and technical values |

Each family includes Latin and Latin Extended subsets for Turkish characters.
`src/fonts.css` retains the source Unicode ranges and uses `font-display: swap`.
The app serves these files itself; no Google Fonts request is needed at runtime.

The strongest order-header values use Manrope's actual maximum weight of 800.

Sources: [Google Fonts CSS API](https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Manrope:wght@200..800&display=swap), [Manrope](https://github.com/google/fonts/tree/main/ofl/manrope), [IBM Plex Mono](https://github.com/google/fonts/tree/main/ofl/ibmplexmono).

The adjacent `*-OFL.txt` files contain each family's SIL Open Font License.
