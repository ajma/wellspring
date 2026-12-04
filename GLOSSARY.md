# Wellspring Reader

A multi-user RSS reader where readers subscribe to syndicated feeds, organize and filter incoming articles, extract full-text content, and sync across web and third-party apps.

## Language

### Content & Organization

**Feed**:
A syndicated content source (RSS, Atom, or JSON Feed) shared globally across all readers who follow it, or a private email-backed feed powered by a Newsletter Inbox.
_Avoid_: Channel, source, site

**Newsletter Inbox**:
A private, dedicated Wellspring email address (`nl-*@…`) owned by a Pro Reader that converts incoming email newsletters directly into Articles inside a dedicated Feed.
_Avoid_: Mail drop, email feed, alias box

**Subscription**:
A reader's personal relationship to a Feed, carrying their custom title, folder placement, auto-extraction preference, and read watermark.
_Avoid_: Follow, feed entry

**Article**:
An individual published entry belonging to a Feed, stored once globally and shared across all subscribers.
_Avoid_: Post, item, story, entry

**Folder**:
A reader-defined group used to organize Subscriptions in the sidebar and read them together as a single Stream.
_Avoid_: Category, group, collection

**Tag**:
A reader-defined label applied manually or via a Rule to individual Articles across any Feed.
_Avoid_: Label, keyword

**Stream**:
Any navigable list of Articles currently open in the reader—such as All Articles, a Folder, a Feed, a Tag, Starred, Read Later, or a Smart Stream.
_Avoid_: View, timeline, inbox

### Reading & Extraction

**Article Extractor**:
The capability that fetches an Article's original web page and strips navigation and clutter to produce clean full-text reading content.
_Avoid_: Mobilizer, scraper, readability parser

**Extraction**:
A single invocation of the Article Extractor to load full-text content for an Article.
_Avoid_: Mobilization, scrape

**Read Watermark**:
A per-Subscription timestamp marking all Articles published at or before that moment as effectively read without recording individual read flags.
_Avoid_: Bulk read flag, read cursor

**Starred**:
A reader's collection of Articles marked as favorites for long-term reference.
_Avoid_: Liked, favorited

**Read Later**:
A reader's personal queue of Articles set aside to finish reading later.
_Avoid_: Bookmarked, saved queue

**Muted**:
An Article hidden from normal reading Streams for a specific reader, typically by a Rule.
_Avoid_: Blocked, silenced, hidden

### Search, Automation & Discovery

**Smart Stream**:
A saved full-text search pinned in the sidebar that continuously surfaces matching Articles across the reader's Subscriptions.
_Avoid_: Saved search, filter stream

**Rule**:
A reader-defined automation that matches incoming Articles by criteria and applies actions such as tagging, starring, marking read, or muting.
_Avoid_: Filter, workflow, trigger

**Popular Articles**:
Articles ranked across the Wellspring community by aggregate reading engagement such as active reading time, stars, and extractions.
_Avoid_: Trending posts, top stories

**Suggested Sites**:
Feeds recommended to a reader based on community engagement across Feeds they do not yet subscribe to.
_Avoid_: Recommended feeds, discover list

### Accounts & Plans

**Reader**:
A person with a Wellspring account who subscribes to Feeds and reads Articles.
_Avoid_: Member, customer, subscriber

**Archive Window**:
The lookback period of historical Articles visible in a Reader's Streams based on their Plan, enforced non-destructively at read time.
_Avoid_: Retention policy, pruning window

**Plan**:
A Reader's subscription tier (Free, Plus, or Pro) governing caps on Feeds, Folders, Tags, Rules, daily Extractions, polling cadence, and Archive Window.
_Avoid_: Tier, package, membership

**Dormant Reader**:
A Reader who has not been active recently, causing Feeds subscribed exclusively by dormant readers to poll at reduced frequency until someone returns.
_Avoid_: Inactive user, churned account

### App Shell & Regions

**App Shell**:
The persistent outer layout framing the authenticated reader, composed of the Top Bar, Nav Rail, and Workspace Frame.
_Avoid_: Chrome wrapper, app frame, outer container

**Outer Frame**:
The darkest background surface shared by the Top Bar, Nav Rail, and the narrow bezel surrounding the Workspace Frame.
_Avoid_: Dark border, shell backdrop, gutter

**Top Bar**:
The full-width horizontal strip at the top of the App Shell containing the sidebar toggle, Global Search Bar, and global utility triggers.
_Avoid_: Header, title bar, global header, navbar

**Nav Rail**:
The narrow vertical bar along the far-left edge of the desktop App Shell holding the brand emblem, top-level destination buttons, quick add, settings, and Account Menu trigger.
_Avoid_: Left navbar, icon bar, rail sidebar, primary sidebar

**Rail Button**:
An icon-and-label destination control inside the Nav Rail, optionally displaying an unread dot or count badge.
_Avoid_: Nav tab, rail item, side icon

**Workspace Frame**:
The rounded inner container nestled inside the Outer Frame that houses the Sidebar and Main Area side by side.
_Avoid_: Workspace card, inner shell, main wrapper

