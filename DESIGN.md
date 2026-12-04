# DESIGN.md — Wellspring Reader Design System

Canonical visual, interaction, and architectural design specification for **Wellspring Reader**.

- **Domain & UI vocabulary:** Follow [GLOSSARY.md](GLOSSARY.md) for all component and region names (e.g., *Top Bar*, *Nav Rail*, *Workspace Frame*, *Sidebar*, *Stream Header*, *Reading Canvas*, *Keycap*, *Segmented Control*, *Unread Badge*, *Popover*, *Dialog*, *Drawer*).
- **Living workbench (dev only):** In development (`npm run dev`), click the **Design** (`SwatchBook`) icon on the **Nav Rail** (or navigate to `/design-system`) to inspect live tokens, specimens, and interactive components. Every section in `src/client/components/DesignSystemPage.tsx` maps directly to this document.

---

## 1. Design Principles

1. **Calm, high-signal reading:** Keep Chrome quiet so Articles, headlines, and long-form prose own visual attention. Use color purposefully for selection, unread state, and semantic status—never decorative clutter.
2. **Four clear Tone Tiers:** Separate structural regions by elevation rather than heavy shadows or busy borders:
   - **Outer Frame (darkest):** Top Bar + Nav Rail (`--shell-frame-bg` + optional `--shell-frame-bg-image`).
   - **Sidebar Surface (less darker):** Translucent themed Sidebar nested inside the Workspace Frame (`.shell-sidebar`).
   - **Canvas:** Reading Canvas & Settings Canvas (`#ffffff` in Light Mode, `#1a1d21` in Dark Mode).
   - **Elevated Surface:** Cards, Popovers, Dialogs, and Menus (`--bg-surface` + `--border-strong` + `--shadow-modal`).
3. **Dual-Mode ergonomics (Desktop & Mobile):** Desktop (`>= 768px`) is keyboard-first and dense; Mobile (`< 768px`) is touch-first with generous tap targets, swipe gestures, and zero keyboard-only copy.
4. **Accessible contrast by construction:** Shell Theme colors are normalized and validated for WCAG AA (`>= 4.5:1`) contrast across both Light and Dark modes (enforced by automated tests in `tests/shell-themes.test.ts`).

---

## 2. Colors, Tone Tiers & Shell Themes

All semantic tokens live in `src/client/index.css` and are dynamically augmented by `computeShellThemeVars()` in `src/shared/shell-themes.ts`. Never hardcode hex values for themed UI chrome or canvas surfaces; always reference CSS variables.

### 2.1 Canvas & Surface Tokens

| Token | Light Default | Dark Default | Role |
| --- | --- | --- | --- |
| `--bg-canvas` | `#ffffff` | `#1a1d21` | Primary Reading Canvas & Settings Canvas background |
| `--bg-chrome` | `#f3f5f8` | `#1f2328` | Muted card headers, toolbar tracks, inline code blocks |
| `--bg-surface` | `#ffffff` | `#22252a` | Elevated cards, Popovers, Dialogs, Menus |
| `--bg-hover` | `#eaeff5` | `#292d34` | Interactive row and button hover fill |
| `--bg-selected` | `#ebf2ff` | `rgba(91,147,255,0.16)` | Selected article / active highlight (tinted by active Shell Theme) |
| `--bg-active-row` | `#f6f9ff` | `#21262e` | Focused row surface in Stream Layouts |

### 2.2 Text & Border Tokens

| Token | Light Default | Dark Default | Role |
| --- | --- | --- | --- |
| `--text-primary` | `#141923` | `#e8ecf4` | Headings, unread article titles, primary labels |
| `--text-secondary` | `#374151` | `#c2cada` | Body excerpts, secondary controls, descriptions |
| `--text-muted` | `#5d687a` | `#8c97ab` | Timestamps, metadata, inactive icons |
| `--text-read` | `#6b7688` | `#7c879b` | Read article titles in Stream Layouts |
| `--border` | `#e2e7ee` | `#2e3239` | Default hairline borders and row dividers |
| `--border-strong` | `#cdd5e0` | `#3e434d` | Input outlines, Popover & Dialog borders |

### 2.3 Semantic & Accent Tokens

