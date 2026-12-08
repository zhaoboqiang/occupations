# Occupations Through Time

[中文版](README.zh-CN.md)

An interactive single-page timeline of how occupations emerge, derive from one another and die out, from hunting and gathering to artificial intelligence.

- **Four views** (sharing one detail panel):
  - **Timeline**: a dynasty-style timeline with non-linear compression, a sticky era header and a sticky year axis
  - **Tour**: a Prezi-like zooming canvas of 18 chapter frames, with the camera moving between the overview and a single chapter; ← → to change chapter, Esc for the overview
  - **Family tree**: a lineage tree of every derivation; click a node to highlight its whole lineage
  - **Classifications**: side-by-side counts of China's 2022 Occupational Classification Dictionary (8 / 79 / 450 / 1,639), the ILO's ISCO-08 (10 / 43 / 130 / 436) and Lightcast (1,800+), with a note on why this chart holds only a sample
- **Bilingual** (中文 / English, switch at the top right): interface, data, tour text and source list are all localized
- **16 countries/regions**, each used as a filter: China, Japan, Korea, India, the Middle East, Egypt, Central Asia, Mesoamerica, Rome and the countries of Europe and North America
- **95 sampled occupations** in 10 categories across 8 eras, each with references. This is not a classification: entries were chosen for datable origins, not for coverage
- Interaction: Ctrl/⌘ + scroll (or a trackpad pinch) zooms the timeline, drag to pan, click an occupation for its dates, lineage and sources
- Fully static, with no dependencies and no build step

## Files

| File | Contents |
|---|---|
| `data.js` | The dataset: eras, categories, regions, 95 occupations (bilingual descriptions, date precision, derivations, sources), tour chapters and UI strings (zh/en) |
| `app.js` | Timeline rendering and interaction: adaptive labels and ticks, filters, detail panel, view animations. Exposes `window.OCCApp` for the extra views |
| `views.js` | Extra views: tour canvas, family tree, view switching |
| `index.html` / `styles.css` | Page skeleton and visual system (warm paper background, hairlines, pill-shaped segmented controls) |

## Data reliability

- Dates come in two explicitly marked levels: exact years (documented) and "c." (decade- or century-level, mostly archaeological dating or scholarly consensus)
- Official documents: new-occupation announcements from China's Ministry of Human Resources and Social Security (for example 人社厅发〔2019〕48号, linked on gov.cn)
- Institutions and media: China Post News, the Chinese Culture Research Institute (postal relay history), People's Daily Online, Xinmin Weekly (armed escorts)
- Cross-checked against encyclopedias: Wikipedia (as a portal source) and the UNESCO Intangible Cultural Heritage lists
- Tour chapter text only restates facts already present in the occupation entries; it introduces no new claims
- "Extinct" means the occupation retired as a major form of employment; individual practitioners may have continued

Corrections are welcome as an issue or PR. All data lives in `data.js`.

## Running locally

```bash
python -m http.server 8000
# Open http://localhost:8000
```

## When updating front-end files

`index.html` references `styles.css`, `data.js`, `app.js` and `views.js` with `?v=<date>` to bypass heuristic browser caching. After changing any of these four files, update the version string in every place it appears.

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
