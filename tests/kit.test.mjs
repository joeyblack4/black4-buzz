// The Buzz UI kit is the one way a Black 4 plugin draws: every plugin's
// copy is current, kit/uses.json (what the Buzz canary checks) lists all of
// what the kit takes from Buzz, and no plugin draws a new control of its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { BEGIN, END, STAMPED, stamp } from "../kit/build.mjs";
import { collect, loadKit } from "../kit/uses.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uses = JSON.parse(read("kit/uses.json"));
/** A className or style, or a raw control or <style>, drawn outside the kit. */
const HOMEMADE = /\bclassName\s*:|\bstyle\s*:|\b(?:h|createElement)\(\s*["'](?:button|input|select|textarea|style)["']/g;
/** Plugins built from subscriptions/src: their sources are what people edit. */
const BUILT = new Set(["subscriptions"]);

function sources() {
  const out = [];
  for (const dir of readdirSync(new URL("../plugins", import.meta.url))) {
    if (!BUILT.has(dir)) out.push(`plugins/${dir}/plugin.js`);
  }
  for (const name of readdirSync(new URL("../subscriptions/src", import.meta.url))) out.push(`subscriptions/src/${name}`);
  return out;
}
const outsideKit = (text) => {
  const begin = text.indexOf(BEGIN);
  return begin < 0 ? text : text.slice(0, begin) + text.slice(text.indexOf(END, begin));
};

test("kit: every stamped plugin holds the current kit", () => {
  const kit = read("kit/buzz-ui.js");
  let stamped = 0;
  for (const file of STAMPED) {
    const text = read(file);
    const next = stamp(text, kit);
    if (next === null) continue;
    stamped++;
    assert.equal(next, text, `${file} holds an old copy of the kit: run npm run kit`);
  }
  assert.ok(stamped >= 1, "the Black 4 plugin carries the kit");
  for (const file of sources()) {
    if (read(file).includes(BEGIN)) assert.ok(STAMPED.includes(file), `${file} carries the kit markers but kit/build.mjs does not stamp it: add it to STAMPED`);
  }
});

test("kit: kit/uses.json lists exactly what the kit draws with, so the canary checks all of it", () => {
  const drawn = collect();
  for (const key of ["variants", "classes", "utilities", "attributes", "customProperties"]) {
    assert.deepEqual(uses[key], drawn[key], `kit/uses.json "${key}" is out of date. It should be:\n${JSON.stringify(drawn[key], null, 2)}`);
  }
});

test("kit: each part draws with Buzz's classes, and Pill draws Buzz's popup or the native select", () => {
  const React = { Fragment: "f", createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
    useState: (v) => [v, () => {}], useRef: (current) => ({ current }), useId: () => "id", useEffect() {}, useLayoutEffect() {} };
  const ui = loadKit()(React);
  assert.deepEqual(Object.keys(ui).sort(), ["ShortcutMenu", "Actions", "Alert", "Badge", "BoardCard", "BoardColumn", "BoardColumns", "BoardWorkspace", "BrandWordmark", "Button", "CapPills", "Caption", "Code", "CodeColumn", "Column", "Columns", "ContextBox", "CountBadge", "Disclosure", "Divider", "Dot", "EmptyState",
    "ErrorLine", "BarList", "brandBlue", "Callout", "CardGrid", "Figure", "FormSheet", "Marked", "ProgressBar", "RunDots", "RunStrip", "Bricks", "SignalPill", "SignalSummary", "StackedRow", "StatTile", "StatusCard", "StatusHeader", "StudioCard", "TakeawayBox", "TrendChart", "Failure", "Fill", "FilterPills", "Group", "Header", "Heading", "ICON", "IconButton", "Input", "Line", "Lines", "LinkChip", "Native", "NavItem", "Note", "Notice",
    "OneTimeCode", "Page", "PanelBody", "PanelHeader", "Paragraph", "Pill", "Popup", "Pre", "Row", "SearchField", "Section", "SectionTitle", "Spinner", "Stack", "Status", "Strong", "Subview",
    "Switch", "SwitchRow", "Tabs", "TextField", "Title", "TonePill", "Toolbar", "VARIANTS", "Value",
    "AVATARS", "AgentBrowse", "AgentCard", "AgentGrid", "AgentPanel", "AgentPortrait", "AgentProfile", "AvatarChoices", "COPIED", "COPIED_FROM", "CardMark",
    "Glyph", "HeaderTab", "InfoCard", "Menu", "NameActions", "NameInput", "Picture", "glyphImage", "keyHint",
    "DocCanvas", "FactList", "FileDropZone", "GlyphTile", "ItemCard", "SegmentedField", "TitleBlock",
    // How Agents Work
    "Hero", "FlowStrip", "Accordion", "RosterTable",
    // Reviews
    "ChangeTable", "Checkbox", "ChoiceCards", "Chip", "ChipRow", "DecisionBar", "DecisionCard", "DiffText", "Frame", "ListGroup", "MediaPair", "MessageCard", "MessageNote", "MessageRow", "NumberStrip", "SelectRow", "Skeleton",
    "Split", "Surface", "Avatar", "Byline", "Canvas", "CanvasImage", "ViewSwitch", "QuietLine", "Question", "Permits", "Article", "Layers", "LivePage",
    // Fleet / Command Center
    "StatusDot", "StatusBadge", "QuotaMeter", "QuotaMeters", "Kbd", "ActivityStrip", "AttentionLane", "DataTable", "CommandPalette", "CommandWorkspace", "RailRow",
    "BackButton", "PanelFrame", "AvatarStack", "CommunityTile", "TileGrid", "AvatarCell", "LeftMeter", "LogoTile", "InitialTile", "CardNote", "Caution", "IconLabel", "ListSection", "ListRow", "ToneText", "CenteredScroll", "DotLabel"].sort());
  // A variant Buzz does not style draws the default, never an unstyled control.
  assert.equal(ui.Button({ variant: "glassy", size: "xl", shape: "round", children: "B" }).props["data-variant"], "subtle");
  assert.equal(ui.Button({ variant: "glassy", size: "xl", shape: "round", children: "B" }).props["data-size"], "md");
  assert.equal(ui.Group({ layout: "grid" }).props["data-layout"], "rows");
  assert.equal(ui.Stack({ gap: 9, children: ["a"] }).props.className, "grid gap-4");
  assert.equal(ui.Pill, ui.Popup);
  assert.equal(loadKit()(React, { nativeSelect: true }).Pill.name, "Native");
  assert.deepEqual(ui.Input({ width: "11rem" }).props.style, { width: "11rem" });
  assert.equal(ui.Stack({ as: "form", gap: 2, children: ["a"] }).type, "form");
  assert.equal(ui.Columns({ label: "Roadmap columns", children: ["a"] }).props["aria-label"], "Roadmap columns");
  // Direction B (Black 4 Studio, 2027 brand kit): brand blue #2e6fd0, brand button, side-panel-first primitives.
  assert.equal(ui.brandBlue, "#2e6fd0");
  const brandBtn = ui.Button({ variant: "brand", size: "sm", children: "Approve" });
  assert.equal(brandBtn.props["data-variant"], "prominent");
  assert.equal(brandBtn.props.style.background, "#2e6fd0");
  const bar = ui.ProgressBar({ percent: 120, value: "$48.2K", label: "100%", tone: "brand" });
  assert.equal(bar.props.children[1].props["aria-valuenow"], 100);
  const wordmark = ui.BrandWordmark({ height: 28 });
  assert.equal(wordmark.type, "svg");
  assert.equal(wordmark.props.viewBox, "0 0 335 88");
  assert.equal(wordmark.props.fill, "currentColor");
});

test("kit: no plugin draws UI of its own; every screen uses the kit", () => {
  for (const file of sources()) {
    const found = (outsideKit(read(file)).match(HOMEMADE) ?? []).length;
    assert.equal(found, 0, `${file} draws ${found} things of its own (a className, a style, or a raw button, input, select, textarea or <style>). Draw with the Buzz UI kit (kit/README.md) instead.`);
  }
});


test("kit: Black 4 hardware, after the kit, draws nothing of its own", () => {
  const text = read("plugins/black4/plugin.js");
  assert.equal((text.slice(text.indexOf(END)).match(HOMEMADE) ?? []).length, 0);
});

test("Buzz offers the current Black 4 plugins", () => {
  const plugins = readdirSync(new URL("../plugins", import.meta.url)).map((dir) => [dir, JSON.parse(read(`plugins/${dir}/manifest.json`)).name]).sort();
  assert.deepEqual(plugins, [["black4", "Black 4 Core"], ["plugin-qa", "Black 4 Plugin QA"], ["subscriptions", "Black 4 Local Subscriptions"]]);
});

test("a menu on a card: a pick does its own job and never also clicks the card", () => {
  const React = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), Fragment: "fragment", Component: class {},
    useState: (v) => [v, () => {}], useRef: (v) => ({ current: v }), useEffect() {}, useLayoutEffect() {}, useId: () => "id" };
  let picked = 0;
  const { Menu } = loadKit()(React);
  const popup = Menu({ label: "Actions", items: [{ label: "Open settings", onSelect: () => { picked += 1; } }] }).props.children[1];
  popup.props.children[0].props.onClick();
  assert.equal(picked, 1);
  for (const name of ["onClick", "onDoubleClick"]) {
    let stopped = false;
    popup.props[name]({ stopPropagation: () => { stopped = true; } });
    assert.ok(stopped, name);
  }
});

