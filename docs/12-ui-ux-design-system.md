# 12 — UI/UX Design System

The source of truth is code: tokens in [globals.css](../apps/web/src/app/globals.css), primitives in [components/ui](../apps/web/src/components/ui). This page explains the choices.

## Direction

**Calm, premium, practical.** The product should feel like a well-run salon: warm, tidy and quick. It's used all day by front-desk staff who aren't technical, often on a tablet with a client waiting. That means:

- Generous whitespace and a clear hierarchy, but **no hidden actions**: primary actions are visible buttons, not icons alone.
- One accent colour used with restraint. Colour signals action or status; it isn't decoration.
- Large, legible numbers (tabular figures) for money and times.
- Plain language: "Clients" rather than "CRM", "Sign in" rather than "Authenticate".

## Colour

All colours are semantic CSS variables in OKLCH, exposed to Tailwind as `bg-primary`, `text-muted-foreground` and so on. Components never use raw palette classes (`bg-rose-600`).

| Token                                          | Value (light)                           | Use                                                        |
| ---------------------------------------------- | --------------------------------------- | ---------------------------------------------------------- |
| `primary`                                      | rosewood plum `oklch(0.46 0.13 352)`    | Primary buttons, active nav, focus ring, brand mark        |
| `highlight`                                    | champagne `oklch(0.80 0.08 78)`         | Sparing accents: brand panel glow, premium badges, chart 2 |
| `background`                                   | warm off-white `oklch(0.988 0.004 350)` | Page                                                       |
| `card` / `popover`                             | white                                   | Raised surfaces                                            |
| `secondary`, `muted`, `accent`                 | rosy neutrals                           | Secondary buttons, subtle fills, hover states, icon chips  |
| `foreground` / `muted-foreground`              | deep aubergine-grey / mid grey          | Body text / supporting text                                |
| `success` / `warning` / `destructive` / `info` | green / amber / red / blue              | Status only                                                |
| `border` / `input` / `ring`                    |                                         | Lines, field borders, focus                                |
| `sidebar-*`                                    |                                         | Sidebar surface and active item                            |
| `chart-1…5`                                    | plum, champagne, blue, green, mauve     | Categorical charts, in this order                          |

Contrast targets: text ≥ 4.5:1 (WCAG AA), large text and UI boundaries ≥ 3:1. `primary-foreground` on `primary` and `foreground` on `background` both exceed 7:1.

Dark mode isn't in scope for v1 (salon front desks are brightly lit). The token structure supports adding a `.dark` block later without touching components.

## Typography

| Role      | Font                                                            | Usage                                                                               |
| --------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| UI / body | **Geist** (sans), `--font-sans`                                 | Everything by default                                                               |
| Display   | **Fraunces** (variable serif, optical sizing), `--font-display` | Page titles, KPI values, brand wordmark, marketing copy. Never body text or tables. |

| Style                  | Classes                                                                    |
| ---------------------- | -------------------------------------------------------------------------- |
| Page title             | `font-display text-2xl sm:text-3xl font-semibold tracking-tight`           |
| Section / card title   | `font-semibold` (`CardTitle`)                                              |
| Body                   | `text-sm` (desktop) / `text-base` on inputs on mobile to prevent iOS zoom  |
| Supporting             | `text-sm text-muted-foreground`                                            |
| Overline / group label | `text-[11px] font-semibold uppercase tracking-wider text-muted-foreground` |
| Numbers                | add `tabular-nums`                                                         |

Sinhala and Tamil: Geist has no Sinhala/Tamil glyphs. Phase 1 i18n adds **Noto Sans Sinhala** and **Noto Sans Tamil** as fallback families loaded only for those locales ([14-localization.md](14-localization.md)).

## Spacing, radius, elevation