| Token | Light Default | Dark Default | Role |
| --- | --- | --- | --- |
| `--accent` | `#1a56db`* | `#5b93ff`* | Primary CTA, active selection bars, links, active view icons |
| `--accent-hover` | `#1444b0`* | `#7aa8ff`* | Primary CTA hover state |
| `--accent-subtle` | `rgba(26,86,219,0.1)`* | `rgba(91,147,255,0.16)`* | Stream Header Unread Badge, tinted active pills |
| `--star` | `#d97706` | `#f59e0b` | Starred indicator |
| `--danger` | `#dc2626` | `#f87171` | Destructive actions and feed fetch error states |
| `--kbd-bg` / `--kbd-border` | `#eef1f6` / `#d0d7e2` | `#262a31` / `#3e434d` | Keycap surface and 2px bottom-edge border |

\* Dynamically derived from the active Shell Theme's **Selected items** color so Canvas highlights stay harmonious with the outer Chrome.

### 2.4 Three-Color Shell Theme System

Wellspring uses a 3-color Shell Theme model (`src/shared/shell-themes.ts`), defaulting to **Twilight** (`#4C64A6` / `#71A3D1` / `#1D3F5E`) with **Window gradient** enabled across all 10 built-in presets:

1. **System navigation (`systemNav`):** Drives `--shell-frame-bg` (Outer Frame), `--shell-sidebar-bg` (Sidebar base hue), and the primary radial stop of `--shell-frame-bg-image`.
2. **Selected items (`selectedItem`):** Drives `--shell-sidebar-selected-bg`, `--shell-brand-bg`, and the Canvas `--accent` / `--accent-subtle` / `--bg-selected` family. Text inside selected Sidebar rows uses `--shell-sidebar-selected-text` (automatically contrast-checked).
3. **Notifications (`notifications`):** Drives `--shell-notif-bg` and `--shell-notif-text` for Nav Rail unread dots/counts and Sidebar Unread Badge pills.
4. **Window gradient (`windowGradient`):** Layers a centered `radial-gradient` over a `45deg conic-gradient` across Top Bar & Nav Rail.
5. **Darker sidebar (`darkerSidebar`):** Light Mode only. Toggles between a deeper tinted Sidebar (`true`) and a softer translucent wash (`false`).

---

## 3. Typography & Reading Prose

Fonts are loaded in `index.html` and configured in `src/client/index.css`:

- **UI Sans:** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (weights `400`, `500`, `600`, `700`)
- **Reading Serif (`.article-prose.font-serif-reader`):** `'Newsreader', Georgia, 'Times New Roman', serif` (weights `400`, `600`, italic `400`)
- **Monospace (`kbd`, `pre`, `code`):** `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` (weights `400`, `500`)

### 3.1 UI Type Scale

| Role | Size / Weight | Tracking / Features | Usage |
| --- | --- | --- | --- |
| Article Title (Modal / Expanded) | `24px` (`text-2xl`) / `600` | `tracking-tight` | Primary article headline |
| Stream Header (`h1`) | `15px` mobile, `16px` `sm+` / `600` | `tracking-tight truncate` | Active Stream, Folder, Feed, or Settings title |
| Card / Section Title (`h2`) | `14px` (`text-sm`) / `600` | `tracking-tight` | Settings & Design System section headers |
| Sidebar & List Label | `13px` / `500` (`600` unread/active) | — | Folders, Feeds, nav items |
| Compact Controls & Copy | `12px` (`text-xs`) / `400–500` | — | Buttons, inputs, helper text, menus |
| Metadata & Unread Badges | `11px` / `600` | `tabular-nums` | Unread counts, timestamps, plan badges |
| Monospace / Keycap | `11.5–12px` / `500` | `font-mono` | Keycaps, API routes, token names |

### 3.2 Article Reading Prose (`.article-prose`)

- Line height: `1.7` (Sans) / `1.75` (`.font-serif-reader`).
- Blockquote: `border-left: 3px solid var(--accent)` with `--text-secondary` text.
- Links: `var(--accent)` with `text-underline-offset: 2px`, shifting to `var(--accent-hover)` on hover.
- Code blocks (`pre`) & inline `code`: `--bg-chrome` background, `1px solid var(--border)` on blocks, `JetBrains Mono`.
- Media bounds: Images and video clamp to `max-width: min(100%, 720px)` and `max-height: min(65vh, 540px)` with `width: auto; height: auto; object-fit: contain; border-radius: 6px;`.
- Tables: Horizontally scrollable (`overflow-x: auto`) with `--bg-chrome` header cells.

