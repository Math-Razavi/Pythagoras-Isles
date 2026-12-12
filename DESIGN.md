---
name: Pythagoras Isles
description: A surveyor's expedition through a twilight coral archipelago.
colors:
  shell: "#07111b"
  ocean: "#0c1923"
  panel-deep: "#0d1e27"
  hud-surface: "rgba(12,29,36,.94)"
  ink: "#f2efda"
  muted: "#b8c8c0"
  amber: "#f1c77a"
  teal: "#79d7bd"
  coral: "#f19986"
  button: "#203b40"
  button-hover: "#2d4f4f"
  action-ink: "#192930"
  action-hover: "#ffdb95"
  field: "#091a24"
typography:
  display-fa:
    fontFamily: "Vazirmatn, Tahoma, sans-serif"
    fontSize: "clamp(34px, 4.2vw, 62px)"
    fontWeight: 900
    lineHeight: 1.45
    letterSpacing: "-0.025em"
  display-en:
    fontFamily: "Cinzel, Georgia, serif"
    fontSize: "clamp(34px, 4.2vw, 62px)"
    fontWeight: 700
    lineHeight: 1.45
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Vazirmatn, Tahoma, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.6
  title-fa:
    fontFamily: "Vazirmatn, Tahoma, sans-serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.5
  title-en:
    fontFamily: "Cinzel, Georgia, serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "Vazirmatn, Tahoma, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Vazirmatn, Tahoma, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.8
  answer:
    fontFamily: "Vazirmatn, Tahoma, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  field: "4px"
  control: "5px"
  dialog: "8px"
spacing:
  tight: "8px"
  control: "12px"
  group: "16px"
  dialog: "22px"
  region: "24px"
components:
  button-standard:
    backgroundColor: "{colors.button}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-standard-hover:
    backgroundColor: "{colors.button-hover}"
  button-primary:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.action-ink}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  answer-input:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    typography: "{typography.answer}"
    rounded: "{rounded.field}"
    padding: "10px 14px"
    width: "100%"
  route-stop:
    backgroundColor: "#162d35"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "9px"
  ability:
    backgroundColor: "#172f38"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 4px 5px"
    width: "86px"
  dialog:
    backgroundColor: "{colors.panel-deep}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "22px"
    width: "min(480px, 100%)"
  known-values:
    backgroundColor: "#203d42"
    textColor: "{colors.teal}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
---

# Design System: Pythagoras Isles

## Overview

**Creative North Star: "The Surveyor's Expedition Kit"**

The supplied twilight archipelago and pixel characters own the world. Controls resemble a compact expedition kit: readable labels, practical borders and a small set of status colors. The screen remains a game world with controls around its edges.

The owner selected an educational action adventure and explicitly protected the three characters' artwork. This document records reusable rules extracted from the shipped code. Direct image inspection was unavailable; it does not certify visual fidelity. Sources are `src/ui/hud.css`, `src/ui/hud.ts` and `index.html`; product truth and the approved surface direction remain in `PRODUCT.md` and `.impeccable/surface-briefs/game.md`.

**Key Characteristics:**

- Owner-supplied pixel artwork with practical, compact control clusters.
- Deep ocean surfaces, parchment reading text and amber action emphasis.
- Persian-first typography with engraved English expedition headings.
- Protected learning dialogs and responsive controls around the game world.

The approved surface dials are ENERGY 3 / RHYTHM 2 / MOTION 2. Control transitions give brief action feedback; the live world supplies the expedition's movement.

## Colors

Ocean neutrals and parchment text hold the controls together while warm amber and weathered teal distinguish action from route and resource information. Frontmatter values preserve the source CSS color notation. Sidecar tonal ramps are synthesized preview swatches, not additional shipped palette tokens.

### Primary

- **Warm amber:** primary actions, progression, selected borders, important numbers and keyboard focus. The primary button has its own dark action ink and lighter hover fill.

### Secondary

- **Weathered teal:** recovered crossings, crystals, measurement values and ordinary ability icons.

### Tertiary

- **Coral warning:** hostile-world and diagram cues. Incorrect-answer panels and incoming-damage feedback use their own contextual red values; they do not simply reuse the coral token.

### Neutral