test("kit: a live page hides Buzz's browser bar only while the page it was given is showing", () => {
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const View = () => null;
  const ui = loadKit()({ createElement: h, useId: () => ":r1:", useState: (v) => [v, () => {}], useEffect() {} });
  const url = 'https://content.example.test/v/g/index.html?q="a"';
  const [style, view] = ui.LivePage({ View, url, label: "Sales" }).props.children;
  assert.deepEqual([view.type, view.props.url, view.props.storage, view.props.label], [View, url, "black4-review-work", "Sales"]);
  const rule = style.props.children[0];
  assert.match(rule, /\{ display: none; \}$/);
  assert.ok(rule.includes('[value="https://content.example.test/v/g/index.html?q=%22a%22"]'), "the exact page, with nothing that ends the string");
  assert.ok(rule.includes('[value^="https://content.example.test/v/g/index.html?q=%22a%22#"]'), "and places within it");
  assert.equal(rule.split(", [id=").length, 2);
  for (const part of rule.split(", [id=")) assert.ok(part.includes(':not(:has(> [role="alert"]))'), "a failed page keeps Reload");
});

test("kit: AgentPortrait and Backdrop stay static poster images at rest (no idle video decoders)", () => {
  const h = (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } });
  const ui = loadKit()({ createElement: h, useState: (v) => [v, () => {}], useEffect() {} });
  const pack = ui.AVATARS.find((entry) => entry.webm);
  assert.ok(pack, "avatar pack has animated entries");
  const atRest = ui.AgentPortrait({ name: "Scout", picture: pack.url });
  assert.equal(atRest.type, "img", "AgentPortrait renders a static poster <img> at rest");
  assert.equal(atRest.props.src, pack.url);
  assert.equal(atRest.props.loading, "lazy");
  const explicit = ui.AgentPortrait({ name: "Scout", picture: pack.url, animate: true });
  assert.equal(explicit.type, "video", "AgentPortrait animates only when explicitly requested");
  assert.equal(explicit.props.preload, "metadata");
  assert.equal(explicit.props.className, undefined, "video sizing is independent of Buzz's private avatar classes");
  assert.deepEqual(explicit.props.style, { width: "100%", height: "100%", objectFit: "contain" });
  assert.equal(explicit.props.poster, atRest.props.src);
  assert.ok(explicit.props.children.some((source) => source.props.src === pack.webm));
  const card = ui.AgentCard({ name: "Scout", picture: pack.url });
  const tree = JSON.stringify(card);
  assert.ok(!tree.includes('"type":"video"'), "AgentCard backdrop and portrait spawn zero <video> elements at rest");
});