---

## 4. Iconography, Identity & Density

### 4.1 Optical Stroke Invariant

All icons come from `lucide-react`. Global CSS in `src/client/index.css` enforces uniform line weight across every icon size:

- `svg.lucide { stroke-width: 1.6px; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }`
- Primitives enforce `vector-effect: non-scaling-stroke`.

Standard icon sizes:
- `14px` (`w-3.5 h-3.5`): Inline chips, small action buttons, Stream Header secondary buttons.
- `16px` (`w-4 h-4`): Desktop Sidebar rows, Stream List row actions, toolbar icons.
- `18px` (`w-[18px] h-[18px]`): Stream Header leading icons, Nav Rail action buttons, mobile Sidebar icons.
- `19–20px` (`w-[19px]` / `w-5`): Nav Rail primary stack icons, Mobile Mode primary touch buttons.
- `24px` (`w-6 h-6`): Empty states and marketing highlights.

### 4.2 Folder Emojis & Feed Favicons

- **Folders:** Optionally store a Unicode emoji (`folders.icon`). When set, the emoji **replaces** the Lucide `<Folder />` / `<FolderOpen />` icon in the Sidebar, Stream Header, and Command Palette. When `null`, the default Lucide folder icon renders. Full searchable Unicode selection is provided by `FolderEmojiPicker.tsx` (lazy-loaded `emojibase-data`).
- **Feeds:** Render their cached favicon (`sub.iconUrl`, `rounded-sm object-cover`) in the Sidebar (`16×16`), Stream Header (`18×18`), and Library Settings, falling back gracefully to `<Rss />` when missing or if the image fails to load.

### 4.3 Radius & Touch Ergonomics

- **Radius scale:** `4px` (`rounded` — pills, Keycaps), `6px` (`rounded-md` — buttons, rows, segmented tracks), `8px` (`rounded-lg` — Workspace Frame, inputs, primary CTAs), `12px` (`rounded-xl` — cards, Popovers, Dialogs).
- **Touch targets (`@media (pointer: coarse)` inside `@layer components`):**
  - `.touch-icon-btn` → `min-width: 40px; min-height: 40px;`
  - `.touch-action-btn` → `min-height: 40px;`
  - `.touch-row` → `min-height: 44px;`

---

## 5. Controls & Inputs

- **Button hierarchy:**
  1. **Primary CTA:** Solid `var(--accent)` background, white text, `rounded-lg`, `hover:opacity-90`.
  2. **Secondary / Outline:** Transparent/`--bg-canvas`, `1px solid var(--border-strong)`, `hover:bg-[var(--bg-hover)]`.
  3. **Accent Subtle:** `--accent-subtle` fill with `--accent` text for active toggles or contextual pills.
  4. **Ghost Icon:** Transparent fill, `--text-muted` / `--text-secondary`, `hover:bg-[var(--bg-hover)]`.
  5. **Destructive:** `--danger` text (or hover tint to `--danger`) with confirmation before irreversible actions.
  6. **Disabled / Loading:** `opacity-50 cursor-not-allowed`, paired with `<Loader2 className="animate-spin" />` when async.
- **Segmented Controls:** Track uses `--bg-chrome` with `1px solid var(--border)` and `p-0.5 rounded-md`; active segment elevates to `--bg-surface` with `--text-primary` or `--accent`. Used for **Filter Switcher** (`Unread / All`), **Layout Switcher** (`1–5`), and Settings sub-tabs.
- **Form Inputs & Selects:** `h-9` (or `h-8` inside compact Popovers), `--bg-canvas` fill, `1px solid var(--border-strong)`, `rounded-lg`, `text-xs`, focused outline tinted with `var(--accent)` when inline-editing.
- **Keycaps (`<kbd>`):** Styled inside `@layer base` with `JetBrains Mono`, `--kbd-bg`, `--kbd-border`, and `border-bottom-width: 2px`. **Always hidden below `md` (`768px`)** so Mobile Mode never displays keyboard-only hints.

