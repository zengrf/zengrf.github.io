# TikZ Studio

[TikZ Studio](https://zengrf.github.io/tikz/) is a static, local-first visual TikZ editor. Use the canvas to draw, open an existing TeX file, or choose a commutative diagram or plot from File → Examples. The Source panel edits the same document as the canvas. Actions searches for tools, geometric constructions, alignment, and export commands.

Drag with the arrow or shape tools, double-click a label to edit its LaTeX, and Shift-click to extend a selection. Copy, cut, and paste a selection with the usual keyboard shortcuts. A copied selection also pastes as editable TikZ in a text editor.

The magnet toggles snapping. Its chevron lets you choose geometry, alignment guides, and grid points separately. Hold Alt while dragging to suppress snapping, or press `]` to cycle between nearby targets. Space-drag pans. Escape cancels a gesture. For a measured segment, choose Exact segment in Actions or start a line and press Tab. Length accepts cm, mm, in, or pt.

**Grid** toggles drafting guides. Open the chevron beside it to choose square, equilateral triangular, regular hexagonal, or dotted paper. Set the cell side (or dot spacing) in millimeters, the line weight (or dot radius) in screen pixels, and the opacity. A hexagon's size is its side length. Its six corners are snap targets. Panning and zooming preserve the lattice origin and its physical dimensions. If the spacing falls below four screen pixels, zoom in to reveal the grid and its snap targets. The settings travel with the local draft and project ZIP. TeX, SVG, and PDF exports contain the figure itself. For a grid printed with a plot, use **Edit plot → Axes and scale → Grid**.

To construct common tangents, draw two circles and Shift-click to select both. Choose **Common tangents** in the inspector, then drag a circle to see the construction follow it. File → Save project downloads a ZIP containing the original TeX source, a compilable standalone document, attachment files, and editor metadata.

The editor uses IndexedDB for local drafts. Browser storage is specific to a browser and site. Use project ZIPs to move between devices and for independent backups. A second tab writing a stale draft creates a recovered copy.

## Figure support

| Figure content | Editing |
| --- | --- |
| Literal points, circles, ellipses, rectangles, paths, cubic curves, arrows and math labels | Edit on the canvas, numerically in the inspector, or in source. |
| Named anchors, style definitions and graph relationships | Source edits preserve untouched command text. The project stores additional geometry relationships, groups and locks. |
| Commutative diagrams and PGFPlots | Edit with the diagram and plot tools or in source. The browser compiles their native LaTeX. |
| Macros, loops, transformed scopes and other opaque TikZ | Edit the original source. Use the compiled preview to see the full figure. |
| TeX packages | The local pdfTeX distribution includes TikZ, tikz-cd and PGFPlots. Unsupported package or engine requirements produce a diagnostic. |

The SVG editing canvas gives immediate feedback during drawing. Compiled SVG and PDF use the pinned TeX engine. Compilation runs in a cancelable worker and downloads the local engine and package bundle on first use. All rendering happens in the browser. The site service worker caches the workspace and the optional compiler for offline use.

## Development

Serve the repository root with a local HTTP server and open `/tikz/`. The editor has no build step and uses only static assets. Its material textures, fonts, and MathJax label renderer live in the parent website.

Run the repository's Jekyll checks, `node scripts/check_tikz_geometry.mjs`, and `node scripts/check_tikz_source.mjs`. Run `node scripts/check_tikz_browser.mjs` with Node 18+ and Chrome or Chromium to test opening the editor, restoring a draft, exporting compiled files, and reopening a project. Set `CHROME_BIN` to the browser executable if needed.

Run `python3 scripts/build_tikz_cache.py` after editing cached assets and `python3 scripts/build_tikz_cache.py --check` before publishing.

The editor's original code is covered by the [repository MIT license](../LICENSE). [fflate](lib/fflate-LICENSE.txt) handles project archives. The [TeX compiler notices and corresponding source](tex-engine/SOURCE.md) cover its separate distribution. MathJax and site fonts retain their bundled licenses.
