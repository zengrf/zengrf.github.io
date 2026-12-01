# TikZ Studio

[TikZ Studio](https://zengrf.github.io/tikz/) is a static, local-first visual TikZ editor. Use the canvas to draw, open an existing TeX file, or choose a commutative diagram or plot from File → Examples. The Source panel edits the same document as the canvas. Actions searches for tools, geometric constructions, alignment, and export commands.

From **File → Insert existing figure…**, choose a saved drawing, open a TeX file or project ZIP, paste TikZ or a diagram link, or choose a PNG or JPEG. For a document with several figures, use the preview to choose one. Compatible geometry can join the current drawing or start a separate figure. Drag an inserted image to position it, drag its corner to resize, or set its exact width in the inspector. Save a project ZIP to carry images and other dependencies with the TeX. [Open the figure picker](https://zengrf.github.io/tikz/#insert-figure).

Drag with the arrow or shape tools, double-click a label to edit its LaTeX, and Shift-click to extend a selection. Copy, cut, and paste a selection with the usual keyboard shortcuts. A copied selection also pastes as editable TikZ in a text editor.

Open **Shapes** in the drawing toolbar or press **S** to browse the [shape gallery](https://zengrf.github.io/tikz/#shapes). Search by name or browse a category. Click or tap the canvas to place a shape at its usual size, or drag to set its dimensions. Hold Shift while dragging to keep the preset’s proportions. The placed shape is selected for moving, resizing, styling, or labeling.

The magnet toggles snapping. Its chevron lets you choose geometry, alignment guides, and grid points separately. Hold Alt while dragging to suppress snapping, or press `]` to cycle between nearby targets. Space-drag pans. Escape cancels a gesture. For a measured segment, choose Exact segment in Actions or start a line and press Tab. Length accepts cm, mm, in, or pt.

**Grid** toggles drafting guides. Open the chevron beside it to choose square, equilateral triangular, regular hexagonal, or dotted paper. Set the cell side (or dot spacing) in millimeters, the line weight (or dot radius) in screen pixels, and the opacity. A hexagon's size is its side length. Its six corners are snap targets. Panning and zooming preserve the lattice origin and its physical dimensions. If the spacing falls below four screen pixels, zoom in to reveal the grid and its snap targets. The settings travel with the local draft and project ZIP. For a grid printed with a figure, use **Plot → Axes → Labels, ticks and grid → Printed grid**.

To construct common tangents, draw two circles and Shift-click to select both. Choose **Common tangents** in the inspector, then drag a circle to see the construction follow it. File → Save project downloads a ZIP containing the original TeX source, a compilable standalone document, attachment files, and editor metadata.

The editor uses IndexedDB for local drafts. Browser storage is specific to a browser and site. Use project ZIPs to move between devices and for independent backups. A second tab writing a stale draft creates a recovered copy.

## Mac gestures and shortcuts

Slide two fingers on the canvas to pan in both directions. A plain mouse wheel also pans. For click-and-drag panning on the drawing canvas, press **H** for the hand tool or hold **Space** temporarily. Pinch to zoom around the pointer, or use Command-scroll. Space-drag and middle-drag also pan. The drawing, plot, diagram, 3D scene and compiled figure each keep their own view. Press **F** to fit, **Shift+2** to fit the selection, or **0** for actual size. Drag empty space in a 3D scene to orbit, or choose **Orbit** to start the gesture anywhere.

Secondary-click the canvas with a trackpad, mouse or Control-click. The menu acts on the object under the pointer and keeps an existing multi-selection when you click one of its members. **Shift+F10** opens the menu from the keyboard. Command-click to extend a drawing or diagram selection. In a drawing, Option-click cycles through overlapping objects and Option-drag duplicates the selection. Press Option after starting a regular move to temporarily disable snapping. **⌘G** groups, **⇧⌘G** ungroups, and **⌥⌘]** or **⌥⌘[** brings the selection to the front or sends it to the back.

Use **Page Up / Page Down** (Fn+↑ / Fn+↓ on compact Mac keyboards) to turn pages in a focused multi-page proof. Press **?** or choose **File → Gestures and shortcuts** for the in-app reference. [Open the gesture guide](https://zengrf.github.io/tikz/#gestures).

## Mathematical presets and 3D scenes

The **Shapes** gallery includes subject-specific schematics and wireframe stamps. Search for a mathematical name such as *Dynkin*, *Newton polygon*, or *hyperboloid*. These shapes work with the drawing’s sizing, styling and snapping tools.

Choose **3D** on the toolbar to open a scene, or **Inspector → Insert → 3D scene…** to place a separate figure in the current document. **Add object…** opens 86 visual presets across geometry, solids, curves, surfaces, fields, and constructions. Search by mathematical name, adjust a preset before inserting it, or star a configured favorite. To reuse your own geometry, select the objects and save them as a preset. Linked constructions and projected curves bring their inputs with them. Favorites and personal presets are stored in this browser. [Open the 3D editor](https://zengrf.github.io/tikz/#3d).

- **Draw…** places geometry directly on an XY, XZ, or YZ work plane. Use the handles to move vertices, or enter exact XYZ coordinates in **Properties**. The grid control sets the snap radius, spacing, line weight, opacity, color, and lattice. Its four drafting patterns have matching snap points. The **Scene** tab sets the work plane and offset. **Objects** controls selection, visibility, duplication and drawing order. In **Scene**, select **Dash edges behind other objects** to distinguish the visible and occluded portions of a curve passing around a surface.
- Click a face of the orientation cube for a standard view, or use the view menu. Resize the divider or collapse the inspector for more drawing space. Use the object selector to jump to a named object. Shift-click objects to move or recolor a selection together.
- For a figure with two views, insert a **2D inset** and double-click it. Click to place points and TeX labels, draw arrows and polygons, or enter parametric equations. Choose **Project a 3D curve** for a live XY, XZ, or YZ trace. **Axes and range → Fit to data** frames the elements. Set the inset's dimensions and placement in Properties. Orbiting the scene keeps the inset face-on. [Edit a saddle with linked level curves](https://zengrf.github.io/tikz/#example=saddle-and-level-curves).
- Under **Scene**, choose an object palette, style or relabel each coordinate axis, and set the printed geometry width in centimeters for both TikZ and PGFPlots.
- For a space curve, enter `x(t)`, `y(t)`, and `z(t)`. For a parametric surface, use `u` and `v`. Implicit surfaces take an equation `F(x,y,z) = level`. Vector fields take three component expressions. Set sampling bounds and density in Properties. Trigonometric inputs use radians.
- **Add object… → Constructions** creates a midpoint, a perpendicular foot, a line–plane intersection, or an ellipsoid–plane section from existing objects. Moving or transforming an input recomputes its dependents. [Edit an oblique ellipsoid section](https://zengrf.github.io/tikz/#example=oblique-ellipsoid-section).
- **Add object… → Import XYZ data…** previews a pasted table or a local CSV, TSV, or XYZ file as a polyline or individual points. Labels accept the editor’s math shorthands.
- The document contains ordinary TikZ with explicit XYZ coordinates and a projected basis. A comment records the editable scene, including equations and linked constructions. Paste or open supported native XYZ paths and nodes to edit them visually. Literal `tikz-3dplot` main-coordinate settings carry their viewing angles into the editor. Pictures with unsupported TeX stay in the source and compiled proof. **Scene → Download PGFPlots .tex** produces a standalone file with sampled `\addplot3` coordinates for the current view. Open that file again to edit the scene and keep its PGFPlots format.

The start screen and **File → Examples** include a dedicated algebraic geometry collection. **Advanced** also contains worked examples in representation theory, topology, and homological algebra. Choose **Inspector → Insert → Example…** to add a worked figure to the current document. [Browse algebraic geometry](https://zengrf.github.io/tikz/#algebraic-geometry-examples).

### Inside the featured figures

- **The 27 lines on the Clebsch cubic.** The six vermilion lines and six teal lines form a Schläfli double-six. The fifteen umber lines are the remaining pentahedral diagonals. Seven Eckardt points are visible in this affine chart and three lie at infinity. Each line can be selected by its incidence label. [Open the figure](https://zengrf.github.io/tikz/#example=the-27-lines-on-the-clebsch-cubic) · [Polo-Blanco and Top, §5.1](https://www.math.rug.nl/~top/potop.pdf#page=6).
- **Kummer quartic and its tropes.** This real form has sixteen finite ordinary double points. The chosen trope plane cuts the quartic in a double conic through six of them. The fifteen chords in the inset are the traces of the other trope planes. Toggle planes or conics in **Objects** to inspect the incidences. [Open the figure](https://zengrf.github.io/tikz/#example=kummer-quartic-and-its-tropes) · [Kummer surface equation](https://www.math.uci.edu/~vmm/Surface/kummer/kummer.html).
- **Elliptic quartic and its discriminant.** The space curve is a smooth intersection of two quadrics in projective three-space. The companion plot shows the discriminant double cover of their pencil. Its branch values at −3, −1, 1, and 3 mark precisely the four rank-three quadrics. [Open the figure](https://zengrf.github.io/tikz/#example=elliptic-quartic-and-its-discriminant) · [Fisher on genus-one normal curves](https://www.dpmms.cam.ac.uk/~taf1000/papers/jacobians.pdf).
- **Tropical quartic and its Newton subdivision.** Sixteen unimodular lower triangles give the sixteen trivalent vertices of the dual curve. Its three bounded regions correspond to the three interior lattice points of the degree-four Newton triangle. The colors match each region to its monomial. [Open the figure](https://zengrf.github.io/tikz/#example=tropical-quartic-and-its-newton-subdivision) · [Brodsky, Joswig, Morrison and Sturmfels](https://doi.org/10.1186/s40687-014-0018-1).
- **Grassmannian cluster mutations.** The secondary polytope of a regular hexagon realizes the type A₃ associahedron for Gr(2,6). Each of its fourteen vertices is a seed. Select any of its twenty-one edges and choose **Explore cluster flip…** to see the exchanged diagonals and the corresponding Plücker relation. **Add to scene** inserts that diagram as editable TikZ. [Open the figure](https://zengrf.github.io/tikz/#example=grassmannian-cluster-mutations) · [Scott on Grassmannian cluster algebras](https://arxiv.org/abs/math/0311148) · [Ceballos, Santos and Ziegler on secondary polytopes](https://arxiv.org/abs/1109.5544).
- **Hurwitz units and the McKay correspondence.** The 24 unit Hurwitz quaternions form the binary tetrahedral group. The spatial figure is a Schlegel diagram of their four-dimensional convex hull. In the companion affine E₆ graph, two irreducible representations are adjacent when tensoring one with the defining representation contains the other. [Open the figure](https://zengrf.github.io/tikz/#example=hurwitz-units-and-the-mckay-correspondence) · [Baez on the 24-cell](https://math.ucr.edu/home/baez/platonic.html) · [McKay correspondence, §4.7](https://www.claymath.org/library/monographs/cmim04c.pdf#page=294).

## Plotting a plane curve

Choose **Plot → Add → Curve equation**. Enter `y=sin(x)`, `x=y^2`, `(cos(t),sin(2*t))`, `r=1+cos(t)`, or `y^2=x^3-x`. Set the domain and angle units in the same dialog. For a working example, open **File → Examples → Nodal cubic**. Add a point at the origin and cycle the snap targets with `]` to choose a branch before constructing its tangent.

- **Add → Exact point or label** accepts coordinates such as `3/2` and `sqrt(2)`. Attach a point to a curve or snap to an intercept, extremum or intersection. Select it to construct a tangent, normal or projection. Dragging a label adjusts its printed offset while its attachment stays on the curve.
- **Add → Construct by points** builds circles and arcs through three points, a conic through five, or a cubic Bézier with two tangent handles. Enter the coordinates or pick them on the plot. Drag control points to revise the construction.
- **Add → Parameters and sliders** defines named values for a family. The **Elliptic curve family** example has sliders for both coefficients. Select a family curve and choose **Actions → Freeze family members** to compare several values on the same axes.
- **Add** also accepts measured data, column mappings and horizontal or vertical error bars. Select the series and open **Actions → Fit or interpolate** for regression, interpolation or smoothing. Use **Pick enclosed region** to shade a lobe, or **Shaded region** to choose boundaries or an inequality.
- **Axes** sets coordinate limits, equal units, logarithmic scales, custom ticks, labels, and paper dimensions in centimeters. Add a panel or inset to share a range while keeping independent limits on the other axis.

Explicit and parametric expressions export as PGFPlots commands. Implicit curves and shaded contours export as sampled coordinates with their editable definitions in TeX comments. The plotter traces implicit branches and locates features numerically within the displayed range. A sufficiently small component or closely spaced pair of roots may require tighter limits. **Done** compiles the authored figure for print.

## Math shorthands

Type `/` in a math label to see completions. Use the arrow keys to select one and Tab to insert it, or finish typing the shortcut. The [searchable reference](https://zengrf.github.io/tikz/#shorthands) also opens from **File → Math shorthands**. It shows each spelling, its typeset result, and the TeX you can paste into a paper.

| Type | Exported TeX |
| --- | --- |
| `/bX`, `cX`, `sX`, `sfX` | `\mathbb{X}`, `\mathcal{X}`, `\mathscr{X}`, `\mathsf{X}` |
| `/Hom(cX,sfY)` | `\operatorname{Hom}(\mathcal{X},\mathsf{Y})` |
| `/Spec(/bZ)` | `\operatorname{Spec}(\mathbb{Z})` |
| `/argmin_{x} f(x)` | `\operatorname*{arg\,min}_{x} f(x)` |

In math, a font shortcut ending in a capital can omit the slash. To write two ordinary variables, separate them with a space as in `c X`. Lowercase letters in supported alphabets use an explicit slash, as in `/frg` for `\mathfrak{g}`. Diagram labels accept math directly. In a paper, use shortcuts inside math delimiters or mathematical environments. Copy TikZ, diagram links and project exports use the expanded commands. Standalone TeX supplies the AMS packages it needs and uses `\usepackage[mathscr]{euscript}` as the default script font.

## Opening existing work

Use **File → Paste TeX**, open a source file, or open a ZIP with its main document and inputs. A snippet can start with a drawing command, a PGFPlots series, a matrix, or a math environment. A standalone commutative diagram opens on the diagram canvas. A mixed document opens in the compiled view, where **Edit shapes**, **Edit plot**, and **Edit diagram** open its editable parts. The picture selector can focus on a particular picture or on the local coordinates of a transformed scope.

**Edit source** opens the authored text, including macros, loops and package-specific commands. For a project, use the source file selector to edit included figures and data. **File → Project files** attaches additional assets. Recompilation always starts from the main document. The page selector changes the page shown and exported as SVG. PDF export includes every page.

## Drawing commutative diagrams

Choose **Inspector → Insert → Commutative diagram** to add a new diagram to the current document. It opens on the visual grid with the Object tool selected. Click a cell to place the first object. **Edit diagram** reopens an existing diagram. The [direct insert link](https://zengrf.github.io/tikz/diagram/) also opens the full editor.

Choose **Diagram** to start on an empty grid. Click a cell with the Object tool and type its LaTeX label. With the Arrow tool, drag or tap from a source to a target. Ending on an empty cell creates the target. An existing arrow can serve as either endpoint of another arrow. Try this with the two functors in the [natural transformation example](https://zengrf.github.io/tikz/#example=natural-transformation).

Double-click a label to edit it in place. Move an object to reroute its incident arrows. Selecting an arrow exposes handles for reconnecting its ends and changing its bend. **Properties** controls the head, tail, shaft, color and label placement. Shift-select three corners of a rectangle and choose **Actions → Complete square** to add its fourth object and missing sides. Select all four to mark a pullback or pushout. The diagram menu lets you take the opposite diagram, adjust spacing, or add a separate diagram to the document.

Paste a Quiver link or native `tikz-cd` into **File → Paste TeX**. In a document with multiple diagrams, choose the one to edit from the canvas toolbar. **Done** opens the typeset proof. **Copy diagram link** shares the selected diagram and its referenced literal math macros in a URL fragment. Use the project ZIP to include external files and the rest of a paper. Quiver links that reference a remote macro file can use definitions supplied through Source or Project files.

## Figure support

| Figure content | Editing |
| --- | --- |
| Literal points, circles, ellipses, rectangles, paths, cubic curves, arrows and math labels | Edit on the canvas, numerically in the inspector, or in source. |
| Named anchors, style definitions and graph relationships | Source edits preserve untouched command text. The project stores additional geometry relationships, groups and locks. |
| Commutative diagrams and PGFPlots | Edit with the diagram and plot tools or in source. The browser compiles their native LaTeX. |
| Transformed scopes, macros and loops | Open a scope to edit its literal geometry in local coordinates. Edit macro definitions and loops in Source and review the compiled figure. |
| TeX packages | The local pdfTeX distribution includes TikZ, tikz-cd and PGFPlots. Unsupported package or engine requirements produce a diagnostic. |

The SVG editing canvas gives immediate feedback during drawing. Compiled SVG and PDF use the pinned TeX engine. Compilation runs in a cancelable worker and downloads the local engine and package bundle on first use. All rendering happens in the browser. The site service worker caches the workspace and the optional compiler for offline use.

## Development

Serve the repository root with a local HTTP server and open `/tikz/`. The editor has no build step and uses only static assets. Its material textures, fonts, and MathJax label renderer live in the parent website.

Run the repository's Jekyll checks and the `scripts/check_tikz_*.mjs` scripts with Node 18+. The browser script uses Chrome or Chromium to exercise the canvas, paste multi-page TeX, edit native plot equations, export compiled files, and reopen a project. Set `CHROME_BIN` to the browser executable if needed.

After changing 3D presets, run `node scripts/build_tikz_3d_presets.mjs` to regenerate their thumbnails. Run `python3 scripts/build_tikz_cache.py` after editing cached assets and `python3 scripts/build_tikz_cache.py --check` before publishing.

The editor's original code is covered by the [repository MIT license](../LICENSE). [fflate](lib/fflate-LICENSE.txt) handles project archives. The [TeX compiler notices and corresponding source](tex-engine/SOURCE.md) cover its separate distribution. MathJax and site fonts retain their bundled licenses.