**Sidebar**:
The collapsible navigation column on the left side of the Workspace Frame displaying the Sidebar Header, feed filters, All Articles, Folders, Subscriptions, Smart Streams, and Tags.
_Avoid_: Channel list, feed tree, left panel, drawer (on desktop)

**Sidebar Header**:
The fixed top strip of the Sidebar showing the Wellspring title, Plan badge, and quick-create controls, aligned horizontally with the Stream Header.
_Avoid_: Sidebar top bar, brand header

**Mobile Drawer**:
The slide-over presentation of the Sidebar used on mobile viewports (`< 768px`) over a dimmed backdrop, including core destinations and account actions normally held in the Nav Rail.
_Avoid_: Mobile menu, hamburger panel, side sheet

**Main Area**:
The right-hand column of the Workspace Frame containing the Stream Header, any Status Banner, and the Reading Canvas.
_Avoid_: Content column, right pane, primary view

**Stream Header**:
The fixed bar at the top of the Main Area showing the active Stream title, unread count, and stream-scoped controls (filter, sort, layout switcher, auto-extract, refresh, mark all read).
_Avoid_: Top bar, sub-header, toolbar, stream bar

**Reading Canvas**:
The scrollable main surface beneath the Stream Header that renders the Dashboard or the active Stream Layout.
_Avoid_: Feed area, article container, body pane

**Status Banner**:
A slim full-width strip rendered directly beneath the Stream Header to communicate temporary session states such as Interactive Demo mode or Offline status.
_Avoid_: Alert bar, notice strip, info ribbon

### Stream Layouts & Article Surfaces

**Stream Layout**:
The presentation mode used to browse and read Articles inside a Stream: List, Expanded, Column, Card, or Magazine.
_Avoid_: View, view mode, display style

**List Layout**:
A dense single-row-per-Article layout where clicking an Article expands its full body inline as an accordion.
_Avoid_: Compact view, headline view, title list

**Expanded Layout**:
A continuous vertical stream rendering each Article's full content directly inline without requiring a click to open.
_Avoid_: Full view, river view, blog layout

**Column Layout**:
A desktop-only split-pane layout pairing a resizable Article List on the left with a persistent Reading Pane on the right.
_Avoid_: Three-pane view, split view, master-detail

**Card Layout**:
A multi-column visual grid of Article Cards highlighting lead imagery, excerpts, and quick actions.
_Avoid_: Grid view, gallery view, tile view

**Magazine Layout**:
A single-column editorial list pairing each Article's headline and excerpt with a side thumbnail.
_Avoid_: Editorial view, thumbnail list

**Article List**:
The scrollable sequence of Article Rows or Cards inside a Stream Layout (including the middle list column in Column Layout).
_Avoid_: Feed list, item list, inbox list

**Reading Pane**:
The dedicated right-hand reading surface in Column Layout that displays the selected Article's full content alongside the Article List.
_Avoid_: Preview pane, detail panel, reader column

**Article Row**:
A single horizontal entry representing an Article in List, Column, or Magazine Layout.
_Avoid_: List item, post row, feed entry

**Article Card**:
A bounded tile representing an Article in Card Layout or on the Dashboard.
_Avoid_: Post card, story tile, grid item

**Article Modal**:
The focused overlay dialog used to read an Article in full from Card, Magazine, or Dashboard surfaces, and fullscreen on mobile with horizontal swipe navigation.
_Avoid_: Reader overlay, article popup, article sheet

**Article Body**:
The formatted reading surface inside an expanded row, Reading Pane, or Article Modal containing sanitized prose, media, and extracted full-text content.
_Avoid_: Article prose, content renderer, reader body

**Article Action Bar**:
The row of per-Article controls for marking read/unread, starring, saving to Read Later, toggling Extraction, tagging, and opening the original link.
_Avoid_: Action strip, article toolbar, footer icons

### Controls, Overlays & Micro-Components

**Global Search Bar**:
The persistent translucent search trigger centered in the Top Bar that opens the Command Palette and displays any active search query with save and clear controls.
_Avoid_: Search input, top search, omnibox

**Command Palette**:
The keyboard-driven `Cmd/Ctrl+K` modal for searching Articles, jumping to any Stream, and triggering quick actions.
_Avoid_: Quick access modal, search popup, launcher

**Account Menu**:
The upward popover anchored to the user avatar in the Nav Rail providing access to Preferences, Plans & Pricing, Keyboard Shortcuts, Admin Console, and Sign out.
_Avoid_: Profile dropdown, user menu, avatar popup

**Tag Picker**:
The small modal or popover used to apply, remove, or create Tags on a single Article.
_Avoid_: Tag dialog, label menu

**Filter Switcher**:
A two-segment toggle switching between `Unread` and `All`, used both in the Sidebar for Feeds and in the Stream Header for Articles.
_Avoid_: Unread toggle, pill filter

**Layout Switcher**:
The five-icon segmented control in the Stream Header used to switch between List, Expanded, Column, Card, and Magazine Layouts.
_Avoid_: View bar, mode toggle

