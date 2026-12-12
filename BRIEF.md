# Pythagoras Isles — Design & Engineering Brief

## Rebuild revision (2026-12-12)

The expedition now contains 24 challenges, 25 islands and four six-challenge chapters. The four guardians occupy islands 6, 12, 18 and 24. Campaign progression requires clearing an island before opening its next workbench, solving all 24 crossings and defeating all four guardians for victory. The original twelve mathematical challenges remain in the expanded curriculum, alongside twelve additional problems.

The owner confirmed the educational action direction, local campaign persistence, character skills, equipment upgrades and touch controls. `ax/` is the supplied art source. Hero sheets, portraits and character atlases are explicitly protected from visual edits. `README.md`, `PRODUCT.md` and the current source describe the rebuilt behavior; the original specifications below document the starting contract.

## 1. Mission & Pedagogy
An original top-down oblique pixel-art engineering adventure that teaches **8th-grade Pythagorean theorem and square roots** from geometric intuition to 3D/converse mastery across **4 chapters (12 progressive stages)**:
- **Chapter 1 (Stages 1–3): Geometric Intuition** — Tile glowing unit squares onto legs `a` and `b` to discover that `area(a²) + area(b²) = area(c²)` (`3-4-5`, `6-8-10`, `5-12-13`).
- **Chapter 2 (Stages 4–6): Finding Hypotenuse & Unknown Leg** — Survey markers show horizontal `Δx` and vertical `Δy`; calculate `c = √(a² + b²)` or `a = √(c² - b²)` to cut exact bridge beams across water channels.
- **Chapter 3 (Stages 7–9): Irrational Lengths & Root Estimation** — Non-square gaps (`√20`, `√32`, `√50`) solved with a telescopic bridge tuner calibrated between bounding integers (`4 < √20 < 5`, `4.47`).
- **Chapter 4 (Stages 10–12): Converse of Pythagoras & 3D Lighthouse Cable** — Inspect candidate timber sets to approve only true right-angle triangles (`a² + b² = c²`), culminating in rigging a 3D diagonal cable to a beacon tower at height `z`.

## 2. Space, Scale & Projection Invariants
- **World space (`wu`)**: isotropic flat plane (`2560 × 2560` wu per archipelago world), `+x` east, `+y` south. All survey distances (`a, b, c`) are isotropic in world space (`sqrt(dx² + dy²)`).
- **Oblique projection (`K = 0.6`)**: `sx = wx`, `sy = 0.6 * wy - z` (`1 wu` vertical height = `1 art px`).
- **Camera & pixel grid**: logical camera height `360` art px (zoom `280..480`), nearest-neighbor / sharp-bilinear upscale with integer sprite anchors `(ax, ay)` and crisp device-pixel remainder scroll via lock mask.
- **Character height**: `48 px` standing surveyor in art pixels (`S, SE, E, NE, N` + mirrored `SW, W, NW`).
- **Palette & Alpha**: Original twilight coral-archipelago palette locked via OKLab quantization; binary sprite alpha (`0` or `255`); registered `albedo`, `normal` (`+x` right, `+y` up, `+z` toward viewer), and `emissive` atlases.

## 3. Selectable Characters (Modular Asset Packs)
1. **Ava (`ava`)** — Starlight Surveyor (teal cloak, golden lantern-staff, warm gold accent).
2. **Kian (`kian`)** — Coral Architect (crimson-slate tunic, cyan crystal caliper, mint-cyan accent).
3. **Tara (`tara`)** — Tide Engineer (indigo vest, brass astrolabe & amber spark-satchel, amber accent).

## 4. Easy Asset Replacement Contract
Every visual & audio family lives under `art-src/<family>/` with raw Gemini Neon downloads (`raw/`) and `tools/pipeline/build_assets.py`. Replacing any single character, prop, tile, or SFX only requires swapping its file in `art-src/` and re-running `python tools/pipeline/build_assets.py --only <family>`.