- **Shell and ocean:** the document's loading canvas and title-art backing, respectively.
- **Deep panel and HUD surface:** solid dialog material and nearly opaque edge panels. There is no backdrop blur.
- **Parchment ink and muted ink:** primary reading text and secondary explanations.
- **Button, button hover and field:** tonal control surfaces that remain distinct from the live world.

The title uses warmer local ink, and the diagram and minimap retain task-specific colors. The declared but unused panel and line custom properties are not promoted into the reusable palette.

**The Action and Route Rule.** Amber emphasizes action, progression and focus; teal identifies recovered routes, resources and measurement information.

## Typography

**Display Font:** Vazirmatn for Persian, with Tahoma and sans-serif fallbacks; Cinzel for English, with Georgia and serif fallbacks.

**Body Font:** Vazirmatn in both languages, with Tahoma and sans-serif fallbacks. Both font families are self-hosted as WOFF2 with `font-display: swap`; Vazirmatn has separate Arabic-script and Latin subsets. The initial loading message uses Tahoma before the HUD stylesheet loads.

**Character:** Vazirmatn supports connected Persian text and compact bilingual controls. Cinzel gives the English title and English chapter heading the character of engraved expedition lettering. There is no distinct monospace UI face.

### Hierarchy

- **Display:** the two language variants share the desktop size, line-height and tracking in frontmatter, with a heavier Persian weight. At widths up to 740px the size becomes 37px with line-height 1.5; at widths up to 350px it becomes 31px. On desktop widths of at least 741px with height up to 550px it becomes 32px.
- **Headline:** dialog headings use the headline role, reduced to 17px at the mobile breakpoint.
- **Title:** chapter headings use the language-specific title role, reduced to 17px on mobile. English chapter headings also use Cinzel.
- **Body:** the HUD and title containers supply the body role; control labels and compact status text vary by purpose. The story paragraph uses `clamp(15px, 1.6vw, 19px)` and line-height 1.9, becoming 15px on mobile.
- **Label:** the muted explanatory role supplies the label metrics in frontmatter. Smaller status, route and key labels span 8px to 13px across responsive states; this is a dense game HUD, not a uniform prose scale.
- **Answer:** the numeric answer field uses the answer role. Timers and key measurements use tabular numerals. Workbench canvas annotations currently use bold 15px Tahoma directly, an implementation exception rather than a third display face.

**The Two Scripts Rule.** Use Vazirmatn for UI reading in both languages; reserve Cinzel for the English expedition title and chapter headings, and isolate mathematical expressions left to right inside Persian content.

## Layout

The title is a scrollable full-height surface with the supplied landscape image and a roster no wider than 570px. Its desktop inset is `44px clamp(24px, 5vw, 96px)`. In play, chapter and utility actions occupy the top edge, player vitals the lower logical start, the minimap the lower logical end, and skills the bottom center. The built desktop vitals are at the bottom, a departure from the surface brief's proposed top-corner placement.

Small gaps group related controls; larger group and region steps separate tasks. The spacing entries in frontmatter are observed recurring values, not an enforced mathematical scale. Dialogs have a base width of 480px, journal width of 720px and workbench width of 960px, each capped at the available width. The workbench uses columns of `1.1fr 1fr` with a 26px gap. The travel list uses two equal columns.

- **Compact width (1150px):** reduce player-panel, minimap and ability widths.
- **Mobile width (740px):** move vitals and the minimap below the top row, expose the 44px-cell directional pad, reduce skills to 57px wide, collapse the travel list and workbench to one column, and use 16px dialog padding with a 94dvh height cap. The title roster is capped at 540px and its caption is hidden.
- **Narrow width (350px):** reduce title insets, portraits and ability widths; preserve primary actions.
- **Short desktop (height up to 550px and width at least 741px):** top-align the scrollable title, reduce title and ability height, and hide the title caption and chapter objective.

Desktop dialogs scroll within `min(90dvh, 880px)`. Logical inline positions and component `dir` attributes mirror the Persian and English layouts.

## Elevation & Depth

Panels use solid or nearly opaque tonal layering rather than blur. A dark translucent dialog backdrop separates a protected learning or settings task from the world. The title image has a direction-aware contrast gradient; mobile uses a uniform dark overlay. These treatments protect reading over artwork.

### Shadow Vocabulary