test("kit: a page's capture on a card keeps every line of the page and drops only the blank end", () => {
  let state = null;
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const ui = loadKit()({ createElement: h, useId: () => "id", useEffect() {}, useState: () => [state, (next) => { state = typeof next === "function" ? next(state) : next; }] });
  // A white page 40 wide and 1000 tall; `ink` says how dark each pixel is.
  const node = (ink, { blocked = false } = {}) => ({ complete: true, naturalWidth: 40, naturalHeight: 1000, ownerDocument: { createElement: () => {
    let from = 0;
    return { getContext: () => ({ drawImage: (_, x, top) => { from = top; }, getImageData: (x, y, width, rows) => {
      if (blocked) throw new Error("tainted");
      const data = new Uint8ClampedArray(width * rows * 4).fill(255);
      for (let row = 0; row < rows; row += 1) for (let col = 0; col < width; col += 1) data.fill(255 - ink(from + row, col), (row * width + col) * 4, (row * width + col) * 4 + 3);
      return { data };
    } }) };
  } } });
  const shown = (ink, options) => {
    state = null;
    const draw = () => ui.CanvasImage({ src: "data:image/jpeg;base64,aGk=", alt: "The work", natural: true });
    draw().props.ref(node(ink, options));
    return draw().props.style.aspectRatio;
  };
  assert.equal(shown((row) => (row < 300 ? 200 : 0)), "40 / 323", "cut just under the last line, with a little room");
  assert.equal(shown((row, col) => (row < 300 ? 200 : row === 610 && col === 7 ? 40 : 0)), "40 / 634", "one pale dot far below still counts");
  assert.equal(shown((row) => (row < 300 ? 200 : row % 2 ? 6 : 0)), "40 / 323", "a JPEG's own noise doesn't");
  assert.equal(shown((row) => (row < 300 ? 200 : 0), { blocked: true }), "40 / 1000", "a picture that can't be read is shown whole");
});