---

## 6. Components & Patterns

- **Unread Badge:** Tabular counter (`tabular-nums`). In the Stream Header: `--accent-subtle` fill with `--accent` text. In the Sidebar: hovering reveals a one-click `CheckCheck` mark-all-read action. In the Nav Rail: `--shell-notif-bg` dot or compact pill with `--shell-frame-bg` halo ring.
- **Stream Article Row (List Layout):** Unread rows use `font-semibold` and `--text-primary`; read rows use `font-normal` and `--text-read`. Selected/expanded rows use a `3px solid var(--accent)` left border and `--bg-active-row` background.
- **Popovers (`data-ui-group="overlay"`):** Fixed-position viewport-clamped floating surfaces (never clipped by `overflow-hidden` cards), anchored to trigger, dismissed on outside click or `Escape` without closing parent pages.
- **Dialogs & Drawers:** Centered Dialogs (`modal-panel-enter`) or edge-sliding Mobile Drawer (`drawer-slide-enter`) over a dimmed backdrop (`bg-black/50`, `modal-backdrop-enter`).
- **Status Banners:** Slim contextual bars directly beneath the Stream Header for Demo Mode or Offline state.
- **Toasts (`ToastStack`):** Bottom-right non-blocking stack (`toast-enter`) supporting optional inline action buttons (e.g., *Undo* after Mark All Read).
- **Empty States:** Centered, concise copy explaining why the view is empty and offering the primary next action.

---

## 7. Shell, Layout & Motion

### 7.1 Two-Tier App Shell Anatomy

- **Top Bar (`h-11`):** Full-width outer Chrome bar holding Sidebar collapse toggle, centered Command Palette trigger (`⌘K`), and Admin/Help icons.
- **Nav Rail (`w-[68px]`, Desktop `md+` only):** Leftmost vertical navigation for primary destinations (*Home*, *Feeds*, *Starred*, *Later*, *Rules*, dev-only *Design*) plus bottom *Add Feed*, *Settings (`⌘,`)*, and *Account Menu*.
- **Workspace Frame (`rounded-[8px]` on `md+`):** Inner bordered workspace containing the translucent **Sidebar (`w-64` / `16rem`)** and the active **Main Area** (`h-12` **Stream Header** + scrollable **Reading Canvas**).
- **Navigation rule:** Views embedded inside the Workspace Frame (Settings, Public Profile when signed in, Design System) do **not** render desktop "Back to reader" buttons—the persistent Nav Rail handles primary navigation. Mobile (`< 768px`) keeps a leading back arrow in the Stream Header.

### 7.2 Motion System

All directional motion uses a crisp deceleration curve: `cubic-bezier(0.22, 1, 0.36, 1)`.

| Utility / Pattern | Duration | Behavior |
| --- | --- | --- |
| `.view-transition-enter` / `.modal-backdrop-enter` | `160ms` | Subtle fade + `5px` lift for stream/view changes and backdrops |
| `.toast-enter` | `180ms` | Fade + `8px` upward slide for Toast notifications |
| `.modal-panel-enter` / `.page-transition-enter` | `200ms` | Fade + gentle scale/rise for Dialogs, Popovers, and page mounts |
| `.drawer-slide-enter` / `.accordion-grid` | `200ms` | Mobile Drawer horizontal slide; CSS Grid `0fr → 1fr` folder Disclosure |
| `.article-pane-next/prev` / `.article-swipe-next/prev` | `210ms` | Vertical or horizontal article navigation transitions |
| `.sidebar-collapse-shell` | `220ms` | Desktop Sidebar width (`16rem → 0`), opacity, and `-18px` slide |

Every keyframe animation and layout transition is disabled automatically under `@media (prefers-reduced-motion: reduce)`.

### 7.3 Tailwind CSS v4 Cascade Invariants

- Base element rules (`kbd`) **must** live inside `@layer base`.
- Reusable utility/component helpers (`.touch-icon-btn`, `.touch-action-btn`, `.touch-row`, `.sidebar-collapse-shell`) **must** live inside `@layer components` so responsive Tailwind utilities (`hidden`, `md:hidden`, `md:inline-flex`) always override them cleanly.