- **Dialog separation** (`box-shadow: 0 20px 60px #0008`): the modal surface sits above the world.
- **Incoming damage** (`box-shadow: inset 0 0 90px rgba(214,63,48,.34)`): a temporary screen-edge response to damage.
- **World text protection** (`text-shadow: 0 2px 4px #000` for the play hint and `0 2px 3px #13232c` for floating numbers): local legibility over terrain.

**The Protected Task Rule.** Learning and settings use a dark backdrop and a bounded dialog; ordinary HUD clusters rely on tonal separation without floating shadows.

## Shapes

Controls use modest corners: fields, route stops and feedback use the field radius, ordinary buttons and edge clusters use the control radius, and dialogs use the dialog radius. Health and portraits carry smaller local radii of 2px and 3px. Single-pixel borders define controls without hard offset shadows. Progress remains linear through bridge segments, health and experience. Character portraits retain pixelated rendering.

## Components

### Buttons

Practical, compact controls use the standard, primary and quiet variants recorded in frontmatter. The base minimum height is 44px, not a fixed height; title actions have a 50px minimum. Standard borders use `#6b8175`, primary borders match amber and quiet borders use `#5c7573`. Quiet buttons retain their transparent fill on hover because their variant rule overrides the standard hover background. Hover shifts ordinary buttons up 1px, active shifts them down 1px, and disabled buttons use opacity .48 without translation. Background and transform transitions last 150ms. Icon buttons are 44px wide with 9px padding and accessible names.

### Containers and Dialogs

Dialogs use the deep panel, a single border (`#668279`), the dialog radius and the structural shadow. A header pairs a heading with a native close button. The journal and workbench widen the same dialog rather than introducing another container style. Character choices are native buttons with original pixel portraits; selection adds an amber border and a darker olive fill.

### Inputs and Measurement Feedback

Answers use native text inputs with decimal input mode, a minimum height of 48px, a field border (`#6b8f8b`), and left-to-right entry. Numerical answers accept Persian, Arabic and Latin digits. Native range inputs have a 44px minimum height, teal accent and visible labels. Range inputs remain mounted between animation frames. Known measurements use a compact teal-on-dark strip. Correct and incorrect feedback use distinct green and red surfaces plus explanatory text. The diagram's 20px grid is a mathematical measurement aid within its canvas.

### Travel Navigation

Journal routes use native buttons with a 58px minimum height, the field radius and compact primary/secondary labels. The current route has an amber border; locked routes are disabled at opacity .45. Equipment upgrades are separate full-width native controls. The minimap is a noninteractive live overview; travel occurs through journal buttons.

### Abilities and Status

The ability bar exposes pulse, dodge and special. A dark overlay with tabular cooldown text conveys recovery; activation is enforced by the simulation. Ability controls have a base minimum height of 88px, reduced to 73px on mobile and 66px on short desktop screens. Inline SVG paths depict the actual actions, health, crystals, map and bridge; they are hidden from assistive technology when the control supplies its name. Toasts fade over 200ms and expose a polite live status.

### Focus and Motion

Focus uses a 3px amber outline with a 4px offset. Dialogs constrain Tab navigation, Escape closes the active task, and returning to play focuses the world canvas. Reduced motion disables CSS transitions and animations. The broader runtime verification is recorded in `preview/shots/verification.json`; this documentation pass did not repeat browser testing or inspect screenshots.

## Do's and Don'ts

### Do:

- **Do** preserve the three protected characters' source sheets, packed atlases and portraits byte for byte; retain their pixel rendering.
- **Do** keep mathematical measurements isolated with left-to-right text direction inside the Persian interface.
- **Do** keep the learning workbench free from combat pressure and retain readable feedback.
- **Do** use amber for primary actions, progression and focus, and teal for recovered routes and measurement information.
- **Do** keep assets and fonts local and record their origins in `ASSET_PROVENANCE.md` without rewriting protected artwork metadata.
- **Do** check narrow heights as well as widths, with scrollable title and dialog content.

### Don't:

- **Don't** replace or redraw Ava, Kian or Tara, or treat unavailable direct image inspection as approval to alter their artwork.
- **Don't** replace the supplied archipelago with newly generated imagery or claim visual fidelity from source inspection alone.
- **Don't** use the noninteractive minimap as the only travel interface; preserve the journal's named buttons.
- **Don't** turn task-specific canvas grid colors, the loading fallback font or unused CSS declarations into new global design rules.
