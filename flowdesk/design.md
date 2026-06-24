# FlowDesk — Design System

Horizontal SaaS workspace platform (Notion/Airtable-style). Bilingual AR (RTL) + EN (LTR).
Inspiration: friendly, warm, human productivity brand — cream canvas, deep green, sunny yellow accents, rounded cards, hand-crafted feel but professional and dense where it counts (data grids).

## Brand Personality
Warm, confident, human. Not cold enterprise SaaS. "Work feels good here."

## Color Palette
- **Canvas / background**: `#F4F1EA` (warm cream)
- **Surface / card**: `#FFFFFF`
- **Surface alt**: `#FAF8F3`
- **Primary (deep green)**: `#1F4D3A` — buttons, headers, brand
- **Primary hover**: `#163A2B`
- **Primary soft**: `#E3EDE7` (tints, selected states)
- **Accent (sunny yellow)**: `#F5C542` — CTAs, highlights, pills
- **Accent hover**: `#E9B82E`
- **Ink / foreground**: `#1A1A17`
- **Muted text**: `#6B6B62`
- **Border**: `#E5E1D6`
- **Border strong**: `#D4CFC0`
- **Destructive**: `#C0492F`
- Field/select chip colors (record selects): coral `#E8765A`, sky `#5B9BD5`, violet `#8B7BD8`, mint `#4CB89A`, amber `#F5C542`, rose `#D96B8E`, slate `#7A8699`

## Typography
- **Display / headings**: "Bricolage Grotesque" (friendly geometric, slightly quirky) — weights 600/700/800
- **Body / UI**: "Plus Jakarta Sans" — 400/500/600
- **Mono (data, ids)**: "JetBrains Mono"
- Arabic: "IBM Plex Sans Arabic" for both display and body in RTL mode.
- Hierarchy: large display for hero/page titles, generous line-height for prose, tight for data tables.

## Layout
- Max content width landing: 1200px centered.
- App shell: left sidebar (workspaces + collections) 260px, main canvas fluid, optional right comments panel 340px.
- Generous radius: cards `1rem` (16px), buttons `0.75rem`, pills full.
- Soft shadows: `0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(31,77,58,0.05)`.

## Components
- **Buttons**: primary = green fill white text; accent = yellow fill ink text; ghost = transparent; outline = border.
- **Cards**: white, 16px radius, 1px border `#E5E1D6`, soft shadow, 20-24px padding.
- **Pills/tags**: full radius, soft tinted bg + matching text.
- **Inputs**: white bg, 1px border, 12px radius, green focus ring.
- **Table view**: dense, sticky header row in cream, hover row highlight, inline-editable cells, type-aware cell renderers.
- **Kanban**: columns with soft tinted headers, draggable cards (white, rounded), add-card affordance.
- **Sidebar**: cream/white, green selected pill, collection icons (emoji).

## Motion
- Page load: staggered fade-up reveals on landing.
- Cards: subtle lift on hover (translateY -2px).
- Drag: smooth, slight scale + shadow on grab.
- Keep micro-interactions calm.

## RTL / Bilingual
- `dir` toggles on `<html>`. Logical CSS properties (ms/me, ps/pe) everywhere.
- Language switcher in nav + app header. Persist in localStorage.
- All strings via a `t()` dictionary (en/ar).

## Illustration / Texture
- Subtle: blob shapes behind hero, dotted accents, no heavy clipart. Keep data UI clean.
