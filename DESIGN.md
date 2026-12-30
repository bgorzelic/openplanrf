---
name: OpenplanRF
description: Vendor-agnostic wireless LAN design in the browser, from floor plan to checks and bill of materials.
colors:
  paper: "#EEF4F6"
  panel: "#FFFFFF"
  rule: "#D5DADF"
  hover-wash: "#E4EDF0"
  ink: "#1C1E26"
  mute: "#565A66"
  carrier: "#C2410C"
  carrier-deep: "#A8380A"
  signal: "#0F6078"
  signal-tint: "#DCEAEF"
  signal-deep: "#0B4A5D"
  signal-bright: "#2288AD"
  pass: "#1E7A46"
  check: "#8A5A00"
  fail: "#B3261E"
  tint-pass: "#DCE8D0"
  tint-check: "#FFF8E6"
  tint-fail: "#F0C8AC"
typography:
  display:
    fontFamily: "Archivo, 'IBM Plex Sans', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 90"
  headline:
    fontFamily: "Archivo, 'IBM Plex Sans', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 90"
  title:
    fontFamily: "'IBM Plex Sans', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0em"
  body:
    fontFamily: "'IBM Plex Sans', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  body-secondary:
    fontFamily: "'IBM Plex Sans', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: "'IBM Plex Sans', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.02em"
  mono:
    fontFamily: "'IBM Plex Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
    fontFeature: "tnum"
  stamp:
    fontFamily: "'IBM Plex Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0.06em"
rounded:
  none: "0px"
spacing:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  2xl: "18px"
  3xl: "22px"
  4xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.panel}"
    typography: "{typography.title}"
    rounded: "{rounded.none}"
    padding: "8px 13px"
  button-primary-hover:
    backgroundColor: "{colors.signal-deep}"
    textColor: "{colors.panel}"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.none}"
    padding: "8px 13px"
  button-secondary-hover:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
  button-pressed:
    backgroundColor: "{colors.signal-tint}"
    textColor: "{colors.signal}"
    rounded: "{rounded.none}"
  rail-tool:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.mute}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    width: "46px"
    height: "48px"
  rail-tool-pressed:
    backgroundColor: "{colors.signal-tint}"
    textColor: "{colors.signal}"
  tab:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.mute}"
    rounded: "{rounded.none}"
    padding: "11px 3px"
  tab-selected:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "9px 10px"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "12px 14px 14px"
  status-badge:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.pass}"
    typography: "{typography.mono}"
    rounded: "{rounded.none}"
    padding: "2px 0"
  stamp:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.check}"
    typography: "{typography.stamp}"
    rounded: "{rounded.none}"
    padding: "2px 8px"
  brand-mark:
    size: "30px"
---

# Design System: OpenplanRF

## Overview

**Creative North Star: "The Drafting Table"**

OpenplanRF has two looks and one switch between them. **Light is a contour sheet:** white paper, petrol blue, and predicted signal drawn like a survey map, with the dBm written on the lines. **Dark is night thermal:** a near-black violet ground where coverage glows and the chrome steps back. The app follows the system setting until the switch is used, then remembers the choice. Printed reports always use the light look. In both, corners are square and nothing is lifted, tinted or rounded unless it carries a state. Orange in the light look means short of the requirement, and nothing else. Measurements use tabular figures so columns of dBm, watts and metres line up.

The importer has the same two looks and follows the same switch. Its values are in `importer/src/looks.mjs`, and a test compares them with the planner's. The scanned page stays white in both looks, and so do the marks drawn on it.

The system is dense on purpose. The two apps (explorer and importer) are Operate surfaces: a 52 px header, a rail, a map or canvas that takes the remaining width, and a drawer or inspector of fixed width. The explorer's rail is the five design steps; the importer's is a 56 px icon rail. Type runs small (14 px body, 12.5 px secondary, 12 px labels and mono) and depends on weight and colour, not size, for hierarchy. The exported report is the one Read surface; it uses the same ink, paper, rule and accent values on a US Letter page with a Carrier rule across the top of the cover.

The identity is name-independent by design. The palette, type and mark must survive a rename, so no colour or glyph encodes the current working name.

**Key Characteristics:**
- White panels on a pale blue or white ground, structured by 1 px rules rather than shadows.
- Square corners on every rectangle (`--r: 0`); only count and letter badges are circular.
- One accent per look (petrol in light, pale petrol in dark) for both action and selection, a separate "short of the requirement" colour, and three status colours (Pass, Check, Fail) whose border styles differ as well as their hues.
- Archivo at width 90 for titles, IBM Plex Sans for everything read, IBM Plex Mono with tabular numerals for everything measured.
- Chrome colours and data colours are separate token sets; the heatmap ramp and the channel tints never leak into buttons or text.
- Icons are inline stroke SVG at 1.6 px, round caps and joins, no fills.