test("kit: a panel's body opens where its place says, waits for work that draws late, and lets the person's own scroll win", (t) => {
  const refs = []; let at = 0;
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const ui = loadKit()({ createElement: h, useState: (v) => [v, () => {}], useEffect() {}, useRef: (v) => (refs[at++] ??= { current: v }) });
  const frames = [];
  globalThis.requestAnimationFrame = (run) => frames.push(run);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  const frame = () => frames.splice(0).forEach((run) => run());
  /** A box that scrolls no further than its content, as a real one does. */
  const box = (room) => { let top = 0; return { room, get scrollTop() { return Math.min(top, this.room); }, set scrollTop(next) { top = Math.min(next, this.room); } }; };
  const body = (place, node) => { at = 0; const drawn = ui.PanelBody({ place, children: [] }); drawn.props.ref(node); return drawn.props; };
  const scroll = (props, node, top) => { node.scrollTop = top; props.onScroll({ target: node, currentTarget: node }); };

  const first = { top: 0 }, node = box(1000);
  scroll(body(first, node), node, 260);
  assert.equal(first.top, 260, "how far it was read is kept");
  body(first, node);
  assert.equal(node.scrollTop, 260, "drawing again moves nothing");
  body({ top: 0 }, node);
  assert.equal(node.scrollTop, 0, "another place in the same box opens at its own top");

  refs.length = 0;
  const late = box(40), props = body(first, late);
  props.onScroll({ target: late, currentTarget: late });
  assert.equal(first.top, 260, "half-drawn work doesn't overwrite the place");
  late.room = 1000; frame();
  assert.equal(late.scrollTop, 260, "it gets there once the work has drawn");
  assert.equal(frames.length, 0, "and stops trying");

  refs.length = 0;
  const own = box(40), mine = body(first, own);
  mine.onWheel(); own.room = 1000; frame();
  assert.equal(own.scrollTop, 40, "a person who scrolls is not pulled back");

  refs.length = 0;
  const plain = box(1000); plain.scrollTop = 70;
  assert.equal(body(undefined, plain).onScroll, undefined);
  assert.equal(plain.scrollTop, 70, "without a place the box is left alone");
});