- Tailwind's 4 px spacing scale. Common rhythm: `gap-2` inside controls, `gap-4` between fields and cards, `space-y-8` between page sections. Page padding is `px-4 sm:px-6 lg:px-8`, content `max-w-7xl`.
- Radius base `--radius: 0.75rem`: `rounded-md` for inputs and buttons, `rounded-lg` for icon chips, `rounded-xl` for cards, `rounded-full` for badges and avatars.
- Shadows are soft and tinted with the brand hue: `shadow-xs` (inputs, outline buttons), `shadow-sm` (cards), `shadow-md` (menus), `shadow-lg` (sheets, dialogs). Elevation stays shallow.

## Components

| Component                   | Variants / rules                                                                                                                                                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Button**                  | `default` (one per view for the main action), `outline`, `secondary`, `ghost`, `link`, `destructive`. Sizes `sm` 32 px, `default` 40 px, `lg` 44 px, `icon` 40 px, `icon-sm` 32 px. Icon-only buttons need `aria-label`. Show a spinner and disable while submitting. |
| **Input**                   | 40 px tall, white fill, `focus-visible` ring in primary. `aria-invalid` turns the border red. Placeholder is an example, never the label.                                                                                                                             |
| **Label + field**           | Label above the field; error text below in `text-destructive`, linked with `aria-describedby`. Optional fields are marked "(optional)"; required ones aren't starred.                                                                                                 |
| **Card**                    | Header (title, description, optional action) and content. Pages are composed from cards.                                                                                                                                                                              |
| **Badge**                   | Status: `success` (active, paid, completed), `warning` (pending, low stock), `destructive` (cancelled, overdue), `info` (booked, in progress), `muted` (inactive, soon). Map each domain status to exactly one variant in the feature's code.                         |
| **StatCard**                | KPI tile: label, value in display font, hint, icon chip. Shows `—` when there is no data, never invented numbers.                                                                                                                                                     |
| **EmptyState / ErrorState** | Every list and data panel uses them. ErrorState shows a reference id for support.                                                                                                                                                                                     |
| **Sheet**                   | Mobile navigation; later, side panels for quick edit (e.g. appointment details).                                                                                                                                                                                      |
| **DropdownMenu**            | User menu and row actions.                                                                                                                                                                                                                                            |
| **Toast** (Sonner)          | Top-right; success after mutations; errors include the reference id.                                                                                                                                                                                                  |

### Data tables (Phase 1+, TanStack Table + shadcn `table`)

- Header row `text-xs font-medium text-muted-foreground uppercase`; rows 48 px; zebra striping off; row hover uses `bg-muted/50`.
- Column order: identity (name with avatar), key facts, status badge, actions menu on the right.
- Toolbar: search (debounced 300 ms), filters as dropdown chips, primary action button on the right.
- Server-side pagination footer: "Showing 21–40 of 134", page size selector (20/50/100).
- On mobile, tables collapse to a **card list**: they don't scroll horizontally for core screens.

### Forms

- Single column on mobile, two columns on desktop for related short fields (first/last name).
- Primary action bottom-right on desktop and full-width on mobile, Cancel to its left.
- Long forms are split into titled sections (cards); settings use a left sub-navigation.
- Confirmation dialogs for destructive or irreversible actions, stating the consequence ("Void invoice INV-COL07-000123? This cannot be undone.").

### Calendar (Phase 2)

Day view by staff column (resource view) as the default for front desk; week view per staff member; 15-minute grid; appointment blocks coloured by **status**, not by service; drag to reschedule with confirmation.

## Breakpoints

Tailwind defaults: `sm` 640, `md` 768, `lg` 1024 (sidebar appears), `xl` 1280, `2xl` 1536. Designs are checked at 360 px (small Android phones, common in Sri Lanka), 768 px (tablet portrait) and 1280 px.

## Accessibility

- Keyboard reachable everywhere; visible focus ring (`ring-[3px]` in primary); skip-to-content link in the shell.
- Radix primitives provide focus traps and ARIA for menus and sheets.
- Icons that convey meaning have text or `sr-only` labels; decorative icons get `aria-hidden`.
- Never rely on colour alone: status badges include text.
- Motion is subtle (150–300 ms). Respect `prefers-reduced-motion` for any larger animation.