## Colors

The CSS custom properties in `explorer/template.html` are the source of truth. Each look defines the same names; components never test which look is on.

| Role | Property | Light | Dark |
|---|---|---|---|
| Ground | `--bg` | #FFFFFF | #101412 |
| Panel | `--panel` | #FFFFFF | #191F1B |
| Grouped surface | `--sub` | #EEF4F6 | #232B26 |
| Rule | `--line` | #D5DADF | #36403A |
| Control edge (3:1 on a panel) | `--edge` | #8A919B | #6C7A71 |
| Ink | `--ink` | #1C1E26 | #F3F5F0 |
| Mute | `--mute` | #565A66 | #AEB9B1 |
| Accent: action, selection, focus | `--acc`, `--sig` | #0F6078 | #8CC3D4 |
| Accent for text and hover | `--acc2` | #0B4A5D | #B3DAE6 |
| Text on an accent or status fill | `--on` | #FFFFFF | #0C1517 |
| Selected surface | `--sigt` | #DCEAEF | #22343A |
| Short of the requirement | `--short`, `--shortt` | #A8380A on #FBE3D6 | #FF9466 on #4A2418 |
| Fail | `--bad` | #B3261E | #FF8F85 |
| Check | `--warn`, `--warnt` | #8A5A00 on #FFF8E6 | #F2C260 on #36301F |
| Pass | `--ok` | #1E7A46 | #84D3A2 |

Text colours pass WCAG AA on every surface they sit on, in both looks (`explorer/tests/looks.test.mjs`).

**Brand mark colours.** The mark has its own fixed colours on an Ink ground, the same in both looks (see Brand mark).