test("kit: a run that went well is a Black 4 blue dot, a failed one isn't the alarm red, and one still going doesn't look finished", () => {
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const ui = loadKit()({ createElement: h, useId: () => "id", useEffect() {}, useState: (v) => [v, () => {}] });
  const strip = ui.RunStrip({ label: "Last 5 runs", items: ["good", "bad", "moving", "attention", "off"].map((tone) => ({ id: tone, tone, label: tone })) });
  const [good, bad, moving, attention, off] = strip.props.children[0].props.children.map((dot) => dot.props.children[0].props.style);
  assert.equal(good.background, "#2e6fd0");
  assert.equal(good.borderRadius, "var(--radius-pill)");
  assert.match(bad.background, /^color-mix\(.*--border-danger.*--surface-panel/);
  assert.ok(moving.background !== good.background && moving.boxShadow, "running is an outline");
  assert.equal(new Set([good, bad, moving, attention, off].map((style) => style.background)).size, 5, "five looks");
});

test("kit: live work is the main thing at every size, and the article around it never scrolls", () => {
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const ui = loadKit()({ createElement: h, useId: () => "id", useEffect() {}, useState: (v) => [v, () => {}] });
  const box = ui.Article({ label: "L", fit: true, heading: "h", details: "d", children: "work" });
  const [style, article] = box.props.children, css = style.props.children[0], own = `[id="${box.props.id}"] > article`;
  // Buzz draws a live page as a native layer cut off only at the window's edge: scrolled with the article, it would cover Approve.
  assert.deepEqual([...css.matchAll(/^\s*(.*?) \{[^}]*overflow: auto/gm)].map((rule) => rule[1]), [`${own} > :first-child, ${own} > :last-child`]);
  // Whatever the heading and details hold, the work is left about half of the height or more, but for a sliver of a window.
  const left = [...css.matchAll(/fit-content\((\d+)%\) minmax\(0, 1fr\) fit-content\((\d+)%\)/g)].map((m) => 100 - m[1] - m[2]);
  assert.deepEqual(left, [52, 44, 58, 31]);
  assert.match(css, /^\[id="[^"]+"\] > article > :first-child h2 \{ order: -1;/m, "the question is first at every size, never what has to be scrolled to");
  assert.match(css, /@container \(width >= 54rem\) \{[\s\S]* > :nth-child\(2\) \{ grid-area: 1 \/ 2 \/ -1 \/ 3; \}/, "on a wide page the work stands beside them at full height");
  // What approving does is the hint on a closed section: it is shown at every size, never hidden to save a line.
  assert.doesNotMatch(css, /text-caption \{[^}]*display: none/);
  assert.match(css, /^\[id="[^"]+"\] > article > :last-child \[aria-expanded="false"\] \.text-caption \{[^}]*-webkit-line-clamp: 2/m);
  assert.deepEqual(article.props.children.map((part) => part?.props?.children[0] ?? part), ["h", "work", "d"]);
});

test("kit: a frame says there is more below when the work's page is taller, that there may be when nobody can know, and offers the full size", (t) => {
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const said = (node) => (node == null || typeof node !== "object" ? String(node ?? "") : Array.isArray(node) ? node.map(said).join("") : typeof node.type === "function" ? said(node.type(node.props)) : said(node.props.children));
  const real = globalThis.ResizeObserver;
  t.after(() => { globalThis.ResizeObserver = real; });
  let watched = 0;
  globalThis.ResizeObserver = class { observe() { watched += 1; } disconnect() {} };
  /** Draws once to measure a frame of that size, then again with what it measured. */
  const drawn = (wide, high, props) => {
    let height = null;
    const React = { createElement: h, Fragment: "f", useId: () => "id", useEffect() {}, useRef: () => ({ current: { clientWidth: wide, clientHeight: high } }), useState: () => [height, (next) => { height = next; }], useLayoutEffect: (run) => run() };
    const ui = loadKit()(React);
    ui.Canvas({ label: "L", ...props, children: "work" });
    return said(ui.Canvas({ label: "L", ...props, children: "work" }));
  };
  const live = true, tall = { px: 616, width: 640 }; // a letter 640 wide in the middle of its page
  assert.match(drawn(804, 400, { live, tall }), /More below: scroll/);
  assert.doesNotMatch(drawn(804, 640, { live, tall }), /below/, "all of it shows");
  // The same message wraps to 709 in a panel 430 wide: its picture alone would say it fits.
  assert.match(drawn(430, 640, { live, tall }), /May be more below/);
  // Six paragraphs of two lines become three each: 414 high in the picture, 546 on screen, more than the width alone would say.
  assert.match(drawn(511, 530, { live, tall: { px: 414, width: 656 } }), /May be more below/);
  assert.match(drawn(430, 640, { live, tall: { px: 300, width: 640 } }), /May be more below/);
  // Words across the whole page: 474 high in its picture, 936 in a panel.
  assert.match(drawn(533, 580, { live, tall: { px: 474, width: 1280 } }), /May be more below/);
  assert.doesNotMatch(drawn(700, 640, { live, tall: { px: 616, width: 640 } }), /below/, "wide enough for its own margins too");
  assert.match(drawn(650, 640, { live, tall: { px: 616, width: 640 } }), /May be more below/);
  assert.match(drawn(804, 640, { live }), /May be more below/, "no picture: not known, and not claimed");
  assert.doesNotMatch(drawn(804, 640, {}), /below/, "a picture or text scrolls in Buzz's own frame");
  assert.doesNotMatch(drawn(804, 400, { live, tall }), /Open full size/);
  assert.match(drawn(804, 640, { live, tall, onFull() {} }), /Open full size/);
  assert.ok(watched > 0, "it is measured again as the panel changes size");
});

test("kit: a list is counted in rounded 2027 dots, one each, and never as a bar of shares", () => {
  const h = (type, props, ...children) => (typeof type === "function" ? type({ ...props, children }) : { type, props: { ...props, children } });
  const ui = loadKit()({ createElement: h, useId: () => "id", useEffect() {}, useState: (v) => [v, () => {}] });
  const items = [{ tone: "attention", label: "need a look", count: 2 }, { tone: "good", label: "on time", count: 3 }, { tone: "moving", label: "active", count: 0 }];
  const row = ui.Bricks({ items });
  assert.equal(row.props.children.length, 5);
  assert.deepEqual(row.props.children.map((dot) => dot.props.style.background), ["var(--text-warning)", "var(--text-warning)", "#2e6fd0", "#2e6fd0", "#2e6fd0"]);
  assert.equal(ui.SignalSummary({ label: "Jobs", items }).props.children[1], null, "counts alone unless dots are asked for");
  assert.equal(ui.SignalSummary({ label: "Jobs", items, bricks: true }).props.children[1].props.children.length, 5);
});

test("kit: Black 4 marks use blue and theme-aware ink", () => {
  const kit = readFileSync(new URL("../kit/buzz-ui.js", import.meta.url), "utf8");
  assert.doesNotMatch(kit, /--(?:text|icon|surface)-categorical-|#2d7a58|radial-gradient\(/i);
  assert.deepEqual([...new Set(kit.match(/#[0-9a-f]{6}\b/gi)?.map(hex => hex.toLowerCase()))].sort(), ["#2e6fd0", "#ffffff"]);
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const ui = loadKit()({ createElement: h, useId: () => "id", useEffect() {}, useState: (v) => [v, () => {}] });
  for (const tone of ["good", "attention", "moving", "ready", "bad", "off"]) {
    const { background, color } = ui.SignalPill({ tone, children: "word" }).props.style;
    const hues = `${background} ${color}`.match(/#[0-9a-f]{3,6}/gi) ?? [];
    assert.deepEqual([...new Set(hues)], tone === "good" ? ["#2e6fd0"] : [], tone);
  }
  const badge = ui.Marked({ tone: "good", label: "On time", children: "x" }).props.children[1];
  assert.match(badge.props.style.background, /#2e6fd0/, "the check in a picture's corner is blue");
  assert.match(ui.GlyphTile({ glyph: "radar", tone: "green" }).props.style.background, /#2e6fd0/, "legacy accent tiles use brand blue");
  for (const tone of ["cyan", "amber", "violet", "teal", "magenta", "good"]) {
    const { background, color, border } = ui.TonePill({ tone, children: "word" }).props.style;
    for (const hex of `${background} ${color} ${border}`.match(/#[0-9a-f]{3,6}/gi) ?? []) assert.equal(hex, ui.brandBlue, tone);
  }
});

test("kit: a partial Buzz UI service handles supported actions without losing DOM-only behavior", () => {
  const { bindBuzzUi, buzzUi } = new Function(read("kit/buzz-ui.js") + "\nreturn { bindBuzzUi, buzzUi };")();
  const react = { createElement: (type, props, ...children) => ({type, props, children}) };
  const older = { ...react };
  const controls = { Button: () => null, Input: () => null, Select: () => null };
  bindBuzzUi({ react, reflect: { get: key => key === "ui" ? controls : undefined } });
  const ui = buzzUi(react);
  assert.equal(buzzUi(older).Button({}).type, "button");
  assert.equal(ui.Button({ variant: "outline" }).props.variant, "subtle");
  assert.equal(ui.Button({ href: "https://example.org" }).type, "a");
  assert.equal(ui.Button({ autoFocus: true }).props.autoFocus, true);
  assert.equal(ui.Button({ loading: true, onClick: () => assert.fail() }).props.onClick, undefined);
  let value;
  const field = ui.Input({ onChange: event => { value = event.target.value; } });
  field.props.onValueChange("New name");
  assert.equal(value, "New name");
  const pill = ui.Pill({ value: "a", label: "Team", onChange: id => { value = id; },
    options: [{id:"a",label:"Here"}, {id:"b",label:"Away", unavailable:true}] });
  assert.equal(pill.type, controls.Select);
  assert.equal(pill.props.options[1].disabled, true);
  pill.props.onValueChange("a");
  assert.equal(value, "a");
});

test("Core reserves the Black 4 logo for the external app launcher", () => {
  const core = read("plugins/black4/plugin.js");
  // The launcher test verifies the intended use. Any further reference would
  // put the mark back on a page, tab, card or review destination.
  assert.equal(core.match(/\bBLACK4_MARK\b/g)?.length, 2);
});

test("kit: a section's title looks the same on every screen, with or without Buzz's own header", () => {
  const { bindBuzzUi, buzzUi } = new Function(read("kit/buzz-ui.js") + "\nreturn { bindBuzzUi, buzzUi };")();
  const react = { createElement: (type, props, ...children) => ({type, props, children}) };
  const older = { ...react };
  const controls = { PanelHeader: () => null };
  bindBuzzUi({ react, reflect: { get: key => key === "ui" ? controls : undefined } });
  const section = ui => JSON.stringify(ui.PanelHeader({ title: "Reviews", glyph: "decisions" }));
  assert.match(section(buzzUi(react)), /"panel-header-label"/);
  assert.equal(section(buzzUi(react)), section(buzzUi(older)));
  assert.equal(buzzUi(react).PanelHeader({ title: "Query" }).type, controls.PanelHeader);
});

test("kit: a shortcut changes pins independently of opening its destination", () => {
  const { bindBuzzUi, buzzUi } = new Function(read("kit/buzz-ui.js") + "\nreturn { bindBuzzUi, buzzUi };")();
  const react = { createElement: (type, props, ...children) => ({ type, props, children }),
    useState: v => [v, () => {}], useRef: current => ({ current }), useLayoutEffect() {} };
  const controls = { Popover: () => null };
  bindBuzzUi({ react, reflect: { get: () => controls } });
  assert.equal(buzzUi(react).ShortcutMenu, null);
  controls.IconButton = () => null;
  const actions = [];
  controls.NavigationItem = () => null;
  const ui = buzzUi(react);
  const root = ui.ShortcutMenu({ label: "All Features",
    rows: [{ id: "jobs", label: "Jobs", pinned: true, trailing: "1", onClick: () => actions.push("open") },
      { id: "tools", label: "Tools", pinned: false }],
    onChange: id => actions.push(id) });
  assert.doesNotMatch(read("src/workspace/part.js"), /h\(ui\.ShortcutMenu/);
  const [visible, anchor] = root.children;
  const row = visible.children[0];
  assert.equal(row.type, ui.NavItem);
  assert.equal(row.type(row.props).type, controls.NavigationItem);
  assert.equal(row.props.label, "All Features");
  // The business picker needs a DOM ref. Don't add a second icon inset
  // on its fallback path when adjacent rows use the host's NavigationItem.
  const picker = ui.NavItem({ ref: {}, label: "Switch business", icon: row.props.icon });
  assert.equal(picker.children[0], row.props.icon);
  assert.equal(row.props.icon.props.width, "1rem");
  assert.equal(row.props.trailing.children[0].props.d, ui.ICON.right);
  assert.equal(anchor.props.inert, true);
  const menu = anchor.children[0];
  assert.equal(menu.props.title, "All Features");
  assert.equal(menu.type, controls.Popover);
  assert.equal(menu.props.side, "right");
  const [jobs, tools] = menu.children[0].children;
  assert.equal(jobs.children[2].props["aria-label"], "Unpin Jobs");
  assert.equal(tools.children[2].props["aria-label"], "Pin Tools");
  tools.children[2].props.onClick();
  assert.deepEqual(actions, ["tools"]);
  const item = jobs.children[1].children[0];
  assert.equal(item.props.trailing, "1");
  item.props.onClick();
  assert.deepEqual(actions, ["tools", "open"]);
});

test("kit: keyHint names keys where there are keys, and says nothing on a phone", (t) => {
  const React = { Fragment: "f", createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }) };
  const ui = loadKit()(React), before = globalThis.matchMedia;
  t.after(() => { if (before) globalThis.matchMedia = before; else delete globalThis.matchMedia; });
  globalThis.matchMedia = () => ({ matches: false });
  assert.match(JSON.stringify(ui.keyHint("J / K step")), /J \/ K step/);
  globalThis.matchMedia = (query) => ({ matches: query === "(hover: none)" });
  assert.equal(ui.keyHint("J / K step"), null);
});
