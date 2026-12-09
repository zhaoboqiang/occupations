# Occupations Through Time

[中文版](README.zh-CN.md)

An interactive single-page timeline of how occupations emerge, derive from one another and die out, from hunting and gathering to artificial intelligence.

- **Five views** (sharing one detail panel):
  - **Timeline**: a dynasty-style timeline with non-linear compression, a sticky era header and a sticky year axis
  - **Tour**: a Prezi-like zooming canvas of 18 chapter frames, with the camera moving between the overview and a single chapter; ← → to change chapter, Esc for the overview
  - **Family tree**: a lineage tree of every derivation; click a node to highlight its whole lineage
  - **Classifications**: side-by-side counts of China's 2022 Occupational Classification Dictionary (8 / 79 / 450 / 1,639), the ILO's ISCO-08 (10 / 43 / 130 / 436) and Lightcast (1,800+), with a note on why this chart holds only a sample
  - **Full catalog**: every entry of all three classifications — China's Dictionary (8 / 79 / 449 / 1,636), ISCO-08 (10 / 43 / 130 / 436) and Lightcast (28 / 182 / 808 / 1,834) — as a forest with one tree per top-level entry, or as a treemap where area equals the number of entries. Expand level by level, search by name or code, drill down; occupations that the timeline samples link back to it
- **Bilingual** (中文 / English, switch at the top right): interface, data, tour text and source list are all localized
- **16 countries/regions**, each used as a filter: China, Japan, Korea, India, the Middle East, Egypt, Central Asia, Mesoamerica, Rome and the countries of Europe and North America
- **95 sampled occupations** in 10 categories across 8 eras, each with references. This is not a classification: entries were chosen for datable origins, not for coverage
- Interaction: Ctrl/⌘ + scroll (or a trackpad pinch) zooms the timeline, drag to pan, click an occupation for its dates, lineage and sources
- Fully static, with no dependencies and no build step

## Files

| File | Contents |
|---|---|
| `data.js` | The dataset: eras, categories, regions, 95 occupations (bilingual descriptions, date precision, derivations, sources), tour chapters and UI strings (zh/en) |
| `catalog-data.js` | The full classifications: three four-level hierarchies as nested arrays (China's Dictionary public draft 2022, ISCO-08, Lightcast LOT 7.24.0) |
| `app.js` | Timeline rendering and interaction: adaptive labels and ticks, filters, detail panel, view animations. Exposes `window.OCCApp` for the extra views |
| `views.js` | Extra views: tour canvas, family tree, view switching |
| `catalog.js` | Full catalog view: forest of trees, treemap with drill-down, search, detail panel |
| `index.html` / `styles.css` | Page skeleton and visual system (warm paper background, hairlines, pill-shaped segmented controls) |

## Data reliability

- Dates come in two explicitly marked levels: exact years (documented) and "c." (decade- or century-level, mostly archaeological dating or scholarly consensus)
- Official documents: new-occupation announcements from China's Ministry of Human Resources and Social Security (for example 人社厅发〔2019〕48号, linked on gov.cn)
- Institutions and media: China Post News, the Chinese Culture Research Institute (postal relay history), People's Daily Online, Xinmin Weekly (armed escorts)
- Cross-checked against encyclopedias: Wikipedia (as a portal source) and the UNESCO Intangible Cultural Heritage lists
- Tour chapter text only restates facts already present in the occupation entries; it introduces no new claims
- "Extinct" means the occupation retired as a major form of employment; individual practitioners may have continued
- The Full catalog view carries complete classifications, each with its own provenance:
  - **China's Dictionary**: MOHRSS's public draft of July 2022 (8 / 79 / 449 / 1,636). The edition promulgated in October 2022 (450 sub-categories, 1,639 occupations) added three occupations and one sub-category that have not been published item by item, so they are not included. The L (green) and S (digital) marks are those of the draft; English names are reference translations
  - **ISCO-08**: the ILO's own English names; Chinese names are reference translations
  - **Lightcast**: compiled from the public occupation pages on Lightcast's website (LOT version 7.24.0: 28 / 182 / 808 / 1,834), enumerated through the site's own search. Lightcast calls this taxonomy proprietary and publishes no Chinese names; only the career areas have reference translations
  - The three systems slice the finest level differently, so their counts cannot be added up or matched one to one

Corrections are welcome as an issue or PR. The timeline data lives in `data.js`, the full classifications in `catalog-data.js`.

## Running locally

```bash
python -m http.server 8000
# Open http://localhost:8000
```

## When updating front-end files

`index.html` references `styles.css`, `data.js`, `app.js`, `views.js`, `catalog.js` and `catalog-data.js` with `?v=<date>` to bypass heuristic browser caching. After changing any of these six files, update the version string in every place it appears.

The expanded height of a tour frame is written twice, in `views.js` (`FH`) and in `styles.css` (`.frame.active` `height`). Keep the two in sync.

## Deployment

The site is live at https://zhaoboqiang.github.io/occupations/ . Every push to `main` publishes the repository root through GitHub Actions (`.github/workflows/deploy.yml`), with Pages set to the **GitHub Actions** source.

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: '.'
      - id: deployment
        uses: actions/deploy-pages@v4
```
