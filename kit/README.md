# Buzz UI kit

Status: current  
Owner: Black 4 platform  
Updated: 2026-12-18

Buzz owns interaction and geometry. Black 4 identifies the work. Start with
[Buzz’s published plugin UI guide](https://github.com/block/buzz-app/blob/main/docs/plugin-authoring-guide.md#ui)
and [PluginUi](https://github.com/block/buzz-app/blob/main/src/features/plugin-ui/contract.ts).
Use the [design system](https://github.com/block/buzz-app/blob/main/src/shared/design-system/DESIGN.md)
and its viewer (`bin/just design` in Buzz) for component choice, keyboard behavior,
states and themes. The external plugin API defines what we can depend on.

## Start a screen

Call `bindBuzzUi(ctx)` at plugin startup. The kit reads the optional service
through Cordis, so old hosts can still start. Create the kit once alongside
your screen component. For example, a settings section can be this small.

```js
const React = ctx.react;
const h = React.createElement;
const { Group, SwitchRow } = buzzUi(React);
function Notifications({ enabled, change }) {
  return h(Group, null,
    h(SwitchRow, { label: "Notifications", checked: enabled, onCheckedChange: change }));
}
```

| Need | Reach for |
| --- | --- |
| Page | One page title, host header and native navigation tabs. Pages own padding and scroll. |
| Panel, chat sheet, sidebar card or Settings destination | Render the body inside Buzz’s surface. Leave host navigation, close, move, overlays and theme to Buzz. |
| Action, menu, text or selection | Kit adapters for Button, IconButton, Menu, Input, Field, Select, SearchField, Tabs and RadioGroup. Preserve accessible names and disabled states. |
| Sidebar flyout | Use the same NavItem as adjacent destinations, with a trailing right chevron. Check icon and label alignment, row height, and the full row hit area against neighboring rows on screen. |
| Review list | NavigationItem with rich content. Keep bulk selection outside the open action. |
| Modal or hint | Host Dialog, AlertDialog for confirmation, Popover for short forms and the control’s own title for tooltips. Use Cancel first. |
| Loading, empty or transient result | LoadingRegion, EmptyState with its next action, or Buzz’s toast when supported. Keep durable errors beside the work. |

## The rules

1. **Use the host through the kit.** Outside [buzz-ui.js](buzz-ui.js) write no
   `className`, `style`, raw control, overlay or separate theme. Check the public
   props before adding a part. Pass callbacks in Buzz’s format and check each
   optional member before use. Register new uses in [the API contract](../canary/contract.json).
2. **Keep gaps local.** Compose host controls first. For layout use the documented
   `ui-card`, panel inset, spacing and [core token roles](https://github.com/block/buzz-app/blob/main/src/shared/design-system/tokens/registry.ts).
   Add no dependency on private classes, selectors, CSS modules or copied artwork.
   Existing compatibility code covers missing services and unsupported behavior
   such as DOM refs, links, shortcuts and rich chips. Keep a fallback inside the
   kit, explain its need in the PR and test both paths. Retire it when supported.
3. **Lay settings out the way Buzz's Settings screens are laid out.** Use a
   `SectionTitle` above a `Group` (the rounded card). Each `Row` has a title
   and an optional one-line description on the left, and its control on the
   right. Within a card, use `SwitchRow` for on and off, `Pill` for a choice
   and `Input` for short text. Use `TextField` below the cards for long text.
   Use `Stack` between sections and `Actions` for a row of buttons, with
   `prominent` for the one primary action.
4. **Use Buzz's words.** Say "Thinking", not "effort", and "Instructions", not
   "system prompt". Labels are short nouns. Descriptions are one plain line.
   Don't put explanatory paragraphs on a screen.
5. **Put the brand on the work.** Use the [official mark](https://black4.ai/brand/black4-mark-white.svg)
   only at discovery and sign-in. Keep individual pages, tabs, agent cards and
   review destinations free of the Black 4 logo. Use functional glyphs for page
   icons and text to identify Black 4 targets. A named tool may carry a quiet
   “by Black 4”. Keep routine actions short. Use `ui.brandBlue` (`#2F6FD0`) for
   our selected outlines, map connections, meters, charts and website-style
   bricks. Use theme-aware ink and gray for words, structure and inactive states.
   A filled brick is complete, an outline is running, ink needs attention and a
   short gray brick has yet to run. Keep failure and danger cues. Include words
   or numbers alongside colour. Preserve actual provider marks and customer work.
   Keep Buzz’s buttons, focus rings, type, spacing, corner radii and motion intact.
6. **Show every setting.** Put no setting behind an "Advanced" section. If a
   choice matters, it gets a row.
7. **Check it on screen.** A test can't see the result. Before shipping a new
   or changed screen, put a screenshot of it next to Buzz's own Settings in
   light and dark. Check narrow and full widths, keyboard order, Escape and
   focus return. Exercise pending, empty, error and disabled states. Distinguish
   sample data from staging evidence.

## The parts

| Part | Buzz component | Use |
| --- | --- | --- |
| `SectionTitle` | `Header` (`InlineHeader`) | A section's title above its card. |
| `Group` | `SettingsGroup` | The rounded card. Every child is a row. |
| `Row` | `PreferenceRow` | Title, description, control on the right. |
| `SwitchRow` / `Switch` | `SwitchPreferenceRow` / `Switch` | On and off. |
| `Pill` | `Select` (compact) | A choice. Options: `{ id, label, detail?, unavailable? }`. |
| `Button` | `Button` | `variant` prominent, subtle, outline, destructive, ghost or link; `size` sm, md or text; `shape` capsule or control; `loading`; `href` for links. |
| `Input` | `Input` | Short text; `controlSize`, `width`. |
| `TextField` | `Field` + `Textarea` | Long text with a label, description and error. |
| `Columns` | Agents page card grid tracks | Responsive columns for titled groups. |
| `Stack`, `Actions` | Buzz's Settings layout | Space between sections (`gap` 4) or fields (`gap` 2), and a row of buttons. |
| `Note`, `ErrorLine`, `Status`, `Spinner`, `Value`, `Alert`, `Code` | Buzz's own lines | A muted note, an error, progress, a read-only value, a broken state and a code. |
| `Header` | `Header` | A settings card's or page's title, with eyebrow, subtitle and actions (GitHub's, Claude's cards). |
| `Column` | Builderlab's sign-in | Lines and one button, left-aligned. |
| `PanelHeader`, `IconButton` | `PanelHeader`, `IconButton` (ghost) | A page's or drill-in's bar: back, title, actions. Also a channel launcher. |
| `Page`, `Subview`, `PanelBody`, `Toolbar`, `Fill` | `Panel` and Shared notes' page; `PanelSubview` | A dock page's surface; a drill-in whose bar stays put; a panel's inset body; a bar above a body; an embedded browser's space. |
| `NavItem`, `CountBadge`, `Dot`, `Badge` | `NavigationItem`, `CountBadge`, Activity's unread dot, `Badge` | A row that opens something; a count; something waiting without a count; a metadata pill (`neutral` or `success`). |
| `SearchField` | `SearchField` (`InputGroup`) | Search icon, native search input and clear button. |
| `BoardWorkspace`, `BoardColumns`, `BoardColumn`, `BoardCard` | Buzz's inset/panel surfaces and `NavigationCard` | A four-column Kanban board beside a card inspector, with raised cards and column counts. `BoardCard` also draws as one line (`compact`), with a Checkbox before it (`lead`) and controls under it (`below`). |
| `EmptyState`, `Failure`, `Notice` | `EmptyState`, relay-staff's failure, `.notice` | Nothing here; something broke (with Retry); something needs a person. |
| `Tabs`, `Disclosure` | `Tabs` (panel), `Accordion` (form) | Pick one of a few items (`fit`: each as wide as its words, for four in a narrow list); a section that opens. |
| `OneTimeCode`, `CodeColumn` | Pairing's code | A code to confirm elsewhere, with its Copy button. |
| `LinkChip` | `InlineChip` (link) | A link renderer's chip in a message. |
| `Chip`, `ChipRow`, `Glyph` | `ValueChip` | A short read-only value (a stake, a fact), with an optional 12px mark; one icon alone. |
| `DiffText` | Diffs' card and insert/delete fills (`bundled/diffs`) | A word diff: added words on the insert tint, removed words struck through on the delete tint. Never red text. |
| `ChangeTable` | Diffs' card | Fields before and after: each row's label, Now and After; unchanged rows read once, quietly. |
| `MediaPair`, `Frame` | Diffs' card and `.preview` | Before and after images; the finished work as a page in a bounded frame. |
| `DecisionBar`, `DecisionCard` | Activity's toolbar border, at the bottom; full-width message card | The bar under a panel's body (status line + actions); a full-sized in-chat decision card with header strip, work body and inline `DecisionBar`. |
| `Skeleton` | (Buzz has none) inset bars in the real layout | Loading, without a spinner in place of the content. |
| `Checkbox` | `Checkbox` | A checkbox the row names. |
| `ChoiceCards` | `RadioGroup` + `Radio` (variant `card`) | One choice among a few, each a card with a title and one line (who an agent works for). |
| `SelectRow`, `ListGroup`, `Split` | Activity's `MessageListRow` in a `NavigationCard`; Inbox's workspace | A list row with an optional Checkbox beside it; a titled list; the list beside the preview. |
| `MessageCard`, `NumberStrip`, `MessageNote`, `MessageRow`, `Surface` | Diffs' `DiffMessage` card | One card under a message, its rows; a panel surface that knows it has focus. |
| `AvatarCell` | `MessageRow`'s avatar column | A table cell's identity: the avatar beside its lines, never wrapped above them. |
| `Title`, `Heading`, `Paragraph`, `Caption`, `Strong`, `Lines`, `Line`, `Pre` | Buzz's type roles | Page title, section heading, body, muted small text, a row's emphasised line, stacked lines, a status or alert line, pre-formatted text. |
| `AgentBrowse`, `AgentGrid`, `AgentCard`, `CardMark` | Agents page (`AgentsPage`, `AgentCard`, the Bestie mark) | A page of agents laid out as Buzz's Agents page: header tab, tabs, the card grid, a mark on a card. |
| `AgentPanel`, `AgentProfile`, `NameInput`, `NameActions`, `AvatarChoices` | The agent panel (`PanelWorkspace`, `AgentDetails`, Change avatar's packs) | An open agent beside the grid: its hero, name editor and avatar choices. |
| `AgentPortrait`, `Menu`, `HeaderTab`, `Picture`, `Glyph` | `AgentPortrait`, `Menu`, navigation `Tabs`, an icon | An agent's picture (pack avatars play); a "…" menu; a panel header's tab; a logo; a glyph. |
| `Hero`, `FlowStrip` | `ProfileHero` (`.hero`, copied) over one of Buzz's backdrop treatments (`--gradient-4`); Attention's sonar rings (`sonar.css`, copied), `AgentPortrait`, `Switch` | A page's opening: a centred title and lede on Buzz's wash; a strip of agents on a dashed path with floating callouts and a Human gate (How Agents Work). |
| `Accordion` | `Accordion` (form) items in a `SettingsGroup` | Several questions in one card, any open. |
| `RosterTable` | Diffs' card, as `ChangeTable` | Column heads in the caption role, a row per entry, each cell a kit part (an agent with its portrait, chips, an action). |
| `InfoCard` (`number`, `lead`, `tone`), `Chip` (`tone`) | Diffs' card; `ValueChip` on Buzz's categorical pairs (`--surface-categorical-*`, `--text-categorical-*`) | A numbered step with a tinted glyph tile; a tinted chip where colour carries meaning. |
| `SignalPill`, `SignalSummary`, `Bricks`, `Callout` | Black 4 blue, ink and gray with website bricks | A state in a word; a list's states as big counts, with `bricks` one for each thing counted, or the bricks alone in a card; the thing that needs this person. Tones: `good`, `attention`, `moving`, `ready`, `bad`, `off`. |
| `CardGrid`, `StatusCard`, `StatusHeader` | Buzz's container radius and panel surface | Cards side by side (two beside a conversation); one thing with its logo, state and action; the same across the top of its page. |
| `Marked`, `RunStrip` | Buzz's avatar status; Buzz has no charts | A picture with its state in the corner; a repeating job's runs as bars to pick from, what didn't happen drawn short. |
| `BarList` | None: Buzz has no charts | One figure split by what it's made of, biggest first, one colour, each with its value in words. |
| `StatTile`, `Figure`, `TrendChart` | None: Buzz has no charts | A number as a card; the one number a page is about; that number by day, with a pointer, arrow keys and a table. A missing day is a gap, never a zero. |

A part takes only variants Buzz styles (`VARIANTS` in the kit). Anything else
draws the default, never an unstyled control.

Pass `{ nativeSelect: true }` to draw dropdowns as the same pill over the
system's own menu, in case Buzz's popup ever misbehaves in a webview.

### Legacy agent artwork and styles

Buzz draws its agent cards and profile with CSS-module classes, which it
renames on every build, so a plugin cannot use them. For those parts the kit
carries Buzz's own rules, word for word, under its own class names
(`b4copy-<file>-<class>`), along with Buzz's avatar packs.
[`copy.mjs`](copy.mjs) lists what is taken from which Buzz file and writes it
into `buzz-ui.js` (`node kit/copy.mjs <block/buzz-app checkout>`, then
`npm run kit`). Change that list, never the copied text. The canary checks
every copied rule and avatar against Buzz each day.

## Using it in a plugin

Buzz runs no build, so each plugin carries its own copy of the kit between two
marker lines:

```js
// ---- buzz-ui kit: stamped from kit/buzz-ui.js by `npm run kit`; edit it there ----
// ---- end buzz-ui kit ----
```

Put the markers in the plugin (or, for the subscription plugins, in
`subscriptions/src/common.js`) and add the file to `STAMPED` in
[`build.mjs`](build.mjs). Run `npm run kit`, then
`const { Group, Row, Pill } = buzzUi(React)`. Edit the kit only in
`kit/buzz-ui.js`. `npm run check` refuses a stale copy.

## When Buzz changes

[The API canary](../canary/check.mjs) inspects the public UI service on the
release, preview and main. It warns on a new member. Adopt it where it fits,
or record why it has no equivalent in `uiDeferred`. Run `node canary/load.mjs <buzz-checkout>` with an installed Buzz checkout to exercise real services,
including selection and keyboard navigation in Reviews.


[`uses.json`](uses.json) lists every Buzz class, data attribute, Tailwind
utility and custom property the kit draws with. A test keeps it complete.
Every day the [Buzz canary](../canary/README.md) (`canary/design.mjs`) checks
each entry against the latest Buzz release, the newest preview and `main`. A
red **Design** step names the entry Buzz dropped. Read how Buzz draws that part
now, change `buzz-ui.js` and `uses.json` to match, run `npm run kit`, and look
at the screen again.

The canary checks names, not pixels. If Buzz restyles a class it kept, the
canary stays green, and our screens change with Buzz's, which is the point.
