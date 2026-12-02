# Wellspring Reader

A multi-user RSS reader where readers subscribe to syndicated feeds, organize and filter incoming articles, extract full-text content, and sync across web and third-party apps.

## Language

### Content & Organization

**Feed**:
A syndicated content source (RSS, Atom, or JSON Feed) shared globally across all readers who follow it.
_Avoid_: Channel, source, site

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
