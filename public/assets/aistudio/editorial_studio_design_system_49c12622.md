---
name: "Warm Stone Editorial"
description: "An editorial-grade SaaS design system pairing warm stone paper surfaces, crisp 1px hairlines, obsidian ink, and studio cobalt accents with full Obsidian Dark mode parity."
---

## Overview

**Editorial Studio** is a calm, distraction-free writing and publishing workspace for founders, operators, and technical writers. The interface feels like a modern print broadsheet translated into software: warm stone paper (`#F4F2ED`), elevated ivory sheets (`#FAF9F6`), crisp `#18181B` ink, and disciplined Studio Cobalt (`#2E409A`) reserved for primary actions and active focus states.

The design philosophy is **Editorial Minimalism**: generous whitespace, 1px hairline rules, clear typographic hierarchy, and zero decorative clutter.

### Do's and Don'ts
- **Do** default to the Warm Stone Editorial light theme (`#F4F2ED` canvas, `#FAF9F6` surface, `#18181B` ink, `#2E409A` studio cobalt accent) while maintaining clean parity for Obsidian Dark mode.
- **Do** use a modern split-pane conversational layout (chat on the left, live sample preview on the right) for voice setup.
- **Do** keep everyday Solo Studio distraction-free with no duplicate reader-selection questions.
- **Do** place Sign Out cleanly in the top header bar.
- **Do** use tabular `JetBrains Mono` for character counters, step numerals, and metadata metrics.
- **Don't** use 2000s multi-box sidebar forms, stacked input cards, or pre-filled cliché/banned-word lists.
- **Don't** use sparkle icons, decorative gradients, or pill-badge clutter.

## Colors

The palette anchors on Warm Stone (`#F4F2ED`) as the quiet canvas, lifting working surfaces to Crisp Alabaster (`#FAF9F6`) and pure white (`#FFFFFF`) only for elevated feed preview cards and active inputs. **Studio Cobalt (`#2E409A`)** is the single chromatic accent, signaling primary actions and active navigation states. **Obsidian Dark** provides full dark-mode parity using deep charcoal-slate neutrals (`#121214` and `#18181B`) rather than pure black.

```yaml
colors:
  studio-cobalt: "#2E409A"
  success: "#1F6E4A"
  on-success: "#FFFFFF"
  success-container: "#E4F2EB"
  on-success-container: "#13472F"
  warning: "#9A5B13"
  on-warning: "#FFFFFF"
  error: "#BA1A1A"
  on-error: "#FFFFFF"
  error-container: "#FFDAD6"
  on-error-container: "#93000A"
  light:
    primary: "#2E409A"
    on-primary: "#FFFFFF"
    primary-container: "#DEE2FF"
    on-primary-container: "#122066"
    secondary: "#52525B"
    on-secondary: "#FFFFFF"
    secondary-container: "#E4E2DD"
    on-secondary-container: "#27272A"
    background: "#F4F2ED"
    on-background: "#18181B"
    surface: "#FAF9F6"
    surface-dim: "#ECE9E2"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F4F2ED"
    surface-container: "#ECEAE4"
    surface-container-high: "#E4E2DC"
    surface-container-highest: "#DCD9D2"
    on-surface: "#18181B"
    on-surface-variant: "#52525B"
    outline: "#71717A"
    outline-variant: "#DFDDD6"
    inverse-surface: "#18181B"
    inverse-on-surface: "#FAF9F6"
  dark:
    primary: "#6384FF"
    on-primary: "#081240"
    primary-container: "#3B5BDB"
    on-primary-container: "#FFFFFF"
    secondary: "#A1A1AA"
    on-secondary: "#18181B"
    secondary-container: "#27272A"
    on-secondary-container: "#E4E4E7"
    background: "#121214"
    on-background: "#F4F2ED"
    surface: "#18181B"
    surface-dim: "#121214"
    surface-bright: "#27272A"
    surface-container-lowest: "#0E0E10"
    surface-container-low: "#1E1E22"
    surface-container: "#242429"
    surface-container-high: "#2C2C32"
    surface-container-highest: "#36363D"
    on-surface: "#F4F2ED"
    on-surface-variant: "#A1A1AA"
    outline: "#82828E"
    outline-variant: "#62626E"
    inverse-surface: "#FAF9F6"
    inverse-on-surface: "#18181B"
```

## Typography

A three-role editorial typographic system: **STIX Two Text** brings authoritative, high-contrast literary poise to display and editorial headings; **Lato** delivers crisp, neutral legibility for UI controls, navigation, and long-form post drafting; **JetBrains Mono** renders step numerals (`01`, `02`, `03`) and live character counters with strict tabular alignment.

```yaml
typography:
  display-lg:
    fontFamily: "STIX Two Text"
    fontSize: 52px
    fontWeight: 600
    lineHeight: 58px
    letterSpacing: -1.0px
  display-lg-mobile:
    fontFamily: "STIX Two Text"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "STIX Two Text"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "STIX Two Text"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.25px
  title-lg:
    fontFamily: "Lato"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Lato"
    fontSize: 15px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Lato"
    fontSize: 17px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Lato"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Lato"
    fontSize: 11px
    fontWeight: 700
    lineHeight: 14px
    letterSpacing: 0.4px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first workspace layouts use a **Fixed-Max-Width Grid** (`1280px` max for marketing/landing) and a **Structured App Shell** (`256px` left sidebar rail + fluid central studio canvas + optional `320px` right inspector rail) for authenticated views. Spacing follows a disciplined 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 32px
```

## Elevation & Depth

Hierarchy is established primarily through **tonal surface contrast** (`#F4F2ED` canvas vs `#FAF9F6` surface vs `#FFFFFF` preview sheet) and **1px hairline borders** (`outline-variant`). Shadows are omitted on flat editorial containers and used sparingly—soft, low-opacity ambient shadows—only on the centered Voice Calibration modal and elevated feed preview cards.

## Shapes

Corner radii are restrained and architectural: `6px` (`DEFAULT`) for buttons and inputs, `8px` (`md`) for cards and feed previews, and `12px` (`lg`) for modal dialogs.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp and understated—no bounce, no looping animations, and no decorative motion. Interactive state changes complete in `120ms`, while modal surfaces enter cleanly in `200ms`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Direct, practical, zero fluff. Never use hype, buzzwords ("seamlessly", "supercharge", "AI magic"), or exclamation-filled filler.
- **Capitalisation:** Title Case for primary navigation, buttons, and section headings (`Create Workspace`, `Approve & Lock Voice`, `Extract & Generate`); sentence case for body copy, helper text, and conversational prompts.
- **Terminology:** Always use *Source*, *Breakdown*, *Draft*, *Personal Voice*, and *Platform Read-Mode Preview*. Never use "AI Persona" or "Magic Rewrite".
- **Numbers & Counters:** Use `JetBrains Mono` with `tabular-nums` for all step numbers (`01`, `02`, `03`) and character counts (`927 / 3,000 chars`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