### Status
- **Pass** (#1E7A46): a solid 2 px border and green text; progress bars; the "documented" tag.
- **Check** (#8A5A00): a dashed 2 px border and amber text; the "Modelled, uncalibrated" stamp.
- **Fail** (#B3261E): the only status that fills. White text on a Fail background for badges, FAIL tags on the plan and the error toast; red text for the danger item in a menu.
- **Tints** (Pass #DCE8D0, Fail #F0C8AC in the light look): the meets and misses area fills of the verdict layer. A miss is hatched as well.

### Neutral
- **Ground** (`--bg`) and **grouped surface** (`--sub`): the page and stage, and the background of selects and grouped sections inside panels.
- **Panel** (#FFFFFF): header, rail, drawers, inspector, status bar, cards, dialogs, inputs. Floating overlays use it at 85 to 95 percent opacity.
- **Rule** (#D5DADF): every 1 px border and divider, and the dashed border of empty states.
- **Hover Wash** (#E4EDF0): the hover background of flat buttons and rows, and the lighter row divider inside tables.
- **Ink** (#1C1E26): text, the room outline of the mark, the dark mode-switch fill, the toast background.
- **Mute** (#565A66): secondary text, section labels, rail icons at rest, info and down status.

### Data colours (not chrome)
- **Signal and SNR, light look:** 5 dB steps counted from the requirement. Short of it: #F0C8AC, #DE9070, #C4513F, always hatched. From it up: #F6EFC8, #DCE4B2, #B5CF99, #86B07C, #5A9063, #386F4A. The dBm is written on the lines between them.
- **Signal and SNR, dark look:** a continuous scale from dark red through orange and yellow to pale green (#3A1214 to #CDE5C6), yellow starting at the requirement. It gets brighter with signal, a heavy dark line marks the requirement and thin lines every 5 dB carry their value.
- **Other continuous layers:** one ramp per look, #8E2A24 to #DCEBD2 on paper and #4A1618 to #9CCB94 in the dark, brighter as well as greener so it survives grayscale printing. No blue, purple or pink in any scale (2026-12-22). Values are in `explorer/src/looks.js`.
- **Channels:** no hues. A neutral tint per channel, the number written at each AP, a thin line between serving areas and a red line where two APs on one channel meet.
- **Access points:** one symbol everywhere, a white ceiling unit with a dark outline, a thin ring and a centre point (`apSymbol` in the heatmap module). Colour on an AP means state only: watch, fail or down. Reuse groups have no colour.

### Named Rules
**The One Accent Rule.** The accent means act, selected or focused. Orange means short of the requirement. Neither is decoration, and a screen never needs a third accent.

**The Border Carries the Verdict Rule.** Pass is a solid border, Check is dashed, Info is dotted, Fail is filled. Heatmap fail areas are hatched. Status is never carried by hue alone.

**The Chrome Is Not Data Rule.** Chrome tokens (this list) and data encodings (the heatmap ramp, channel tints, thumbnail fills) are separate sets. Data colours never style controls or text; chrome accents never encode a measured value.

## Typography

**Display Font:** Archivo, variable, used at width 90 (with IBM Plex Sans, then system sans fallback)
**Body Font:** IBM Plex Sans, variable (with system sans fallback)
**Label/Mono Font:** IBM Plex Mono 400 and 500 (with SF Mono, ui-monospace, Menlo fallback)

All three are embedded as base64 WOFF2 Latin subsets at build time so the single-file apps work offline and under a `font-src data:` content security policy. Licensed OFL-1.1, see `fonts/README.md`.

**Character:** A narrow, firm grotesque for the few titles; a quiet humanist sans for reading; a matching mono for anything with a unit. Hierarchy comes from weight and colour at near-identical sizes, not from a size ramp.

### Hierarchy
- **Display** (Archivo 700, width 90, 22px/1.1, -0.02em): the project list title; the report cover title at 30pt.
- **Headline** (Archivo 700, width 90, 16px, -0.02em): the app header title, dialog titles at 17px, drawer titles at 15px.
- **Title** (Plex Sans 600 to 650, 13px to 13.5px): button labels, selected tabs, group summaries, card names at 14.5px. Weight 650 is the house emphasis weight on the variable face.
- **Body** (Plex Sans 400, 14px/1.45): the base size of both apps. Report body is 10.5pt.
- **Body Secondary** (Plex Sans 400, 12.5px): notes, meta lines, field labels, table cells.
- **Label** (Plex Sans 600, 12px, 0.02em, Mute, sentence case): section headings inside panels. Explicitly `text-transform: none`.
- **Mono** (Plex Mono 400 to 500, 12px, tabular numerals): measurements, counts, timestamps, status bar, configuration dumps, table numerics. 20px/600 for stat tiles.
- **Stamp** (Plex Mono 600, 11px to 12px, 0.06em to 0.12em, uppercase): a bordered stamp only, such as "MODELLED, UNCALIBRATED", "DRAFT FOR REVIEW", and the room label on the plan. Never a heading or a kicker above body text.

### Named Rules
**The Tabular Numbers Rule.** Every control, table cell, stat and status readout sets `font-variant-numeric: tabular-nums`. A number that can change must not shift its neighbours.

**The Sentence Case Rule.** Headings and labels are sentence case at normal tracking. Uppercase tracked mono appears only inside a bordered stamp.

## Layout

Both apps are fixed, full-viewport CSS grids with no page scroll; only panels scroll. Explorer: a 52 px header, a 200 px step rail, a 360 px drawer that shows the open step (420 px for the bill of materials), a fluid stage, a 330 px inspector that opens on selection, and a 30 px status bar. Importer: a 76 px rail, fluid stage, 324 px inspector, and a footer. Below 1100 px the drawer and inspector float over the stage as fixed layers; below 1360 px keyboard hints and select labels drop; at 1700 px and wider selects widen. Vertical compression below 820 px hides optional notes and shortens rail buttons.

The project list is the one page-like surface: a 1180 px max-width column with 26 to 28 px gutters and an auto-fill card grid at a 258 px minimum. Dialogs are `min(680px, 100vw - 40px)` with a 20 by 22 px content inset. Below 720 px two-column forms collapse to one.

Rhythm is tight and even-numbered: 4 and 6 px between grouped controls, 8 and 10 px inside small boxes, 14 px as the panel inset, 18 to 22 px around dialog content and between sections, 26 to 28 px as page gutters. Panel section labels sit 18 px below the previous block and 8 px above their content.

The report is US Letter with 0.6 to 0.7 in margins, a 7.2 in text column, numbered section headings with a 1 pt rule above, and a four-up stat row.

## Elevation & Depth

Flat at rest. Depth is drawn with 1 px Rule borders and the paper-versus-white contrast between a panel and the boxes inside it; a selected row is marked by a 3 px inset Signal bar, not by lifting. Shadows appear only on layers that are transient or floating over the stage: the project context menu, the project dialog and its 35 percent Ink backdrop, a hovered project card, and the drawer and inspector when they float under 1100 px. All shadows are Ink at low alpha with a large negative spread so they read as a soft contact shadow, never as a hard offset. Overlays on the stage (view buttons, chip, hint, scale bar, zoom) use white at 85 to 95 percent opacity with a Rule border instead of a shadow.

### Shadow Vocabulary
- **Card hover** (`0 10px 26px -14px rgba(28,30,38,.35)`): a project card under the pointer or focus, with the border turning Signal.
- **Menu** (`0 14px 30px -18px rgba(28,30,38,.5)`): the small context menu.
- **Dialog** (`0 30px 80px -30px rgba(28,30,38,.45)`): the project dialog.
- **Floating panel** (`±8px 0 24px rgba(28,30,38,.16)`): drawer and inspector when they overlay the stage on narrow viewports.
- **Ring** (`0 0 0 3px` Signal Tint, or `0 0 0 1px` 25 percent black): halo on gizmo buttons; the thin keyline around an AP verdict dot.

### Named Rules
**The Rules Not Shadows Rule.** Structure is drawn with 1 px borders. A shadow means the element is temporary and floating; nothing that stays on screen casts one.

## Shapes

Every rectangle has square corners: `--r` is a single token set to 0 and applied to buttons, inputs, cards, dialogs, badges, tooltips, tags and the focus ring. The exceptions are circles with `border-radius: 50%`: step numbers, reuse-group letters, AP verdict dots, the axis gizmo and its buttons. Borders are 1 px Rule by default; 2 px when the border itself carries meaning (status badges, stamps, tag outlines, the dashed drop zone). Dashed borders mean uncertain or unscaled, dotted means informational, solid means confirmed. Icons are 19 to 20 px inline SVG symbols on a 24-unit grid, 1.6 px stroke, round caps and joins, no fills; the brand mark is drawn on a 64-unit grid with an 8-unit safe margin and is shown at 26 to 36 px.

## Components

### Buttons
- **Shape:** square (0 radius), 1 px border, `font: inherit` at 13 px.
- **Primary:** accent background and border, `--on` text at weight 650, 8 by 13 px padding on the project list and 7 by 10 px in panels. Hover goes to `--acc2`. Disabled drops to 45 percent opacity with a not-allowed cursor.
- **Secondary:** white (project list) or paper (panel) background, Rule border, Ink text. Hover turns the border to the accent; background does not change.
- **Pressed / toggle:** Signal Tint background, Signal border and text (importer tools, list rows); the explorer mode switch instead fills Ink with white text for the active mode.
- **Flat:** no border, transparent background; hover fills Hover Wash (view buttons, menu items, zoom).
- **Link-style:** no box, `--acc2` underlined text at 12.5 px.
- **Focus:** 3 px Signal outline with 2 px offset on everything, via `:focus-visible`.

### Chips and badges
- **Status badge:** mono 700 at 11 px, 2 px border, centred; Pass solid green, Check dashed amber, Info dotted mute, Fail filled red with white text.
- **Stamp:** mono 600 uppercase tracked, 2 px dashed Check border for "Modelled, uncalibrated"; 1.5 pt solid Carrier border for "DRAFT FOR REVIEW" in the report.
- **Count badge:** 16 px tall, mono 600 at 10.5 px, white on Fail (or Check) in the rail's top-right corner.
- **Source tag:** 9.5 px mono, dashed Mute border meaning assumption, solid Pass border meaning sourced.
- **Circular letter badges:** 20 px circles, mono 700 at 11 px, a 3 px border in the group's data colour.

### Cards and containers
- **Corner style:** square.
- **Background:** white card on paper page; paper box inside a white panel.
- **Border:** 1 px Rule; grouped `details` sections and request boxes the same.
- **Shadow:** none at rest; project cards gain the card-hover shadow and a Signal border on hover or focus.
- **Internal padding:** 12 by 14 px for card bodies, 8 by 10 px for boxes in panels, 20 by 22 px for the dialog form.

### Inputs and fields
- **Style:** white background, 1 px Rule border, square, 9 by 10 px padding in forms and 6 by 8 px in the inspector; selects in panels sit on paper. Numeric inputs use mono at 12 px.
- **Label:** 12.5 px Plex Sans 600 in Mute above the field, 6 px gap.
- **Focus:** the global 3 px Signal outline.
- **Error:** a Fail-coloured 12.5 px line above the form; status text turns Fail via a data attribute.
- **Range:** native slider in the accent colour.

### Navigation
- **Step rail (explorer):** five full-width rows in job order. A step number in Archivo 700 at 20 px, the name at 14.5 px, and under it the step's status in words, coloured only when something is short or failing. The open step takes Signal Tint and a 4 px Signal bar. Numbers are used because the steps are a real sequence. Everything else sits under More tools. Below 760 px the steps are a row of five above the map and the page scrolls.
- **Icon rail (importer):** 46 by 48 px flat buttons stacked in a 56 px white column, 19 px icon over an 11 px label, Mute at rest, Ink on hover with a paper fill, Signal on Signal Tint when pressed with a 3 px Signal bar on the left edge.
- **Tabs:** flex-equal flat buttons at 13.5 px, Mute text, 2 px transparent bottom border; the selected tab is Ink at 650 with a Signal underline.
- **Mode switch:** a bordered group of flat buttons separated by 1 px rules, the active one filled Ink with white text, keyboard hints in a `kbd` box.
- **Drawer head:** 15 px Archivo title, close button as a flat icon button, 1 px rule beneath.

### Brand mark (signature)
**One mark everywhere: the floor plan** (`brand/openplanrf-mark.svg`; decided 2026-12-29). It is the iPhone, iPad and Android app icon on a 64-unit grid: an Ink square with an 8-unit margin, one room seen from above in 4.48-unit Paper walls (#F5F4EF) with a doorway at the bottom right, a Paper access point in the top left corner, and its signal from strong to weak in four flat bands (#2FA45A, #A9C23F, #EE9B2E, #C8372D). It is the favicon in every app and on the site, the header mark (30 px in the explorer header, 36 px on the project list and the sign-in page, 26 px in the importer, 32 px on the site; `aria-hidden`, next to the Archivo name), the app icon and the social picture.

- Draw it the same at every size and in both looks. Never recolour, outline, rotate or simplify it. Platforms round the app icon's corners themselves; everywhere else it stays square.
- Its green to red is a picture of signal, the one place outside the coverage map and status where those colours appear. The mark's colours are fixed and are not tokens for anything else.
- Change the file in `brand/` first. `site/tests/brand.test.mjs` fails when a page here draws a different mark or spells the name differently.

It replaced the radiation lobe and the coverage contours, both from 2026-12-01, which left the website and the apps with different logos.

### Coverage map and legend (signature)
The predicted field is smoothed inside each room and never across a wall, so a jump at a wall is not drawn as a contour. Access points are plain dots with a halo label. Beside the plan, the share of the floor that meets the requirement is the largest thing on the panel, followed by the weakest areas in dBm.

The legend for signal and SNR is one scale with the requirement marked on it by name ("-67 required") and the end values below. In the light look the part below the requirement carries the same orange hatching as the plan. Other continuous layers keep a strip with ticks. Every legend has a bold title above and a Mute note.

### Project card
Name, size, checks and the next step beside the predicted share of the site that meets the requirement, over the real coverage map of its weakest floor. A share under 95 percent uses the short colour, and the next step becomes closing that gap. 95 percent is a display threshold, not a design rule or a check. The page introduction says the figures are modelled and uncalibrated.

## Do's and Don'ts

### Do:
- **Do** draw structure with 1 px Rule borders and the paper-versus-white step; reserve shadows for menus, dialogs, hovered cards and floating panels.
- **Do** use the accent for the one primary action per view and for selection and focus; keep orange and coral for coverage that falls short.
- **Do** pair every status colour with a border style or hatch (solid, dashed, dotted, filled, hatched) so no verdict is colour-only.
- **Do** set anything with a unit, count or timestamp in IBM Plex Mono with tabular numerals.
- **Do** keep headings and labels in sentence case; limit uppercase tracked mono to bordered stamps.
- **Do** keep the 3 px Signal `:focus-visible` outline on every control and honour `prefers-reduced-motion` by disabling transitions.
- **Do** keep every ramp monotonic in luminance and keep data palettes out of chrome.
- **Do** check a new screen in both looks, and take colours from the custom properties or `looks.js`, never from a literal.

### Don't:
- **Don't** round a rectangle; `--r` is 0 and only badges, dots and the gizmo are circles.
- **Don't** add a decorative gradient or wash; gradients belong to the coverage map and its legend, which are data.
- **Don't** introduce a third accent, a vendor colour or any vendor branding; profiles and file formats appear as plain text only.
- **Don't** use emoji, glyph icons or icon fonts; icons are inline stroke SVG symbols at 1.6 px with round caps.
- **Don't** add kickers or eyebrows above headings; the report's unused `.eyebrow` class is not a sanctioned pattern.
- **Don't** show a dBm figure without the uncalibrated caveat beside it, in the stamp style where it is a banner.
- **Don't** reuse the retired indigo and cool-grey interim palette in new work; its remaining uses in the 3D scene are a migration debt, not a token.