**Mobile Controls Strip**:
The collapsible secondary strip below the Stream Header on mobile (toggled by the eye icon) housing Filter, Sort, and Layout controls.
_Avoid_: Mobile toolbar, filter drawer

**Unread Badge**:
A tabular unread counter displayed beside a Stream, Folder, or Feed; in the Sidebar, hovering it reveals a one-click mark-all-read action.
_Avoid_: Count pill, notification number

**Toast**:
A brief non-blocking confirmation message stacked in the corner of the viewport, optionally offering an inline action such as Undo.
_Avoid_: Snackbar, flash message, alert popup

**Tooltip**:
A fine-pointer hover label rendered above a control, automatically splitting any trailing keyboard shortcut into a styled Keycap.
_Avoid_: Hover card, title hint

**Keycap**:
A monospace badge representing a single keyboard key or shortcut chord, hidden on mobile viewports.
_Avoid_: Shortcut pill, kbd tag, hotkey chip

### Dialogs & Standalone Pages

**Dashboard**:
The authenticated Reader's home overview inside the Reading Canvas featuring highlights, Popular Articles, and Suggested Sites.
_Avoid_: Home feed, overview page, discover tab

**Add Feed Dialog**:
The modal workflow for subscribing to a Feed URL, importing OPML, or picking from starter recommendations.
_Avoid_: Subscribe popup, new feed modal

**Rules Dialog**:
The modal for creating, editing, reordering, and running automation Rules.
_Avoid_: Filters modal, automation popup

**Shortcuts Dialog**:
The reference modal listing all keyboard shortcuts and navigation chords (`?`).
_Avoid_: Help modal, hotkeys sheet

**Confirm Dialog**:
A blocking confirmation modal for high-impact actions such as marking a large batch of Articles read.
_Avoid_: Alert modal, warning prompt

**Settings Page**:
The Preferences workspace (`/settings`) rendered inside the Workspace Frame, pairing a Settings Sidebar with panels for reading defaults, theme, account profile, OPML import/export, offline sync, and Fever API access.
_Avoid_: Prefs modal, options page

**Public Profile Page**:
A Reader's shareable public page (`/u/:handle`) listing their curated public Feeds, rendered inside the Workspace Frame when signed in and standalone for signed-out visitors.
_Avoid_: User page, bio page

**Admin Console**:
The staff-only full-page dashboard (`/admin`) for inspecting Readers, Feeds, Telemetry, Costs, and operational configuration.
_Avoid_: Admin panel, backoffice

### Design & Interaction Vocabulary

**Chrome**:
Framing and navigation surfaces surrounding content, specifically the Top Bar, Nav Rail, and Sidebar.
_Avoid_: Background, shell UI

**Canvas**:
Primary content-reading surfaces where Articles and pages live, specifically the Reading Canvas and Article Body.
_Avoid_: Background, main box

**Tone Tiers**:
The four visual elevation levels of the interface: Outer Frame (darkest), Sidebar surface (less darker), Canvas (light or dark reading surface), and Elevated Surface (popovers, menus, dialogs).
_Avoid_: Dark gray, darker blue

**Popover**:
A small floating surface anchored to its trigger without a dimmed backdrop, such as the Account Menu.
_Avoid_: Popup, modal, dropdown

**Dialog**:
A centered overlay rendered over a dimmed backdrop that traps focus until completed or dismissed, such as the Command Palette or Add Feed Dialog.
_Avoid_: Popup, alert box

**Drawer**:
A panel that slides in from a viewport edge over a dimmed backdrop, such as the Mobile Drawer.
_Avoid_: Slide menu, side modal

**Disclosure**:
An inline expand-or-collapse control that reveals nested content in place, such as a Folder branch in the Sidebar or an expanded Article Row in List Layout.
_Avoid_: Dropdown, accordion box

**Segmented Control**:
A compact pill group holding mutually exclusive choices, such as a Filter Switcher or Layout Switcher.
_Avoid_: Tabs, button bar

**Desktop Mode**:
The viewport experience at `>= 768px` featuring the persistent Nav Rail and Sidebar, hover-reveal actions, Keycaps, and Column Layout.
_Avoid_: Large screen, web view

**Mobile Mode**:
The touch-first viewport experience below `768px` featuring the Mobile Drawer, `>= 40–44px` touch targets, swipe gestures, and hidden Keycaps.
_Avoid_: Small screen, phone layout

**Shortcut**:
A single key or modifier combination that triggers an immediate action, such as `r` or `Cmd/Ctrl+K`.
_Avoid_: Hotkey

**Chord**:
A two-key sequential shortcut where the first key arms a navigation prefix, such as `g` then `s` for Starred.
_Avoid_: Combo, key sequence

**Empty State**:
The purposeful message and next-step action displayed when a Stream, Folder, or search returns no Articles.
_Avoid_: Blank screen, zero state

**Skeleton**:
Low-contrast placeholder shapes displayed while initial content loads.
_Avoid_: Spinner, loading box
