// ---- buzz-ui kit: stamped from kit/buzz-ui.js by `npm run kit`; edit it there ----
// Black 4 plugins share one adapter to Buzz's public UI service. Older
// releases expose fewer controls. Keep compatibility paths here, never in
// screens. The design canary also checks the legacy markup against Buzz.
// The one place a Black 4 plugin draws a control. `npm run kit` stamps this
// file, unchanged, into every plugin that carries the kit markers (Buzz runs
// no build, so each plugin.js holds its own copy); `npm run check` refuses a
// stale copy. What it uses of Buzz is listed in kit/uses.json, which the Buzz
// canary checks every day. Rules: kit/README.md.
//
// It must run at a module's top level and inside a plugin's apply(), so it
// stores no state on React. Cordis exposes optional services via reflect.
function bindBuzzUi(ctx) {
  const controls = ctx.reflect?.get?.("ui");
  if (controls && ctx.react) (buzzUi.hosts ??= new WeakMap()).set(ctx.react, controls);
}

/** Each part takes what Buzz's component takes, in Buzz's names.
 * `nativeSelect`: draw dropdowns as the pill over a native <select> (the OS
 * menu opens) instead of Buzz's popup. */
function buzzUi(React, { nativeSelect = false } = {}) {
  // Tabler icons 3.46 (chevron-down, check, loader-2): Buzz's CaretDownIcon, CheckIcon and CircleNotchIcon.
  // Tabler icons 3.46 (Buzz draws the same shapes with its own icon set).
  const ICON = { chevron: "M6 9l6 6l6 -6", check: "M5 12l5 5l10 -10", loader: "M12 3a9 9 0 1 0 9 9",
    back: ["M5 12l14 0", "M5 12l6 6", "M5 12l6 -6"],
    refresh: ["M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4", "M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"],
    decisions: ["M3.5 5.5l1.5 1.5l2.5 -2.5", "M3.5 11.5l1.5 1.5l2.5 -2.5", "M3.5 17.5l1.5 1.5l2.5 -2.5", "M11 6l9 0", "M11 12l9 0", "M11 18l9 0"],
    route: ["M3 19a2 2 0 1 0 4 0a2 2 0 0 0 -4 0", "M19 7a2 2 0 1 0 0 -4a2 2 0 0 0 0 4", "M11 19h5.5a3.5 3.5 0 0 0 0 -7h-8a3.5 3.5 0 0 1 0 -7h4.5"],
    inbox: ["M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z", "M4 13h3l3 3h4l3 -3h3"],
    dots: ["M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0", "M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0", "M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"],
    x: ["M18 6l-12 12", "M6 6l12 12"],
    robot: ["M6 6a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2l0 -4", "M12 2v2", "M9 12v9", "M15 12v9", "M5 16l4 -2", "M15 14l4 2", "M9 18h6", "M10 8v.01", "M14 8v.01"],
    link: ["M9 15l6 -6", "M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464", "M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463"],
    // chevron-up, chevron-down, currency-dollar, users, alert-triangle, minus
    up: "M6 15l6 -6l6 6", down: "M6 9l6 6l6 -6", right: "M9 6l6 6l-6 6",
    money: ["M16.7 8a3 3 0 0 0 -2.7 -2h-4a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6h-4a3 3 0 0 1 -2.7 -2", "M12 3v3m0 12v3"],
    people: ["M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0", "M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2", "M16 3.13a4 4 0 0 1 0 7.75", "M21 21v-2a4 4 0 0 0 -3 -3.85"],
    alert: ["M12 9v4", "M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z", "M12 16h.01"],
    minus: "M5 12l14 0",
    // clock (a scheduled job), message (asked in a conversation), sparkles (on its own)
    database: ["M4 6a8 3 0 1 0 16 0a8 3 0 1 0 -16 0", "M4 6v6a8 3 0 0 0 16 0v-6", "M4 12v6a8 3 0 0 0 16 0v-6"],
    clock: ["M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0", "M12 7v5l3 3"],
    message: ["M8 9h8", "M8 13h6", "M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z"],
    sparkles: ["M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z"],
    // search, plus, columns, list, edit, lock, circle-dot, arrow-right, circle-check
    search: ["M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0", "M21 21l-6 -6"],
    plus: ["M12 5l0 14", "M5 12l14 0"],
    columns: ["M4 4m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z", "M9 4l0 16", "M15 4l0 16"],
    list: ["M9 6l11 0", "M9 12l11 0", "M9 18l11 0", "M5 6l0 .01", "M5 12l0 .01", "M5 18l0 .01"],
    edit: ["M7 7h-1a2 2 0 0 0 -2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2 -2v-1", "M20.385 6.585a2.1 2.1 0 0 0 -2.97 -2.97l-8.415 8.385v3h3l8.385 -8.415z", "M16 5l3 3"],
    lock: ["M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-6z", "M11 16a1 1 0 1 0 2 0a1 1 0 1 0 -2 0", "M8 11v-4a4 4 0 1 1 8 0v4"],
    circleDot: ["M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0", "M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"],
    arrowRight: ["M5 12l14 0", "M13 18l6 -6", "M13 6l6 6"],
    circleCheck: ["M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M9 12l2 2l4 -4"],
    // bulb (How Agents Work: "now I get it")
    bulb: ["M3 12h1m8 -9v1m8 8h1m-15.4 -6.4l.7 .7m12.1 -.7l-.7 .7", "M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0 -1 3a2 2 0 0 1 -4 0a3.5 3.5 0 0 0 -1 -3", "M9.7 17l4.6 0"],
    // external-link, pin, server, radar (Command Center), terminal, copy
    external: ["M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6", "M11 13l9 -9", "M15 4h5v5"],
    expand: ["M16 4l4 0l0 4", "M14 10l6 -6", "M8 20l-4 0l0 -4", "M4 20l6 -6"],
    pin: ["M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5 -1.5l1.5 -4l4 -4", "M9 15l-4.5 4.5", "M14.5 4l5.5 5.5"],
    server: ["M3 4m0 3a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z", "M3 12m0 3a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v2a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z", "M7 8l0 .01", "M7 16l0 .01"],
    radar: ["M21 12h-8a1 1 0 1 0 -1 1v8a9 9 0 0 0 9 -9", "M16 9a5 5 0 1 0 -7 7", "M20.486 9a9 9 0 1 0 -11.482 11.495"],
    terminal: ["M5 7l5 5l-5 5", "M12 19l7 0"],
    // settings (a gear), user, key: the guide's Technical details and its flow's marks
    settings: ["M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z", "M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"],
    user: ["M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0", "M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"],
    key: ["M16.555 3.843l3.602 3.602a2.877 2.877 0 0 1 0 4.069l-2.643 2.643a2.877 2.877 0 0 1 -4.069 0l-.301 -.301l-6.558 6.558a2 2 0 0 1 -1.239 .578l-.175 .008h-1.172a1 1 0 0 1 -.993 -.883l-.007 -.117v-1.172a2 2 0 0 1 .467 -1.284l.119 -.13l.414 -.414h2v-2h2v-2l2.144 -2.144l-.301 -.301a2.877 2.877 0 0 1 0 -4.069l2.643 -2.643a2.877 2.877 0 0 1 4.069 0z", "M15 9h.01"],
    copy: ["M7 7m0 2.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z", "M4.012 16.737a2.005 2.005 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1"] };
  const h = React.createElement;
  const buzzControls = buzzUi.hosts?.get(React) ?? {};
  // The public API filters unknown props. Preserve DOM-only behavior (refs,
  // keyboard shortcuts, focus and event handlers) on the compatibility path.
  const accepts = (props, keys) => Object.keys(props).every(key => props[key] == null || keys.includes(key));
  const stop = event => event.stopPropagation();
  const isolated = child => h("span", { onClick: stop, onDoubleClick: stop, onPointerDown: stop, onKeyDown: stop }, child);
  const Fragment = React.Fragment;
  // Every screen's kit shares one frame per React, so a screen's bar can find its panel's.
  const frames = (buzzUi.frames ??= new WeakMap());
  if (!frames.has(React)) frames.set(React, React.createContext?.(null) ?? null);
  const FRAME = frames.get(React);
  /** The variants each part takes, all ones Buzz styles (kit/uses.json
   * lists the same; the canary checks them). Anything else draws the first. */
  const VARIANTS = {
    Group: { layout: ["rows"] },
    Button: { variant: ["subtle", "prominent", "outline", "destructive", "ghost", "link"], size: ["md", "sm", "text"], shape: ["capsule", "control"] },
    Header: { level: [2, 3, 4] },
    Input: { controlSize: ["md", "sm"] },
    Stack: { gap: [4, 2, "section"] },
    Column: { gap: [4, 2] },
    Tabs: { variant: ["panel", "segmented"] },
    Avatar: { size: ["small", "compact", "tiny"] },
    Badge: { tone: ["neutral", "success"] },
  };
  const one = (list, value) => (list.includes(value) ? value : list[0]);
  const icon = (path, size, props = {}) => h("svg", { xmlns: "http://www.w3.org/2000/svg", width: `${size / 16}rem`, height: `${size / 16}rem`,
    viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, ...props },
    ...(Array.isArray(path) ? path : [path]).map((d) => h("path", { key: d, d })));

  /** Header.tsx `InlineHeader`: a section's title above its card. */
  const SectionTitle = ({ title, subtitle, id }) =>
    h("div", { "data-buzz-ui": "", className: "buzz-content-header", "data-inline": "" },
      h("div", { className: "buzz-content-header-copy" },
        h("h3", { id, className: "buzz-content-header-title" }, title),
        subtitle ? h("p", { className: "buzz-content-header-subtitle" }, subtitle) : null));

  /** A part of a page you can find at a glance: a rule above it, then its icon and name, an
   * optional `count`, and an `action` at the end of the line. `glyph` is the one its place in
   * the sidebar has, so Reviews looks like Reviews wherever it shows. */
  const Section = ({ title, glyph, count, action, children }) => {
    const id = React.useId();
    return h("section", { "data-buzz-ui": "", "aria-labelledby": id, style: { display: "grid", gap: "var(--space-3)", minWidth: 0,
        borderTop: "1px solid var(--border-standard)", paddingTop: "var(--space-4)" } },
      h("div", { style: { display: "flex", alignItems: "center", gap: "var(--space-2)", minWidth: 0, minHeight: "var(--space-8)" } },
        glyph && ICON[glyph] ? h("span", { "aria-hidden": true, style: { display: "grid", flex: "none", color: "var(--text-standard)" } }, icon(ICON[glyph], 20)) : null,
        h("h3", { id, className: "m-0 text-body text-standard", style: { fontWeight: 600, minWidth: 0, overflowWrap: "anywhere" } }, title),
        count ? h(Badge, { tone: "neutral" }, String(count)) : null,
        action ? h("span", { style: { marginInlineStart: "auto", flex: "none" } }, action) : null),
      ...each(children));
  };

  /** SettingsGroup.tsx: the rounded card. Every direct child is a row. */
  const Group = ({ layout, children }) =>
    buzzControls.SettingsGroup ? h(buzzControls.SettingsGroup, { layout: one(VARIANTS.Group.layout, layout) }, children) :
    h("div", { "data-buzz-ui": "", className: "buzz-settings-group", "data-layout": one(VARIANTS.Group.layout, layout) }, children);

  /** PreferenceRow.tsx: title and muted description left, `trailing` right
   * (an element, or a function of the aria props that name the control).
   * `controlId` makes the title a <label>, as SwitchPreferenceRow does. */
  const Row = ({ id, title, description, trailing, controlId, accessibleTitle, disabled = false, icon: leading }) => {
    const base = React.useId();
    if (buzzControls.PreferenceRow && !id && !accessibleTitle && typeof trailing !== "function")
      return h(buzzControls.PreferenceRow, { title, subtitle: description, trailing, controlId, disabled, icon: leading });
    const titleId = `${base}-title`;
    const descriptionId = description ? `${base}-description` : undefined;
    const Title = controlId ? "label" : "div";
    return h("div", { id, "data-buzz-ui": "", className: "buzz-preference-row", "data-variant": "default",
        "data-disabled": disabled || undefined, "data-has-icon": leading ? "" : undefined },
      leading ? h("span", { className: "buzz-preference-row-icon", "aria-hidden": true }, leading) : null,
      h("div", { className: "buzz-preference-row-content" },
        h(Title, { id: titleId, className: "buzz-preference-row-label", htmlFor: controlId, "aria-label": accessibleTitle }, title),
        description ? h("span", { id: descriptionId, className: "buzz-preference-row-description" }, description) : null),
      trailing == null ? null : h("div", { className: "buzz-preference-row-trailing" },
        typeof trailing === "function" ? trailing({ "aria-labelledby": titleId, "aria-describedby": descriptionId }) : trailing));
  };

  /** Button.tsx: variant prominent | subtle | outline | destructive; size sm | md;
   * shape capsule | control. `loading` hides the label under Buzz's spinner.
   * With `href` it is a link that looks the same (Buzz renders links through Button too). */
  const Button = ({ variant, size, shape, type = "button", loading = false, disabled, onClick, href, children, ...props }) => {
    if (buzzControls.Button && !href && variant !== "link" && size !== "text" && !onClick?.length &&
        accepts(props, ["title", "aria-label", "form"])) {
      const kind = variant === "outline" ? (buzzControls.toast ? "outline-subtle" : "subtle") : one(VARIANTS.Button.variant, variant);
      return h(buzzControls.Button, { ...props, type, variant: kind, size: one(VARIANTS.Button.size, size),
        shape: one(VARIANTS.Button.shape, shape), loading, disabled: !!disabled || loading,
        onClick: disabled || loading ? undefined : onClick }, children);
    }
    const shared = { ...props, "aria-busy": loading || props["aria-busy"],
      "data-buzz-ui": "", className: "buzz-button", "data-variant": one(VARIANTS.Button.variant, variant),
      "data-size": one(VARIANTS.Button.size, size), "data-button-shape": one(VARIANTS.Button.shape, shape),
      "data-disabled": disabled || loading ? "" : undefined, "data-loading": loading || undefined };
    const body = [
      h("span", { key: "label", className: "buzz-button-label" }, children),
      loading ? icon(ICON.loader, 18, { key: "spinner", className: "buzz-button-spinner" }) : null,
    ];
    if (href) return h("a", { ...shared, href, target: "_blank", rel: "noopener noreferrer", onClick }, ...body);
    return h("button", { ...shared, type, disabled: disabled || loading,
      onClick: (event) => { if (loading || disabled) { event.preventDefault(); return; } onClick?.(event); } }, ...body);
  };

  /** Input.tsx: one line of text. `width` fixes its width (a CSS length). */
  const Input = ({ controlSize, width, ...props }) => {
    if (buzzControls.Input && controlSize !== "sm" && (!props.type || ["text", "password"].includes(props.type)) &&
        accepts(props, ["type", "value", "defaultValue", "id", "name", "placeholder", "disabled", "readOnly", "maxLength", "aria-label", "onChange"])) {
      const { onChange, ...field } = props;
      const control = h(buzzControls.Input, { ...field, onValueChange: value => {
        const target = { value };
        onChange?.({ target, currentTarget: target });
      } });
      return width ? h("span", { style: { display: "grid", width, maxWidth: "100%" } }, control) : control;
    }
    return h("input", { type: "text", ...props, ...(width ? { style: { width } } : {}), "data-buzz-ui": "", "data-size": one(VARIANTS.Input.controlSize, controlSize), className: "buzz-input" });
  };

  /** Switch.tsx without its own label: the row names it. */
  const Switch = ({ id, checked, disabled, onCheckedChange, ...aria }) =>
    buzzControls.Switch && aria["aria-label"] && !aria["aria-describedby"]
      ? h(buzzControls.Switch, { id, checked, disabled, onCheckedChange, "aria-label": aria["aria-label"] }) :
    h("button", { type: "button", role: "switch", id, "aria-checked": checked, ...aria, disabled,
        "data-buzz-ui": "", className: "buzz-switch-control",
        "data-checked": checked ? "" : undefined, "data-disabled": disabled ? "" : undefined,
        onClick: () => { if (!disabled) onCheckedChange(!checked); } },
      h("span", { className: "buzz-switch-thumb" }));

  /** SwitchPreferenceRow.tsx. */
  const SwitchRow = ({ id, label, description, checked, disabled, onCheckedChange }) => {
    const generated = React.useId();
    if (buzzControls.SwitchPreferenceRow && typeof label === "string" && (description == null || typeof description === "string"))
      return h(buzzControls.SwitchPreferenceRow, { id, label, description, checked, disabled, onCheckedChange });
    const controlId = id ?? generated;
    return h(Row, { title: label, description, controlId, disabled,
      trailing: (aria) => h(Switch, { ...aria, id: controlId, "aria-label": label, checked, disabled, onCheckedChange }) });
  };

  const chevron = () => h("span", { "aria-hidden": true }, icon(ICON.chevron, 14, { className: "buzz-dropdown-chevron" }));
  const shown = (current, placeholder) => h("span", { className: "buzz-select-value-content" },
    h("span", { className: "buzz-select-value-text" },
      h("span", { className: "buzz-select-value", title: current?.label, "data-placeholder": current ? undefined : "" }, current?.label ?? placeholder)));

  /** Select.tsx variant "compact" (shape "control": variant "preference"):
   * the closed pill is Buzz's outline sm Button inside `.buzz-select`; the open
   * menu is a listbox in Buzz's popup classes, shown through the native
   * popover attribute (the top layer, so no scroller clips it), placed under
   * the pill. Arrow keys move, Enter picks, Escape and a click outside close.
   * Options: { id, label, detail?, unavailable? } (unavailable: shown, not
   * pickable, unless it is the current one). */
  const hostSelect = ({ label, value, options, onChange, disabled, placeholder, title }) => {
    const control = h(buzzControls.Select, { label, value, disabled, placeholder, variant: "compact", onValueChange: onChange,
      options: options.map(option => ({ value: option.id, label: option.label, description: option.detail,
        disabled: !!option.unavailable && option.id !== value })) });
    return title ? h("span", { title }, control) : control;
  };
  const canSelect = (value, options) => buzzControls.Select && typeof value === "string" &&
    options.every(option => typeof option.id === "string" && typeof option.label === "string");
  const Popup = ({ navigationIcon, label, value, options, onChange, disabled, shape = "capsule", title, placeholder = "Choose", describedBy }) => {
    if (canSelect(value, options) && !describedBy && !navigationIcon)
      return hostSelect({ label, value, options, onChange, disabled, placeholder, title });
    return h(LegacyPopup, { navigationIcon, label, value, options, onChange, disabled, shape, title, placeholder, describedBy });
  };
  const LegacyPopup = ({ navigationIcon, label, value, options, onChange, disabled, shape, title, placeholder, describedBy }) => {
    const id = React.useId();
    const [open, setOpen] = React.useState(false);
    const trigger = React.useRef(null);
    const popup = React.useRef(null);
    const current = options.find((option) => option.id === value);
    React.useLayoutEffect(() => {
      const list = popup.current;
      const at = trigger.current;
      if (!list || !at || typeof document === "undefined") return undefined;
      if (!open) { try { list.hidePopover?.(); } catch {} return undefined; }
      // A selected sidebar card changes its descendants' text to white.
      // A top-layer popover still inherits that ink, unlike a portalled menu.
      if (navigationIcon) list.style.setProperty("--text-standard", getComputedStyle(document.documentElement).getPropertyValue("--text-standard"));
      const gap = 4;
      list.setAttribute("data-starting-style", "");
      Object.assign(list.style, { position: "fixed", margin: "0", inset: "auto", top: "0px", left: "0px" });
      try { list.showPopover?.(); } catch {}
      // Under the pill (above it when there is more room there), within the window.
      const place = () => {
        const box = at.getBoundingClientRect();
        list.style.setProperty("--anchor-width", `${box.width}px`);
        list.style.setProperty("--available-width", `${window.innerWidth - 16}px`);
        const below = window.innerHeight - box.bottom - gap - 8;
        const above = box.top - gap - 8;
        const side = list.offsetHeight > below && above > below ? "top" : "bottom";
        list.setAttribute("data-side", side);
        list.style.setProperty("--available-height", `${Math.max(120, side === "top" ? above : below)}px`);
        list.style.setProperty("--transform-origin", side === "top" ? "bottom left" : "top left");
        const left = Math.max(8, Math.min(box.left, window.innerWidth - 8 - list.offsetWidth));
        const top = side === "top" ? Math.max(8, box.top - gap - list.offsetHeight) : box.bottom + gap;
        Object.assign(list.style, { top: `${top}px`, left: `${left}px` });
      };
      place();
      const frame = requestAnimationFrame(() => list.removeAttribute("data-starting-style"));
      (list.querySelector('[role="option"][aria-selected="true"]') ?? list.querySelector('[role="option"]:not([data-disabled])'))?.focus({ preventScroll: true });
      const away = (event) => { if (!list.contains(event.target) && !at.contains(event.target)) setOpen(false); };
      const keys = (event) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); at.focus(); } };
      document.addEventListener("pointerdown", away, true);
      document.addEventListener("keydown", keys, true);
      window.addEventListener("resize", place);
      document.addEventListener("scroll", place, true);
      return () => {
        cancelAnimationFrame(frame);
        document.removeEventListener("pointerdown", away, true);
        document.removeEventListener("keydown", keys, true);
        window.removeEventListener("resize", place);
        document.removeEventListener("scroll", place, true);
      };
    }, [open]);
    const pick = (option) => {
      if (!option || (option.unavailable && option.id !== value)) return;
      setOpen(false);
      trigger.current?.focus?.();
      if (option.id !== value) onChange(option.id);
    };
    const control = { ref: trigger, disabled, title, role: "combobox", "aria-haspopup": "listbox",
      "aria-expanded": open, "aria-controls": `${id}-list`, "aria-label": label,
      "aria-describedby": describedBy, "data-popup-open": open ? "" : undefined,
      onClick: () => setOpen(value => !value),
      onKeyDown: event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
      } };
    return h(navigationIcon ? Fragment : "div", navigationIcon ? null :
      { "data-buzz-ui": "", className: "buzz-select text-body", "data-variant": "compact", "data-appearance": "outlined" },
      h("span", { id: `${id}-label`, className: "sr-only" }, label),
      navigationIcon
        ? h(NavItem, { ...control, icon: navigationIcon, label: current?.label ?? placeholder, trailing: chevron() })
        : h(Button, { ...control, variant: "outline", size: "sm", shape }, shown(current, placeholder), chevron()),
      h("div", { ref: popup, id: `${id}-list`, role: "listbox", popover: "manual", "aria-labelledby": `${id}-label`,
          "data-buzz-ui": "", className: "buzz-select-popup text-body", "data-variant": "compact",
          onKeyDown: (event) => {
            const items = [...event.currentTarget.querySelectorAll('[role="option"]:not([data-disabled])')];
            const index = items.indexOf(document.activeElement);
            if (event.key === "ArrowDown") { event.preventDefault(); items[Math.min(index + 1, items.length - 1)]?.focus(); }
            else if (event.key === "ArrowUp") { event.preventDefault(); items[Math.max(index - 1, 0)]?.focus(); }
            else if (event.key === "Home") { event.preventDefault(); items[0]?.focus(); }
            else if (event.key === "End") { event.preventDefault(); items[items.length - 1]?.focus(); }
            else if ((event.key === "Enter" || event.key === " ") && index >= 0) { event.preventDefault(); pick(options.find((option) => option.id === items[index].dataset.value)); }
            else if (event.key === "Tab") setOpen(false);
          } },
        ...options.map((option) => {
          const selected = option.id === value;
          const unavailable = !!option.unavailable && !selected;
          return h("div", { key: option.id, role: "option", tabIndex: -1, "data-value": option.id,
              "aria-selected": selected, "aria-disabled": unavailable || undefined, "data-disabled": unavailable ? "" : undefined,
              className: "buzz-select-option", "data-selected": selected ? "" : undefined,
              onPointerMove: (event) => { if (!unavailable && document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true }); },
              onFocus: (event) => event.currentTarget.setAttribute("data-highlighted", ""),
              onBlur: (event) => event.currentTarget.removeAttribute("data-highlighted"),
              onClick: () => pick(option) },
            h("span", { className: "buzz-select-option-main" },
              h("span", { className: "buzz-select-option-content" }, option.label,
                option.detail ? h("span", { className: "buzz-select-option-description text-body-sm text-subtle" }, option.detail) : null)),
            h("span", { className: "buzz-select-indicator", "data-selected": selected ? "" : undefined },
              icon(ICON.check, 14)));
        })));
  };

  /** The same closed pill over a transparent native <select>: the OS menu
   * opens. The pill shows no hover or open state (the select takes the pointer). */
  const Native = ({ label, value, options, onChange, disabled, shape = "capsule", title, placeholder = "Choose", describedBy }) => {
    if (canSelect(value, options) && !describedBy)
      return hostSelect({ label, value, options, onChange, disabled, placeholder, title });
    const current = options.find((option) => option.id === value);
    return h("div", { "data-buzz-ui": "", className: "buzz-select text-body", "data-variant": "compact", "data-appearance": "outlined", style: { position: "relative" } },
      h(Button, { variant: "outline", size: "sm", shape, disabled, title, tabIndex: -1, "aria-hidden": true }, shown(current, placeholder), chevron()),
      h("select", { "aria-label": label, "aria-describedby": describedBy, value, disabled, onChange: (event) => onChange(event.target.value),
          style: { position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: disabled ? "not-allowed" : "pointer", font: "inherit" } },
        ...options.map((option) => h("option", { key: option.id, value: option.id, disabled: !!option.unavailable && option.id !== value }, option.label))));
  };
  const Pill = nativeSelect ? Native : Popup;

  /** Field.tsx around Textarea.tsx (AgentInstructions), or around Input.tsx
   * when `rows` is 1: label, the text, a muted description or the error. */
  const TextField = ({ label, description, error, optional = false, value, onChange, rows = 8, maxLength, placeholder, disabled, autoFocus, onKeyDown, secret = false, code = false }) => {
    const id = React.useId();
    if (buzzControls.Field && buzzControls.Input && rows === 1 && !secret && !autoFocus && !onKeyDown)
      return h(buzzControls.Field, { label, description, error, optional },
        h(buzzControls.Input, { value, disabled, maxLength, placeholder, onValueChange: onChange }));
    return h("div", { "data-buzz-ui": "", className: "buzz-field" },
      h("label", { className: "buzz-field-label", htmlFor: id }, label,
        optional ? h(Fragment, null, " ", h("span", { className: "buzz-field-optional" }, "Optional")) : null),
      rows === 1
        // One line: Field around Input.tsx (ComposerLinkDialog's Text and URL).
        // `secret` hides what is typed, and asks the browser not to keep or correct it.
        ? h("input", { id, type: secret ? "password" : "text", ...(secret ? { autoComplete: "off", spellCheck: false } : {}), maxLength, placeholder, value, disabled, autoFocus, onKeyDown,
          "data-buzz-ui": "", className: "buzz-input",
          "data-invalid": error ? "" : undefined, "aria-invalid": error ? "true" : undefined,
          onChange: (event) => onChange(event.target.value) })
        // `code` is for something a computer reads: every character the same width, and nothing corrected.
        : h("textarea", { id, rows, maxLength, placeholder, value, disabled, autoFocus, onKeyDown,
          ...(code ? { spellCheck: false, autoCapitalize: "off", autoCorrect: "off", style: { fontFamily: "var(--font-mono)", fontSize: "var(--text-mono)", lineHeight: "var(--text-mono--line-height)" } } : {}),
          "data-buzz-ui": "", className: "buzz-textarea", "data-variant": "text", "data-surface": "inset", "data-appearance": "outlined",
          "data-invalid": error ? "" : undefined, "aria-invalid": error ? "true" : undefined,
          onChange: (event) => onChange(event.target.value) }),
      description && !error ? h("p", { className: "buzz-field-description" }, description) : null,
      error ? h("div", { className: "buzz-field-error-track" }, h("div", { role: "alert", className: "buzz-field-error" }, error)) : null);
  };

  // Layout, in the spacing Buzz's Settings screens use (Tailwind utilities
  // Buzz itself uses, so its stylesheet has them).
  const GAPS = { 2: "grid gap-2", 4: "grid gap-4", section: "grid gap-section-gap" };
  const each = (children) => (Array.isArray(children) ? children : [children]);
  /** A column of sections, cards or fields. `as: "form"` makes it the form
   * (with `onSubmit`); gap 4 between sections, 2 within a field. */
  const Stack = ({ as = "div", gap, onSubmit, children }) =>
    buzzControls.SettingsGroup ? h(as, { onSubmit, style: { display: "grid", gridTemplateColumns: "minmax(0, 1fr)",
      gap: gap === 2 ? "var(--space-2)" : gap === "section" ? "var(--space-section-gap)" : "var(--space-4)" } }, ...each(children)) :
    h(as, { className: GAPS[one(VARIANTS.Stack.gap, gap)], onSubmit, style: { gridTemplateColumns: "minmax(0, 1fr)" } }, ...each(children));
  /** Builderlab's sign-in column: lines and a button, left-aligned. */
  const Column = ({ gap, children }) =>
    h("div", { "data-buzz-ui": "", className: one(VARIANTS.Column.gap, gap) === 2 ? "flex flex-col items-start gap-2" : "flex flex-col items-start gap-4" }, ...each(children));
  /** A row of buttons that wraps. */
  const Actions = ({ children }) => h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-2)" } }, ...each(children));

  // ---- Cards, pages and panels ------------------------------------------------

  /** Header.tsx (not inline): a settings card's or page's title, with an
   * optional eyebrow, subtitle and actions. In Settings it reads as Buzz's own
   * card titles (GitHub, Claude). */
  const Header = ({ title, subtitle, eyebrow, actions, id, level }) =>
    h("div", { "data-buzz-ui": "", className: "buzz-content-header" },
      h("div", { className: "buzz-content-header-copy" },
        eyebrow ? h("p", { className: "buzz-content-header-eyebrow" }, eyebrow) : null,
        h(`h${one(VARIANTS.Header.level, level)}`, { id, className: "buzz-content-header-title" }, title),
        subtitle ? h("p", { className: "buzz-content-header-subtitle" }, subtitle) : null),
      actions ? h("div", { className: "buzz-content-header-actions" }, ...each(actions)) : null);

  /** IconButton.tsx: a ghost icon button. `glyph` is an ICON name; `large`
   * draws the 18px artwork Buzz uses in a panel header (16px elsewhere).
   * Name it with `label`. */
  const IconButton = ({ label, glyph, large = false, disabled, onClick, ...props }) =>
    buzzControls.IconButton && !onClick?.length && accepts(props, ["title", "aria-pressed", "aria-expanded"])
      ? h(buzzControls.IconButton, { ...props, "aria-label": label, title: props.title ?? label, disabled, onClick,
          size: "sm", variant: "ghost", icon: icon(ICON[glyph] ?? ICON.check, large ? 18 : 16) }) :
    h("button", { type: "button", ...props, "aria-label": label, title: props.title ?? label, disabled,
        "data-buzz-ui": "", className: "buzz-button", "data-variant": "ghost", "data-size": "sm", "data-button-shape": "capsule",
        "data-icon-variant": "ghost", "data-icon-size": "sm", "data-icon-shape": "control", "data-disabled": disabled ? "" : undefined,
        onClick: (event) => { if (!disabled) onClick?.(event); } },
      h("span", { className: "buzz-button-label" }, icon(ICON[glyph] ?? ICON.check, large ? 18 : 16)));

  // ---- Semantic tint palette (light + dark adaptive via color-mix) ------------
  // Our drawings use Black 4 blue and Buzz's theme-aware ink. Host controls keep their own styles.
  const BRICK_BLUE = "#2f6fd0";
  const TINT = {
    cyan: "var(--text-secondary)",
    amber: "var(--text-standard)",
    violet: "var(--text-secondary)",
    teal: BRICK_BLUE,
    good: BRICK_BLUE,
    magenta: "var(--text-standard)",
  };
  const tintDot = (tone) => (TINT[tone] ? { background: TINT[tone] } : { background: "var(--text-secondary)" });
  const tintSurface = (tone) => (TINT[tone] ? {
    background: `color-mix(in srgb, ${TINT[tone]} 14%, var(--surface-panel))`,
    color: "var(--text-standard)",
    border: `1px solid color-mix(in srgb, ${TINT[tone]} 26%, transparent)`,
  } : {
    background: "var(--surface-inset)",
    color: "var(--text-secondary)",
    border: "1px solid var(--border-standard)",
  });

  /** PanelHeader.tsx: a page's or drill-in's bar: `navigation` (a back
   * IconButton) first, the title (or custom `lead`), optional `meta` pill,
   * then `actions`. `glyph`: a dock page's own title, drawn as Buzz's pages
   * draw theirs (PanelHeaderLabel: inset, with its icon). `hideTrailing`: a form leaves out the
   * frame's full-page button, which would drop what was typed. */
  const PanelHeader = ({ title, lead, meta: own, navigation, actions, glyph, transparent = false, hideTrailing = false }) => {
    const frame = FRAME && React.useContext ? React.useContext(FRAME) : null;
    const meta = own ?? (glyph && frame?.whose ? Caption(frame.whose) : null);
    React.useLayoutEffect?.(() => frame?.claim(), [frame?.claim]);
    const trailing = hideTrailing ? null : frame?.trailing ?? null;
    // Buzz draws a section's own title with PanelHeaderLabel, which it doesn't offer plugins: its PanelHeader
    // would draw Reviews larger and further left than Jobs. So a title with an icon keeps the copy below.
    if (buzzControls.PanelHeader && !frame && !lead && !glyph && typeof title === "string")
      return h(buzzControls.PanelHeader, { title, navigation,
        actions: actions || meta ? h(Fragment, null, meta, ...each(actions)) : undefined });
    return h("header", { "data-buzz-ui": "", className: "panel-header", "data-variant": "default",
        style: transparent ? { background: "transparent", borderBottom: "none" } : undefined },
      navigation ?? null,
      h("div", { className: "panel-header-title", style: lead || meta ? { display: "flex", alignItems: "center", gap: "var(--space-2)", minWidth: 0 } : undefined },
        ...(lead != null ? each(lead) : title == null ? [] : [glyph
          ? h("div", { className: "panel-header-label" },
              ICON[glyph] ? h("span", { className: "panel-header-label-icon", "aria-hidden": true }, icon(ICON[glyph], 16)) : null,
              h("h2", null, title))
          : h("h2", { className: "text-label text-primary" }, title)]),
        meta ?? null),
      actions || trailing ? h("div", { className: "panel-header-actions" }, ...each(actions ?? null), trailing) : null);
  };
  /** One bar per panel: `header` is the panel's own bar until a screen inside draws a PanelHeader, which
   * takes its place. `trailing` (the full-page button) sits at the end of whichever bar is showing, and `whose` (the
   * business, when there is more than one) stays beside a section's own title. */
  const PanelFrame = ({ header, trailing, whose = null, children }) => {
    const [claims, setClaims] = React.useState(0);
    const claim = React.useCallback(() => { setClaims((n) => n + 1); return () => setClaims((n) => n - 1); }, []);
    const value = React.useMemo(() => ({ claim, trailing, whose }), [claim, trailing, whose]);
    return h(Subview, { header: claims ? null : header },
      FRAME ? h(FRAME.Provider, { value }, ...each(children)) : children);
  };
  /** Back, saying where it goes ("All jobs"): a PanelHeader's `navigation`. */
  const BackButton = ({ label, onClick, ...props }) =>
    h(Button, { size: "sm", variant: "ghost", onClick, ...props }, icon(ICON.back, 16), label);

  /** Buzz supplies the outer surface. Pages own their inset and scroll. */
  const Page = ({ label, header, fill = false, onFocus, onBlur, children }) =>
    h("section", { "aria-label": label, onFocus, onBlur,
        style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0, minWidth: 0, containerType: "inline-size" } },
      header ?? null,
      h("div", { style: { display: "flex", flexDirection: "column", flex: 1, minHeight: 0,
          ...(!fill ? { overflow: "auto", padding: "var(--space-panel-inset)", gap: "var(--space-4)" } : {}) } },
        ...each(children)));

  /** Where a scrolling box is, kept in `place` ({ top }), an object the caller holds: the box opens there, another
   * `place` in the same box opens at its own, and no `place` leaves it alone. Work that draws a moment later is
   * waited for, until the person scrolls. */
  const usePlace = (place) => {
    const held = React.useRef(null);
    React.useEffect(() => () => { held.current = null; }, []);
    const ref = (node) => {
      if (!node || (held.current?.node === node && held.current.place === place)) return;
      const mine = held.current = { node, place, settling: false };
      if (!place) return;
      const top = place.top ?? 0, until = Date.now() + 2000;
      node.scrollTop = top;
      if (typeof requestAnimationFrame !== "function" || !(node.scrollTop < top - 1)) return;
      mine.settling = true;
      const again = () => {
        if (held.current !== mine || !mine.settling) return;
        node.scrollTop = top;
        if (node.scrollTop < top - 1 && Date.now() < until) requestAnimationFrame(again);
        else mine.settling = false;
      };
      requestAnimationFrame(again);
    };
    if (!place) return { ref };
    const stop = () => { if (held.current) held.current.settling = false; };
    return { ref, onWheel: stop, onPointerDown: stop, onKeyDown: stop,
      onScroll: (event) => { if (event.target === event.currentTarget && !held.current?.settling) place.top = event.currentTarget.scrollTop; } };
  };

  /** A drill-in inside a panel (PanelSubview): its bar stays put while the body scrolls. */
  const Subview = ({ header, footer, children }) =>
    h("div", { "data-buzz-ui": "", style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 } }, header, ...each(children), footer ?? null);
  /** A panel's whole surface (a Subview's frame), which knows when it has focus. */
  const Surface = ({ label, onFocus, onBlur, children }) =>
    h("div", { "data-buzz-ui": "", role: "region", "aria-label": label, onFocus, onBlur, style: { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 } }, ...each(children));
  /** A side panel's body: Buzz leaves the inset to the panel (as GitHub's). `narrow`: the content sits in a
   * reading column, as each tab's content does on Buzz's Agents page (AgentsPage.module.css `.content`: 48rem, centred).
   * `snug`: less above and below, for live work that needs the height. */
  const PanelBody = ({ fit = false, snug = false, narrow = false, place, children }) =>
    h("div", { "data-buzz-ui": "", ...usePlace(place), style: { padding: snug ? "var(--space-2) var(--space-panel-inset)" : "var(--space-panel-inset)", overflowY: fit ? "hidden" : "auto", minHeight: 0, flex: 1, display: "flex", flexDirection: "column", gap: "var(--space-4)", color: "var(--text-standard)" } },
      ...(narrow ? [h("div", { style: { display: "flex", flexDirection: "column", gap: "var(--space-4)", width: "100%", maxWidth: "48rem", marginInline: "auto" } }, ...each(children))] : each(children)));

  /** A child that fills the rest of a `fill` page (an embedded browser). */
  const Fill = ({ children }) => h("div", { style: { flex: 1, minHeight: 0, display: "flex" } }, ...each(children));
  /** A bar above a page's body (Activity's toolbar). `trailing` sits right-aligned.
   * `flush` lets Buzz underline tabs rest cleanly on the bottom hairline border. */
  const Toolbar = ({ trailing, flush = false, transparent = false, children }) =>
    h("div", { "data-buzz-ui": "", style: { display: "flex", flex: "0 0 auto", minHeight: flush ? "2.75rem" : "var(--size-panel-header)", flexWrap: "wrap", alignItems: "center",
      justifyContent: trailing ? "space-between" : undefined,
      gap: "var(--space-2)",
      padding: flush ? "0 var(--space-5)" : "var(--space-2) calc(var(--space-1) + var(--space-2))",
      background: transparent ? "transparent" : undefined,
      borderBottom: "1px solid var(--border-standard)" } },
      trailing ? h("div", { className: "flex flex-wrap items-center gap-2", style: { minWidth: 0 } }, ...each(children)) : each(children),
      trailing ? h("div", { className: "flex flex-wrap items-center gap-2", style: { minWidth: 0, paddingBlock: flush ? "var(--space-1)" : undefined } }, ...each(trailing)) : null);

  /** Badge.tsx: non-interactive metadata pill (neutral | success). */
  const Badge = ({ children, tone }) =>
    buzzControls.Badge ? h(buzzControls.Badge, { tone: one(VARIANTS.Badge.tone, tone) }, children) :
    h("span", { "data-buzz-ui": "", className: "buzz-badge", "data-size": "xs", "data-tone": one(VARIANTS.Badge.tone, tone) }, children);

  /** Tinted Buzz-native capsule pill (stage badge, demand pill, status pill, or
   * interactive upvote/publish pill). Adapts cleanly to light and dark themes. */
  const TonePill = ({ tone = "neutral", dot = false, size = "sm", active = false, srSuffix, onClick, disabled = false, loading = false, title, "aria-label": ariaLabel, children }) => {
    if (onClick && buzzControls.Button) return h(Button, { size, title, "aria-label": ariaLabel, onClick, disabled, loading,
      variant: active ? "prominent" : "subtle" }, children, srSuffix ? h("span", { className: "sr-only" }, srSuffix) : null);
    const solid = active && TINT[tone];
    const surface = solid
      ? { background: TINT[tone], color: TINT[tone] === BRICK_BLUE ? "#ffffff" : "var(--surface-panel)", border: `1px solid ${TINT[tone]}` }
      : tintSurface(tone);
    const md = size === "md";
    const shared = {
      title, "aria-label": ariaLabel,
      className: "text-caption whitespace-nowrap tabular-nums",
      style: {
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.375rem",
        height: md ? "2rem" : onClick ? "1.625rem" : "1.4375rem",
        padding: md ? "0 0.875rem" : onClick ? "0 0.6875rem" : "0 0.5625rem",
        borderRadius: "var(--radius-pill)", fontWeight: 500, lineHeight: 1,
        fontSize: md ? "0.8125rem" : undefined,
        cursor: onClick ? (disabled || loading ? "default" : "pointer") : "default",
        opacity: disabled ? 0.55 : 1,
        ...surface,
      },
    };
    const body = [
      dot ? h("span", { key: "dot", "aria-hidden": true, style: { width: "6px", height: "6px", borderRadius: "var(--radius-pill)", flex: "none", ...(solid ? { background: "currentColor" } : tintDot(tone)) } }) : null,
      h("span", { key: "label" }, children),
      srSuffix ? h("span", { key: "sr", className: "sr-only" }, srSuffix) : null,
      loading ? h(Spinner, { key: "spin" }) : null,
    ];
    if (onClick) return h("button", { type: "button", ...shared, disabled: disabled || loading, "aria-pressed": active || undefined, onClick }, ...body);
    return h("span", shared, ...body);
  };

  /** Quiet capsule filter pills for secondary toolbar filtering. */
  const FilterPills = ({ label, value, items = [], onChange }) =>
    buzzControls.Tabs ? h(buzzControls.Tabs, { label, value, items, variant: "capsule", size: "sm", onValueChange: onChange }) :
    h("div", { "data-buzz-ui": "", role: "group", "aria-label": label, className: "flex flex-wrap items-center gap-1" },
      ...items.map((item) => {
        const active = item.value === value;
        return h("button", {
          key: item.value, type: "button", "aria-pressed": active,
          onClick: () => onChange?.(item.value),
          className: "text-caption whitespace-nowrap",
          style: {
            height: "1.75rem", padding: "0 0.6875rem", borderRadius: "var(--radius-pill)", fontWeight: 500, cursor: "pointer",
            background: active ? "var(--surface-inset)" : "transparent",
            color: active ? "var(--text-standard)" : "var(--text-secondary)",
            border: active ? "1px solid var(--border-standard)" : "1px solid transparent",
          },
        }, item.label);
      }));

  /** Quiet inset content card with an optional muted header label and trailing count. */
  const ContextBox = ({ label, trailing, inset = true, padded = true, children }) =>
    h("section", { "data-buzz-ui": "", style: { display: "flex", flexDirection: "column", gap: "var(--space-2)", minWidth: 0 } },
      label || trailing ? h("div", { className: "flex items-center justify-between gap-2" },
        label ? h("span", { className: "text-caption text-subtle", style: { fontWeight: 500 } }, label) : h("span", null),
        trailing != null ? h("span", { className: "text-caption text-subtle tabular-nums" }, String(trailing)) : null) : null,
      h("div", {
        style: {
          minWidth: 0, overflow: "hidden",
          borderRadius: "var(--radius-container)",
          border: "1px solid var(--border-standard)",
          background: inset ? "var(--surface-inset)" : "var(--surface-panel)",
          padding: padded ? "var(--space-3) var(--space-4)" : 0,
          color: "var(--text-standard)",
        },
      }, ...each(children)));

  /** SearchField.tsx (default InputGroup variant): search icon, native search
   * input, optional shortcut keycap hint when empty, and clear IconButton when non-empty. */
  const SearchField = ({ value, onChange, label = "Search", placeholder = "Search", disabled = false, width, inputRef, shortcut }) => {
    const localRef = React.useRef(null);
    if (buzzControls.SearchField && !inputRef && !shortcut)
      return h("div", { style: { width: width ?? "15rem", maxWidth: "100%", minWidth: 0 } },
        h(buzzControls.SearchField, { value, label, placeholder, disabled, variant: "compact", onValueChange: onChange }));
    const ref = inputRef ?? localRef;
    return h("div", { "data-buzz-ui": "", "data-surface": "inset", className: "buzz-input-group",
        style: { width: width ?? "15rem", maxWidth: "100%", minWidth: width ? undefined : "11rem" } },
      h("span", { className: "buzz-input-leading", "aria-hidden": true }, icon(ICON.search, 16)),
      h("input", { ref, type: "search", "data-buzz-ui": "", className: "buzz-input", "aria-label": label,
        placeholder, value, disabled, autoCorrect: "off", autoCapitalize: "none", spellCheck: false,
        onChange: (event) => onChange(event.target.value) }),
      value ? h("span", { className: "buzz-input-trailing" },
        h(IconButton, { label: `Clear ${label.toLowerCase()}`, glyph: "x", disabled, onClick: () => { onChange(""); ref.current?.focus?.(); } }))
        : shortcut ? h("span", { className: "buzz-input-trailing", "aria-hidden": true }, h(Kbd, null, shortcut)) : null);
  };

  /** EmptyState.tsx. `frame` "none" drops the card border. */
  const EmptyState = ({ glyph, title, description, action, frame }) =>
    buzzControls.EmptyState && typeof title === "string" ? h(buzzControls.EmptyState, { title, description, action, frame,
      icon: ICON[glyph] ? icon(ICON[glyph], 32) : undefined }) :
    h("div", { "data-buzz-ui": "", className: "buzz-empty-state", "data-frame": frame === "none" ? "none" : undefined },
      h("div", { className: "buzz-empty-state-content" },
        glyph ? h("span", { className: "buzz-empty-state-icon", "aria-hidden": true }, icon(ICON[glyph], 32)) : null,
        h("div", { className: "buzz-empty-state-copy" },
          h("h3", { className: "buzz-empty-state-title" }, title),
          description ? h("p", { className: "buzz-empty-state-description" }, description) : null),
        action ? h("div", { className: "buzz-empty-state-action" }, action) : null));

  // Older hosts reserve a wider slot for the glyph. In a mixed list the
  // fallback (e.g. the business picker) must match the current host rows.
  const navigationSlot = leading => h("span", { style: { display: "inline-flex", flex: "0 0 1.25rem", justifyContent: "center", alignItems: "center" } }, leading);

  /** NavigationItem.tsx (variant row): a list row that opens something.
   * `multiline` lets the label wrap. */
  const NavItem = ({ label, icon: leading, trailing, selected = false, multiline = false, onClick, ...props }) =>
    buzzControls.NavigationItem && !onClick?.length && accepts(props, ["aria-label", "disabled"])
      ? h(buzzControls.NavigationItem, { ...props, label, icon: leading, trailing, selected, multiline, onClick }) :
    h("button", { type: "button", ...props, "data-buzz-ui": "", className: "navigation-item", "data-variant": "row",
        "data-selected": selected ? "" : undefined, "aria-current": selected ? "page" : undefined, "data-multiline": multiline ? "" : undefined, onClick },
      leading && !buzzControls.NavigationItem ? navigationSlot(leading) : leading,
      h("span", { className: "navigation-item-label" }, label),
      trailing == null ? null : h("span", { className: "navigation-item-trailing" }, trailing));

  // Buzz exposes Popover, NavigationItem and IconButton, but not AllPlugins.
  // Keep focus on the same control when moving its row in the keyed list.
  const ShortcutMenu = ({ label, rows, onChange, footer }) => {
    const [open, setOpen] = React.useState(false);
    const [line, setLine] = React.useState(null);
    const list = React.useRef(null), drag = React.useRef(null), focus = React.useRef(null);
    const trigger = React.useRef(null), pressedOpen = React.useRef(false);
    // The public NavigationItem filters out popup ARIA props and refs.
    const button = () => trigger.current?.querySelector("button");
    React.useLayoutEffect(() => {
      button()?.setAttribute("aria-haspopup", "dialog");
      button()?.setAttribute("aria-expanded", String(open));
    }, [open]);
    React.useLayoutEffect(() => {
      const node = focus.current;
      focus.current = null;
      if (open && node && list.current?.contains(node)) node.focus();
    }, [rows, open]);
    const change = (id, over, after) => {
      focus.current = list.current?.ownerDocument.activeElement;
      onChange(id, over, after);
    };
    const key = (event, i) => {
      const keys = ["ArrowUp", "ArrowDown", "Home", "End"];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const down = event.key === "ArrowDown";
      const next = i + (down ? 1 : -1);
      if (event.currentTarget.firstElementChild.contains(event.target) && keys.indexOf(event.key) < 2) {
        if (rows[next]?.pinned) change(rows[i].id, rows[next].id, down);
        return;
      }
      const at = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : (next + rows.length) % rows.length;
      list.current.children[at]?.children[1].querySelector("button")?.focus();
    };
    const end = () => { drag.current = null; setLine(null); };
    const move = (event, row, commit) => {
      const id = drag.current;
      if (!id) return;
      event.preventDefault();
      event.stopPropagation();
      const box = event.currentTarget.getBoundingClientRect();
      const after = event.clientY >= box.top + box.height / 2;
      if (commit) {
        end();
        if (id !== row.id) change(id, row.id, after);
      } else {
        const from = rows.find(item => item.id === id);
        if (!from || id === row.id || (!from.pinned && !row.pinned)) return setLine(null);
        // Unpinning always lands in alphabetical order.
        const target = row.pinned ? row : rows.find(item => !item.pinned &&
          from.label.localeCompare(item.label, undefined, { sensitivity: "base" }) < 0);
        const edge = { id: target?.id ?? rows.at(-1).id, after: row.pinned ? after : !target };
        if (line?.id !== edge.id || line.after !== edge.after) setLine(edge);
      }
    };
    const pin = ["M7 3h10l-1 9 3 3v1H5v-1l3-3z", "M12 16v6"];
    const grip = ["M9 5v.1M15 5v.1M9 12v.1M15 12v.1M9 19v.1M15 19v.1"];
    const grid = "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z";
    // Popover always supplies a small button. Until it accepts a navigation
    // trigger, use that button only as a positioning anchor for the host portal.
    // The actual row is the only visible, focusable and accessible control.
    const dismiss = event => {
      if (!open || (event.key !== "Escape" && event.key !== "ArrowLeft")) return;
      event.preventDefault();
      event.stopPropagation();
      end();
      setOpen(false);
      button()?.focus();
    };
    return h("div", { style: { position: "relative" }, onKeyDownCapture: dismiss },
      h("div", { ref: trigger,
        // An outside press may dismiss the portal before the click arrives.
        onPointerDownCapture: () => { pressedOpen.current = open; },
        onKeyDown: event => {
          pressedOpen.current = false;
          if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }
        } },
        h(NavItem, { label, icon: icon(grid, 16), trailing: icon(ICON.right, 16),
          onClick: () => { setOpen(!open && !pressedOpen.current); pressedOpen.current = false; } })),
      h("div", { inert: true, "aria-hidden": true, style: { position: "absolute", top: 0, right: 0, visibility: "hidden" } },
      h(buzzControls.Popover, { label, title: label, side: "right", align: "start", size: "default",
        open, onOpenChange: value => { if (!value) end(); setOpen(value); } },
      h("div", { ref: list }, ...rows.map((row, index) => {
        const name = (row.pinned ? "Unpin " : "Pin ") + row.label;
        const mark = line?.id === row.id && drag.current !== row.id;
        return h("div", { key: row.id, onKeyDown: event => key(event, index), draggable: true,
          onDragStart: event => {
            event.stopPropagation();
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-buzz-shortcut", row.id);
            drag.current = row.id;
          },
          onDragOver: event => move(event, row, false), onDrop: event => move(event, row, true), onDragEnd: end,
          style: { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", alignItems: "center", cursor: "grab",
            boxShadow: mark ? "inset 0 " + (line.after ? "-2px" : "2px") + " currentColor" : undefined } },
          h("span", { style: { width: "1.75rem" } }, row.pinned ? h(buzzControls.IconButton, {
            "aria-label": "Reorder " + row.label, title: "Drag, or use the arrow keys, to reorder", size: "sm", variant: "ghost",
            icon: icon(grip, 16, { strokeWidth: 4 }) }) : null),
          h("div", null, h(NavItem, { label: row.label, icon: row.icon, trailing: row.trailing,
            onClick: () => { setOpen(false); row.onClick(); } })),
          h(buzzControls.IconButton, { "aria-label": name, title: name, "aria-pressed": row.pinned, size: "sm", variant: "ghost",
            icon: icon(pin, 16, { fill: row.pinned ? "currentColor" : "none" }), onClick: () => change(row.id) }));
      })),
      footer ? h(NavItem, { label: footer.label, icon: footer.icon, onClick: () => { setOpen(false); footer.onClick(); } }) : null)));
  };

  /** Tabs.tsx, variant "panel" size "sm": pick one of a few items. The
   * indicator is measured from the selected tab, as Base UI does. `fit`: each
   * tab is as wide as its words and never wraps, for four in a narrow list. */
  const Tabs = ({ label, value, items, onChange, variant = "panel", fit = false }) => {
    if (buzzControls.Tabs && items.every(item => typeof item.value === "string" && typeof item.label === "string"))
      return h(buzzControls.Tabs, { label, value, variant: fit ? "navigation" : variant, size: "sm", onValueChange: onChange,
        items: items.map(item => ({ value: item.value, label: item.label, disabled: item.disabled,
          icon: TINT[item.tone] ? h("span", { "aria-hidden": true, style: { ...tintDot(item.tone), width: 7, height: 7, borderRadius: "50%" } }) : undefined,
          trailing: item.count > 0 ? h(CountBadge, { count: item.count, label: `${item.count} ${item.label}` })
            : item.dot ? h(Dot, { label: `${item.label} updated` }) : undefined })) });
    return h(LegacyTabs, { label, value, items, onChange, variant, fit });
  };
  const LegacyTabs = ({ label, value, items, onChange, variant, fit }) => {
    const list = React.useRef(null);
    const bar = React.useRef(null);
    React.useLayoutEffect(() => {
      const place = () => {
        const tab = list.current?.querySelector?.('[role="tab"][aria-selected="true"]');
        if (!tab || !bar.current) return;
        bar.current.style.setProperty("--active-tab-left", `${tab.offsetLeft}px`);
        bar.current.style.setProperty("--active-tab-width", `${tab.offsetWidth}px`);
        bar.current.hidden = false;
      };
      place();
      const watch = typeof ResizeObserver === "function" && list.current ? new ResizeObserver(place) : null;
      watch?.observe(list.current);
      return () => watch?.disconnect();
    }, [value, items.length]);
    const keys = (event) => {
      const at = items.findIndex((item) => item.value === value);
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step || at < 0) return;
      event.preventDefault();
      const next = items[(at + step + items.length) % items.length];
      onChange(next.value);
      requestAnimationFrame?.(() => list.current?.querySelector?.('[role="tab"][aria-selected="true"]')?.focus());
    };
    return h("div", { "data-buzz-ui": "", className: "buzz-tabs", "data-variant": one(VARIANTS.Tabs.variant, variant), "data-size": "sm", "data-orientation": "horizontal" },
      h("div", { ref: list, role: "tablist", "aria-label": label, "aria-orientation": "horizontal", className: "buzz-tabs-list", "data-orientation": "horizontal", onKeyDown: keys },
        h("span", { ref: bar, className: "buzz-tabs-indicator", hidden: true }),
        ...items.map((item) => {
          const selected = item.value === value;
          return h("span", { key: item.value, className: "buzz-tabs-item" },
            h("button", { type: "button", role: "tab", className: "buzz-tabs-tab", style: fit ? { flex: "1 1 auto", paddingInline: "var(--space-1h)", whiteSpace: "nowrap" } : undefined, title: item.label, "aria-selected": selected, tabIndex: selected ? 0 : -1,
                "data-selected": selected ? "" : undefined, "data-orientation": "horizontal", "data-tab-value": item.value, onClick: () => onChange(item.value) },
              item.tone ? h("span", { "aria-hidden": true, style: { width: "7px", height: "7px", borderRadius: "var(--radius-pill)", flex: "none", ...tintDot(item.tone) } }) : null,
              h("span", null, item.label),
              item.count > 0 ? h(CountBadge, { count: item.count, label: `${item.count} ${item.label}` }) : null,
              !item.count && item.dot ? h(Dot, { label: `${item.label} updated` }) : null));
        })));
  };

  /** Accordion.tsx, variant "form", one item: a section that opens. */
  const Disclosure = ({ title, glyph, summary, children, defaultOpen = false, onToggle }) => {
    const id = React.useId();
    const [open, setOpen] = React.useState(defaultOpen);
    if (buzzControls.Accordion) return h(buzzControls.Accordion, { variant: "form", value: open ? [id] : [],
      onValueChange: values => { const next = values.includes(id); setOpen(next); onToggle?.(next); },
      items: [{ value: id, title: h("span", { style: { display: "flex", alignItems: "center", gap: "var(--space-2)" } },
        ICON[glyph] ? icon(ICON[glyph], 16) : null, title, !open && summary ? Caption(summary) : null), content: children }] });
    return h("div", { "data-buzz-ui": "", className: "buzz-accordion", "data-variant": "form" },
      h("div", { className: "buzz-accordion-item" },
        h("h3", { className: "buzz-accordion-heading" },
          h("button", { type: "button", id: `${id}-trigger`, className: "buzz-accordion-trigger text-body", "aria-expanded": open, "aria-controls": `${id}-panel`,
              // `onToggle` hears it, for a screen that keeps it open after coming back.
              onClick: () => { setOpen(!open); onToggle?.(!open); } },
            // `glyph`: an ICON name drawn before the title (a gear before Technical details).
            h("span", { className: "flex items-center gap-2", style: { minWidth: 0 } }, glyph && ICON[glyph] ? h("span", { "aria-hidden": true, style: { display: "grid", color: "var(--text-secondary)" } }, icon(ICON[glyph], 16)) : null, h("span", { style: summary ? { flex: "none" } : undefined }, title),
              // `summary`: the start of what is inside, on the same line, while it is closed.
              summary && !open ? h("span", { className: "text-caption text-subtle", style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, summary) : null),
            icon(ICON.chevron, 14, summary ? { style: { flex: "none" } } : undefined))),
        h("div", { id: `${id}-panel`, role: "region", "aria-labelledby": `${id}-trigger`, className: "buzz-accordion-panel", hidden: !open },
          open ? children : null)));
  };

  /** CountBadge.tsx: a count (99+ above 99); nothing at 0. `label` says it in words. */
  const CountBadge = ({ count, label }) => {
    if (!(count > 0)) return null;
    if (buzzControls.CountBadge) return h(buzzControls.CountBadge, { count, label });
    return h("span", { "data-buzz-ui": "", className: "buzz-count-badge", role: "img", "aria-label": label }, count > 99 ? "99+" : String(count));
  };
  /** The unread dot Buzz's rows use: something waits on you, without a count. */
  const Dot = ({ label }) =>
    h("span", { role: "img", "aria-label": label, title: label, style: { display: "grid", placeItems: "center", width: "var(--space-2)", height: "var(--space-2)" } },
      h("span", { style: { width: "var(--space-2)", height: "var(--space-2)", borderRadius: "var(--radius-pill)", background: "var(--text-navigation-unread)" } }));

  /** InlineChip.tsx, an inert link chip (what a link renderer shows in a message). */
  const LinkChip = ({ label }) =>
    h("span", { "data-buzz-ui": "", className: "inline-chip", "data-kind": "link", "data-state": "resolved", role: "img", "aria-label": `Link ${label}` },
      icon(ICON.link, 16, { className: "inline-chip-icon" }),
      h("span", { className: "inline-chip-label" }, label));

  /** A one-time code to confirm elsewhere, as Pairing shows its code. */
  const OneTimeCode = ({ code, label = "Code" }) =>
    h("fieldset", { className: "m-0 w-full whitespace-nowrap rounded-xl border border-shell-edge bg-surface px-4 py-4" },
      h("legend", { className: "sr-only" }, label),
      h("span", { className: "sr-only" }, String(code).split("").join(" ")),
      h("span", { "aria-hidden": true, className: "font-mono text-title font-semibold tracking-widest" }, code));
  /** Pairing's code column: the code above its buttons. */
  const CodeColumn = ({ children }) => h("div", { className: "flex w-64 max-w-full shrink-0 flex-col gap-3" }, ...each(children));

  /** A failure with its retry (relay-staff's Failure). */
  const Failure = ({ message, retry, retryLabel = "Retry" }) =>
    h("div", { className: "flex flex-wrap items-center gap-2" },
      h("p", { role: "alert", className: "text-body-sm text-danger" }, message),
      retry ? h(Button, { size: "sm", onClick: retry }, retryLabel) : null);
  /** `.notice`: something that needs a person, not broken (a warning). */
  const Notice = ({ title, children }) =>
    h("div", { role: "status", className: "notice" }, title ? h("h3", null, title) : null, ...each(children));

  // ---- Reviews: the work, the decision and the list ------------------------------

  /** ValueChip.tsx: a short read-only value (a stake, a fact). `glyph`: an
   * ICON name for its 12px mark; `emphasis`: the label in the standard weight
   * (the stake), else the chip's own. */
  /** Buzz's categorical tints (tokens.css: a step-3 surface under step-12
   * text, with a step-11 mark), the tones a chip, a glyph tile or a flow's
   * dot takes. Anything else draws the default. */
  // Keep legacy tone names at call sites. Use ink for small text in both themes.
  const INK = { background: "var(--surface-inset)", color: "var(--text-standard)", mark: "var(--text-standard)" };
  const BLUE_ACCENT = { background: `color-mix(in srgb, ${BRICK_BLUE} 12%, var(--surface-panel))`, color: "var(--text-standard)", mark: BRICK_BLUE };
  const CATEGORICAL = {
    green: BLUE_ACCENT, good: BLUE_ACCENT,
    blue: INK, amber: INK, purple: INK,
  };
  const tinted = (tone) => (CATEGORICAL[tone] ? { background: CATEGORICAL[tone].background, color: CATEGORICAL[tone].color } : undefined);
  const Chip = ({ label, glyph, picture, pictures, title, tone }) => {
    const marks = Array.isArray(pictures) && pictures.length ? pictures.filter(Boolean).slice(0, 3) : picture ? [picture] : [];
    if (buzzControls.ValueChip && marks.length <= 1 && !tone)
      return h(buzzControls.ValueChip, { title, icon: marks.length ? h(Picture, { src: marks[0], size: 14 }) :
        ICON[glyph] ? icon(ICON[glyph], 14) : undefined }, label);
    return h("span", { "data-buzz-ui": "", className: "buzz-value-chip", style: tinted(tone) },
      // `picture` / `pictures`: product marks (data URLs) on a crisp light tile so SVGs read clearly in light & dark mode.
      marks.length ? h("span", { className: "buzz-value-chip-icon", "aria-hidden": true, style: { display: "inline-flex", alignItems: "center", gap: "2px" } },
        ...marks.map((src, idx) => h("span", { key: idx, style: { display: "inline-flex", alignItems: "center", justifyContent: "center", width: "16px", height: "16px", borderRadius: "4px", background: "#fff", padding: "1px", boxShadow: "inset 0 0 0 1px var(--border-standard)" } },
          h("img", { src, alt: "", width: 14, height: 14, style: { display: "block", width: "100%", height: "100%", objectFit: "contain" } }))))
        : glyph && ICON[glyph] ? h("span", { className: "buzz-value-chip-icon", "aria-hidden": true }, icon(ICON[glyph], 12)) : null,
      h("span", { className: "buzz-value-chip-text", title: title ?? (typeof label === "string" ? label : undefined) }, label));
  };
  /** An explainer card in Diffs' card frame: a glyph on the inset tile, an
   * eyebrow, a title and its body (a step in a flow, a question's answer).
   * With `onClick`, draws as a real button so keyboard and focus rings work. */
  const InfoCard = ({ glyph, eyebrow, title, lead, number, tone, accent, badge, onClick, children }) => {
    // `number` ("01") sits top right, across from the glyph's tile; `tone`
    // tints the tile with one of Buzz's categorical pairs; `accent` adds a
    // left highlight rule; `badge` sits beside `title`; `lead` is the
    // emphasised line under the title.
    const tile = glyph && ICON[glyph] ? h("span", { "aria-hidden": true, style: { display: "grid", placeItems: "center", width: "var(--size-control)", height: "var(--size-control)",
      borderRadius: "var(--radius-control)", background: CATEGORICAL[tone]?.background ?? "var(--surface-inset)", color: CATEGORICAL[tone]?.mark ?? "var(--text-standard)" } }, icon(ICON[glyph], 18)) : null;
    const accentBorder = accent && CATEGORICAL[accent] ? { borderInlineStart: `3px solid ${CATEGORICAL[accent].mark}` } : undefined;
    const baseStyle = { ...card, ...accentBorder, display: "flex", flexDirection: "column", gap: "var(--space-2)", padding: "var(--space-4)" };
    const content = [
      number ? h("span", { key: "num", className: "flex items-start justify-between gap-2" }, tile ?? h("span"), h("span", { className: "text-caption text-subtle tabular-nums" }, number)) : tile,
      eyebrow ? h("span", { key: "eye", className: "text-caption text-subtle" }, eyebrow) : null,
      title ? (badge
        ? h("div", { key: "title", className: "flex flex-wrap items-center gap-2" }, h("h3", { className: "m-0 text-label text-standard" }, title), badge)
        : h("h3", { key: "title", className: "m-0 text-label text-standard" }, title)) : null,
      lead ? h("p", { key: "lead", className: "m-0 text-label-sm text-standard" }, lead) : null,
      ...each(children),
    ];
    if (typeof onClick === "function") {
      return h("button", {
        type: "button",
        "data-buzz-ui": "",
        onClick,
        style: { ...baseStyle, width: "100%", textAlign: "start", cursor: "pointer", font: "inherit", color: "inherit" },
      }, ...content);
    }
    return h("article", { "data-buzz-ui": "", style: baseStyle }, ...content);
  };
  /** Chips in a row that wraps. */
  const ChipRow = ({ children }) => h("div", { className: "flex flex-wrap items-center gap-2", style: { minWidth: 0 } }, ...each(children));

  // ---- How Agents Work: a page's opening, drawn as Buzz opens a profile ----
  /** ProfileHero's hero (`.hero`, copied) with one of Buzz's backdrop
   * treatments washed in behind it (`--gradient-4`: orchid field by day,
   * ultraviolet by night), the way an agent's picture washes in behind its
   * profile and fades out below. A centred title and lede, then `children`
   * (a FlowStrip). */
  const Hero = ({ label, title, lede, children }) =>
    h("section", { "aria-label": label, className: copied("hero", "hero"), style: { gap: "var(--space-6)", padding: "calc(var(--space-8) + var(--space-4)) var(--space-4) var(--space-6)", textAlign: "center", overflow: "hidden" } },
      h(CopiedStyles),
      h("div", { className: copied("hero", "avatarBackdrop"), "aria-hidden": true },
        h("div", { className: copied("hero", "avatarBackdropImage"), style: { backgroundImage: "var(--gradient-4)", "--profile-backdrop-filter": "none", "--profile-backdrop-scale": "1", "--profile-backdrop-opacity": "0.85" } })),
      h("div", { style: { display: "grid", gap: "var(--space-3)", justifyItems: "center", maxWidth: "40rem" } },
        h("h2", { className: "m-0 text-title text-standard", style: { textWrap: "balance" } }, title),
        lede ? h("p", { className: "m-0 text-body-lg text-secondary", style: { textWrap: "pretty" } }, lede) : null),
      // What follows (a FlowStrip) keeps its width and scrolls sideways when the panel is narrow.
      children ? h("div", { style: { width: "100%", overflowX: "auto", paddingBlock: "var(--space-2)" } }, ...each(children)) : null);

  /** How a request becomes work, as a strip across a hero: agents on a dashed
   * path, each named by a floating callout, Attention's sonar rings (copied)
   * behind the first, and a Human gate (a Switch, set, that no one can flip
   * here) before the last. `stages`: { title, detail, name, picture, glyph,
   * tone, below }; `gate`: { label }. */
  const FlowStrip = ({ label, stages = [], gate, compact = false }) => {
    const callout = (stage) => h("span", { style: { position: "relative", zIndex: 1, display: "inline-flex", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-1h) var(--space-3)", borderRadius: "var(--radius-control)",
        border: "1px solid var(--border-standard)", background: "var(--surface-panel)", boxShadow: "var(--shadow-xs)", whiteSpace: "nowrap" } },
      h("span", { "aria-hidden": true, style: { flex: "none", width: "var(--space-2)", height: "var(--space-2)", borderRadius: "var(--radius-pill)", background: CATEGORICAL[stage.tone]?.mark ?? "var(--text-subtle)" } }),
      h("span", { style: { display: "grid", textAlign: "start" } },
        h("span", { className: "text-label-sm text-standard" }, stage.title),
        stage.detail ? h("span", { className: "text-caption text-subtle" }, stage.detail) : null));
    const node = (stage, index) => h("span", { style: { position: "relative", display: "grid", placeItems: "center", width: "3.75rem", height: "3.75rem" } },
      index === 0 ? h("span", { "aria-hidden": true, style: { position: "absolute", inset: "-0.75rem", color: "var(--text-subtle)", "--sonar-ring-opacity": 0.2 } },
        ...[0, 1, 2].map((ring) => h("span", { key: ring, className: copied("sonar", "attention-sonar-ring"), style: { inset: `${ring * 15}%` } }))) : null,
      h("span", { style: { position: "relative", display: "grid", placeItems: "center", width: "100%", height: "100%", borderRadius: "50%", background: "var(--surface-panel)",
          border: `1px solid ${index === 0 ? CATEGORICAL[stage.tone]?.mark ?? "var(--border-prominent)" : "var(--border-standard)"}`, boxShadow: "var(--shadow-xs)" } },
        h("span", { "aria-hidden": true, style: { display: "grid", width: "2.5rem", height: "2.5rem" } }, h(AgentPortrait, { name: stage.name, picture: stage.picture })),
        stage.glyph && ICON[stage.glyph] ? h("span", { "aria-hidden": true, style: { position: "absolute", right: "-0.25rem", bottom: "-0.25rem", display: "grid", placeItems: "center", width: "1.375rem", height: "1.375rem",
          borderRadius: "var(--radius-pill)", background: "var(--surface-panel)", border: "1px solid var(--border-standard)", boxShadow: "var(--shadow-xs)", color: "var(--text-secondary)" } }, icon(ICON[stage.glyph], 12)) : null));
    const rows = { display: "grid", gridTemplateRows: "3.25rem 3.75rem 3.25rem", rowGap: "var(--space-4)", justifyItems: "center", minWidth: 0 };
    const gateMark = gate ? h("span", { style: rows },
      h("span"),
      h("span", { role: "img", "aria-label": gate.label, style: { alignSelf: "center", display: "inline-flex", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-1) var(--space-3) var(--space-1) var(--space-1h)",
          borderRadius: "var(--radius-pill)", border: "1px solid var(--border-standard)", background: "var(--surface-panel)", boxShadow: "var(--shadow-xs)", whiteSpace: "nowrap" } },
        h("span", { "aria-hidden": true, style: { display: "grid", pointerEvents: "none" } }, h(Switch, { checked: true, onCheckedChange: () => {}, tabIndex: -1, "aria-hidden": true })),
        h("span", { className: "text-label-sm text-standard" }, gate.label)),
      h("span")) : null;
    if (compact) return h("div", { role: "list", "aria-label": label,
      style: { display: "grid", gap: "var(--space-3)", marginInline: "auto", width: "fit-content", textAlign: "start" } },
      ...stages.map((stage, index) => h("div", { key: stage.title, role: "listitem",
        style: { display: "flex", alignItems: "center", gap: "var(--space-3)" } },
        h(Picture, { src: stage.picture, size: 32, name: stage.name }),
        h("div", null, h("div", { className: "text-label text-standard" }, stage.title),
          h("div", { className: "text-label-sm text-secondary" }, stage.detail)),
        gate && index === stages.length - 1 ? h(Chip, { label: gate.label, glyph: "user" }) : null)));
    const columns = stages.map((stage, index) => (gate && index === stages.length - 1 ? "auto minmax(0, 1fr)" : "minmax(0, 1fr)")).join(" ");
    return h("div", { role: "group", "aria-label": label, style: { position: "relative", width: "100%", minWidth: "38rem" } },
      h("svg", { "aria-hidden": true, xmlns: "http://www.w3.org/2000/svg", style: { position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" } },
        h("line", { x1: "4%", x2: "96%", y1: "50%", y2: "50%", stroke: BRICK_BLUE, strokeWidth: 2, strokeDasharray: "4 6", strokeLinecap: "round" })),
      h("div", { role: "list", style: { position: "relative", display: "grid", gridTemplateColumns: columns, columnGap: "var(--space-2)", alignItems: "center" } },
        ...stages.flatMap((stage, index) => [
          h("span", { key: stage.title, role: "listitem", "aria-label": stage.detail ? `${stage.title}: ${stage.detail}` : stage.title, style: rows },
            h("span", { style: { alignSelf: "end" } }, stage.below ? null : callout(stage)),
            node(stage, index),
            h("span", { style: { alignSelf: "start" } }, stage.below ? callout(stage) : null)),
          gate && index === stages.length - 2 ? h(Fragment, { key: "gate" }, gateMark) : null,
        ])));
  };

  /** Accordion.tsx, several items (variant "form") in one SettingsGroup card,
   * so they read as Buzz's rows: `items` { id, title, summary, content }; `open`: the
   * ids open at first. `summary`: what is inside, on the same line, while it is closed. */
  const Accordion = ({ label, items = [], open = [] }) =>
    buzzControls.Accordion ? h("div", { role: "group", "aria-label": label }, h(buzzControls.Accordion, { variant: "form", defaultValue: open,
      items: items.map(item => ({ value: item.id, title: item.summary ? Lines(Strong(item.title), Caption(item.summary)) : item.title, content: item.content })) })) :
    h("div", { "data-buzz-ui": "", className: "buzz-settings-group", "data-layout": "rows", role: "list", "aria-label": label },
      ...items.map((item) => h("div", { key: item.id, role: "listitem", style: { paddingBlock: "var(--space-1)" } },
        h(Disclosure, { title: item.title, summary: item.summary, defaultOpen: open.includes(item.id) }, item.content))));

  /** A table in Diffs' card frame (as ChangeTable draws its rows): column
   * heads in the caption role, a row per entry, each cell a kit part.
   * `columns`: { key, label, align, width }; `rows`: { id, cells: { [key] } }. */
  const RosterTable = ({ label, columns = [], rows = [] }) =>
    h("div", { "data-buzz-ui": "", role: "region", "aria-label": label, style: { ...card, overflowX: "auto" } },
      h("table", { style: { width: "100%", borderCollapse: "collapse" } },
        h("thead", null, h("tr", null, ...columns.map((col) => h("th", { key: col.key, scope: "col", className: "text-caption text-subtle whitespace-nowrap",
          style: { textAlign: col.align ?? "start", fontWeight: "var(--type-weight-medium)", padding: "var(--space-3) var(--space-4)", borderBottom: "1px solid var(--border-standard)", width: col.width } }, col.label)))),
        h("tbody", null, ...rows.map((row, index) => h("tr", { key: row.id }, ...columns.map((col) => h("td", { key: col.key,
          style: { padding: "var(--space-3) var(--space-4)", verticalAlign: "middle", textAlign: col.align ?? "start", borderTop: index ? "1px solid var(--border-standard)" : undefined, whiteSpace: col.wrap ? "normal" : "nowrap" } },
          row.cells?.[col.key] ?? null)))))));

  /** Diffs' card (bundled/diffs, Diffs.module.css `.card`/`.fileHeader`):
   * the frame around a change. */
  const card = { minWidth: 0, overflow: "hidden", border: "1px solid var(--border-standard)", borderRadius: "var(--radius-control)", background: "var(--surface-panel)", color: "var(--text-standard)" };
  const cardHeader = { display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-2) var(--space-3)", background: "var(--surface-inset)" };
  /** Diffs' insert and delete fills (`--diff-code-insert/delete-background-color`):
   * a tint on the words, never red text (red means broken). */
  const RUN = { added: { background: "var(--affordance-success)", borderRadius: "var(--space-half)", textDecoration: "none" },
    removed: { background: "var(--affordance-danger)", borderRadius: "var(--space-half)", textDecoration: "line-through" } };
  /** A word diff as Diffs draws inserted and deleted code: `runs` of
   * { kind: same | added | removed, text }, under its `label`. */
  const DiffText = ({ label, runs }) =>
    h("figure", { style: { ...card, margin: 0 } },
      label ? h("figcaption", { className: "text-caption text-subtle", style: cardHeader }, label) : null,
      h("p", { className: "m-0 text-body", style: { padding: "var(--space-3)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" } },
        ...runs.map((run, index) => run.kind === "same" ? h(Fragment, { key: index }, run.text)
          : h(Fragment, { key: index },
              h(run.kind === "added" ? "ins" : "del", { style: { ...RUN[run.kind], color: "inherit" } },
                h("span", { className: "sr-only" }, run.kind === "added" ? "Added: " : "Removed: "), run.text),
              // A removed word and its replacement read as two words.
              run.kind === "removed" && runs[index + 1]?.kind === "added" ? " " : null))));

  /** Settings before and after, in Diffs' card: each row its label, Now and
   * After; a changed row's new value carries the insert tint, an unchanged
   * row reads once, quietly. */
  const ChangeTable = ({ rows, now = "Now", after = "After" }) =>
    h("div", { "data-buzz-ui": "", role: "table", "aria-label": "Changes", style: card },
      ...rows.map((row, index) => h("div", { key: index, role: "row", style: { display: "grid", gap: "var(--space-1)", padding: "var(--space-3)", borderTop: index ? "1px solid var(--border-standard)" : undefined } },
        row.label ? h("span", { role: "rowheader", className: "text-caption text-subtle" }, row.label) : null,
        row.changed
          ? h(Fragment, null,
              h("span", { role: "cell", className: "text-body-sm text-subtle", style: { display: "grid", gridTemplateColumns: "3.5rem minmax(0, 1fr)", gap: "var(--space-2)" } },
                h("span", { className: "text-caption" }, now), h("span", { style: { overflowWrap: "anywhere" } }, row.before || "None")),
              h("span", { role: "cell", className: "text-body text-standard", style: { display: "grid", gridTemplateColumns: "3.5rem minmax(0, 1fr)", gap: "var(--space-2)" } },
                h("span", { className: "text-caption text-subtle" }, after), h("span", { style: { overflowWrap: "anywhere" } }, h("mark", { style: { ...RUN.added, color: "inherit" } }, row.after || "None"))))
          : h("span", { role: "cell", className: "text-body-sm text-subtle", style: { overflowWrap: "anywhere" } }, `Unchanged: ${row.after || row.before || "None"}`))));

  /** Before and after images, side by side in Diffs' card. `before`/`after`:
   * data URLs; `loading`: the image is still coming. */
  const MediaPair = ({ before, after, loading = false, label = "The work" }) => {
    const figure = (src, caption) => h("figure", { key: caption, style: { margin: 0, display: "grid", gap: "var(--space-1)", minWidth: 0 } },
      src ? h("img", { src, alt: `${label}: ${caption}`, style: { display: "block", width: "100%", height: "auto", borderRadius: "var(--radius-control)", background: "var(--surface-inset)" } })
        : h("div", { role: "img", "aria-label": `${caption} loading`, style: { aspectRatio: "4 / 3", borderRadius: "var(--radius-control)", background: "var(--surface-inset)" } }),
      h("figcaption", { className: "text-caption text-subtle" }, caption));
    return h("div", { "data-buzz-ui": "", "aria-busy": loading || undefined, style: { ...card, display: "grid", gridTemplateColumns: before ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)", gap: "var(--space-3)", padding: "var(--space-3)" } },
      before ? figure(before, "Now") : null, figure(loading ? null : after, before ? "After" : "The new version"));
  };

  /** The bar fixed under a panel's body (Activity's toolbar border, at the
   * bottom): a `status` line, then the actions. `stacked`: a field above.
   * A long status wraps in full and scrolls past a third of the window, so
   * the actions stay on screen. */
  /** `roomy`: the status is sentences to read before choosing, so it takes its own line before it gets narrow.
   * `notice`: what could change the answer, on its own line right above the buttons. Never capped or scrolled: it is
   * there to be read before the click. `onReach`: the pointer got to the bar, a moment before any click. */
  const DecisionBar = ({ status, notice, stacked = false, roomy = false, onReach, children }) =>
    h("div", { "data-buzz-ui": "", role: "group", "aria-label": "Decision", onPointerEnter: onReach ? () => { onReach(); } : undefined, style: { flex: "0 0 auto", display: "flex", flexDirection: stacked ? "column" : "row", flexWrap: "wrap",
        alignItems: stacked ? "stretch" : "center", justifyContent: "space-between", gap: "var(--space-2) var(--space-3)",
        padding: "var(--space-3) var(--space-panel-inset)", borderTop: "1px solid var(--border-standard)", background: "var(--surface-panel)", boxShadow: "var(--shadow-xs)" } },
      status ? h("div", { "aria-live": "polite", style: { minWidth: 0, flex: stacked ? undefined : roomy ? "1 1 22rem" : "1 1 8rem", maxBlockSize: "min(16rem, 34vh)", overflowY: "auto" } }, status) : null,
      notice ? h("div", { role: "status", style: { flex: stacked ? undefined : "1 0 100%", minWidth: 0, display: "grid", gap: "var(--space-2)" } }, notice) : null,
      ...(children == null ? [] : [stacked ? h("div", { key: "actions", className: "grid gap-2" }, ...each(children))
        : h("div", { key: "actions", className: "flex flex-wrap items-center gap-2" }, ...each(children))]));

  /** A placeholder in the real layout while it loads (Buzz has no skeleton:
   * inset bars in the place of the lines). `layout`: item | list | board. */
  const Skeleton = ({ layout = "item" }) => {
    if (buzzControls.LoadingRegion) return h(buzzControls.LoadingRegion, { pending: true, label: "Loading" });
    const bar = (width, height = "var(--space-3)", key) => h("span", { key, style: { display: "block", width, height, borderRadius: "var(--space-1)", background: "var(--surface-inset)" } });
    if (layout === "board") {
      return h("div", { "data-buzz-ui": "", "aria-busy": true, style: { display: "grid", gridTemplateColumns: "repeat(4, minmax(14rem, 1fr))", gap: "var(--space-3)", padding: "var(--space-4)", overflow: "auto" } },
        h("span", { className: "sr-only", role: "status" }, "Loading"),
        ...[0, 1, 2, 3].map((col) => h("div", { key: col, style: { display: "grid", gap: "var(--space-2)", alignContent: "start", padding: "var(--space-3)", borderRadius: "var(--radius-container)", border: "1px solid var(--border-standard)", background: "var(--surface-inset)" } },
          bar("45%", "var(--space-4)", "h"),
          ...[0, 1, 2].map((row) => h("span", { key: row, style: { display: "grid", gap: "var(--space-2)", padding: "var(--space-3)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-standard)", background: "var(--surface-panel)" } },
            bar(row % 2 ? "75%" : "90%", "var(--space-3)", "t"),
            bar("60%", "var(--space-3)", "s"))))));
    }
    const rows = layout === "list"
      ? [0, 1, 2, 3].map((n) => h("span", { key: n, style: { display: "grid", gap: "var(--space-2)", padding: "var(--space-2) var(--space-control-inset)" } }, bar("40%", "var(--space-3)", "a"), bar(n % 2 ? "70%" : "85%", "var(--space-4)", "b")))
      : [bar("30%", "var(--space-3)", "a"), bar("80%", "var(--space-6)", "b"), h("span", { key: "c", className: "flex flex-wrap items-center gap-2" }, bar("6rem", "var(--space-5)", "c1"), bar("4rem", "var(--space-5)", "c2"), bar("5rem", "var(--space-5)", "c3")), bar("100%", "8rem", "d")];
    return h("div", { "data-buzz-ui": "", "aria-busy": true, style: { display: "grid", gap: "var(--space-4)" } }, h("span", { className: "sr-only", role: "status" }, "Loading"), ...rows);
  };

  /** RadioGroup.tsx and Radio (variant "card" or "default"): one choice among
   * a few. Each option is a card (`title`, one-line `description`); the
   * chosen one takes Buzz's selected tint. The label activates the radio, as
   * Buzz's does, so the whole card is the hit target. */
  const ChoiceCards = ({ label, value, onChange, options = [], disabled = false, variant = "card", size = "md" }) => {
    const base = React.useId();
    if (buzzControls.RadioGroup && options.every(option => typeof option.id === "string"))
      return h(buzzControls.RadioGroup, { "aria-label": label, value, variant, size, disabled, onValueChange: onChange,
        options: options.map(option => ({ value: option.id, label: option.title, description: option.description, disabled: option.disabled })) });
    const kind = variant === "default" ? "default" : "card";
    const dim = size === "sm" ? "sm" : "md";
    return h("div", { "data-buzz-ui": "", role: "radiogroup", "aria-label": label, className: "buzz-radio-group", "data-size": dim },
      ...options.map((option, index) => {
        const checked = option.id === value;
        const off = disabled || !!option.disabled;
        const controlId = `${base}-${index}`;
        return h("label", { key: option.id, className: "buzz-choice", "data-variant": kind, "data-size": dim, htmlFor: controlId },
          h("button", { type: "button", id: controlId, role: "radio", "aria-checked": checked, "aria-labelledby": `${controlId}-label`,
              "aria-describedby": option.description ? `${controlId}-description` : undefined, disabled: off,
              "data-buzz-ui": "", className: "buzz-radio", "data-variant": kind, "data-size": dim,
              "data-checked": checked ? "" : undefined, "data-disabled": off ? "" : undefined,
              onClick: () => { if (!off && !checked) onChange?.(option.id); } },
            checked ? h("span", { className: "buzz-radio-indicator" }) : null),
          h("span", null,
            h("span", { id: `${controlId}-label`, className: "buzz-choice-label" }, option.title),
            option.description ? h("span", { id: `${controlId}-description`, className: "buzz-choice-description" }, option.description) : null));
      }));
  };

  /** Checkbox.tsx (Base UI Checkbox.Root) without its label: the row names it. */
  const Checkbox = ({ checked, onCheckedChange, label, disabled, size = "md" }) =>
    buzzControls.Checkbox ? isolated(h(buzzControls.Checkbox, { checked, disabled, size, onCheckedChange,
      label: h("span", { className: "sr-only" }, label) })) :
    h("button", { type: "button", role: "checkbox", "aria-checked": !!checked, "aria-label": label, disabled,
        "data-buzz-ui": "", className: "buzz-checkbox", "data-size": size === "sm" ? "sm" : "md",
        "data-checked": checked ? "" : undefined, "data-disabled": disabled ? "" : undefined,
        onClick: (event) => { event.stopPropagation(); if (!disabled) onCheckedChange(!checked); } },
      checked ? h("span", { "aria-hidden": true, style: { display: "flex" } }, icon(ICON.check, size === "sm" ? 12 : 14)) : null);

  /** Activity's row (MessageListRow, NavigationItem multiline) in a
   * NavigationCard, so a Checkbox can sit beside it without nesting controls:
   * `title` (the sender's place), `subtitle` (the preview's), `meta` (the
   * date's). `picked`/`onPick`: an explicit selection; `quiet`: muted;
   * `status`: where it stands, as `{ tone, label }` in the signal tones; `chips`:
   * optional quiet metadata chips beside it, both beneath the subtitle;
   * `trailing`: one quick action beside the row, outside its button.
   * `thumbnailComing`: its picture is being read, so the row keeps the room. */
  const OpenRow = ({ selected, onOpen, children }) => buzzControls.NavigationItem
    ? h(buzzControls.NavigationItem, { selected, current: "true", multiline: true, onClick: onOpen,
        label: h("span", { style: { display: "flex", alignItems: "center", gap: "var(--space-2)", minWidth: 0 } }, children) })
    : h("button", { type: "button", "data-variant": "row", "data-multiline": "", "data-buzz-ui": "", className: "navigation-item",
        "data-selected": selected ? "" : undefined, "aria-current": selected ? "true" : undefined, onClick: onOpen }, children);
  const SelectRow = ({ title, subtitle, meta, avatar, thumbnail, thumbnailComing = false, status, chips, selected = false, picked, onPick, pickLabel, onOpen, quiet = false, trailing }) =>
    h("li", { style: { minWidth: 0, listStyle: "none" } },
      h("div", { "data-buzz-ui": "", "data-navigation-card": "", "data-tone": "default", className: "navigation-card",
          style: { borderRadius: "var(--radius-control)", border: selected ? `1px solid ${BRICK_BLUE}` : "1px solid transparent",
            background: selected ? "var(--surface-panel)" : undefined, boxShadow: selected ? "var(--shadow-xs)" : undefined } },
        h("div", { className: "navigation-card-row" },
          h(OpenRow, { selected, onOpen },
            // MessageListRow's avatar slot (`.rowAvatar`): who made it.
            avatar ? h("span", { style: { display: "grid", flex: "none", width: "var(--space-8)", height: "var(--space-8)", placeItems: "center", alignSelf: subtitle || chips?.length || thumbnail ? "flex-start" : "center", marginBlockStart: subtitle || chips?.length || thumbnail ? "var(--space-row-gap)" : undefined } }, avatar) : null,
            h("span", buzzControls.NavigationItem ? { style: { flex: 1, minWidth: 0 } } : { className: "navigation-item-label" },
              h("span", { style: { display: "flex", flexDirection: "column", gap: "var(--space-1)", minWidth: 0, whiteSpace: "normal", paddingBlock: "var(--space-row-gap)" } },
                h("span", { style: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "var(--space-1) var(--space-control-inset)" } },
                  h("strong", { className: `text-label-sm ${quiet ? "text-subtle" : "text-standard"}`, style: { minWidth: 0, overflowWrap: "anywhere" } }, title),
                  meta ? h("span", { className: "text-caption text-subtle tabular-nums", style: { flex: "0 0 auto" } }, meta) : null),
                subtitle ? h("span", { className: "text-body-sm text-subtle", style: { maxInlineSize: "64ch", overflow: "hidden", overflowWrap: "anywhere", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" } }, subtitle) : null,
                status || chips?.length ? h("span", { className: "flex flex-wrap items-center gap-1", style: { marginBlockStart: "var(--space-half)" } },
                  status ? h(SignalPill, { key: "status", tone: status.tone }, status.label) : null,
                  ...(chips ?? []).map((chip, index) => h(Chip, { key: chip.label ?? index, label: chip.label, glyph: chip.glyph, picture: chip.picture, pictures: chip.pictures, title: chip.title, tone: chip.tone }))) : null,
                // One height whether it is here or on its way, so a picture that lands never moves the rows under it.
                thumbnail || thumbnailComing ? h(thumbnail ? "img" : "span", { ...(thumbnail ? { src: thumbnail, alt: "" } : { "aria-hidden": true }), style: { display: "block", boxSizing: "border-box", width: "100%", height: "5rem", objectFit: "cover", objectPosition: "top", background: "var(--surface-inset)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-standard)", marginBlockStart: "var(--space-1)" } }) : null))),
          onPick ? h("span", { style: { order: -1, flex: "none", display: "grid", placeItems: "center", paddingBlock: "calc(var(--space-row-gap) + var(--space-half))", paddingInlineStart: "var(--space-control-inset)" } },
            h(Checkbox, { checked: !!picked, onCheckedChange: onPick, label: pickLabel ?? (typeof title === "string" ? `Select ${title}` : "Select") })) : null,
          trailing ? h("span", { style: { flex: "none", display: "grid", placeItems: "center", paddingInlineEnd: "var(--space-control-inset)" } }, trailing) : null)));

  /** A titled list of rows (Activity's list): `label`, a quiet `count` pill,
   * optional `spaced`, and optional `tone` ("attention" tints the dot and count softly amber). */
  const ListGroup = ({ label, count, spaced = false, tone, children }) =>
    h("section", { "data-buzz-ui": "", style: { display: "grid", gap: spaced ? "var(--space-2)" : "var(--space-1h)", minWidth: 0 } },
      label ? h("h3", { className: "text-caption text-subtle", style: { margin: 0, padding: "0 var(--space-control-inset)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)", fontWeight: "var(--type-weight-medium)" } },
        h("span", { style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1h)", minWidth: 0 } },
          tone === "attention" ? h("span", { "aria-hidden": true, style: { flex: "none", width: "var(--space-2)", height: "var(--space-2)", borderRadius: "var(--radius-pill)", background: "var(--text-standard)" } }) : null,
          h("span", null, label)),
        count ? h("span", { className: "text-caption tabular-nums", style: { padding: "0 var(--space-1h)", borderRadius: "var(--radius-pill)",
          background: tone === "attention" ? "var(--surface-inset)" : "var(--surface-panel)",
          color: tone === "attention" ? "var(--text-standard)" : "var(--text-subtle)",
          border: tone === "attention" ? undefined : "1px solid var(--border-standard)" } }, String(count)) : null) : null,
      h("ul", { role: "list", style: { margin: 0, padding: 0, display: "grid", gap: spaced ? "0.625rem" : "var(--space-1)" } }, ...each(children)));

  /** Whether the element is narrower than `width`, measured itself: a panel can be narrow in a wide window. */
  const useNarrow = (box, width) => {
    const [narrow, setNarrow] = React.useState(false);
    React.useLayoutEffect(() => {
      const node = box.current;
      if (!node || typeof ResizeObserver !== "function") return undefined;
      const measure = () => setNarrow(node.clientWidth < width);
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(node);
      return () => watch.disconnect();
    }, []);
    return narrow;
  };

  /** Activity's workspace: the list pane beside the preview (Inbox.module.css
   * `.workspace`, `.listPane`, `.scroll`). Too narrow for both, the preview
   * takes the space while it shows something. `listFooter` sits pinned at the
   * bottom of the queue rail (e.g. keyboard shortcuts). `place`: an object the
   * caller keeps, where the list's scroll is remembered while the list is away. */
  const Split = ({ label, list, listHeader, listFooter, detail, showing = false, collapsed = false, place }) => {
    const box = React.useRef(null);
    const rail = usePlace(place);
    const narrow = useNarrow(box, 720);
    const pane = { display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 };
    return h("div", { ref: box, "data-buzz-ui": "", style: { display: "flex", flex: 1, minWidth: 0, minHeight: 0 } },
      // `collapsed`: the detail takes the whole width (Reviews' focus on one item).
      (narrow || collapsed) && showing ? null : h("div", { role: "region", "aria-label": label, style: { ...pane, flex: narrow ? 1 : "0 0 min(26rem, 40%)", background: "var(--surface-inset)", borderRight: narrow ? undefined : "1px solid var(--border-standard)" } },
        // `listHeader` (the list's filters) stays put while the list scrolls under it.
        listHeader ? h("div", { style: { flex: "0 0 auto", padding: "var(--space-3) var(--space-3) var(--space-2)", borderBottom: "1px solid var(--border-standard)", background: "var(--surface-panel)" } }, listHeader) : null,
        h("div", { ...rail, style: { flex: 1, minHeight: 0, overflow: "auto", padding: "var(--space-3) var(--space-2) var(--space-panel-inset)" } }, list),
        listFooter ? h("div", { style: { flex: "0 0 auto", padding: "var(--space-2) var(--space-3)", borderTop: "1px solid var(--border-standard)", background: "var(--surface-panel)" } }, listFooter) : null),
      narrow && !showing ? null : h("div", { style: { ...pane, flex: 1, background: "var(--surface-panel)" } }, typeof detail === "function" ? detail(narrow) : detail));
  };

  /** Avatar.tsx at a row's size: a picture, or its name's first letter.
   * `shape` squircle for an agent, circle for a person. */
  const Avatar = ({ name, picture, size = "small", shape = "circle", label }) => {
    if (buzzControls.Avatar) return h(buzzControls.Avatar, { src: picture || undefined, alt: label ?? "", size, shape,
      fallback: (Array.from(String(name ?? "").trim())[0] ?? "?").toUpperCase() });
    const [failed, setFailed] = React.useState(false);
    const letter = (Array.from(String(name ?? "").trim())[0] ?? "?").toUpperCase();
    const dim = one(VARIANTS.Avatar.size, size);
    return h("span", { className: "buzz-avatar-status", "data-size": dim, "data-shape": shape === "squircle" ? "squircle" : "circle" },
      h("span", { "data-buzz-ui": "", className: "buzz-avatar", "data-size": dim, "data-avatar-shape": shape === "squircle" ? "squircle" : "circle", "data-fallback-surface": "subtle",
          role: label ? "img" : undefined, "aria-label": label, "aria-hidden": label ? undefined : true },
        picture && !failed
          ? h("img", { src: picture, alt: "", loading: "lazy", decoding: "async", referrerPolicy: "no-referrer", "data-loaded": "true", onError: () => setFailed(true) })
          : h("span", { "data-avatar-fallback": "", "aria-hidden": true }, letter)));
  };
  /** Who made something and what set it off, as Buzz writes a message's
   * author line: the maker's Avatar and name (and the app they used), then
   * the origin with its mark. `onOrigin` makes the origin open its thread.
   * `inline`: the origin and `children` (chips) share the author's line, the chips first with `originLast`. */
  const Byline = ({ avatar, name, badge, detail, origin, originGlyph, onOrigin, inline = false, originLast = false, children }) => {
    const mark = originGlyph && ICON[originGlyph] ? originGlyph : null;
    const from = !origin ? null : onOrigin
      ? h(Button, { variant: "link", size: "text", title: inline ? `From ${origin}` : undefined, onClick: onOrigin }, h(Fragment, null, mark ? icon(ICON[mark], 12, { style: { marginInlineEnd: "var(--space-1)", verticalAlign: "-1px" } }) : null, origin))
      : h("span", { className: "flex items-center gap-1 text-caption text-subtle" }, mark ? icon(ICON[mark], 12) : null, origin);
    return (
    h("div", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-1)", minWidth: 0 } },
      h("div", { className: "flex flex-wrap items-center gap-2", style: { minWidth: 0 } },
        avatar ?? null,
        h("span", { className: "text-label-sm text-standard", style: { minWidth: 0, overflowWrap: "anywhere" } }, name),
        // Badge.tsx (tone success): a fact Black 4 checked, not one the agent reported.
        badge ? h("span", { "data-buzz-ui": "", className: "buzz-badge", "data-size": "xs", "data-tone": "success" }, badge) : null,
        detail ? h("span", { className: "text-caption text-subtle", style: { minWidth: 0, overflowWrap: "anywhere" } }, detail) : null,
        ...(inline ? [originLast ? each(children) : [], from ? h("span", { key: "from", style: { minWidth: 0 } }, from) : null, originLast ? [] : each(children)].flat() : [])),
      from && !inline ? h("span", null, from) : null));
  };
  /** The work, big: a frame that takes the panel's height (Diffs' card,
   * `.preview`), with its Now / After toggle at the top. The live work area is
   * sized by the article's grid. Buzz places the native browser using its
   * measured bounds, regardless of any DOM overflow clipping.
   * `live`: a page Buzz draws, out of the plugin's reach. `tall` ({ px, width }): how high and wide the content in its picture
   * is, when there is one. A frame shorter than that says there is more below. In a frame narrower than the content its words
   * wrap taller, and without a picture nobody knows: then it says there may be, however short it is: how far it wraps can't be worked out.
   * `onFull`: opens the work bigger, on the same thin line. */
  const Canvas = ({ label, toolbar, fit = false, compact = false, live = false, tall = null, onFull, children }) => {
    const body = React.useRef(null);
    const [room, setRoom] = React.useState(null);
    React.useLayoutEffect(() => {
      const node = body.current;
      if (!live || !node || typeof ResizeObserver !== "function") return undefined; // only live work says how much is below
      const measure = () => { const now = `${node.clientWidth}x${node.clientHeight}`; setRoom(now); };
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(node);
      return () => watch.disconnect();
    }, [live]);
    const [wide, high] = String(room ?? "0x0").split("x").map(Number), shown = live && high > 0;
    const more = !shown ? null : !tall ? "May be more below" : tall.px > high + 24 ? "More below: scroll" : wide < tall.width + 48 ? "May be more below" : null;
    return h("figure", { "aria-label": label, style: { ...card, borderRadius: "var(--radius-container)", boxShadow: "var(--shadow-xs)", margin: 0, position: "relative", display: "flex", flexDirection: "column", flex: compact ? "0 0 auto" : "1 1 auto", minHeight: fit ? 0 : compact ? "14rem" : "min(34rem, 64vh)", maxHeight: compact ? "26rem" : undefined } },
      toolbar ? h("div", { style: { ...cardHeader, justifyContent: "space-between", borderBottom: "1px solid var(--border-standard)" } }, ...each(toolbar)) : null,
      h("div", { ref: body, style: { flex: 1, minHeight: 0, display: "flex", alignItems: "stretch", justifyContent: "center", overflow: "auto", background: "var(--surface-inset)" } }, ...each(children)),
      more || onFull ? h("div", { style: { flex: "none", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: onFull ? "space-between" : "center", gap: "0 var(--space-3)", padding: "var(--space-half) var(--space-3)", borderTop: "1px solid var(--border-standard)" } },
        h("span", { role: "status", className: "text-label-sm text-standard", style: { display: "flex", alignItems: "center", gap: "var(--space-1)" } }, ...(more ? [icon(ICON.chevron, 14, { key: "mark" }), more] : [])),
        onFull ? h(Button, { size: "text", variant: "link", onClick: onFull }, h(Fragment, null, icon(ICON.expand, 14, { style: { marginInlineEnd: "var(--space-1)", verticalAlign: "-2px" } }), "Open full size")) : null) : null);
  };
  /** Layers in the canvas, each filling it, the last on top (a live page over its capture). */
  const Layers = ({ children }) =>
    h("div", { style: { position: "relative", flex: 1, display: "grid", minHeight: 0 } },
      ...each(children).filter(Boolean).map((child, index) => h("div", { key: index, style: { gridArea: "1 / 1", display: "flex", minHeight: 0, overflow: "hidden" } }, child)));
  /** The work's own page, live, in Buzz's web view (`View`, from the Browser service).
   * Buzz draws back, forward, reload and the address above every page. On one
   * report those arrows look like "next report" and do nothing, so the bar is
   * hidden while the page shown is the one given. It comes back when a link leads
   * to another page (Back is needed then) or when the page fails (Reload retries). */
  const LivePage = ({ View, url, label }) => {
    const id = `b4-live-${React.useId()}`;
    let home = url;
    try { home = new URL(url).href; } catch {}
    home = home.split("#")[0];
    const text = (value) => `"${value.replace(/["\\\n]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
    const view = `[id=${text(id)}] > section`;
    const bar = `> [role="toolbar"][aria-label="Browser controls"]`;
    const rule = [`[value=${text(home)}]`, `[value^=${text(`${home}#`)}]`]
      .map((at) => `${view}:not(:has(> [role="alert"])) ${bar}:has(input${at})`).join(", ");
    return h("div", { id, style: { flex: 1, minWidth: 0, minHeight: 0, display: "flex" } },
      h("style", null, `${rule} { display: none; }`),
      h(View, { key: url, url, storage: "black4-review-work", label }));
  };
  /** A picture of the work in the canvas (an image, or the platform's capture
   * of a page). A tall one (a whole page) is shown at the canvas's width from
   * its top and scrolls, never shrunk to a strip; others fit whole. `onOpen`
   * makes it a button (open it bigger). */
  /** How far down a picture's own content goes, from 0 to 1: a page's capture is as tall as the window it was taken in,
   * so a short page ends in one plain colour. 1 when it can't be read (a picture from another site). */
  const contentEnd = (node) => {
    try {
      const width = node.naturalWidth, tall = node.naturalHeight, step = 200;
      const canvas = node.ownerDocument.createElement("canvas");
      const ink = canvas.getContext("2d", { willReadFrequently: true });
      let blank = null;
      // From the bottom up in strips, at full size, so one line of small pale text still counts and a long page costs little.
      for (let top = tall - step; top > -step; top -= step) {
        const from = Math.max(0, top), rows = top + step - from;
        Object.assign(canvas, { width, height: rows });
        ink.drawImage(node, 0, from, width, rows, 0, 0, width, rows);
        const { data } = ink.getImageData(0, 0, width, rows);
        blank ??= [...data.slice(-4)];
        for (let at = data.length - 4; at >= 0; at -= 4) {
          // 12 of 255: more than a JPEG's own noise on a plain colour.
          if (Math.abs(data[at] - blank[0]) > 12 || Math.abs(data[at + 1] - blank[1]) > 12 || Math.abs(data[at + 2] - blank[2]) > 12) return Math.min(1, (from + Math.floor(at / 4 / width) + 24) / tall);
        }
      }
      return 1;
    } catch { return 1; }
  };
  /** How wide a picture's own content is, in its pixels: a letter in the middle of a wide page is as wide as the letter. Read
   * from a small copy, which is enough for the edges of a block of words. The whole width when it can't be read. */
  const contentWide = (node) => {
    try {
      const width = Math.min(320, node.naturalWidth), rows = Math.max(1, Math.min(1000, Math.round(node.naturalHeight / 4)));
      const canvas = node.ownerDocument.createElement("canvas");
      Object.assign(canvas, { width, height: rows });
      const ink = canvas.getContext("2d", { willReadFrequently: true });
      ink.drawImage(node, 0, 0, width, rows);
      const { data } = ink.getImageData(0, 0, width, rows), blank = [...data.slice(-4)];
      let left = width, right = -1;
      for (let at = 0; at < data.length; at += 4) {
        const x = (at / 4) % width;
        if ((x < left || x > right) && [0, 1, 2].some((c) => Math.abs(data[at + c] - blank[c]) > 12)) { left = Math.min(left, x); right = Math.max(right, x); }
      }
      return right < 0 ? node.naturalWidth : Math.round((right - left + 1) * node.naturalWidth / width);
    } catch { return node.naturalWidth; }
  };
  /** `natural`: a page's capture at the size it was taken, its blank end left off (a card in a chat).
   * `onTall`: told how high and wide the captured page's own content is. */
  const CanvasImage = ({ src, alt, onOpen, openLabel = "Open full view", natural = false, onTall }) => {
    // Measured per picture: a new src is unmeasured until it loads (or is already loaded).
    const [measured, setMeasured] = React.useState(null);
    const tall = !!src && measured?.src === src && measured.tall;
    const measure = (node) => {
      if (!node?.naturalWidth) return;
      const next = node.naturalHeight > node.naturalWidth * 1.4;
      if (onTall && measured?.src !== src) onTall({ px: Math.round(node.naturalHeight * contentEnd(node)), width: contentWide(node) });
      setMeasured((last) => (last?.src === src && last.tall === next ? last : { src, tall: next, width: node.naturalWidth, height: node.naturalHeight, end: natural ? contentEnd(node) : 1 }));
    };
    const own = natural && measured?.src === src ? measured : null;
    if (!src) return h("div", { role: "img", "aria-label": `${alt} loading`, "aria-busy": true, style: { flex: 1, background: "var(--surface-inset)" } });
    const picture = h("img", { src, alt, ref: (node) => { if (node?.complete) measure(node); },
      onLoad: (event) => measure(event.currentTarget),
      style: own ? { display: "block", width: "100%", height: "auto" } : tall
        ? { display: "block", width: "100%", maxWidth: "80rem", height: "auto", margin: "0 auto", alignSelf: "flex-start" }
        : { display: "block", maxWidth: "100%", maxHeight: "100%", objectFit: "contain", margin: "auto" } });
    const shown = own ? h("span", { style: { display: "block", overflow: "hidden", width: "100%", maxWidth: `${own.width}px`, margin: "0 auto", alignSelf: "flex-start", aspectRatio: `${own.width} / ${Math.round(own.height * own.end)}` } }, picture) : picture;
    if (!onOpen) return shown;
    return h("button", { type: "button", "aria-label": `${openLabel}: ${alt}`, title: openLabel, onClick: onOpen,
      style: { all: "unset", cursor: "zoom-in", display: "flex", flex: 1, minWidth: 0, alignSelf: tall || own ? "flex-start" : "stretch" } }, shown);
  };
  /** Now / After, as two clear choices above the work (not a small toggle):
   * each says what it shows. `items`: [{ value, label, detail }]. */
  const ViewSwitch = ({ label, value, onChange, items }) =>
    buzzControls.Tabs && items.every(item => typeof item.value === "string" && typeof item.label === "string")
      ? h(buzzControls.Tabs, { label, value, variant: "segmented", size: "sm", onValueChange: onChange,
          items: items.map(item => ({ value: item.value, label: item.detail ? `${item.label} · ${item.detail}` : item.label })) }) :
    h("div", { "data-buzz-ui": "", role: "radiogroup", "aria-label": label, style: { display: "flex", gap: "var(--space-2)", flexWrap: "wrap", minWidth: 0 } },
      ...items.map((item) => {
        const on = item.value === value;
        return h("button", { key: item.value, type: "button", role: "radio", "aria-checked": on, "data-buzz-ui": "", className: "buzz-button",
            "data-variant": on ? "prominent" : "outline", "data-size": "sm", "data-button-shape": "capsule",
            onClick: () => { if (!on) onChange(item.value); } },
          h("span", { className: "buzz-button-label" }, item.detail ? `${item.label} · ${item.detail}` : item.label));
      }));
  /** A quiet line of short values (the stake, the facts), wrapped in full:
   * the mark stays beside its first line. */
  const QuietLine = ({ glyph, children }) =>
    h("p", { className: "m-0 text-caption text-subtle", style: { display: "flex", gap: "var(--space-1)", alignItems: "baseline", minWidth: 0 } },
      glyph && ICON[glyph] ? icon(ICON[glyph], 12, { style: { flex: "none", alignSelf: "flex-start", marginBlockStart: "0.125rem" } }) : null,
      h("span", { style: { minWidth: 0, overflowWrap: "anywhere" } }, children));
  /** What something is, as a short list of named facts: `{ label, value, avatar, more, note, quote, onOpen }`. The name is a quiet
   * column, so the answers line up; `note` says more under an answer; `quote` is someone's own words, three lines at most; `more` is a button under the answer. */
  const FactList = ({ label, items }) =>
    h("dl", { "data-buzz-ui": "", "aria-label": label, style: { margin: 0, display: "grid", gridTemplateColumns: "max-content minmax(0, 1fr)", gap: "var(--space-3)" } },
      ...items.filter(Boolean).flatMap((item) => [
        h("dt", { key: `${item.label}-name`, className: "text-body-sm text-subtle" }, item.label),
        h("dd", { key: item.label, style: { margin: 0, minWidth: 0, display: "grid", gap: "var(--space-half)", justifyItems: "start" } },
          h("span", { className: "text-body-sm text-standard", style: { display: "flex", alignItems: "center", gap: "var(--space-1h)", minWidth: 0, overflowWrap: "anywhere" } },
            item.avatar ? h("span", { style: { flex: "none", display: "grid" } }, item.avatar) : null,
            item.onOpen ? h(Button, { size: "text", variant: "link", onClick: item.onOpen, style: { minWidth: 0, maxWidth: "100%", height: "auto", flexShrink: 1 } }, h("span", { style: { whiteSpace: "normal", textAlign: "start", overflowWrap: "anywhere" } }, item.value)) : h("span", { style: { minWidth: 0 } }, item.value),
            item.chip ? h(Chip, item.chip) : null),
          item.quote ? h("span", { className: "text-body-sm text-subtle", style: { overflow: "hidden", overflowWrap: "anywhere", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" } }, `“${item.quote}”`) : null,
          item.more ?? null,
          item.note ? h("span", { className: "text-caption text-subtle" }, item.note) : null)]));
  /** What approving permits, in full. */
  const Permits = (text) => h("p", { className: "m-0 text-body-sm text-standard", style: { overflowWrap: "anywhere" } }, text);
  /** The work is the main thing: the question is set small and first, and the closed sections share one line under the
   * work, each with its hint (what approving does), so it takes what is left. With room beside it (a full page), both
   * stand next to the work, which then has the whole height. */
  const articleFit = (id) => { const box = `[id="${id}"]`, part = `${box} > article >`, top = `${part} :first-child`, end = `${part} :last-child`, open = `:has([aria-expanded="true"])`, beside = "(width >= 54rem)", under = "(width < 54rem)";
    return `${box} { container-type: size; flex: 1; min-height: 0; }
${box} > article { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); height: 100%; }
${top}, ${end} { overflow: auto; min-height: 0; }
${top} h2 { order: -1; font-size: 1.0625rem; line-height: 1.3; }
@container ${under} {
  ${box} > article { grid-template-rows: fit-content(28%) minmax(0, 1fr) fit-content(20%); }
  ${box} > article:has(> :last-child [aria-expanded="true"]) { grid-template-rows: fit-content(20%) minmax(0, 1fr) fit-content(36%); }
  ${end}:not(${open}) > * { display: flex !important; flex-flow: row wrap !important; gap: 0 var(--space-2) !important; }
  ${end}:not(${open}) > * > * { flex: 1 1 10.5rem; min-width: 0; }
  ${end}:not(${open}) > * > :last-child { flex: 0 1 6rem; }
}
@container ${under} and (max-height: 34rem) {
  ${box} > article { grid-template-rows: fit-content(22%) minmax(0, 1fr) fit-content(20%); }
  ${top} h2 { font-size: 0.9375rem; }
}
@container ${under} and (max-height: 18rem) {
  ${box} > article { grid-template-rows: fit-content(45%) minmax(0, 1fr) fit-content(24%); }
}
@container ${beside} {
  ${box} > article { grid-template: fit-content(50%) minmax(0, 1fr) / 18rem minmax(0, 1fr); gap: var(--space-3) var(--space-4); }
  ${part} :nth-child(2) { grid-area: 1 / 2 / -1 / 3; }
}
${end} [aria-expanded="false"] span:has(> .text-caption) { flex-wrap: wrap; row-gap: 0 !important; }
${end} [aria-expanded="false"] .text-caption { flex: 1 0 100%; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal !important; }`; };
  /** A decision's heading, its work and its details. `fit`: live work fills what the other two leave. They are capped
   * and scroll within themselves, so the work keeps at least about half of the height, and the whole of it on a wide page. The whole never scrolls: Buzz draws a live page as a native layer, cut off only at the window's
   * edge, so a scrolled page would cover Approve. */
  const Article = ({ label, heading, details, fit = false, children }) => {
    const id = `b4-article-${React.useId()}`;
    return fit
      ? h("div", { id, "data-buzz-ui": "" }, h("style", null, articleFit(id)),
          h("article", { "aria-label": label }, h("div", null, heading), ...each(children), h("div", null, details)))
      : h("article", { "aria-label": label, style: { display: "flex", flexDirection: "column", gap: "var(--space-3)", flex: "1 0 auto", minHeight: "100%" } }, heading, ...each(children), details);
  };
  /** The question, in full, the heading of the item. */
  const Question = (text) => h("h2", { className: "m-0 text-heading text-standard", style: { overflowWrap: "anywhere", textWrap: "balance" } }, text);

  /** The finished work as a page, in Diffs' card (`.preview`: a bounded,
   * scrolling frame) with an embedded view inside. */
  const Frame = ({ label, children }) =>
    h("div", { "data-buzz-ui": "", role: "group", "aria-label": label, style: { ...card, display: "flex", height: "min(28rem, 60vh)", minHeight: "16rem" } }, ...each(children));
  /** A full-sized, Buzz-native decision card inside a conversation message:
   * header strip on inset surface, bold work body, and an inline DecisionBar. */
  const DecisionCard = ({ label, header, footer, children }) =>
    h("article", { "data-buzz-ui": "", "aria-label": label, style: { minWidth: 0, width: "100%", overflow: "hidden", border: "1px solid var(--border-standard)",
        borderRadius: "var(--radius-container)", background: "var(--surface-panel)", color: "var(--text-standard)", boxShadow: "var(--shadow-sm)", display: "flex", flexDirection: "column" } },
      header ? h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2) var(--space-3)",
        padding: "var(--space-3) var(--space-panel-inset)", background: "var(--surface-inset)", borderBottom: "1px solid var(--border-standard)" } }, 
        // What it is takes the room and wraps; the controls keep their place at the end of its line.
        ...each(header).filter(Boolean).map((part, at) => h("div", { key: at, style: at ? { flex: "0 1 auto", minWidth: 0 } : { flex: "1 1 12rem", minWidth: 0 } }, part))) : null,
      h("div", { style: { display: "flex", flexDirection: "column", gap: "var(--space-3)", padding: "var(--space-4) var(--space-panel-inset)", minWidth: 0 } }, ...each(children)),
      footer ?? null);
  /** A message's card (Diffs' DiffMessage card): a quiet frame around rows. */
  const MessageCard = ({ label, children }) =>
    h("div", { "data-buzz-ui": "", role: "group", "aria-label": label, style: { ...card, width: "100%", display: "grid" } }, ...each(children));
  /** Several things in one message's card, one shown at a time: a numbered button for each, then `action`; above
   * them back, next and the card's own icon `tools`. `items`: `{ id, name, state, mark, off, picked, onPick }`. `state` says in words what its `mark` (an
   * ICON name) shows; one with `onPick` has a checkbox instead of a mark; `off` can't be opened any more. */
  const NumberStrip = ({ label, items, value, onChange, tools, action }) => {
    const open = items.filter((item) => !item.off), at = items.findIndex((item) => item.id === value);
    const near = (step) => { for (let n = at + step; n >= 0 && n < items.length; n += step) if (!items[n].off) return items[n].id; return null; };
    const step = (name, glyph, to) => h(IconButton, { label: name, glyph, disabled: to === null, onClick: () => onChange(to) });
    const line = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-1) var(--space-2)", minWidth: 0 };
    return h("div", { role: "group", "aria-label": label, style: { display: "grid", gap: "var(--space-1)", padding: "var(--space-2) var(--space-3)", minWidth: 0 } },
      h("div", { style: { ...line, justifyContent: "space-between" } }, Strong(label),
        h("span", { style: { display: "inline-flex" } }, open.length > 1 ? [h(Fragment, { key: "steps" }, step("Previous decision", "back", near(-1)), step("Next decision", "arrowRight", near(1)))] : null, ...each(tools))),
      h("div", { style: line },
        ...items.map((item, n) => h("span", { key: item.id, style: { display: "inline-flex", alignItems: "center", gap: "var(--space-half)" } },
          item.onPick ? h(Checkbox, { size: "sm", checked: !!item.picked, label: `Select ${n + 1}: ${item.name}`, onCheckedChange: item.onPick })
            : item.mark ? h("span", { title: item.state, className: "text-secondary", style: { display: "grid" } }, icon(ICON[item.mark] ?? ICON.check, 14)) : null,
          h(Button, { size: "sm", shape: "control", variant: item.id === value ? "subtle" : "ghost", disabled: !!item.off, title: [item.name, item.state].filter(Boolean).join(" · "),
            "aria-label": [`${n + 1}: ${item.name}`, item.state, item.id === value ? "shown below" : null].filter(Boolean).join(", "), onClick: () => onChange(item.id) }, String(n + 1)))),
        action ? h("span", { style: { marginInlineStart: "auto" } }, action) : null));
  };
  /** One row in a message's card: the question, its live state, Open or custom actions. */
  /** A table cell's identity: the avatar held beside its lines (as MessageRow lays out its avatar), never wrapped above them. */
  const AvatarCell = ({ avatar, children }) =>
    h("div", { style: { display: "flex", alignItems: "flex-start", gap: "var(--space-2)", minWidth: 0 } },
      avatar ? h("span", { style: { flex: "none", display: "grid" } }, avatar) : null,
      h("span", { style: { display: "grid", gap: "var(--space-1)", minWidth: 0, flex: 1 } }, ...each(children)));
  /** A quiet line inside a message's card, lined up with its rows. */
  const MessageNote = ({ children }) => h("div", { role: "status", className: "text-caption text-subtle", style: { padding: "0 var(--space-3) var(--space-2)", overflowWrap: "anywhere" } }, ...each(children));
  const MessageRow = ({ title, subtitle, avatar, thumbnail, loading = false, onOpen, openLabel = "Open", onActivate, activateLabel, expands = true, actions }) => {
    const media = thumbnail ? h("img", { src: thumbnail, alt: "", style: { width: "4.5rem", height: "3.25rem", objectFit: "cover", objectPosition: "top", flex: "none", borderRadius: "var(--radius-control)", border: "1px solid var(--border-standard)" } })
      : avatar ? h("span", { style: { flex: "none", display: "grid" } }, avatar) : null;
    const copy = h("span", { style: { display: "grid", gap: "var(--space-1)", minWidth: 0, flex: 1 } },
      h("span", { className: "text-label-sm text-standard", style: { overflowWrap: "anywhere" } }, title),
      loading ? h("span", { style: { display: "block", width: "40%", height: "var(--space-3)", borderRadius: "var(--space-1)", background: "var(--surface-inset)" } })
        : subtitle ? h("span", { className: "text-caption text-subtle" }, subtitle) : null);
    const body = onActivate
      ? h("button", { type: "button", ...(expands ? { "aria-expanded": false } : {}), "aria-label": activateLabel, onClick: onActivate,
          style: { display: "flex", alignItems: "center", gap: "var(--space-3)", minWidth: 0, flex: "1 1 12rem", padding: 0, border: 0, background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" } },
          media, copy)
      : h("span", { style: { display: "flex", alignItems: "center", gap: "var(--space-3)", minWidth: 0, flex: "1 1 12rem" } }, media, copy);
    return h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-2) var(--space-3)", padding: "var(--space-2) var(--space-3)", minWidth: 0 } },
      body,
      actions ? h("span", { className: "flex flex-wrap items-center gap-2", style: { flex: "0 1 auto", minWidth: 0 } }, ...each(actions))
        : onOpen ? h(Button, { size: "sm", variant: "outline", onClick: onOpen }, openLabel) : null);
  };

  // Text, in the roles Buzz's pages write.
  const Title = (text, props = {}) => h("h2", { ...props, className: "text-heading" }, text);
  const Heading = (text) => h("h3", { className: "text-label" }, text);
  const Paragraph = (text) => h("p", { className: "m-0 text-body" }, text);
  const Caption = (text) => h("span", { className: "text-caption text-subtle" }, text);
  /** A row's emphasised line (Activity's sender). */
  const Strong = (text) => h("span", { className: "text-label-sm text-standard" }, text);
  /** Lines stacked inside a row's label. */
  const Lines = (...lines) => h("span", { className: "grid gap-1" }, ...lines);
  /** A status or alert line, as Builderlab's sign-in writes it. */
  const Line = (text, { role, id, danger = false } = {}) => h("p", { role, id, className: danger ? "m-0 text-body-sm text-danger" : "m-0 text-body-sm text-secondary" }, text);
  /** Pre-formatted text (the file viewer's). */
  const Pre = (text) => h("pre", { style: { margin: 0, fontFamily: "var(--font-mono)", fontSize: "var(--text-mono)", lineHeight: "var(--text-mono--line-height)",
    whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "18rem", overflow: "auto" } }, text);

  // ---- Agents: Buzz's Agents page (src/bundled/agents), drawn with Buzz's own
  // rules copied under the kit's names (see kit/copy.mjs) ----
  // ---- copied from Buzz by kit/copy.mjs; the canary checks it; never edit it here ----
  const COPIED_FROM = "40f64b35";
  const COPIED = [
   {
    "file": "src/bundled/agents/AgentCard.module.css",
    "prefix": "card",
    "rules": [
     ".grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));\n  gap: var(--space-2);\n  outline: none;\n  position: relative;\n}",
     ".slot {\n  display: grid;\n  min-width: 0;\n}",
     ".card {\n  position: relative;\n  isolation: isolate;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: center;\n  gap: var(--space-3);\n  min-width: 0;\n  min-height: 15.25rem;\n  padding: var(--space-8) var(--space-3) var(--space-4);\n  border: 1px solid transparent;\n  border-radius: var(--radius-container);\n  \n  background: var(--interaction-fill);\n  text-align: center;\n  user-select: none;\n}",
     ".agentCard {\n  --profile-backdrop-mask: linear-gradient(to bottom, black, 25%, transparent);\n  --profile-backdrop-filter: blur(40px) saturate(4);\n  --profile-backdrop-scale: 2;\n  --profile-backdrop-opacity: 0.64;\n  \n  --profile-backdrop-duration: 0s;\n  gap: var(--space-6);\n  border: 0;\n  justify-content: flex-end;\n  padding: calc(var(--space-8) * 2 + var(--space-2)) var(--space-6)\n    var(--space-6);\n}",
     ".identity {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: var(--space-2);\n  min-width: 0;\n  max-width: 100%;\n}",
     ".card:is([role=\"option\"], [role=\"gridcell\"]) {\n  cursor: pointer;\n}",
     ".card:is([aria-selected=\"true\"], [data-selected=\"true\"]) {\n  border-color: var(--border-prominent);\n  box-shadow: var(--shadow-sm);\n}",
     ".agentCard:is([aria-selected=\"true\"], [data-selected=\"true\"]) {\n  --profile-backdrop-opacity: 0.76;\n  box-shadow:\n    inset 0 0 0 1px var(--border-prominent),\n    var(--shadow-sm);\n}",
     "@media (forced-colors: active) {\n.agentCard:is([aria-selected=\"true\"], [data-selected=\"true\"]) {\n    outline: 2px solid Highlight;\n    outline-offset: -2px;\n  }\n}",
     "html[data-keyboard-navigation] .card:focus-visible {\n  outline: 2px solid var(--border-focus);\n  outline-offset: 2px;\n}",
     ".portrait {\n  display: grid;\n  place-items: center;\n  flex-shrink: 0;\n  width: clamp(4rem, 16cqw, 8rem);\n  height: clamp(4rem, 16cqw, 8rem);\n}",
     ".portrait > [class~=\"buzz-avatar-status\"] {\n  width: 75%;\n  height: 75%;\n}",
     ".card[data-unavailable] .portrait {\n  opacity: 0.5;\n}",
     ".portrait > :is(img, video) {\n  width: 100%;\n  height: 100%;\n  object-fit: contain;\n}",
     ".name {\n  \n  margin-block: calc(-1 * var(--space-2)) var(--space-2);\n  max-width: 100%;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}",
     ".identity .name {\n  margin-block: 0;\n}",
     ".agentCard\n.portrait:has(\n  >  [class~=\"buzz-avatar-status\"]\n) {\n  width: clamp(3rem, 12cqw, 6rem);\n  height: clamp(3rem, 12cqw, 6rem);\n}",
     ".agentCard .portrait > [class~=\"buzz-avatar-status\"] {\n  width: 100%;\n  height: 100%;\n}",
     ".detail {\n  display: flex;\n  align-items: center;\n  gap: var(--space-1);\n  max-width: 100%;\n  color: var(--text-secondary);\n  font-size: var(--text-body-sm-size, 0.8125rem);\n}",
     ".agentCard .detail {\n  min-height: var(--space-6);\n}",
     ".detailText {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}",
     ".actions {\n  --interaction-fill: var(--interaction-selected);\n  --interaction-hover: var(--interaction-pressed);\n  max-width: 100%;\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: center;\n  gap: var(--space-2);\n}",
     "@media (max-width: 560px) {\n.grid {\n    grid-template-columns: repeat(2, minmax(0, 1fr));\n  }\n}",
     "@media (max-width: 360px) {\n.grid {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}",
     ".menu {\n  position: absolute;\n  top: var(--space-2);\n  right: var(--space-2);\n}",
     ".bestie {\n  position: absolute;\n  top: var(--space-2);\n  left: var(--space-2);\n  pointer-events: none;\n}"
    ]
   },
   {
    "file": "src/bundled/agents/AgentsPage.module.css",
    "prefix": "page",
    "rules": [
     ".browse {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr);\n  height: 100%;\n  min-height: 0;\n}",
     ".browse[data-side] {\n  grid-template-columns: minmax(0, 1fr) minmax(\n      20rem,\n      var(--secondary-panel-width, 28rem)\n    );\n}",
     ".main {\n  container-type: inline-size;\n  min-width: 0;\n  min-height: 0;\n}",
     ".inventory {\n  height: 100%;\n  min-height: 0;\n  overflow: auto;\n  \n  scrollbar-gutter: stable;\n}",
     ".build {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 0;\n  min-width: 0;\n}",
     ".detailsScroll {\n  --profile-content-inset: var(--space-5);\n  --agent-footer-height: 0px;\n  flex: 1;\n  min-height: 0;\n  overflow: auto;\n  display: flex;\n  flex-direction: column;\n  gap: var(--space-4);\n  padding: var(--space-5) var(--profile-content-inset);\n  padding-block-end: calc(var(--space-5) + var(--agent-footer-height));\n  scroll-padding-block-end: calc(var(--space-5) + var(--agent-footer-height));\n}",
     "@media (max-width: 30rem) {\n.detailsScroll {\n    --profile-content-inset: var(--space-2);\n  }\n}",
     ".identityPortrait {\n  position: relative;\n  width: min(8rem, 100%);\n  aspect-ratio: 1;\n}",
     ".identityCard > :is([aria-hidden=\"true\"], .identityPortrait) {\n  filter: grayscale(var(--agent-artwork-grayscale, 0));\n}",
     ".identityCard > .identityPortrait {\n  filter: grayscale(var(--agent-artwork-grayscale, 0))\n    blur(var(--agent-artwork-blur, 0px));\n  \n  scale: var(--agent-artwork-scale, 1);\n  opacity: var(--agent-artwork-opacity, 1);\n}",
     ".work {\n  min-width: 0;\n}",
     "@media (max-width: 52rem) {\n.browse[data-side] {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}",
     ".content {\n  display: flex;\n  flex-direction: column;\n  gap: var(--space-6);\n  width: 100%;\n  max-width: 48rem;\n  margin-inline: auto;\n  padding: clamp(var(--space-4), 6vh, calc(var(--space-16) + var(--space-4)))\n    var(--space-6) var(--space-8);\n}",
     ".nameActions {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: var(--space-2);\n  width: 12rem;\n  max-width: 100%;\n}",
     ".identityName {\n  position: relative;\n  width: 100%;\n}",
     ".nameEditor {\n  position: absolute;\n  inset: 0;\n  display: flex;\n  align-items: center;\n  text-align: center;\n}"
    ]
   },
   {
    "file": "src/features/profiles/ProfileHero.module.css",
    "prefix": "hero",
    "rules": [
     ".hero {\n  --profile-backdrop-mask: linear-gradient(to bottom, black, 25%, transparent);\n  position: relative;\n  isolation: isolate;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: var(--space-4);\n  min-width: 0;\n  padding: calc(var(--space-8) + var(--space-4)) var(--space-4);\n  border-radius: var(--radius-container);\n  background: var(--surface-panel);\n}",
     ".actions {\n  --interaction-fill: var(--interaction-selected);\n  --interaction-hover: var(--interaction-pressed);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  flex-wrap: wrap;\n  gap: var(--space-2);\n}",
     ".avatarBackdrop {\n  position: absolute;\n  inset: 0;\n  z-index: -1;\n  overflow: hidden;\n  border-radius: inherit;\n  pointer-events: none;\n  mask-image: var(--profile-backdrop-mask, none);\n}",
     ".avatarBackdropImage {\n  width: 100%;\n  height: 100%;\n  background-size: cover;\n  background-position: center;\n  filter: var(\n    --profile-backdrop-filter,\n    blur(var(--profile-backdrop-blur, 40px))\n      saturate(var(--profile-backdrop-saturation, 4))\n  );\n  transform: scale(var(--profile-backdrop-scale, 2));\n  opacity: var(--profile-backdrop-opacity, 0.64);\n  transition:\n    opacity var(--profile-backdrop-duration, 0s) var(--easing-state),\n    transform var(--profile-backdrop-duration, 0s) var(--easing-enter);\n}",
     "@media (prefers-reduced-transparency: reduce), (forced-colors: active) {\n.avatarBackdrop {\n    display: none;\n  }\n}",
     ".panelHero {\n  margin-inline: calc(\n    var(--space-1) -\n    var(--profile-content-inset, var(--space-5))\n  );\n}",
     ".panelHero:first-child {\n  margin-top: calc(var(--space-1) - var(--space-5));\n}",
     ".hero :is(h2, h3) {\n  text-wrap: balance;\n}"
    ]
   },
   {
    "file": "src/features/panels/Panels.module.css",
    "prefix": "panels",
    "rules": [
     ".workspace {\n  background: var(--surface-panel);\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  min-height: 0;\n  height: 100%;\n}",
     ".workspace > header {\n  flex-wrap: nowrap;\n  flex-shrink: 0;\n}",
     ".workspaceBody {\n  display: grid;\n  flex: 1;\n  min-height: 0;\n  min-width: 0;\n}",
     ".workspacePane {\n  display: grid;\n  grid-area: 1 / 1;\n  min-height: 0;\n  min-width: 0;\n}",
     ".workspaceBody {\n  --workspace-push-duration: 300ms;\n  --workspace-push-easing: cubic-bezier(0.2, 0, 0, 1);\n}"
    ]
   },
   {
    "file": "src/bundled/watching/sonar.css",
    "prefix": "sonar",
    "rules": [
     ".attention-sonar-ring {\n  position: absolute;\n  border: 1px solid currentColor;\n  border-radius: 50%;\n  opacity: var(--sonar-ring-opacity);\n}"
    ]
   }
  ];
  const AVATARS = [{"id":"buzzies-1","label":"Buzzies 1","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-1.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-1.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-1.mp4"},
    {"id":"buzzies-2","label":"Buzzies 2","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-2.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-2.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-2.mp4"},
    {"id":"buzzies-3","label":"Buzzies 3","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-3.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-3.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-3.mp4"},
    {"id":"buzzies-4","label":"Buzzies 4","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-4.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-4.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-4.mp4"},
    {"id":"buzzies-5","label":"Buzzies 5","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-5.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-5.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-5.mp4"},
    {"id":"buzzies-6","label":"Buzzies 6","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-6.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-6.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-6.mp4"},
    {"id":"buzzies-7","label":"Buzzies 7","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-7.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-7.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-7.mp4"},
    {"id":"buzzies-8","label":"Buzzies 8","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-8.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-8.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-8.mp4"},
    {"id":"buzzies-9","label":"Buzzies 9","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-9.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-9.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-9.mp4"},
    {"id":"buzzies-10","label":"Buzzies 10","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-10.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-10.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-10.mp4"},
    {"id":"buzzies-11","label":"Buzzies 11","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-11.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-11.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-11.mp4"},
    {"id":"buzzies-12","label":"Buzzies 12","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-12.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-12.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-12.mp4"},
    {"id":"buzzies-13","label":"Buzzies 13","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-13.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-13.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-13.mp4"},
    {"id":"buzzies-14","label":"Buzzies 14","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-14.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-14.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-14.mp4"},
    {"id":"buzzies-15","label":"Buzzies 15","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-15.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-15.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-15.mp4"},
    {"id":"buzzies-16","label":"Buzzies 16","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-16.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-16.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-16.mp4"},
    {"id":"buzzies-17","label":"Buzzies 17","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-17.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-17.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-17.mp4"},
    {"id":"buzzies-18","label":"Buzzies 18","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-18.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-18.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-18.mp4"},
    {"id":"buzzies-19","label":"Buzzies 19","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-19.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-19.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-19.mp4"},
    {"id":"buzzies-20","label":"Buzzies 20","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-20.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-20.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-20.mp4"},
    {"id":"buzzies-21","label":"Buzzies 21","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-21.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-21.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-21.mp4"},
    {"id":"buzzies-22","label":"Buzzies 22","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-22.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-22.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-22.mp4"},
    {"id":"buzzies-23","label":"Buzzies 23","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-23.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-23.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-23.mp4"},
    {"id":"buzzies-24","label":"Buzzies 24","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-24.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-24.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-24.mp4"},
    {"id":"buzzies-25","label":"Buzzies 25","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-25.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-25.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-25.mp4"},
    {"id":"buzzies-26","label":"Buzzies 26","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-26.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-26.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-26.mp4"},
    {"id":"buzzies-27","label":"Buzzies 27","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-27.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-27.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-27.mp4"},
    {"id":"buzzies-28","label":"Buzzies 28","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-28.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-28.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-28.mp4"},
    {"id":"buzzies-32","label":"Buzzies 32","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-32.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-32.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-32.mp4"},
    {"id":"buzzies-33","label":"Buzzies 33","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/poster/buzzies/buzzies-33.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/webm/buzzies/buzzies-33.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20261030T174937230Z/hevc/buzzies/buzzies-33.mp4"},
    {"id":"fuzzies-1","label":"Fuzzies 1","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-1.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-1.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-1.mp4"},
    {"id":"fuzzies-2","label":"Fuzzies 2","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-2.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-2.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-2.mp4"},
    {"id":"fuzzies-3","label":"Fuzzies 3","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-3.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-3.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-3.mp4"},
    {"id":"fuzzies-4","label":"Fuzzies 4","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-4.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-4.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-4.mp4"},
    {"id":"fuzzies-5","label":"Fuzzies 5","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-5.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-5.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-5.mp4"},
    {"id":"fuzzies-6","label":"Fuzzies 6","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-6.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-6.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-6.mp4"},
    {"id":"fuzzies-7","label":"Fuzzies 7","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-7.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-7.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-7.mp4"},
    {"id":"fuzzies-8","label":"Fuzzies 8","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-8.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-8.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-8.mp4"},
    {"id":"fuzzies-9","label":"Fuzzies 9","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-9.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-9.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-9.mp4"},
    {"id":"fuzzies-10","label":"Fuzzies 10","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-10.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-10.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-10.mp4"},
    {"id":"fuzzies-11","label":"Fuzzies 11","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-11.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-11.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-11.mp4"},
    {"id":"fuzzies-12","label":"Fuzzies 12","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-12.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-12.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-12.mp4"},
    {"id":"fuzzies-13","label":"Fuzzies 13","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-13.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-13.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-13.mp4"},
    {"id":"fuzzies-14","label":"Fuzzies 14","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-14.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-14.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-14.mp4"},
    {"id":"fuzzies-15","label":"Fuzzies 15","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-15.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-15.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-15.mp4"},
    {"id":"fuzzies-16","label":"Fuzzies 16","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-16.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-16.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-16.mp4"},
    {"id":"fuzzies-17","label":"Fuzzies 17","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-17.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-17.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-17.mp4"},
    {"id":"fuzzies-18","label":"Fuzzies 18","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-18.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-18.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-18.mp4"},
    {"id":"fuzzies-19","label":"Fuzzies 19","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/fuzzies/fuzzies-19.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/fuzzies/fuzzies-19.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/fuzzies/fuzzies-19.mp4"},
    {"id":"gloopies-1","label":"Gloopies 1","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-1.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-1.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-1.mp4"},
    {"id":"gloopies-2","label":"Gloopies 2","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-2.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-2.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-2.mp4"},
    {"id":"gloopies-3","label":"Gloopies 3","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-3.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-3.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-3.mp4"},
    {"id":"gloopies-4","label":"Gloopies 4","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-4.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-4.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-4.mp4"},
    {"id":"gloopies-5","label":"Gloopies 5","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-5.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-5.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-5.mp4"},
    {"id":"gloopies-6","label":"Gloopies 6","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-6.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-6.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-6.mp4"},
    {"id":"gloopies-7","label":"Gloopies 7","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-7.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-7.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-7.mp4"},
    {"id":"gloopies-8","label":"Gloopies 8","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-8.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-8.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-8.mp4"},
    {"id":"gloopies-9","label":"Gloopies 9","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-9.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-9.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-9.mp4"},
    {"id":"gloopies-10","label":"Gloopies 10","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-10.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-10.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-10.mp4"},
    {"id":"gloopies-11","label":"Gloopies 11","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-11.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-11.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-11.mp4"},
    {"id":"gloopies-12","label":"Gloopies 12","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-12.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-12.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-12.mp4"},
    {"id":"gloopies-13","label":"Gloopies 13","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-13.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-13.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-13.mp4"},
    {"id":"gloopies-14","label":"Gloopies 14","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-14.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-14.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-14.mp4"},
    {"id":"gloopies-15","label":"Gloopies 15","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-15.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-15.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-15.mp4"},
    {"id":"gloopies-16","label":"Gloopies 16","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-16.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-16.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-16.mp4"},
    {"id":"gloopies-17","label":"Gloopies 17","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-17.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-17.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-17.mp4"},
    {"id":"gloopies-18","label":"Gloopies 18","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-18.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-18.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-18.mp4"},
    {"id":"gloopies-19","label":"Gloopies 19","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-19.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-19.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-19.mp4"},
    {"id":"gloopies-20","label":"Gloopies 20","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-20.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-20.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-20.mp4"},
    {"id":"gloopies-21","label":"Gloopies 21","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-21.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-21.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-21.mp4"},
    {"id":"gloopies-22","label":"Gloopies 22","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-22.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-22.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-22.mp4"},
    {"id":"gloopies-23","label":"Gloopies 23","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/gloopies/gloopies-23.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/gloopies/gloopies-23.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/gloopies/gloopies-23.mp4"},
    {"id":"pollies-2","label":"Figgies 2","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-2.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-2.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-2.mp4"},
    {"id":"pollies-9","label":"Figgies 9","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-9.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-9.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-9.mp4"},
    {"id":"pollies-10","label":"Figgies 10","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-10.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-10.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-10.mp4"},
    {"id":"pollies-21","label":"Figgies 21","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-21.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-21.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-21.mp4"},
    {"id":"pollies-23","label":"Figgies 23","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-23.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-23.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-23.mp4"},
    {"id":"pollies-24","label":"Figgies 24","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-24.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-24.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-24.mp4"},
    {"id":"pollies-25","label":"Figgies 25","url":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/poster/pollies/pollies-25.png","webm":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/webm/pollies/pollies-25.webm","hevc":"https://dwwgwmfqqjotj.cloudfront.net/avatars/20260925T154625166Z/hevc/pollies/pollies-25.mp4"}];
  // ---- end copied from Buzz ----
  /** The kit's name for a copied Buzz class: `copied("card", "agentCard")`. */
  const copied = (prefix, ...names) => names.map((name) => `b4copy-${prefix}-${name}`).join(" ");
  const renameSelectors = (prefix, selectors) => selectors.replace(/\.([a-zA-Z][\w-]*)/g, (match, name) => (name.startsWith("buzz") ? match : `.${copied(prefix, name)}`));
  const renameRule = (prefix, rule) => (rule.startsWith("@")
    ? rule.replace(/^([^{]*\{)([\s\S]*)\}$/, (match, head, body) => head + body.replace(/(^|\})([^{}]+)\{/g, (inner, end, selectors) => end + renameSelectors(prefix, selectors) + "{") + "}")
    : rule.replace(/^[^{]+/, (selectors) => renameSelectors(prefix, selectors)));
  const COPIED_CSS = COPIED.map((file) => file.rules.map((rule) => renameRule(file.prefix, rule)).join("\n")).join("\n");
  /** The copied rules, once per page that draws agent parts. */
  // AgentBrowse owns its split pane. Preserve the divider on Buzz releases
  // whose native profile panel now draws the border in a different component.
  const agentPaneCss = `
.b4copy-page-side { position: relative; min-height: 0; min-width: 0; border-inline-start: 1px solid var(--border-standard); }
@media (max-width: 52rem) { .b4copy-page-side { border-inline-start: 0; } }
`;
  const CopiedStyles = () => h("style", null, COPIED_CSS + agentPaneCss);

  const appleWebKit = () => typeof navigator !== "undefined" && /^(Mac|iPhone|iPad|iPod)/.test(navigator.platform ?? "")
    && /AppleWebKit/.test(navigator.userAgent ?? "") && !/Chrome|Chromium|Edg/.test(navigator.userAgent ?? "");
  const stillMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Buzz's avatar pack for a picture (its poster URL), if it is one. */
  const packOf = (picture) => AVATARS.find((avatar) => avatar.url === String(picture ?? "").split("#", 1)[0]);

  /** Avatar.tsx, size "fill", squircle: a picture, or its name's first letter. */
  const AvatarImage = ({ name, picture }) => {
    const [failed, setFailed] = React.useState(false);
    const letter = (Array.from(String(name ?? "").trim())[0] ?? "?").toUpperCase();
    return h("span", { className: "buzz-avatar-status", "data-size": "fill", "data-shape": "squircle" },
      h("span", { "data-buzz-ui": "", className: "buzz-avatar", "data-size": "fill", "data-avatar-shape": "squircle", "data-fallback-surface": "subtle", "aria-hidden": true },
        picture && !failed
          ? h("img", { src: picture, alt: "", loading: "lazy", decoding: "async", referrerPolicy: "no-referrer", "data-loaded": "true", onError: () => setFailed(true) })
          : h("span", { "data-avatar-fallback": "", "aria-hidden": true }, letter)));
  };
  /** AgentPortrait: shows the crisp static poster at rest so lists and grids
   * never spin up dozens of idle hardware video decoders; animates on hover or
   * when `animate` is explicitly requested (never when `cover` or reduced motion). */
  const AgentPortrait = ({ name, picture, cover = false, animate = false }) => {
    const pack = packOf(picture);
    const [hovered, setHovered] = React.useState(false);
    if (!pack) return h(AvatarImage, { name, picture });
    const fit = { width: "100%", height: "100%", objectFit: cover ? "cover" : "contain" };
    const canAnimate = Boolean(pack.webm) && !cover && !stillMotion();
    const playing = canAnimate && (animate || hovered);
    if (!playing) {
      return h("img", {
        src: pack.url, alt: cover ? "" : pack.label, loading: "lazy", decoding: "async", style: fit,
        ...(canAnimate ? { onPointerEnter: () => setHovered(true), onFocus: () => setHovered(true) } : {}),
      });
    }
    const sources = [h("source", { key: "webm", type: "video/webm", src: pack.webm })];
    if (pack.hevc) sources[appleWebKit() ? "unshift" : "push"](h("source", { key: "hevc", type: 'video/mp4; codecs="hvc1"', src: pack.hevc }));
    return h("video", { loop: true, playsInline: true, autoPlay: true, preload: "metadata", poster: pack.url,
      "aria-label": pack.label, style: fit,
      ...(!animate ? { onPointerLeave: () => setHovered(false), onBlur: () => setHovered(false) } : {}),
      ref: (video) => { if (video) { video.muted = true; video.play?.()?.catch?.(() => {}); } } }, ...sources);
  };
  /** ProfileBackdrop: the picture, blurred, behind a card or the profile.
   * Always uses the static poster image rather than decoding a blurred video stream. */
  const Backdrop = ({ name, picture }) => {
    if (!picture) return null;
    const pack = packOf(picture);
    return h("div", { className: copied("hero", "avatarBackdrop"), "aria-hidden": true },
      h("div", { className: copied("hero", "avatarBackdropImage"), style: { backgroundImage: `url("${pack ? pack.url : picture}")` } }));
  };

  /** A navigation tab in a panel header (Tabs variant "navigation"): the
   * page's own title (`main`), or a closable tab for what is open beside it. */
  const HeaderTab = ({ label, art, main = false, onClose }) =>
    h("div", { "data-buzz-ui": "", className: "buzz-tabs", "data-variant": "navigation", "data-size": "md", "data-orientation": "horizontal" },
      h("div", { role: "tablist", "aria-label": main ? `${label} header` : "Panel tabs", className: "buzz-tabs-list", "data-orientation": "horizontal" },
        h("span", { className: "buzz-tabs-item", "data-closable": onClose ? "" : undefined },
          h("button", { type: "button", role: "tab", "aria-selected": true, "data-selected": main ? undefined : "", title: label,
              "data-buzz-ui": "", className: "navigation-item", "data-variant": "row" },
            art ? h("span", { className: "buzz-tabs-icon", "aria-hidden": true }, art) : null,
            h("span", { className: "navigation-item-label" }, label)),
          onClose ? h("button", { type: "button", "aria-label": `Close ${label} tab`, title: `Close ${label} tab`, onClick: onClose,
              "data-buzz-ui": "", className: "buzz-button", "data-variant": "ghost", "data-size": "sm", "data-button-shape": "capsule",
              "data-icon-variant": "ghost", "data-icon-size": "xs", "data-icon-shape": "control" },
            h("span", { className: "buzz-button-label" }, icon(ICON.x, 16))) : null)));

  /** The Agents page (AgentsPage.tsx): the page's header tab, a centred
   * column with `tabs` (and `action` beside them) over the content, and
   * `side` (an AgentPanel) beside it when something is open. */
  const BrowseHeader = ({ label, art }) => {
    const frame = FRAME && React.useContext ? React.useContext(FRAME) : null;
    const lead = h(HeaderTab, { label, art, main: true });
    return frame ? h(PanelHeader, { lead })
      : h("header", { "data-buzz-ui": "", className: "panel-header", "data-variant": "default" },
          h("div", { className: "panel-header-title" }, lead));
  };
  // Buzz's own rule gives `side` the whole page in a narrow window; here the page can also be a narrow
  // panel in a wide one, so its own width decides. Closing `side` brings the list back as it was.
  const AgentBrowse = ({ label, art, tabs, action, side, children }) => {
    const box = React.useRef(null);
    const alone = useNarrow(box, 720) && !!side;
    return h("div", { ref: box, className: "h-full min-h-0" },
      h(CopiedStyles),
      h("div", { className: copied("page", "browse"), "data-side": side ? "" : undefined, style: alone ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined },
        // Hidden, not gone: the list keeps its place for when the agent closes.
        h("div", { className: copied("page", "main"), style: alone ? { display: "none" } : undefined },
          h("section", { className: "panel", "data-buzz-surface": "", "data-shape": "panel", "aria-label": label },
            h("div", { className: "flex h-full min-h-0 flex-col" },
              h(BrowseHeader, { label, art }),
              h("div", { className: "min-h-0 flex-1" },
                h("div", { className: copied("page", "inventory") },
                  h("div", { className: copied("page", "content") },
                    tabs || action ? h("div", { className: "flex flex-wrap items-center justify-between gap-3" }, tabs ?? null, action ?? null) : null,
                    ...each(children))))))),
        side ?? null));
  };

  /** Agents grid gap and the design system's auto-fit component tracks. */
  const Columns = ({ label, min = "14rem", children }) =>
    h("div", { className: copied("card", "grid"), role: "region", "aria-label": label,
      style: { gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}), 1fr))` } },
      h(CopiedStyles), ...each(children));

  /** Board workspace: airy Kanban board or list table on the left with an optional
   * right-hand Buzz card inspector (collapsing cleanly on narrow windows). */
  const BoardWorkspace = ({ label, board, detail, showing = false }) => {
    const box = React.useRef(null);
    const narrow = useNarrow(box, 840);
    const pane = { display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 };
    const renderedDetail = typeof detail === "function" ? detail(narrow) : detail;
    return h("div", { ref: box, "data-buzz-ui": "", style: { display: "flex", flex: 1, minWidth: 0, minHeight: 0 } },
      narrow && showing ? null : h("div", { role: "region", "aria-label": label,
          style: { ...pane, flex: 1, overflow: "auto", padding: "var(--space-5) var(--space-6)" } }, board),
      renderedDetail ? h("div", { style: { ...pane, flex: narrow ? 1 : "0 0 min(25rem, 38%)",
          borderLeft: narrow ? undefined : "1px solid var(--border-standard)", background: "var(--surface-panel)" } }, renderedDetail) : null);
  };

  /** Multi-column Kanban track: 4 columns by default (or 3 for customer active stages),
   * keeping readable card width without crowding beside the card inspector. */
  const BoardColumns = ({ label, columns = 4, children }) =>
    h("div", { "data-buzz-ui": "", role: "region", "aria-label": label,
        style: { display: "grid", gridTemplateColumns: columns === 3 ? "repeat(3, minmax(15rem, 1fr))" : "repeat(4, minmax(14.25rem, 1fr))", gap: "var(--space-4)",
          alignItems: "start", minHeight: "100%", width: "100%" } },
      ...each(children));

  /** One open-ground Kanban column: color-coded stage dot, title, quiet tabular count,
   * optional quick-add button, and clean drop highlight when dragging. */
  const BoardColumn = ({ label, tone, glyph, count = 0, action, empty = "No cards", dropActive = false, onDragOver, onDragLeave, onDrop, children }) => {
    const items = each(children).filter(Boolean);
    return h("section", { "data-buzz-ui": "", "aria-label": `${label} (${count})`,
        onDragOver, onDragLeave, onDrop,
        style: { display: "flex", flexDirection: "column", gap: "0.625rem", minWidth: 0,
          padding: dropActive ? "var(--space-2)" : 0,
          margin: dropActive ? "calc(-1 * var(--space-2))" : 0,
          borderRadius: "var(--radius-container)",
          border: dropActive ? `1px dashed ${BRICK_BLUE}` : "1px solid transparent",
          background: dropActive ? "color-mix(in srgb, var(--border-prominent) 6%, var(--surface-panel))" : "transparent" } },
      h("header", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)",
          padding: "2px var(--space-1) var(--space-1)" } },
        h("div", { className: "flex items-center gap-2", style: { minWidth: 0 } },
          tone
            ? h("span", { "aria-hidden": true, style: { width: "8px", height: "8px", borderRadius: "var(--radius-pill)", flex: "none", ...tintDot(tone) } })
            : glyph && ICON[glyph] ? h("span", { className: "text-subtle", style: { display: "flex", flex: "none" }, "aria-hidden": true }, icon(ICON[glyph], 14)) : null,
          h("h3", { className: "m-0 text-label-sm text-standard", style: { fontWeight: 600 } }, label),
          h("span", { className: "text-caption text-subtle tabular-nums", "aria-label": `${count} cards` }, String(count))),
        action ?? null),
      items.length
        ? h("ul", { role: "list", style: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "0.625rem" } }, ...items)
        : h("p", { className: "m-0 text-caption text-subtle", style: { padding: "var(--space-5) var(--space-3)", textAlign: "center",
            border: "1px dashed var(--border-standard)", borderRadius: "var(--radius-container)" } }, empty));
  };

  /** One Buzz-native Kanban or triage card: crisp hairline border, blue border when
   * selected, dashed treatment for `variant="private"`, optional `eyebrow`,
   * 3-line summary, pill `meta`, and non-nested `trailing` action. `whole`: the
   * summary wraps in full. `lead`: a control before the title (a Checkbox).
   * `below`: more of the card under its row, outside its button, for controls of
   * its own. `compact`: the title on two lines at most, `eyebrow` on one line above it,
   * `meta` beside them and no summary. `onKeyDown` hears keys pressed anywhere on the card. */
  const BoardCard = ({ title, eyebrow, summary, meta, trailing, lead, below, compact = false, whole = false, onKeyDown, selected = false, variant = "default", onOpen, draggable = false, dropBefore = false, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop }) => {
    const isPrivate = variant === "private";
    const cardBorder = selected
      ? `1.5px solid ${BRICK_BLUE}`
      : isPrivate
        ? `1px dashed color-mix(in srgb, ${TINT.violet} 48%, var(--border-standard))`
        : "1px solid var(--border-standard)";
    const cardBg = isPrivate
      ? `color-mix(in srgb, ${TINT.violet} 4%, var(--surface-panel))`
      : "var(--surface-panel)";
    const titleColor = isPrivate ? `color-mix(in srgb, ${TINT.violet} 74%, var(--text-standard))` : undefined;
    return h("li", { style: { minWidth: 0, listStyle: "none", borderTop: dropBefore ? `2px solid ${BRICK_BLUE}` : undefined, paddingTop: dropBefore ? "var(--space-1)" : undefined },
        draggable: draggable || undefined, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop, onKeyDown },
      h("div", { "data-buzz-ui": "", "data-navigation-card": "", "data-tone": "default", className: "navigation-card",
          style: { background: cardBg, borderRadius: "var(--radius-container)", border: cardBorder,
            boxShadow: selected ? "var(--shadow-sm)" : undefined, overflow: "hidden" } },
        h("div", { className: "navigation-card-row" },
          h("button", { type: "button", "data-variant": "row", "data-multiline": "", "data-buzz-ui": "", className: "navigation-item",
              "data-selected": selected ? "" : undefined, "aria-current": selected ? "true" : undefined, onClick: onOpen,
              style: compact ? { padding: "var(--space-1h) var(--space-3)" } : { padding: "0.875rem 0.9375rem" } },
            h("span", { className: "navigation-item-label" },
              compact ? h("span", { style: { display: "flex", alignItems: "center", gap: "var(--space-2)", minWidth: 0 } },
                h("span", { style: { flex: 1, minWidth: 0, display: "grid" } },
                  eyebrow ? h("span", { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, ...each(eyebrow)) : null,
                  h("strong", { className: "text-label-sm text-standard", title: typeof title === "string" ? title : undefined, style: { minWidth: 0, fontWeight: 500, overflow: "hidden", overflowWrap: "anywhere", whiteSpace: "normal", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" } }, title)),
                meta ? h("span", { className: "text-caption text-subtle tabular-nums", style: { flex: "none", display: "flex", alignItems: "center", gap: "var(--space-2)", whiteSpace: "nowrap" } }, ...each(meta)) : null)
              : h("span", { style: { display: "flex", flexDirection: "column", gap: "0.4375rem", minWidth: 0, whiteSpace: "normal" } },
                eyebrow ? h("span", { className: "flex items-center justify-between gap-2", style: { minWidth: 0 } }, ...each(eyebrow)) : null,
                h("strong", { className: "text-label-sm text-standard", style: { minWidth: 0, overflowWrap: "anywhere", fontWeight: 500, lineHeight: 1.38, color: titleColor, display: isPrivate ? "inline-flex" : undefined, alignItems: isPrivate ? "center" : undefined, gap: isPrivate ? "0.375rem" : undefined } },
                  isPrivate ? icon(ICON.alert, 13, { style: { flex: "none" } }) : null,
                  title),
                summary ? h("span", { className: "text-body-sm text-subtle",
                  style: { overflowWrap: "anywhere", lineHeight: 1.42, ...(whole ? {} : { overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }) } }, summary) : null,
                meta ? h("span", { className: "flex flex-wrap items-center gap-1", style: { marginBlockStart: "0.1875rem", gap: "0.375rem" } }, ...each(meta)) : null))),
          lead ? h("span", { style: { order: -1, flex: "none", display: "grid", placeItems: "center", alignSelf: compact ? "center" : "flex-start", paddingBlockStart: compact ? undefined : "0.875rem", paddingInlineStart: "0.75rem" } }, lead) : null,
          trailing ? h("span", { style: { flex: "none", display: "flex", alignItems: compact ? "center" : "flex-start", gap: compact ? 0 : "var(--space-1)", paddingBlockStart: compact ? undefined : "0.625rem", paddingInlineEnd: compact ? "var(--space-1)" : "0.625rem" } }, ...each(trailing)) : null),
        below ? h("div", { style: { display: "grid", gap: "var(--space-2)", minWidth: 0, padding: "var(--space-2) 0.9375rem 0.875rem", overflowWrap: "anywhere" } }, ...each(below)) : null));
  };

  /** The card grid (role grid). */
  const AgentGrid = ({ label, busy = false, rows = false, children }) =>
    h("div", { className: copied("card", "grid"), style: rows ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined },
      h("div", { role: "grid", "aria-label": label, "aria-busy": busy || undefined, className: "contents" }, ...each(children)));

  /** AgentCard.tsx: the portrait large, the name, one line about it
   * (`detail`, after `art`); `badge` top left (where Buzz marks a Bestie),
   * `menu` top right. */
  const AgentCard = ({ name, picture, detail, summary, action, art, badge, menu, compact = false, selected = false, unavailable = false, onSelect, onOpen }) =>
    h("div", { role: "row", className: copied("card", "slot") },
      h("div", { role: "gridcell", "aria-label": name, "aria-selected": selected, "data-selected": String(selected), tabIndex: 0,
          "data-unavailable": unavailable ? "" : undefined, className: copied("card", "card", "agentCard"),
          style: compact ? { minHeight: 0, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-start",
            gap: "var(--space-3)", padding: "var(--space-3) var(--space-4)", textAlign: "start" } : undefined,
          onClick: (event) => { if (!event.target.closest?.("[data-card-control], button, input")) onSelect?.(); },
          onDoubleClick: (event) => { if (!event.target.closest?.("[data-card-control], button, input")) onOpen?.(); },
          onKeyDown: (event) => { if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); (onOpen ?? onSelect)?.(); } } },
        compact ? [
          h(Avatar, { key: "avatar", name, picture, size: "small", shape: "squircle" }),
          h("div", { key: "identity", className: "flex min-w-0 flex-col gap-1", style: { flex: "1 1 12rem", overflowWrap: "anywhere" } },
            h("div", { className: "flex flex-wrap items-center gap-2" }, h("strong", { className: "text-label" }, name), badge),
            summary ? h("span", { className: "text-body-sm text-standard" }, summary) : null,
            detail ? h("span", { className: "text-caption text-secondary" }, detail) : null),
          h("div", { key: "actions", className: "flex items-center gap-1", style: { marginInlineStart: "auto" } }, action, menu),
        ] : [
          h(Backdrop, { key: "backdrop", name, picture }),
          badge ? h("span", { key: "badge", className: copied("card", "bestie") }, badge) : null,
          menu ? h("div", { key: "menu", className: copied("card", "menu") }, menu) : null,
          h("span", { key: "portrait", className: copied("card", "portrait"), "aria-hidden": true }, h(AgentPortrait, { name, picture })),
          h("span", { key: "identity", className: copied("card", "identity") },
            h("span", { className: `${copied("card", "name")} text-label` }, name),
            detail ? h("span", { className: copied("card", "detail") }, art ?? null, h("span", { className: copied("card", "detailText") }, detail)) : null),
        ]));

  /** A picture (a logo) at a glyph's size, for a tab icon or a card's mark. */
  const Picture = ({ src, size = 16 }) => h("img", { src, alt: "", width: size, height: size, style: { display: "block" } });
  /** One of the kit's ICONs at Buzz's glyph size. */
  const Glyph = ({ name, size = 16, navigation = false }) => {
    const glyph = icon(ICON[name] ?? ICON.check, size);
    return navigation ? navigationSlot(glyph) : glyph;
  };
  /** The same glyph as a data URL for Buzz's dock and page search. */
  const glyphImage = (name) => {
    const paths = [].concat(ICON[name] ?? ICON.check).map((d) => `<path d="${d}"/>`).join("");
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`)}`;
  };

  /** A mark on a card, drawn as Buzz draws its Bestie mark (a glass-clear
   * button shape): `art` (16px) and a word, in `color`. */
  const CardMark = ({ art, label, color }) =>
    h("span", { "data-buzz-ui": "", className: "buzz-button", "data-variant": "glass-clear", "data-size": "sm", "data-button-shape": "capsule", "aria-hidden": true },
      h("span", { className: "buzz-button-label", style: color ? { color } : undefined }, art ?? null, label));

  /** The open agent beside the grid: a Panel whose header is one closable
   * tab with the agent's portrait (PanelWorkspace). */
  const AgentPanel = ({ name, picture, onClose, children }) =>
    h("aside", { className: copied("page", "side"), onKeyDown: (event) => { if (event.key === "Escape" && !event.defaultPrevented) onClose?.(); } },
      h("section", { className: "panel", "data-buzz-surface": "", "data-shape": "panel", "aria-label": "Agent profile" },
        h("div", { className: copied("panels", "workspace") },
          h("header", { "data-buzz-ui": "", className: "panel-header", "data-variant": "default" },
            h("div", { className: "panel-header-title" },
              h(HeaderTab, { label: name, onClose, art: h("span", { className: "block h-full w-full" }, h(AgentPortrait, { name, picture })) }))),
          h("div", { className: copied("panels", "workspaceBody") },
            h("div", { role: "tabpanel", className: copied("panels", "workspacePane") }, ...each(children))))));

  /** AgentDetails.tsx: the hero (backdrop, portrait, name, `under` it,
   * `actions`), then the agent's sections. `editing` replaces the name with
   * its editor. */
  const AgentProfile = ({ name, picture, under, actions, editing, children }) =>
    h("div", { className: copied("page", "build") },
      h("div", { className: copied("page", "detailsScroll") },
        h("aside", { "aria-label": `${name} identity`, className: `${copied("hero", "hero", "panelHero")} ${copied("page", "identityCard")}` },
          h(Backdrop, { name, picture }),
          h("div", { className: copied("page", "identityPortrait") }, h(AgentPortrait, { name, picture })),
          h("div", { className: copied("page", "identityName") },
            h("h2", { className: "m-0 text-body-lg text-center break-words", style: editing ? { visibility: "hidden", textAlign: "center" } : { textAlign: "center" } }, name),
            editing ? h("div", { className: copied("page", "nameEditor") }, editing) : null),
          under ?? null,
          actions ? h("div", { className: copied("hero", "actions") }, ...each(actions)) : null),
        h("section", { "aria-label": `${name} settings`, className: copied("page", "work") }, ...each(children))));
  /** The name's editor in the hero (Input appearance "heading"). */
  const NameInput = ({ value, onChange, onSubmit, onCancel, label = "Agent name", placeholder = "Name your agent", invalid }) =>
    h("input", { "data-buzz-ui": "", className: "buzz-input", "data-appearance": "heading", "aria-label": label, placeholder, value, autoFocus: true,
      "aria-invalid": invalid || undefined, onChange: (event) => onChange(event.target.value),
      onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); onSubmit?.(); } else if (event.key === "Escape") { event.preventDefault(); onCancel?.(); } } });
  /** Cancel and Save under the name while it is edited. */
  const NameActions = ({ children }) => h("div", { className: copied("page", "nameActions") }, ...each(children));

  /** Menu.tsx: a "…" button (IconButton, `variant` glass-ghost on a card,
   * glass or subtle in a hero) that opens Buzz's menu of `items`
   * ({ label, onSelect, tone: "danger" }). */
  const Menu = ({ label, items, variant = "glass-ghost" }) => {
    if (buzzControls.Menu) return isolated(h(buzzControls.Menu, { "aria-label": label, align: "end",
      items: items.map(item => ({ label: item.label, onSelect: item.onSelect, disabled: item.disabled,
        tone: item.tone === "danger" ? "destructive" : "default" })) }));
    const [open, setOpen] = React.useState(false);
    const trigger = React.useRef(null);
    const popup = React.useRef(null);
    const kind = one(["glass-ghost", "glass", "subtle", "ghost"], variant);
    React.useLayoutEffect(() => {
      const list = popup.current, at = trigger.current;
      if (!list || !at || typeof document === "undefined") return undefined;
      if (!open) { try { list.hidePopover?.(); } catch {} return undefined; }
      Object.assign(list.style, { position: "fixed", margin: "0", inset: "auto", top: "0px", left: "0px" });
      try { list.showPopover?.(); } catch {}
      const box = at.getBoundingClientRect();
      list.style.setProperty("--available-width", `${window.innerWidth - 16}px`);
      list.style.setProperty("--available-height", `${Math.max(120, window.innerHeight - box.bottom - 12)}px`);
      Object.assign(list.style, { top: `${box.bottom + 4}px`, left: `${Math.max(8, box.right - list.offsetWidth)}px` });
      list.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
      const away = (event) => { if (!list.contains(event.target) && !at.contains(event.target)) setOpen(false); };
      const keys = (event) => { if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); setOpen(false); at.focus(); } };
      document.addEventListener("pointerdown", away, true);
      document.addEventListener("keydown", keys, true);
      return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", keys, true); };
    }, [open]);
    return h(Fragment, null,
      h("button", { ref: trigger, type: "button", "aria-label": label, title: label, "aria-haspopup": "menu", "aria-expanded": open,
          "data-buzz-ui": "", className: "buzz-button", "data-variant": kind, "data-size": "sm", "data-button-shape": "capsule",
          "data-icon-variant": kind, "data-icon-size": "sm", "data-icon-shape": "control", "data-popup-open": open ? "" : undefined,
          onClick: () => setOpen((value) => !value) },
        h("span", { className: "buzz-button-label" }, icon(ICON.dots, 16))),
      h("div", { ref: popup, popover: "manual", role: "menu", "aria-label": label, "data-buzz-ui": "", className: "buzz-menu-popup text-body-sm",
          // The menu sits inside its card: a pick must not also click the card under it.
          onClick: (event) => event.stopPropagation(), onDoubleClick: (event) => event.stopPropagation(),
          onKeyDown: (event) => {
            const rows = [...event.currentTarget.querySelectorAll('[role="menuitem"]')];
            const at = rows.indexOf(document.activeElement);
            if (event.key === "ArrowDown") { event.preventDefault(); rows[Math.min(at + 1, rows.length - 1)]?.focus(); }
            else if (event.key === "ArrowUp") { event.preventDefault(); rows[Math.max(at - 1, 0)]?.focus(); }
            else if (event.key === "Tab") setOpen(false);
          } },
        ...items.map((item) => h("div", { key: item.label, role: "menuitem", tabIndex: -1, className: "buzz-menu-item", "data-tone": item.tone === "danger" ? "danger" : "default",
          onPointerMove: (event) => { if (document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true }); },
          onFocus: (event) => event.currentTarget.setAttribute("data-highlighted", ""),
          onBlur: (event) => event.currentTarget.removeAttribute("data-highlighted"),
          onClick: () => { setOpen(false); trigger.current?.focus?.(); item.onSelect?.(); },
          onKeyDown: (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(false); trigger.current?.focus?.(); item.onSelect?.(); } } },
          item.label))));
  };

  /** Buzz's avatar packs to pick from (the Change avatar dock's posters): `value` is the picture. */
  const AvatarChoices = ({ value, onChange, disabled }) =>
    h("fieldset", { "aria-label": "Agent avatars", disabled, className: "flex flex-wrap gap-2 p-0 m-0", style: { border: 0 } },
      ...AVATARS.map((avatar) => h("button", { key: avatar.id, type: "button", "aria-label": avatar.label, "aria-pressed": avatar.url === value,
          "data-buzz-ui": "", className: "buzz-surface-button", onClick: () => onChange(avatar.url),
          style: { width: "var(--size-control)", height: "var(--size-control)", padding: 0, border: 0, background: "transparent", cursor: "pointer",
            borderRadius: "var(--radius-control)", boxShadow: avatar.url === value ? "inset 0 0 0 2px var(--border-prominent)" : undefined } },
        h("img", { src: avatar.url, alt: "", loading: "lazy", draggable: false, style: { width: "100%", height: "100%", objectFit: "contain" } }))));

  // Lines Buzz writes around its cards.
  const Note = (text) => h("p", { className: "m-0 text-body-sm text-secondary" }, text);
  const ErrorLine = (text) => h("p", { role: "alert", className: "buzz-field-error" }, text);
  const Spinner = () => icon(ICON.loader, 16, { className: "motion-safe:animate-spin" });
  /** A line of progress: Buzz's spinner beside a few words. */
  const Status = (text) => h("span", { role: "status", className: "flex items-center gap-2 text-body-sm text-secondary" }, h(Spinner), text);
  /** A value a row shows but does not change. */
  const Value = (text) => h("span", { className: "text-body-sm" }, text);
  /** A line a row shows as broken (red only for broken). */
  const Alert = (text) => h("span", { role: "alert", className: "text-danger" }, text);
  const Code = (text) => h("code", { className: "text-body tabular-nums", style: { letterSpacing: "0.08em" } }, text);

  // ---- Fleet / Command Center primitives (status matrix, activity strip, data table, command palette, 3-pane workspace) ----
  const TONE_DOT = {
    ok: { background: "color-mix(in srgb, var(--affordance-success) 82%, var(--text-standard) 18%)" },
    working: { background: "var(--text-navigation-unread)" },
    // Dots and rings use the strong danger text colour: the danger affordance is a soft fill that vanishes on dark surfaces.
    warning: { background: "color-mix(in srgb, var(--text-danger) 55%, var(--affordance-success) 45%)" },
    down: { background: "var(--text-danger)" },
    stopped: { background: "var(--text-secondary)", opacity: 0.45 },
    unknown: { background: "transparent", border: "1.5px solid var(--text-secondary)", boxSizing: "border-box" },
  };
  const TONE_BADGE = {
    ok: { background: "var(--affordance-success)", color: "var(--text-standard)", border: "1px solid transparent" },
    working: { background: "color-mix(in srgb, var(--text-navigation-unread) 16%, transparent)", color: "var(--text-standard)", border: "1px solid color-mix(in srgb, var(--text-navigation-unread) 32%, transparent)" },
    warning: { background: "color-mix(in srgb, var(--affordance-danger) 14%, var(--affordance-success) 10%)", color: "var(--text-standard)", border: "1px solid color-mix(in srgb, var(--affordance-danger) 30%, var(--border-standard))" },
    down: { background: "var(--affordance-danger)", color: "var(--text-standard)", border: "1px solid transparent" },
    stopped: { background: "var(--surface-inset)", color: "var(--text-secondary)", border: "1px solid var(--border-standard)" },
    // Drawn as the strip's "Unknown" pill is: the inset surface and a solid border; the hollow dot says "no reading", not a dashed edge.
    unknown: { background: "var(--surface-inset)", color: "var(--text-standard)", border: "1px solid var(--border-standard)" },
  };

  /** Compact semantic status indicator. `unknown` renders as a hollow ring so it is never confused with ok. */
  const StatusDot = ({ tone = "unknown", label, size = 8 }) => {
    const style = TONE_DOT[tone] ?? TONE_DOT.unknown;
    return h("span", {
      role: label ? "img" : undefined, "aria-label": label, "aria-hidden": label ? undefined : true, title: label,
      style: { display: "inline-block", flex: "none", width: `${size}px`, height: `${size}px`, borderRadius: "var(--radius-pill)", ...style },
    });
  };

  /** Semantic status pill (`ok | working | warning | down | stopped | unknown`). `dot: false` for a plain fact, such as a model's name.
   * `inText` sits it in a sentence, "after" or "before" the word it belongs to, and leaves it out of copied text. */
  const StatusBadge = ({ tone = "unknown", dot = true, inText, children, title }) => {
    const style = TONE_BADGE[tone] ?? TONE_BADGE.unknown;
    return h("span", {
      title, className: "text-caption whitespace-nowrap",
      style: { display: "inline-flex", alignItems: "center", justifySelf: "start", width: "fit-content", gap: "var(--space-1)", padding: "1px var(--space-2)",
        borderRadius: "var(--radius-pill)", fontWeight: 500, lineHeight: 1.5, ...style,
        ...(inText ? { userSelect: "none", WebkitUserSelect: "none", verticalAlign: "middle", [inText === "before" ? "marginInlineEnd" : "marginInlineStart"]: "var(--space-1)" } : {}) },
    }, dot ? h(StatusDot, { tone, size: 7 }) : null, children);
  };

  /** A meter of what is left (`label · N% left`), or of a share when `text` names it (`muted` draws it neutral). */
  const QuotaMeter = ({ label, percent, detail, muted = false, text = null }) => h("div", {
    style: { display: "flex", flexDirection: "column", gap: "var(--space-1)", minWidth: 0 },
  }, Strong(text ?? `${label} · ${Number(percent.toFixed(1))}% left`),
  h("div", {
    role: "meter", "aria-label": label, "aria-valuenow": percent, "aria-valuemin": 0, "aria-valuemax": 100,
    style: { height: 4, overflow: "hidden", borderRadius: "var(--radius-pill)", background: "var(--border-standard)" },
  }, h("div", { style: { width: `${percent}%`, height: "100%", background: muted ? "var(--text-secondary)"
    : percent <= 10 ? "var(--text-danger)" : percent <= 30 ? "var(--text-standard)" : BRICK_BLUE } })),
  Caption(detail));

  /** One subscription's meter on one line: a bar, then what is left (`text`); `detail` underneath. It turns red at 15% or less unless muted. */
  const LeftMeter = ({ percent, text, detail, muted = false, label, width = null }) => {
    const tone = muted ? "var(--text-secondary)" : percent <= 15 ? "var(--text-danger)" : BRICK_BLUE;
    return h("div", { style: { display: "flex", flexDirection: "column", gap: "var(--space-1)", maxWidth: "24rem", minWidth: 0, width: width ?? undefined } },
      h("div", { style: { display: "flex", alignItems: "center", gap: "var(--space-3)" } },
        h("div", { role: "meter", "aria-label": label, "aria-valuenow": percent, "aria-valuemin": 0, "aria-valuemax": 100,
          style: { flex: 1, height: 6, overflow: "hidden", borderRadius: "var(--radius-pill)", background: "var(--border-standard)" } },
        h("div", { style: { width: `${Math.max(0, Math.min(100, percent))}%`, height: "100%", borderRadius: "var(--radius-pill)", background: tone } })),
        h("span", { className: "text-label-sm tabular-nums", style: { flex: "none", minWidth: "4.5rem", textAlign: "right",
          color: percent <= 15 && !muted ? "var(--text-danger)" : undefined } }, text)),
      detail ? Caption(detail) : null);
  };

  /** A brand mark (an image URL) on a small white tile, so dark marks read in dark mode too. */
  const LogoTile = ({ src, size = 20, title, accent = false }) => h("span", { "aria-hidden": true, title, style: { display: "inline-flex", alignItems: "center",
    justifyContent: "center", flex: "none", width: size, height: size, borderRadius: Math.round(size * 0.28), background: "#fff",
    boxShadow: accent ? `inset 0 0 0 1.5px ${BRICK_BLUE}` : "inset 0 0 0 1px var(--border-standard)" } },
  h("img", { src, alt: "", width: Math.round(size * 0.72), height: Math.round(size * 0.72), style: { display: "block", objectFit: "contain" } }));

  /** A small square for a place without its own icon: its first letter, on blue or ink,
   * or its image when `src` is given. */
  const InitialTile = ({ label = "", color = "blue", src = null, size = 16 }) => src
    ? h("img", { src, alt: "", width: size, height: size, style: { borderRadius: 4, objectFit: "cover", flex: "none" } })
    : h("span", { "aria-hidden": true, style: { display: "inline-flex", alignItems: "center", justifyContent: "center", width: size, height: size,
      flex: "none", borderRadius: 4, fontSize: Math.round(size * 0.56), fontWeight: 600,
      color: (CATEGORICAL[color] ?? INK).color, background: (CATEGORICAL[color] ?? INK).background } },
    ((String(label).match(/[A-Za-z0-9]/g) ?? ["?"])[0]).toUpperCase());

  /** A mark beside a label, as a section heading shows a provider: [logo] Claude. */
  const IconLabel = ({ icon: mark, children }) => h("span", { style: { display: "inline-flex", alignItems: "center", gap: "var(--space-2)" } }, mark, children);

  /** A titled list on an overview page: a small heading with a count or note at its end, then hairline-separated rows. */
  const ListSection = ({ title, meta = null, action = null, children }) => h("section", { "aria-label": title,
    style: { display: "flex", flexDirection: "column", gap: "var(--space-2)" } },
    h("div", { className: "flex items-center justify-between gap-2", style: { paddingInline: "var(--space-1)" } },
      h("h3", { className: "text-label-sm text-subtle", style: { margin: 0 } }, title),
      h("span", { className: "flex items-center gap-2" }, meta != null ? h("span", { className: "text-caption text-subtle tabular-nums" }, meta) : null, action)),
    h("div", { role: "list", style: { display: "flex", flexDirection: "column", border: "1px solid var(--border-standard)",
      borderRadius: "var(--radius-card)", overflow: "hidden", background: "var(--surface-panel)" } }, children));

  /** One row of a ListSection: [leading] title, a muted subtitle beside it, figures at the end, then actions. The whole row
   * is the button when `onClick` is given; actions stay their own buttons. */
  const ListRow = ({ leading = null, title, subtitle = null, figures = [], trailing = null, onClick, tone = null }) => h("div", {
    role: "listitem", "data-buzz-ui": "",
    style: { display: "flex", alignItems: "center", gap: "var(--space-3)", minHeight: "2.75rem", padding: "var(--space-1) var(--space-3)",
      borderTop: "1px solid var(--border-standard)", marginTop: -1 },
  },
    h("button", { type: "button", onClick, disabled: !onClick,
      style: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: "var(--space-3)", background: "transparent", border: 0,
        padding: "var(--space-1) 0", textAlign: "left", cursor: onClick ? "pointer" : "default", color: "inherit" } },
      tone ? h(StatusDot, { tone, size: 7 }) : null,
      leading,
      h("span", { style: { display: "flex", alignItems: "baseline", gap: "var(--space-2)", minWidth: 0, flex: "1 1 auto" } },
        h("span", { className: "text-label-sm text-standard", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "none", maxWidth: "60%" } }, title),
        subtitle ? h("span", { className: "text-caption text-subtle", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } }, subtitle) : null),
      ...figures.filter((f) => f != null && f !== false).map((figure, index) => typeof figure === "string" || typeof figure === "number"
        ? h("span", { key: index, className: "text-caption text-subtle tabular-nums whitespace-nowrap", style: { flex: "none" } }, figure)
        : h("span", { key: index, style: { flex: "none", display: "inline-flex", alignItems: "center" } }, figure))),
    trailing ? h("span", { className: "flex items-center gap-1 shrink-0" }, ...each(trailing)) : null);

  /** Short text in a tone: "1 down" in red, "3 working" beside a working dot. */
  const ToneText = ({ tone = "unknown", dot = false, children }) => h("span", { className: "text-caption tabular-nums whitespace-nowrap",
    style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1)", color: tone === "down" ? "var(--text-danger)" : "var(--text-secondary)" } },
  dot ? h(StatusDot, { tone, size: 6 }) : null, children);

  /** A status as Buzz lists draw it: a dot and plain words, no pill. `title` explains it on hover. */
  const DotLabel = ({ tone = "unknown", title, children }) => h("span", { title, className: "text-label-sm text-standard",
    style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1)", minWidth: 0, color: tone === "down" ? "var(--text-danger)" : undefined } },
  h(StatusDot, { tone, size: 7 }), h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, children));

  /** A scrolling page body whose content sits in a centered column (`maxWidth`), as Buzz's settings and notes pages read. */
  const CenteredScroll = ({ maxWidth = "64rem", gap = 6, children }) => h("div", { style: { flex: 1, minHeight: 0, overflow: "auto" } },
    h("div", { style: { maxWidth, margin: "0 auto", padding: "var(--space-5) var(--space-5) var(--space-8)", display: "flex", flexDirection: "column",
      gap: `var(--space-${gap})` } }, children));

  /** A line of small print where a host card has no row: "Loading…". */
  const CardNote = ({ children }) => h("div", { className: "text-caption text-subtle", style: { padding: "var(--space-1) var(--space-2)" } }, children);

  const QuotaMeters = ({ children }) => h("div", {
    style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-3)" },
  }, children);

  /** Keycap hint (⌘K, /, ↵). */
  const Kbd = ({ children }) =>
    buzzControls.KeyboardShortcut && typeof children === "string" ? h(buzzControls.KeyboardShortcut, { text: children,
      label: children.replaceAll("⌘", "Command ").replaceAll("↵", "Enter").replaceAll("↑↓", "Up or down") }) :
    h("kbd", {
      className: "font-mono text-caption text-subtle whitespace-nowrap",
      style: { display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 var(--space-1)",
        minWidth: "1.25rem", height: "1.25rem", borderRadius: "var(--radius-control)",
        background: "var(--surface-inset)", border: "1px solid var(--border-standard)" },
    }, children);

  /** Fleet top strip: clickable KPI status matrix + proportional distribution bar + optional sparkline. */
  const ActivityStrip = ({ label = "Fleet summary", lead = null, segments = [], activeId = null, onSelect, sparkline = null, trailing = null }) => {
    const total = segments.reduce((sum, seg) => sum + (Number(seg.count) || 0), 0);
    const maxSpark = sparkline?.length ? Math.max(1, ...sparkline.map((b) => Number(b.value) || 0)) : 1;
    return h("div", {
      role: "region", "aria-label": label,
      style: { display: "flex", flexDirection: "column", gap: "var(--space-2)", padding: "var(--space-2) var(--space-3)",
        borderBottom: "1px solid var(--border-standard)", background: "var(--surface-panel)" },
    },
      h("div", { className: "flex flex-wrap items-center justify-between gap-2" },
        h("div", { className: "flex flex-wrap items-center gap-2", style: { minWidth: 0 } },
          lead ? h("span", { className: "text-label-sm text-standard whitespace-nowrap", style: { marginRight: "var(--space-1)" } }, lead) : null,
          ...segments.map((seg) => {
            const active = activeId === seg.id;
            return h("button", {
              key: seg.id, type: "button", title: seg.hint, "aria-pressed": active,
              onClick: () => onSelect?.(active ? null : seg.id),
              className: "text-caption whitespace-nowrap tabular-nums",
              style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1)", padding: "var(--space-1) var(--space-2)",
                borderRadius: "var(--radius-pill)", cursor: onSelect ? "pointer" : "default",
                background: active ? "var(--interaction-selected)" : "var(--surface-inset)",
                color: "var(--text-standard)",
                border: active ? "1px solid var(--border-prominent)" : "1px solid var(--border-standard)" },
            },
              h(StatusDot, { tone: seg.tone, size: 7 }),
              h("strong", { className: "tabular-nums", style: { fontWeight: 600 } }, String(seg.count ?? 0)),
              h("span", { className: "text-subtle" }, seg.label));
          })),
        h("div", { className: "flex flex-wrap items-center gap-2", style: { minWidth: 0 } },
          sparkline?.length ? h("div", {
            "aria-label": "Activity distribution", title: "Active agents across top communities",
            style: { display: "inline-flex", alignItems: "flex-end", gap: "2px", height: "1.25rem", padding: "0 var(--space-1)" },
          }, ...sparkline.map((bucket, idx) => {
            const pct = Math.max(14, Math.round(((Number(bucket.value) || 0) / maxSpark) * 100));
            const barStyle = TONE_DOT[bucket.tone ?? "working"] ?? TONE_DOT.working;
            return h("span", {
              key: bucket.id ?? idx, title: `${bucket.label}: ${bucket.value}`,
              style: { width: "4px", height: `${pct}%`, borderRadius: "2px", ...barStyle },
            });
          })) : null,
          trailing ?? null)),
      total > 0 ? h("div", {
        "aria-hidden": true,
        style: { display: "flex", height: "4px", width: "100%", borderRadius: "var(--radius-pill)", overflow: "hidden",
          background: "var(--surface-inset)", gap: "1px" },
      }, ...segments.filter((s) => (Number(s.count) || 0) > 0).map((seg) => {
        const fill = seg.tone === "unknown"
          ? { background: "var(--border-prominent)" }
          : (TONE_DOT[seg.tone] ?? TONE_DOT.stopped);
        return h("span", {
          key: seg.id, title: `${seg.label}: ${seg.count}`,
          style: { flex: `${seg.count} 0 0`, minWidth: "3px", ...fill },
        });
      })) : null);
  };

  /** Compact "Needs you" attention lane above the fleet table. */
  const AttentionLane = ({ title = "Needs you", countLabel = null, items = [], onSelect, onAction, onJump, collapsed = false, onToggle, limit = 6 }) => {
    const [all, setAll] = React.useState(false);
    if (!items.length) return null;
    const shown = collapsed ? [] : all ? items : items.slice(0, limit);
    const overflow = items.length - shown.length;
    // One quiet line per alert, as Buzz lists read: what happened, what to do, then its action. No cards on a tinted band.
    return h("section", {
      "aria-label": title,
      style: { display: "flex", flexDirection: "column", gap: "var(--space-1)", padding: "var(--space-2) var(--space-3)", borderBottom: "1px solid var(--border-standard)" },
    },
      h("div", { className: "flex items-center justify-between gap-2" },
        h("div", { className: "flex items-center gap-2" },
          h(StatusDot, { tone: items.some((i) => i.severity === "down") ? "down" : "warning", size: 8 }),
          h("span", { className: "text-label-sm text-standard" }, title),
          h("span", { className: "text-caption text-subtle tabular-nums" }, countLabel ? countLabel(items.length) : String(items.length))),
        h("span", { className: "flex items-center gap-1" },
          !collapsed && (overflow > 0 || all) && items.length > limit
            ? h(Button, { variant: "ghost", size: "sm", onClick: () => setAll((v) => !v) }, all ? "Show fewer" : `Show ${overflow} more`) : null,
          onToggle ? h(Button, { variant: "ghost", size: "sm", onClick: onToggle }, collapsed ? `Show (${items.length})` : "Hide") : null)),
      ...shown.map((item, idx) => h("div", {
        key: item.id ?? `${item.title}-${idx}`,
        style: { display: "flex", alignItems: "center", gap: "var(--space-2)", minWidth: 0, minHeight: "2.25rem",
          borderTop: idx ? "1px solid var(--border-standard)" : undefined },
      },
        h("button", {
          type: "button", onClick: () => onSelect?.(item),
          style: { display: "flex", alignItems: "baseline", gap: "var(--space-2)", minWidth: 0, flex: 1, textAlign: "left",
            background: "transparent", border: 0, padding: "var(--space-1) 0", cursor: "pointer", color: "inherit" },
        },
          h("span", { style: { alignSelf: "center", display: "inline-flex" } }, h(StatusDot, { tone: item.severity === "down" ? "down" : "warning", size: 7 })),
          h("span", { className: "text-label-sm text-standard", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "none", maxWidth: "45%" } }, item.title),
          item.detail ? h("span", { className: "text-caption text-subtle", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } }, item.detail) : null),
        item.action && onAction ? h(Button, { size: "sm", variant: "outline", onClick: () => onAction(item) }, item.action) : null,
        item.jump && onJump ? h(IconButton, { label: `Open ${item.title}`, glyph: "external", onClick: () => onJump(item) }) : null)));
  };

  /** Dense sticky-header sortable & groupable DataTable for 100-500+ rows. */
  const DataTable = ({ label = "Data table", columns = [], rows = [], groups = null, sort = null, onSort, selectedId = null, onSelect, onActivate, empty = null }) => {
    const flatRows = groups ? groups.flatMap((g) => g.rows) : rows;
    const onKeyDown = (event) => {
      if (!flatRows.length) return;
      const idx = flatRows.findIndex((r) => r.id === selectedId);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const next = flatRows[Math.min(idx + 1, flatRows.length - 1)] ?? flatRows[0];
        if (next) onSelect?.(next);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const prev = flatRows[Math.max(idx - 1, 0)] ?? flatRows[0];
        if (prev) onSelect?.(prev);
      } else if (event.key === "Enter" && idx >= 0) {
        event.preventDefault();
        onActivate?.(flatRows[idx]);
      }
    };
    if (!flatRows.length) return empty ?? h(EmptyState, { glyph: "inbox", title: "Nothing matches", frame: "none" });
    const renderRow = (row) => {
      const selected = row.id === selectedId;
      return h("tr", {
        key: row.key ?? row.id, "aria-selected": selected, tabIndex: selected ? 0 : -1,
        onClick: () => onSelect?.(row), onDoubleClick: () => onActivate?.(row),
        style: { height: "2.75rem", cursor: "pointer",
          background: selected ? "var(--interaction-selected)" : "transparent",
          borderBottom: "1px solid var(--border-standard)" },
      }, ...columns.map((col) => h("td", {
        key: col.key,
        className: col.numeric ? "tabular-nums" : undefined,
        style: { padding: "var(--space-1) var(--space-2)", verticalAlign: "middle",
          textAlign: col.align ?? "left", width: col.width, maxWidth: col.maxWidth, minWidth: col.minWidth,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: col.wrap ? "normal" : "nowrap" },
      }, col.render ? col.render(row) : (row[col.key] ?? ""))));
    };
    return h("div", {
      role: "region", "aria-label": label, tabIndex: 0, onKeyDown,
      style: { flex: 1, minHeight: 0, overflow: "auto", outline: "none" },
    },
      h("table", { style: { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" } },
        h("thead", null,
          h("tr", { style: { borderBottom: "1px solid var(--border-standard)" } },
            ...columns.map((col) => {
              const sorted = sort?.key === col.key;
              return h("th", {
                key: col.key, scope: "col",
                "aria-sort": sorted ? (sort.dir === "asc" ? "ascending" : "descending") : "none",
                style: { position: "sticky", top: 0, zIndex: 1, background: "var(--surface-panel)",
                  padding: "var(--space-2)", textAlign: col.align ?? "left", width: col.width,
                  borderBottom: "1px solid var(--border-standard)", fontWeight: 500 },
              }, col.sortable && onSort
                ? h("button", {
                  type: "button", onClick: () => onSort(col.key),
                  className: "text-caption text-subtle whitespace-nowrap",
                  style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1)", background: "transparent",
                    border: 0, padding: 0, cursor: "pointer", color: sorted ? "var(--text-standard)" : undefined, fontWeight: sorted ? 600 : 500 },
                }, col.label, sorted ? icon(sort.dir === "asc" ? ICON.up : ICON.down, 12) : null)
                : h("span", { className: "text-caption text-subtle whitespace-nowrap" }, col.label));
            }))),
        h("tbody", null,
          ...(groups
            ? groups.flatMap((group) => [
              h("tr", { key: `group-${group.id}`, style: { background: "var(--surface-inset)", borderBottom: "1px solid var(--border-standard)" } },
                h("td", { colSpan: columns.length, style: { padding: "var(--space-1) var(--space-2)" } },
                  h("div", { className: "flex items-center justify-between gap-2" },
                    h("span", { className: "flex items-center gap-2 text-label-sm text-standard" },
                      group.tone ? h(StatusDot, { tone: group.tone, size: 7 }) : null,
                      group.label,
                      h("span", { className: "text-caption text-subtle tabular-nums" }, String(group.count ?? group.rows.length))),
                    group.meta ? h("span", { className: "text-caption text-subtle" }, group.meta) : null))),
              ...group.rows.map(renderRow),
            ])
            : rows.map(renderRow)))));
  };

  /** Buzz owns focus and dismissal. Only old hosts need the manual popover. */
  const CommandPalette = ({ open = false, onClose, query = "", onQueryChange, placeholder = "Jump to agent, community, or host…", groups = [], empty = "No matches", onSelect, onJump }) => {
    const popup = React.useRef(null);
    const input = React.useRef(null);
    const flat = groups.flatMap((g) => g.items.map((item) => ({ ...item, _group: g.label })));
    const [activeIdx, setActiveIdx] = React.useState(0);
    React.useEffect(() => { setActiveIdx(0); }, [query, open]);
    React.useLayoutEffect(() => {
      const node = popup.current;
      if (!node || typeof document === "undefined") return undefined;
      if (!open) { try { node.hidePopover?.(); } catch {} return undefined; }
      Object.assign(node.style, {
        position: "fixed", margin: "0", inset: "auto",
        top: "min(14vh, 6.5rem)", left: "50%", transform: "translateX(-50%)",
        width: "min(36rem, calc(100vw - 2rem))", maxHeight: "min(70vh, 32rem)",
      });
      try { node.showPopover?.(); } catch {}
      input.current?.focus?.({ preventScroll: true });
      const away = (event) => { if (!node.contains(event.target)) onClose?.(); };
      const keys = (event) => { if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); onClose?.(); } };
      document.addEventListener("pointerdown", away, true);
      document.addEventListener("keydown", keys, true);
      return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", keys, true); };
    }, [open]);
    const handleKeyDown = (event) => {
      if (event.key === "ArrowDown") { event.preventDefault(); setActiveIdx((i) => Math.min(i + 1, Math.max(0, flat.length - 1))); }
      else if (event.key === "ArrowUp") { event.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
      else if (event.key === "Enter" && flat[activeIdx]) {
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) onJump?.(flat[activeIdx]);
        else onSelect?.(flat[activeIdx]);
        onClose?.();
      }
    };
    let cursor = -1;
    const content = h("div", buzzControls.Dialog ? { onKeyDown: handleKeyDown } : {
      ref: popup, popover: "manual", role: "dialog", "aria-label": "Command palette",
      "data-buzz-ui": "",
      style: { display: open ? "flex" : "none", flexDirection: "column", overflow: "hidden",
        background: "var(--surface-panel)", color: "var(--text-standard)",
        border: "1px solid var(--border-prominent)", borderRadius: "var(--radius-container)",
        boxShadow: "var(--shadow-sm)" },
      onKeyDown: handleKeyDown,
    },
      buzzControls.Dialog && buzzControls.SearchField ? h(buzzControls.SearchField, { label: "Search", placeholder, value: query, onValueChange: onQueryChange }) :
      h("div", { style: { display: "flex", alignItems: "center", gap: "var(--space-2)", padding: "var(--space-2) var(--space-3)",
        borderBottom: "1px solid var(--border-standard)" } },
        icon(ICON.search, 16, { className: "text-subtle shrink-0" }),
        h("input", {
          ref: input, type: "search", value: query, placeholder, "aria-label": placeholder,
          onChange: (event) => onQueryChange?.(event.target.value),
          className: "text-body-sm text-standard",
          style: { flex: 1, minWidth: 0, border: 0, outline: "none", background: "transparent", color: "var(--text-standard)" },
        }),
        h(Kbd, null, "Esc")),
      h("div", { role: "listbox", style: { flex: 1, minHeight: 0, overflow: "auto", padding: "var(--space-2)" } },
        !flat.length
          ? h("div", { className: "text-body-sm text-subtle text-center", style: { padding: "var(--space-6)" } }, empty)
          : groups.filter((g) => g.items.length).map((group) => h("div", { key: group.label, style: { marginBlockEnd: "var(--space-2)" } },
            h("div", { className: "text-caption text-subtle", style: { padding: "var(--space-1) var(--space-2)", fontWeight: 600 } }, group.label),
            ...group.items.map((item) => {
              cursor += 1;
              const myIdx = cursor;
              const active = myIdx === activeIdx;
              return h("button", {
                key: item.id, type: "button", role: "option", "aria-selected": active,
                onMouseEnter: () => setActiveIdx(myIdx),
                onClick: (event) => { if (event.metaKey || event.ctrlKey) onJump?.(item); else onSelect?.(item); onClose?.(); },
                style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)",
                  width: "100%", textAlign: "left", padding: "var(--space-2)", border: 0,
                  borderRadius: "var(--radius-control)", cursor: "pointer",
                  background: active ? "var(--interaction-selected)" : "transparent", color: "var(--text-standard)" },
              },
                h("span", { className: "flex items-center gap-2", style: { minWidth: 0, flex: 1 } },
                  item.tone ? h(StatusDot, { tone: item.tone, size: 7 }) : null,
                  h("span", { style: { display: "flex", flexDirection: "column", minWidth: 0 } },
                    h("span", { className: "text-label-sm text-standard", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, item.title),
                    item.subtitle ? h("span", { className: "text-caption text-subtle", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, item.subtitle) : null)),
                item.meta ? h("span", { className: "text-caption text-subtle whitespace-nowrap" }, item.meta) : null);
            })))),
      h("div", { className: "flex flex-wrap items-center justify-between gap-2 text-caption text-subtle",
        style: { padding: "var(--space-2) var(--space-3)", borderTop: "1px solid var(--border-standard)", background: "var(--surface-inset)" } },
        h("span", { className: "flex items-center gap-2" }, h(Kbd, null, "↑↓"), "Navigate", h(Kbd, null, "↵"), "Focus", h(Kbd, null, "⌘↵"), "Open in Buzz"),
        h("span", { className: "tabular-nums" }, `${flat.length} results`)));
    return buzzControls.Dialog ? h(buzzControls.Dialog, { open, title: "Command palette",
      onOpenChange: next => { if (!next) onClose?.(); } }, content) : content;
  };

  /** Responsive 3-pane Command Center workspace (top strip, attention lane, left community rail, center main, right agent drawer). */
  const CommandWorkspace = ({ label = "Command Center", strip = null, lane = null, rail = null, railHeader = null, railLabel = "Communities", main = null, mainHeader = null, drawer = null, drawerLabel = "Agent details", mainMaxWidth = null }) => {
    const box = React.useRef(null);
    const [width, setWidth] = React.useState(1280);
    React.useLayoutEffect(() => {
      const node = box.current;
      if (!node || typeof ResizeObserver !== "function") return undefined;
      const update = () => setWidth(node.clientWidth || 1280);
      update();
      const watch = new ResizeObserver(update);
      watch.observe(node);
      return () => watch.disconnect();
    }, []);
    const narrow = width < 760;
    const compactRail = width < 1040;
    const pane = { display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 };
    return h("div", { ref: box, "data-buzz-ui": "", role: "region", "aria-label": label, style: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 } },
      strip,
      lane,
      h("div", { style: { display: "flex", flex: 1, minWidth: 0, minHeight: 0 } },
        rail && !compactRail && !(narrow && drawer) ? h("aside", {
          "aria-label": railLabel,
          style: { ...pane, flex: "0 0 17.5rem", borderRight: "1px solid var(--border-standard)", background: "var(--surface-panel)" },
        },
          railHeader ? h("div", { style: { flex: "0 0 auto", padding: "var(--space-2)", borderBottom: "1px solid var(--border-standard)" } }, railHeader) : null,
          h("div", { style: { flex: 1, minHeight: 0, overflow: "auto", padding: "var(--space-2)" } }, rail)) : null,
        !(narrow && drawer) ? h("div", { style: { ...pane, flex: 1 } },
          mainHeader ? h("div", { style: { flex: "0 0 auto" } }, mainHeader) : null,
          h("div", { style: { ...pane, flex: 1, ...(mainMaxWidth ? { width: "100%", maxWidth: mainMaxWidth, margin: "0 auto" } : {}) } }, main)) : null,
        drawer ? h("aside", {
          "aria-label": drawerLabel,
          style: { ...pane, flex: narrow ? 1 : "0 0 min(25rem, 38%)", borderLeft: narrow ? undefined : "1px solid var(--border-standard)", background: "var(--surface-panel)" },
        }, drawer) : null));
  };

  /** A compact rail row with a clickable main button and sibling trailing actions (never nests buttons). */
  const RailRow = ({ label, subtitle, leading, meta, trailing, selected = false, onClick }) =>
    h("div", {
      "data-buzz-ui": "", "data-navigation-card": "", "data-tone": "default", className: "navigation-card",
      style: { display: "flex", alignItems: "center", gap: "var(--space-1)", paddingInlineEnd: "var(--space-1)",
        borderRadius: "var(--radius-control)", background: selected ? "var(--interaction-selected)" : "transparent" },
    },
      h("button", {
        type: "button", "data-variant": "row", "data-multiline": subtitle ? "" : undefined, "data-buzz-ui": "",
        className: "navigation-item", "data-selected": selected ? "" : undefined, "aria-current": selected ? "true" : undefined,
        onClick,
        style: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)",
          padding: "var(--space-1) var(--space-2)", background: "transparent", border: 0, textAlign: "left", cursor: "pointer" },
      },
        h("span", { className: "flex items-center gap-2", style: { minWidth: 0, flex: 1 } },
          leading ?? null,
          h("span", { style: { display: "flex", flexDirection: "column", minWidth: 0 } },
            h("span", { className: "text-label-sm text-standard", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, label),
            subtitle ? h("span", { className: "text-caption text-subtle", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, subtitle) : null)),
        meta ? h("span", { className: "text-caption text-subtle tabular-nums whitespace-nowrap shrink-0" }, meta) : null),
      trailing ? h("span", { className: "flex items-center gap-1 shrink-0" }, ...each(trailing)) : null);

  /** A tone's ring color around an avatar: who is working, stuck or down, read at a glance. */
  const TONE_RING = {
    ok: "color-mix(in srgb, var(--affordance-success) 70%, var(--text-standard) 30%)",
    working: "var(--text-navigation-unread)",
    warning: "color-mix(in srgb, var(--text-danger) 60%, var(--text-standard) 25%)",
    down: "var(--text-danger)",
    stopped: "var(--border-prominent)",
    unknown: "var(--border-standard)",
  };
  /** Agent avatars in a row, each ringed in its status tone (Buzz's squircle agent avatars), then "+N". They sit
   * apart rather than overlapping so every ring and initial stays readable. */
  const AvatarStack = ({ items = [], max = 10, label }) => {
    if (buzzControls.AvatarStack && items.every(item => !item.tone))
      return h("span", { role: "img", "aria-label": label ?? items.map(i => i.label ?? i.name).join(", ") },
        h(buzzControls.AvatarStack, { max, size: "compact", items: items.map((item, i) => ({
          id: String(item.key ?? i), name: item.label ?? item.name, src: item.picture, shape: "squircle" })) }));
    const shown = items.slice(0, max);
    const more = items.length - shown.length;
    return h("span", { "data-buzz-ui": "", role: "img", "aria-label": label ?? items.map((i) => i.label ?? i.name).join(", "),
      style: { display: "inline-flex", alignItems: "center", paddingInlineStart: "4px", minHeight: "28px" } },
      ...shown.map((item, i) => h("span", {
        key: item.key ?? `${item.name}-${i}`, title: item.label ?? item.name,
        style: { display: "inline-flex", marginInlineStart: i ? "8px" : 0, borderRadius: "30%",
          boxShadow: `0 0 0 2px var(--surface-panel), 0 0 0 4px ${TONE_RING[item.tone] ?? TONE_RING.unknown}`,
          opacity: item.tone === "stopped" || item.tone === "unknown" ? 0.6 : 1 },
      }, h(Avatar, { name: item.name, picture: item.picture, size: "tiny", shape: "squircle" }))),
      more > 0 ? h("span", { className: "text-caption text-subtle tabular-nums", style: { marginInlineStart: "var(--space-2)" } }, `+${more}`) : null);
  };
  /** A community at a glance: its name, one status line, its agents as rings, a stats line, and a way in. Every tile has the
   * same four rows, so a grid of them lines up: the name's row holds nothing else (a status chip beside it would eat its width),
   * and the status line carries the chip and, on the same line, who needs a look or who is working. The whole card selects;
   * `actions` sit beside it, never inside the button. */
  const CommunityTile = ({ title, subtitle, status = null, headline = null, avatars = null, stats = null, actions = null, selected = false, onSelect, tone = "unknown" }) =>
    h("div", {
      "data-buzz-ui": "",
      style: { display: "flex", alignItems: "stretch", minWidth: 0, borderRadius: "var(--radius-panel, 12px)",
        border: `1px solid ${tone === "down" ? "color-mix(in srgb, var(--affordance-danger) 55%, var(--border-standard))" : "var(--border-standard)"}`,
        background: selected ? "var(--interaction-selected)" : "var(--surface-panel)" },
    },
      h("button", {
        type: "button", onClick: onSelect, "aria-pressed": selected ? "true" : undefined,
        style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "var(--space-2)", padding: "var(--space-3)",
          background: "transparent", border: 0, textAlign: "left", cursor: "pointer", color: "inherit" },
      },
        h("span", { style: { display: "flex", flexDirection: "column", minWidth: 0 } },
          h("span", { className: "text-body-lg text-standard", style: { fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, title),
          subtitle ? h("span", { className: "text-caption text-subtle", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, subtitle) : null),
        h("span", { className: "flex items-center gap-2", style: { minWidth: 0, minHeight: "1.5rem" } },
          status,
          headline ? h("span", { className: "text-body-sm text-standard", style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: headline }, headline) : null),
        avatars ?? h("span", { className: "text-caption text-subtle", style: { minHeight: "28px", display: "flex", alignItems: "center" } }, "No agents seen"),
        h("span", { className: "text-caption text-secondary", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, stats ?? " ")),
      actions ? h("span", { className: "flex flex-col items-center gap-1", style: { padding: "var(--space-2) var(--space-1)" } }, ...each(actions)) : null);
  /** Tiles that fill the width and scale to dozens of communities. */
  const TileGrid = ({ label, children }) =>
    h("div", { role: "list", "aria-label": label, "data-buzz-ui": "",
      style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(17.5rem, 1fr))", gap: "var(--space-3)", padding: "var(--space-3)", alignContent: "start" } },
      ...each(children).map((child, i) => h("div", { role: "listitem", key: child?.key ?? i, style: { minWidth: 0 } }, child)));

  /** 32x32 rounded icon tile matching SelectRow's avatar slot, so rows with and
   * without avatars align on one clean vertical axis and kinds read at a glance. */
  const GlyphTile = ({ glyph, tone, label }) =>
    h("span", {
      "data-buzz-ui": "",
      role: label ? "img" : undefined,
      "aria-label": label,
      "aria-hidden": label ? undefined : true,
      style: {
        display: "grid",
        placeItems: "center",
        width: "var(--space-8)",
        height: "var(--space-8)",
        borderRadius: "var(--radius-control)",
        background: CATEGORICAL[tone]?.background ?? "var(--surface-inset)",
        color: CATEGORICAL[tone]?.mark ?? "var(--text-secondary)",
        border: CATEGORICAL[tone] ? undefined : "1px solid var(--border-standard)",
      },
    }, icon(ICON[glyph] ?? ICON.clock, 16));

  /** Unwrapped full-width detail title block for narrow right panels: optional
   * eyebrow/status line, natural wrapping heading, and quiet subtitle/metadata. */
  const TitleBlock = ({ title, subtitle, eyebrow, children }) =>
    h("div", { "data-buzz-ui": "", style: { display: "flex", flexDirection: "column", gap: "var(--space-2)", minWidth: 0 } },
      eyebrow ?? null,
      h("h2", { className: "m-0 text-body-lg text-standard", style: { fontWeight: 600, lineHeight: 1.3, overflowWrap: "anywhere", textWrap: "pretty" } }, title),
      subtitle ? h("p", { className: "m-0 text-caption text-subtle", style: { overflowWrap: "anywhere", lineHeight: 1.4 } }, subtitle) : null,
      ...each(children));

  /** Full-width stacked item card (e.g. open questions, blockers): text always
   * gets 100% of the column width and actions sit cleanly below it. */
  const ItemCard = ({ title, meta, glyph, tone, actions, children }) =>
    h("div", {
      "data-buzz-ui": "",
      style: {
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        minWidth: 0,
        padding: "var(--space-3)",
        borderRadius: "var(--radius-container)",
        border: "1px solid var(--border-standard)",
        background: "var(--surface-panel)",
      },
    },
      h("div", { style: { display: "flex", alignItems: "flex-start", gap: "var(--space-2)", minWidth: 0 } },
        glyph && ICON[glyph]
          ? h("span", { "aria-hidden": true, style: { flex: "none", marginTop: "2px", color: CATEGORICAL[tone]?.mark ?? "var(--text-secondary)" } }, icon(ICON[glyph], 15))
          : null,
        h("div", { style: { display: "flex", flexDirection: "column", gap: "var(--space-1)", minWidth: 0, flex: 1 } },
          h("p", { className: "m-0 text-body-sm text-standard", style: { overflowWrap: "anywhere", lineHeight: 1.45 } }, title),
          meta ? h("span", { className: "text-caption text-subtle", style: { overflowWrap: "anywhere" } }, meta) : null)),
      ...each(children),
      actions ? h("div", { className: "flex flex-wrap items-center gap-2", style: { paddingTop: "var(--space-1)" } }, ...each(actions)) : null);

  /** Full-width labeled segmented field (replaces squeezing Tabs into Row.trailing
   * at narrow widths, so labels like Customer never wrap mid-word). */
  const SegmentedField = ({ label, description, value, items = [], onChange, disabled = false }) =>
    h("div", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-1h)", minWidth: 0, opacity: disabled ? 0.65 : 1 } },
      label ? h("span", { className: "text-label-sm text-standard" }, label) : null,
      h(Tabs, {
        variant: "segmented",
        label: label || "Options",
        value,
        items,
        fullWidth: true,
        onChange: (next) => { if (!disabled) onChange?.(next); },
      }),
      description ? h("span", { className: "text-caption text-subtle", style: { lineHeight: 1.4 } }, description) : null);

  /** Clean Buzz-styled file drop & picker for Context uploads (PDF, Word, Markdown, CSV, text). */
  const FileDropZone = ({ label = "Upload a document", description = "PDF, Word (.docx), Markdown, CSV, or text — searchable text is extracted automatically.", accept = ".pdf,.docx,.md,.markdown,.txt,.csv,.json", file = null, onPick, onClear, disabled = false, error = "" }) => {
    const inputRef = React.useRef(null);
    const [dragOver, setDragOver] = React.useState(false);
    const handleFiles = (files) => {
      const picked = files?.[0];
      if (!picked || disabled) return;
      onPick?.(picked);
    };
    return h("div", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-2)", minWidth: 0 } },
      h("input", {
        ref: inputRef,
        type: "file",
        accept,
        disabled,
        style: { display: "none" },
        onChange: (event) => {
          handleFiles(event.target?.files);
          if (event.target) event.target.value = "";
        },
      }),
      file
        ? h("div", {
            style: {
              display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)",
              padding: "var(--space-3)", borderRadius: "var(--radius-container)",
              border: "1px solid var(--border-prominent)", background: "var(--surface-panel)", minWidth: 0,
            },
          },
            h("div", { style: { display: "grid", gap: "var(--space-half)", minWidth: 0, flex: 1 } },
              h("span", { className: "text-label-sm text-standard", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, file.name),
              h("span", { className: "text-caption text-subtle" }, `${file.contentType || "Document"} · ${file.sizeLabel || ""}`)),
            h(Button, { size: "sm", variant: "subtle", disabled, onClick: onClear }, "Remove"))
        : h("button", {
            type: "button",
            disabled,
            onClick: () => inputRef.current?.click?.(),
            onDragOver: (event) => { event.preventDefault(); if (!disabled) setDragOver(true); },
            onDragLeave: () => setDragOver(false),
            onDrop: (event) => { event.preventDefault(); setDragOver(false); handleFiles(event.dataTransfer?.files); },
            style: {
              display: "grid", gap: "var(--space-1h)", placeItems: "center", textAlign: "center", width: "100%",
              padding: "var(--space-5) var(--space-4)", borderRadius: "var(--radius-container)",
              border: `1.5px dashed ${dragOver ? "var(--border-prominent)" : "var(--border-standard)"}`,
              background: dragOver ? "var(--surface-panel)" : "var(--surface-inset)",
              color: "inherit", cursor: disabled ? "default" : "pointer",
            },
          },
            h(GlyphTile, { glyph: "pin", tone: dragOver ? "blue" : undefined }),
            h("span", { className: "text-label-sm text-standard" }, label),
            h("span", { className: "text-caption text-subtle", style: { maxWidth: "36ch", lineHeight: 1.4 } }, description)),
      error ? ErrorLine(error) : null);
  };

  /** Notion-style borderless reading page: breadcrumb, single H1 title, optional
   * summary, compact property strip, collapsible outline with keyboard-accessible
   * heading jump buttons, and distraction-free body. */
  const DocCanvas = ({ breadcrumb, title, description, properties, outline = [], children }) => {
    const [outlineOpen, setOutlineOpen] = React.useState(false);
    const bodyRef = React.useRef(null);
    const normHeading = (text) => String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const jumpToHeading = (targetText, occurrence = 0) => {
      const container = bodyRef.current;
      if (!container || typeof container.querySelectorAll !== "function") return;
      const needle = normHeading(targetText);
      const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4"));
      const matches = headings.filter((el) => normHeading(el.textContent) === needle);
      const hit = matches[occurrence] ?? matches[0]
        ?? headings.find((el) => normHeading(el.textContent).includes(needle));
      if (!hit) return;
      try { hit.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { try { hit.scrollIntoView(); } catch {} }
      try {
        if (!hit.hasAttribute("tabindex")) hit.setAttribute("tabindex", "-1");
        hit.focus({ preventScroll: true });
      } catch {}
    };
    const seenCounts = new Map();
    const outlineWithOcc = outline.map((item) => {
      const key = normHeading(item.text);
      const occ = seenCounts.get(key) ?? 0;
      seenCounts.set(key, occ + 1);
      return { ...item, occurrence: occ };
    });
    return h("article", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-3)", minWidth: 0 } },
      h("header", { style: { display: "grid", gap: "var(--space-2)", minWidth: 0, paddingBottom: "var(--space-3)", borderBottom: "1px solid var(--border-standard)" } },
        breadcrumb ? h("span", { className: "text-caption text-subtle", style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, breadcrumb) : null,
        h("h1", { className: "m-0 text-heading text-standard", style: { fontWeight: 650, lineHeight: 1.25, overflowWrap: "anywhere", textWrap: "pretty" } }, title),
        description ? h("p", { className: "m-0 text-body-sm text-secondary", style: { lineHeight: 1.45, overflowWrap: "anywhere" } }, description) : null,
        properties ? h("div", { className: "flex flex-wrap items-center gap-1.5", style: { paddingTop: "var(--space-half)" } }, properties) : null),
      outlineWithOcc.length >= 2
        ? h("nav", { "aria-label": "On this page", style: { borderRadius: "var(--radius-control)", border: "1px solid var(--border-standard)", background: "var(--surface-inset)", padding: "var(--space-2) var(--space-3)" } },
            h("button", {
              type: "button",
              "aria-expanded": outlineOpen,
              onClick: () => setOutlineOpen((v) => !v),
              style: { all: "unset", cursor: "pointer", width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" },
            },
              h("span", { className: "text-caption text-subtle", style: { fontWeight: "var(--type-weight-medium)" } }, `On this page · ${outlineWithOcc.length} sections`),
              h("span", { "aria-hidden": true, style: { display: "inline-flex", transform: outlineOpen ? "rotate(0deg)" : "rotate(-90deg)", color: "var(--text-subtle)" } }, icon(ICON.chevron, 12))),
            outlineOpen
              ? h("ol", { style: { margin: "var(--space-2) 0 0", padding: 0, listStyle: "none", display: "grid", gap: "var(--space-1)" } },
                  ...outlineWithOcc.map((item, idx) => h("li", { key: `${item.text}-${idx}`, style: { paddingInlineStart: item.level >= 3 ? "var(--space-3)" : 0, minWidth: 0 } },
                    h(Button, {
                      variant: "link",
                      size: "text",
                      onClick: () => jumpToHeading(item.text, item.occurrence),
                    }, item.text))))
              : null)
        : null,
      h("div", { ref: bodyRef, style: { minWidth: 0 } }, ...each(children)));
  };

  // ---- Figures and status at a glance (Data first; every Black 4 screen can use them) ----
  // Colour carries meaning only: blue is good or current, ink needs a person, red is wrong, gray is at rest or under way.
  // Words always stand beside it, so nothing is told by colour alone.
  // `fill`: for a solid bar or badge, where the text red is too pale in dark mode.
  const SIGNAL = {
    good: { tone: "good", glyph: "circleCheck" }, attention: { tone: "amber", glyph: "alert" },
    moving: { ...INK, mark: "var(--text-secondary)", glyph: "refresh" }, ready: { ...INK, mark: "var(--text-secondary)", glyph: "right" },
    bad: { background: "var(--affordance-danger)", color: "var(--text-danger)", mark: "var(--text-danger)", fill: "var(--border-danger)", glyph: "alert" },
    off: { background: "var(--surface-inset)", color: "var(--text-secondary)", mark: "var(--text-secondary)", glyph: "minus" },
  };
  const signal = (tone) => { const held = SIGNAL[tone] ?? SIGNAL.off; return held.tone ? { ...CATEGORICAL[held.tone], glyph: held.glyph } : held; };

  /** A state in one tinted word or two, with its mark. `busy` spins it. */
  const SignalPill = ({ tone = "off", busy = false, children }) => {
    const look = signal(tone);
    return h("span", { "data-buzz-ui": "", className: "text-caption whitespace-nowrap", style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1)", width: "fit-content",
        padding: "var(--space-half) var(--space-2)", borderRadius: "var(--radius-pill)", fontWeight: 500, background: look.background, color: look.color } },
      h("span", { "aria-hidden": true, style: { display: "grid", color: look.mark } }, busy ? icon(ICON.loader, 12, { className: "motion-safe:animate-spin" }) : icon(ICON[look.glyph], 12)), children);
  };

  // The website's bricks: Black 4 blue (#2F6FD0, its brand guide) when one went well, a soft red when it failed,
  // so a bad week reads as a note and not an alarm. Ink needs a person, an outline is still going, and a low gray brick hasn't happened.
  const BRICK = {
    good: { background: BRICK_BLUE },
    bad: { background: "color-mix(in srgb, var(--border-danger) 42%, var(--surface-panel))" },
    moving: { background: `color-mix(in srgb, ${BRICK_BLUE} 16%, var(--surface-panel))`, boxShadow: `inset 0 0 0 1.5px ${BRICK_BLUE}` },
    attention: { background: "var(--text-standard)" },
    off: { background: "color-mix(in srgb, var(--text-secondary) 45%, var(--surface-panel))" },
  };
  const brick = (tone) => BRICK[tone] ?? BRICK.off;
  const brickHeight = (tone) => (BRICK[tone] && tone !== "off" ? "100%" : "35%");

  /** One brick for each thing counted (a goal's jobs), grouped by state: never a bar, which reads as progress. Say the numbers in words beside it. */
  const Bricks = ({ items = [] }) => h("span", { "data-buzz-ui": "", "aria-hidden": true, style: { display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: "3px" } },
    ...items.flatMap((item) => Array.from({ length: Math.max(0, item.count) }, (_, i) => h("span", { key: `${item.label}:${i}`, style: { display: "flex", alignItems: "flex-end", width: "1.25rem", height: "1.25rem" } },
      h("span", { style: { display: "block", width: "100%", height: brickHeight(item.tone), borderRadius: "4px", ...brick(item.tone) } })))));

  /** How a whole list stands: a big count per state. A state at zero is left out. `bricks` draws one for each thing counted, so the colours match. */
  const SignalSummary = ({ label, items = [], bricks = false }) => {
    const shown = items.filter((item) => item.count > 0);
    if (!shown.length) return null;
    return h("div", { "data-buzz-ui": "", role: "group", "aria-label": label, style: { display: "grid", gap: "var(--space-3)", minWidth: 0 } },
      h("div", { style: { display: "flex", flexWrap: "wrap", gap: "var(--space-2) var(--space-6)" } }, ...shown.map((item) =>
        h("span", { key: item.label, style: { display: "inline-flex", alignItems: "baseline", gap: "var(--space-2)" } },
          h("span", { className: "text-title text-standard", style: { fontWeight: 600, lineHeight: 1.1 } }, item.count.toLocaleString("en-US")),
          h("span", { className: "text-body-sm text-secondary", style: { display: "inline-flex", alignItems: "center", gap: "var(--space-1h)" } },
            h("span", { "aria-hidden": true, style: { width: "var(--space-2)", height: "var(--space-2)", borderRadius: bricks ? "2px" : "var(--radius-pill)", ...(bricks ? brick(item.tone) : { background: signal(item.tone).mark }) } }), item.label)))),
      bricks ? h(Bricks, { items: shown }) : null);
  };

  /** Something that needs this person, tinted so it's seen first. `mark` stands in for the tone's own icon (a tool's logo). */
  const Callout = ({ tone = "attention", mark, eyebrow, title, detail, action, onOpen }) => {
    const look = signal(tone);
    const body = [
      h("span", { key: "mark", "aria-hidden": mark ? undefined : true, style: { flex: "none", display: "grid", marginTop: mark ? 0 : "2px", color: look.mark } }, mark ?? icon(ICON[look.glyph], 18)),
      h("span", { key: "words", style: { display: "grid", gap: "var(--space-1)", minWidth: 0, flex: 1 } },
        eyebrow ? h("span", { className: "text-caption", style: { fontWeight: 500, color: look.color } }, eyebrow) : null,
        h("strong", { className: "text-label text-standard", style: { overflowWrap: "anywhere" } }, title),
        detail ? h("span", { className: "text-body-sm text-standard", style: { overflowWrap: "anywhere" } }, detail) : null,
        !onOpen && action ? h("span", { style: { paddingTop: "var(--space-1)" } }, action) : null),
      onOpen ? h("span", { key: "go", "aria-hidden": true, style: { flex: "none", display: "grid", alignSelf: "center", color: look.mark } }, icon(ICON.right, 16)) : null];
    const style = { display: "flex", alignItems: "flex-start", gap: "var(--space-3)", width: "100%", minWidth: 0, padding: "var(--space-3) var(--space-4)", border: 0, borderRadius: "var(--radius-container)", background: look.background, color: "inherit", textAlign: "start", font: "inherit" };
    return onOpen ? h("button", { type: "button", "data-buzz-ui": "", onClick: onOpen, style: { ...style, cursor: "pointer" } }, ...body) : h("div", { "data-buzz-ui": "", style }, ...body);
  };

  /** What is wrong, right above the buttons it bears on, in Buzz's own warning colors and as few lines as it takes: it
   * shares a narrow bar with the choice itself. Always in full. */
  const Caution = ({ eyebrow, text, onOpen }) => {
    const body = [
      h("span", { key: "mark", "aria-hidden": true, style: { flex: "none", display: "grid", marginTop: "2px", color: "var(--text-warning)" } }, icon(ICON.alert, 16)),
      h("span", { key: "words", style: { display: "grid", minWidth: 0, flex: 1 } },
        h("span", { className: "text-caption", style: { fontWeight: 500, color: "var(--text-warning)" } }, eyebrow),
        h("span", { className: "text-body-sm text-standard", style: { fontWeight: 500, overflowWrap: "anywhere" } }, text)),
      onOpen ? h("span", { key: "go", "aria-hidden": true, style: { flex: "none", display: "grid", alignSelf: "center", color: "var(--text-warning)" } }, icon(ICON.right, 16)) : null];
    const style = { display: "flex", alignItems: "flex-start", gap: "var(--space-2)", width: "100%", minWidth: 0, padding: "var(--space-2) var(--space-3)", border: 0, borderRadius: "var(--radius-container)", background: "var(--affordance-warning)", color: "inherit", textAlign: "start", font: "inherit" };
    return onOpen ? h("button", { type: "button", "data-buzz-ui": "", onClick: onOpen, style: { ...style, cursor: "pointer" } }, ...body) : h("div", { "data-buzz-ui": "", style }, ...body);
  };

  /** Cards side by side: two beside a conversation, more when the page is wide. `min`: the narrowest a card reads well at. `fit`: a few cards fill the row. */
  const CardGrid = ({ label, min = "13rem", fit = false, children }) =>
    h("div", { role: "list", "aria-label": label, "data-buzz-ui": "", style: { display: "grid", gridTemplateColumns: `repeat(${fit ? "auto-fit" : "auto-fill"}, minmax(min(${min}, 100%), 1fr))`, gap: "var(--space-3)" } },
      ...each(children).map((child, i) => h("div", { role: "listitem", key: child?.key ?? i, style: { minWidth: 0, display: "grid" } }, child)));

  const cardFrame = { minWidth: 0, borderRadius: "var(--radius-container)", border: "1px solid var(--border-standard)", background: "var(--surface-panel)", color: "inherit", overflow: "hidden" };
  /** One thing with its own mark and state (a tool's data, a warehouse). The card opens it; `bricks`: how the things inside it stand (Bricks' items), with `foot`, one line about them; `action` is the one thing to do from here. */
  const StatusCard = ({ mark, title, detail, status, bricks, foot, action, onOpen }) =>
    h("div", { "data-buzz-ui": "", style: { ...cardFrame, display: "flex", flexDirection: "column" } },
      h("button", { type: "button", onClick: onOpen, style: { flex: 1, display: "flex", flexDirection: "column", gap: "var(--space-3)", minWidth: 0, padding: "var(--space-4)", paddingBottom: action ? "var(--space-2)" : "var(--space-4)", border: 0, background: "transparent", color: "inherit", font: "inherit", textAlign: "start", cursor: "pointer" } },
        h("span", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" } }, mark, status),
        h("span", { style: { display: "grid", gap: "var(--space-half)", minWidth: 0 } },
          h("strong", { className: "text-label text-standard", style: { overflowWrap: "anywhere" } }, title),
          detail ? h("span", { className: "text-body-sm text-subtle", style: { overflowWrap: "anywhere" } }, detail) : null),
        bricks || foot ? h("span", { style: { display: "grid", gap: "var(--space-2)", marginTop: "auto", minWidth: 0 } }, bricks ? h(Bricks, { items: bricks }) : null,
          foot ? h("span", { className: "text-body-sm text-secondary", style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" } }, foot, h("span", { "aria-hidden": true, style: { display: "grid", flex: "none" } }, icon(ICON.right, 16))) : null) : null),
      action ? h("div", { style: { padding: "0 var(--space-4) var(--space-4)" } }, action) : null);

  /** A page about one thing: its mark, state and line across the top, with the one thing to do. `title` only when the page's bar doesn't already name it. */
  const StatusHeader = ({ mark, title, detail, status, action }) =>
    h("div", { "data-buzz-ui": "", style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-3) var(--space-4)", minWidth: 0 } },
      mark ? h("span", { style: { flex: "none", display: "grid" } }, mark) : null,
      h("div", { style: { display: "grid", gap: "var(--space-1)", flex: "1 1 12rem", minWidth: 0 } },
        h("div", { className: "flex flex-wrap items-center gap-2" }, title ? h("h2", { className: "m-0 text-heading text-standard", style: { overflowWrap: "anywhere" } }, title) : null, status),
        detail ? h("p", { className: "m-0 text-body-sm text-subtle" }, detail) : null),
      action ?? null);

  /** A change against an earlier period: the arrow is the direction, the colour whether that's good. */
  const Change = ({ change }) => {
    const color = change.tone === "good" ? CATEGORICAL.good.mark : change.tone === "bad" ? "var(--text-danger)" : "var(--text-secondary)";
    const way = { up: "Up ", down: "Down " }[change.direction] ?? "";
    return h("span", { role: "img", "aria-label": `${way}${change.text}`, className: "text-label-sm whitespace-nowrap", style: { display: "inline-flex", alignItems: "center", gap: "var(--space-half)", color } },
      h("span", { "aria-hidden": true, style: { display: "grid" } }, icon(ICON[change.direction === "up" ? "up" : change.direction === "down" ? "down" : "minus"], 14)), change.text);
  };

  /** A series' shape in a 100 × 100 box. A missing point breaks the line: it is never joined over or drawn as zero. */
  const plotted = (points, low, high) => {
    const x = (i) => (points.length > 1 ? (i / (points.length - 1)) * 100 : 50), y = (value) => 100 - ((value - low) / (high - low || 1)) * 100;
    const runs = []; let run = null;
    points.forEach((point, i) => { if (point.value === null) { run = null; return; } if (!run) runs.push(run = []); run.push([x(i), y(point.value)]); });
    const path = (at) => at.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(2)} ${py.toFixed(2)}`).join("");
    return { x, y, line: runs.map((at) => (at.length > 1 ? path(at) : `${path(at)}h0.01`)).join(""),
      area: runs.filter((at) => at.length > 1).map((at) => `${path(at)}L${at.at(-1)[0].toFixed(2)} ${y(Math.max(low, 0)).toFixed(2)}L${at[0][0].toFixed(2)} ${y(Math.max(low, 0)).toFixed(2)}Z`).join("") };
  };
  const plotBox = (points) => { const held = points.map((point) => point.value).filter((value) => value !== null); return [Math.min(0, ...held), Math.max(0, ...held)]; };
  const plotDrawing = (plot, color, width = 2) => h("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": true, style: { position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" } },
    h("path", { d: plot.area, fill: color, opacity: 0.12 }),
    h("path", { d: plot.line, fill: "none", stroke: color, strokeWidth: width, strokeLinecap: "round", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" }));
  const plotDot = (x, y, size = 8) => h("span", { "aria-hidden": true, style: { position: "absolute", left: `${x}%`, top: `${y}%`, width: size, height: size, transform: "translate(-50%, -50%)", borderRadius: "var(--radius-pill)", background: BRICK_BLUE, boxShadow: "0 0 0 2px var(--surface-panel)", pointerEvents: "none" } });

  /** A picture or tile with its state in the corner: who it is and how it's going, in one look. */
  const Marked = ({ tone = "off", label, busy = false, children }) => {
    const look = signal(tone);
    return h("span", { "data-buzz-ui": "", style: { position: "relative", display: "grid", width: "fit-content" } }, children,
      h("span", { role: "img", "aria-label": label, title: label, style: { position: "absolute", insetInlineEnd: "-4px", bottom: "-4px", width: "16px", height: "16px", display: "grid", placeItems: "center", borderRadius: "var(--radius-pill)",
          background: look.fill ?? look.mark, color: "var(--surface-panel)", boxShadow: "0 0 0 2px var(--surface-panel)" } },
        busy ? icon(ICON.loader, 10, { className: "motion-safe:animate-spin" }) : icon(ICON[look.glyph === "circleCheck" ? "check" : look.glyph], 10)));
  };

  /** A repeating thing's history as bricks, oldest first: `items` { id, tone, label }. Pick one to read it. What didn't happen is a low one. */
  const RunStrip = ({ label, items = [], value, onChange }) => {
    if (items.length < 2) return null;
    return h("div", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-2)", minWidth: 0 } },
      h("div", { role: "group", "aria-label": label, style: { display: "flex", alignItems: "flex-end", gap: "3px", height: "1.5rem" } }, ...items.map((item) => {
        const on = item.id === value;
        return h("button", { key: item.id, type: "button", title: item.label, "aria-label": item.label, "aria-pressed": on, onClick: () => onChange?.(item.id),
            style: { flex: "1 1 0", minWidth: 0, maxWidth: "2rem", height: "100%", padding: 0, border: 0, background: "transparent", display: "flex", alignItems: "flex-end", cursor: "pointer" } },
          h("span", { "aria-hidden": true, style: { display: "block", width: "100%", height: brickHeight(item.tone), borderRadius: "4px", ...brick(item.tone), opacity: value && !on ? 0.45 : 1 } }));
      })),
      h("p", { className: "m-0 text-caption text-subtle" }, label));
  };

  /** One figure as a card: its name, the value, how it moved, and its shape over the period.
   * `status`: { tone, label } draws a mark beside the name; `note` replaces the change when there's something to say instead.
   * `words`: the value is a date or a phrase, drawn smaller so it stays on one line. */
  const StatTile = ({ label, value, change, note, trend, status, quiet = false, words = false, onOpen }) => {
    const points = trend?.filter((point) => point.value !== null).length > 1 ? trend : null, plot = points ? plotted(points, ...plotBox(points)) : null;
    const last = points ? points.findLastIndex((point) => point.value !== null) : -1, look = status ? signal(status.tone) : null;
    return h(onOpen ? "button" : "div", { ...(onOpen ? { type: "button", onClick: onOpen } : {}), "data-buzz-ui": "", style: { ...cardFrame, display: "flex", flexDirection: "column", width: "100%", padding: 0, font: "inherit", textAlign: "start", cursor: onOpen ? "pointer" : undefined } },
      h("span", { style: { display: "grid", gap: "var(--space-1)", padding: "var(--space-4) var(--space-4) var(--space-3)", minWidth: 0 } },
        h("span", { className: "text-body-sm text-secondary", style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" } },
          h("span", { style: { minWidth: 0, overflowWrap: "anywhere" } }, label),
          status ? h("span", { role: "img", "aria-label": status.label, title: status.label, style: { flex: "none", display: "grid", color: look.mark } }, icon(ICON[look.glyph], 16)) : null),
        h("span", { className: quiet ? "text-body text-subtle" : words ? "text-heading text-standard" : "text-title text-standard", style: { fontWeight: quiet ? undefined : 600, lineHeight: 1.15, overflowWrap: "anywhere" } }, value),
        h("span", { className: "text-caption text-subtle", style: { minHeight: "1.25rem", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0 var(--space-1h)" } }, note ?? (change ? [h(Change, { key: "change", change }), h("span", { key: "than" }, change.than)] : null))),
      plot ? h("span", { style: { display: "block", marginTop: "auto", padding: "0 var(--space-4) var(--space-4)" } },
        h("span", { style: { display: "block", position: "relative", height: "2.5rem" } }, plotDrawing(plot, BRICK_BLUE), plotDot(plot.x(last), plot.y(points[last].value)))) : null);
  };

  /** The one number a page is about, with how it moved and one quiet line under it. */
  const Figure = ({ value, unknown = false, change, caption, badge }) =>
    h("div", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-2)", minWidth: 0 } },
      badge ? h("div", { className: "flex flex-wrap items-center gap-2" }, badge) : null,
      h("p", { className: unknown ? "m-0 text-title text-subtle" : "m-0 text-standard", style: unknown ? undefined : { fontSize: "3.25rem", lineHeight: 1, fontWeight: 600, letterSpacing: "-0.03em", overflowWrap: "anywhere" } }, value),
      change ? h("div", { className: "flex flex-wrap items-center gap-2" }, h(Change, { change }), h("span", { className: "text-body-sm text-subtle" }, change.than)) : null,
      caption ? h("p", { className: "m-0 text-body-sm text-subtle" }, caption) : null);

  /** One figure split by what it's made of, biggest first: a bar each, all one colour because the names tell them apart.
   * `items`: { id, label, value|null, text }. Past `show` the rest wait behind a button. */
  const BarList = ({ label, items = [], show = 8, more = (count) => `Show all ${count}` }) => {
    const [all, setAll] = React.useState(false), top = Math.max(0, ...items.map((item) => item.value ?? 0)), rows = all ? items : items.slice(0, show);
    if (!items.length) return null;
    return h("div", { "data-buzz-ui": "", style: { display: "grid", gap: "var(--space-3)", minWidth: 0 } },
      h("ul", { "aria-label": label, className: "m-0 p-0", style: { listStyle: "none", display: "grid", gap: "var(--space-3)" } }, ...rows.map((item) => h("li", { key: item.id, style: { display: "grid", gap: "var(--space-1)", minWidth: 0 } },
        h("span", { className: "text-body-sm", style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "var(--space-3)" } },
          h("span", { className: item.quiet ? "text-subtle" : "text-standard", style: { minWidth: 0, overflowWrap: "anywhere" } }, item.label),
          h("span", { className: `tabular-nums whitespace-nowrap ${item.value === null ? "text-subtle" : "text-standard"}`, style: { fontWeight: item.value === null ? undefined : 500 } }, item.text)),
        h("span", { "aria-hidden": true, style: { display: "block", height: "6px", borderRadius: "var(--radius-pill)", background: "var(--surface-inset)", overflow: "hidden" } },
          item.value > 0 && top ? h("span", { style: { display: "block", height: "100%", width: `max(${((item.value / top) * 100).toFixed(2)}%, 4px)`, borderRadius: "var(--radius-pill)", background: BRICK_BLUE } }) : null)))),
      items.length > show ? h("div", null, h(Button, { size: "sm", variant: "ghost", "aria-expanded": all, onClick: () => setAll(!all) }, all ? "Show fewer" : more(items.length))) : null);
  };

  /** Round numbers for an axis that reaches `low` and `high`. */
  const axisTicks = (low, high) => {
    const span = high - low || 1, rough = span / 3, size = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough);
    const from = Math.floor(low / step + 1e-9), to = Math.ceil(high / step - 1e-9);
    return Array.from({ length: Math.max(to - from, 1) + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
  };
  /** One number over time. Point at it, or use the arrow keys, to read a day; the same days are in a table below.
   * `points`: { label, value|null }; `text` prints a value in full, `axis` briefly. */
  const TrendChart = ({ label, points = [], text = String, axis = text, missing = "No data", table = "See it as a table", valueLabel = "Value" }) => {
    const [at, setAt] = React.useState(null);
    const held = points.filter((point) => point.value !== null);
    if (held.length < 2) return null;
    const ticks = axisTicks(...plotBox(points)), plot = plotted(points, ticks[0], ticks.at(-1)), last = points.findLastIndex((point) => point.value !== null);
    const seen = at === null ? null : points[at], clamp = (i) => Math.max(0, Math.min(points.length - 1, i));
    const point = (event) => { const box = event.currentTarget.getBoundingClientRect(); setAt(clamp(Math.round(((event.clientX - box.left) / (box.width || 1)) * (points.length - 1)))); };
    const keys = (event) => { const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (event.key === "Escape") return setAt(null); if (!step) return undefined; event.preventDefault(); return setAt((now) => clamp((now ?? last) + (now === null ? 0 : step))); };
    const middle = Math.floor((points.length - 1) / 2), tick = { position: "absolute", transform: "translateY(-50%)", insetInlineEnd: 0 };
    return h("figure", { "data-buzz-ui": "", "aria-label": label, style: { margin: 0, display: "grid", gap: "var(--space-2)", minWidth: 0 } },
      h("div", { style: { display: "flex", gap: "var(--space-3)", paddingTop: "var(--space-3)" } },
        h("div", { style: { flex: 1, minWidth: 0, display: "grid", gap: "var(--space-2)" } }, h("div", { tabIndex: 0, role: "group", "aria-label": `${label}. Use the left and right arrow keys to read each day.`, onPointerMove: point, onPointerDown: point, onPointerLeave: () => setAt(null), onKeyDown: keys, onBlur: () => setAt(null),
            style: { position: "relative", height: "11rem", cursor: "crosshair", touchAction: "pan-y" } },
          ...ticks.map((value) => h("span", { key: value, "aria-hidden": true, style: { position: "absolute", insetInline: 0, top: `${plot.y(value)}%`, borderTop: "1px solid var(--border-standard)" } })),
          plotDrawing(plot, BRICK_BLUE),
          seen ? h("span", { "aria-hidden": true, style: { position: "absolute", top: 0, bottom: 0, left: `${plot.x(at)}%`, borderInlineStart: "1px solid var(--text-secondary)", pointerEvents: "none" } }) : null,
          seen ? (seen.value === null ? null : plotDot(plot.x(at), plot.y(seen.value), 10)) : plotDot(plot.x(last), plot.y(points[last].value), 10),
          h("span", { role: "status", style: { position: "absolute", top: 0, left: `${at === null ? 0 : plot.x(at)}%`, transform: `translate(${at === null ? 0 : -plot.x(at)}%, -40%)`, pointerEvents: "none", zIndex: 1 } },
            seen ? h("span", { style: { display: "grid", padding: "var(--space-1h) var(--space-3)", borderRadius: "var(--radius-control)", border: "1px solid var(--border-standard)", background: "var(--surface-panel)", boxShadow: "var(--shadow-sm)" } },
              h("strong", { className: "text-label-sm text-standard whitespace-nowrap" }, seen.value === null ? missing : text(seen.value)), h("span", { className: "text-caption text-subtle whitespace-nowrap" }, seen.label)) : null)),
          h("div", { "aria-hidden": true, className: "text-caption text-subtle", style: { display: "flex", justifyContent: "space-between" } }, h("span", null, points[0].label), points.length > 4 ? h("span", null, points[middle].label) : null, h("span", null, points.at(-1).label))),
        h("div", { "aria-hidden": true, className: "text-caption text-subtle tabular-nums", style: { position: "relative", flex: "none", height: "11rem" } },
          // Holds the column as wide as its longest label; the labels themselves sit on their lines.
          h("span", { style: { visibility: "hidden" } }, ticks.map((value) => axis(value)).reduce((a, b) => (b.length > a.length ? b : a), "")),
          ...ticks.map((value) => h("span", { key: value, style: { ...tick, top: `${plot.y(value)}%` } }, axis(value))))),
      h(Disclosure, { title: table }, h(RosterTable, { label, columns: [{ key: "day", label: "Day" }, { key: "value", label: valueLabel, align: "end" }],
        rows: points.map((row, i) => ({ id: i, cells: { day: h("span", { className: "text-body-sm text-standard" }, row.label), value: h("span", { className: `text-body-sm tabular-nums ${row.value === null ? "text-subtle" : "text-standard"}` }, row.value === null ? missing : text(row.value)) } })).reverse() })));
  };

  return { brandBlue: BRICK_BLUE, Marked, RunStrip, Bricks, SignalPill, SignalSummary, Callout, Caution, CardGrid, StatusCard, StatusHeader, StatTile, Figure, BarList, TrendChart, LeftMeter, LogoTile, InitialTile, GlyphTile, TitleBlock, ItemCard, SegmentedField, FileDropZone, DocCanvas, CardNote, IconLabel, ListSection, ListRow, ToneText, CenteredScroll, DotLabel, VARIANTS, SectionTitle, Section, Group, Row, Button, Input, Switch, SwitchRow, Pill, Popup, Native, TextField, Stack, Column, Actions, Note, ErrorLine, Spinner, Status, Value, Alert, Code,
    Header, IconButton, PanelHeader, PanelFrame, BackButton, Page, Subview, Surface, PanelBody, Fill, Toolbar, Badge, SearchField, EmptyState, NavItem, ShortcutMenu: buzzControls.Popover && buzzControls.IconButton ? ShortcutMenu : null, Tabs, Disclosure, CountBadge, Dot, LinkChip, OneTimeCode, CodeColumn, Failure, Notice,
    Frame, Avatar, Byline, Canvas, Layers, LivePage, CanvasImage, ViewSwitch, QuietLine, FactList, Question, Permits, Article, InfoCard, Chip, ChipRow, AvatarCell, Hero, FlowStrip, Accordion, RosterTable, DiffText, ChangeTable, MediaPair, DecisionBar, DecisionCard, Skeleton, Checkbox, ChoiceCards, SelectRow, ListGroup, Split, MessageCard, NumberStrip, MessageNote, MessageRow,
    BoardWorkspace, BoardColumns, BoardColumn, BoardCard, TonePill, FilterPills, ContextBox,
    StatusDot, StatusBadge, QuotaMeter, QuotaMeters, Kbd, ActivityStrip, AttentionLane, DataTable, CommandPalette, CommandWorkspace, RailRow, AvatarStack, CommunityTile, TileGrid,
    Title, Heading, Paragraph, Caption, Strong, Lines, Line, Pre, ICON,
    AgentBrowse, AgentGrid, AgentCard, Columns, CardMark, AgentPortrait, AgentPanel, AgentProfile, NameInput, NameActions, Menu, AvatarChoices, HeaderTab, Picture, Glyph, glyphImage, COPIED, COPIED_FROM, AVATARS };
}
// ---- end buzz-ui kit ----

export const inject = ["react", "relay", "pages", "panels", "conversation", "navigation", "agents"];

const PLUGIN = "black4.roadmap";
const PANEL = "black4-roadmap";
const BLACK4_ORIGIN = "https://black4.communities.buzz.xyz";
const BLACK4_ROADMAP = "3fb2f992-82af-471b-9326-8c3500648b3e";
const COLUMNS = [
  { id: "now", label: "Now", glyph: "circleDot", tone: "cyan" },
  { id: "next", label: "Next", glyph: "arrowRight", tone: "amber" },
  { id: "later", label: "Later", glyph: "clock", tone: "violet" },
  { id: "done", label: "Done", glyph: "circleCheck", tone: "good" },
];
const STAFF_FILTERS = [
  { value: "all", label: "All" },
  { value: "work", label: "With chat" },
  { value: "requested", label: "Requested" },
  { value: "needs_title", label: "Needs title" },
];
const ITEM_KINDS = [
  { id: "task", label: "Task", tone: "neutral" },
  { id: "decision", label: "Decision", tone: "violet" },
  { id: "blocker", label: "Blocker", tone: "magenta" },
  { id: "onboarding", label: "Onboarding", tone: "teal" },
  { id: "request", label: "Request", tone: "cyan" },
];
const WAITING_OPTIONS = [
  { id: "black4", label: "Black 4", tone: "amber" },
  { id: "customer", label: "Customer", tone: "cyan" },
  { id: "none", label: "None", tone: "neutral" },
];
const VISIBILITY_OPTIONS = [
  { id: "shared", label: "Shared" },
  { id: "internal", label: "Black 4 internal" },
];
const itemKindLabel = (id) => ITEM_KINDS.find((item) => item.id === id)?.label ?? "Task";
const itemKindTone = (id) => ITEM_KINDS.find((item) => item.id === id)?.tone ?? "neutral";
const waitingTone = (id) => (id === "black4" ? "amber" : id === "customer" ? "cyan" : "neutral");
const waitingLabel = (id, businessName) => {
  if (id === "black4") return "Waiting on Black 4";
  if (id === "customer") return businessName ? `Waiting on ${businessName}` : "Waiting on customer";
  return "";
};
const hostOf = (value) => {
  try { return new URL(String(value ?? "").replace(/^relay:/, "")).host.toLowerCase(); }
  catch { return ""; }
};
const parseBuzzMessageUrl = (url) => {
  if (typeof url !== "string" || !url.startsWith("buzz://message?")) return null;
  try {
    const parsed = new URL(url);
    const channel = parsed.searchParams.get("channel") ?? "";
    const id = parsed.searchParams.get("id") ?? "";
    const root = parsed.searchParams.get("thread") ?? undefined;
    if (!CHANNEL.test(channel) || !HEX.test(id) || (root && !HEX.test(root))) return null;
    return { channel, id, root };
  } catch { return null; }
};
const cleanItemDetails = (value) => String(value ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 4000).trimEnd().toWellFormed();
const BEGIN = "<!-- black4.roadmap v1 -->";
const END = "<!-- /black4.roadmap -->";
const ENTRY = "<!-- roadmap-card ";
const HEX = /^[0-9a-f]{64}$/;
const CARD_ID = /^(?:[0-9a-f]{64}|[0-9a-f-]{36})$/;
const CHANNEL = /^[a-zA-Z0-9_-]{1,128}$/;
const POST_KINDS = [9, 40002];
const PRIVATE_TITLE = "Idea from a private chat";
const errorText = (error) => error instanceof Error ? error.message : String(error);
// Black 4 refuses an answer past its size limit instead of cutting it short. Long tickets get there before a full page does.
const tooLarge = (error) => /result_too_large/.test(`${error?.code ?? ""}`) || /at most [\d,]+/.test(errorText(error)) && /characters/.test(errorText(error));
const ROADMAP_PAGE = 150;
/** One page of tickets from `offset`, asked for in smaller pieces when it's too much for one answer. `read(offset, limit)` asks once.
 * `held.size` remembers what fitted, so the next read doesn't start by being refused again. */
export async function readRoadmapPage(read, offset = 0, held = {}, want = ROADMAP_PAGE) {
  let size = Math.min(held.size ?? want, want), answer = null, passed = 0;
  const items = [];
  while (passed < want) {
    let next;
    try { next = await read(offset + passed, Math.min(size, want - passed)); } catch (error) {
      if (!tooLarge(error) || size <= 5) throw error;
      size = held.size = Math.max(5, Math.floor(size / 2));
      continue;
    }
    const rows = next?.items ?? [];
    answer = next;
    passed += rows.length; // a ticket added meanwhile shifts the list, so count what was read, not what was new
    items.push(...rows.filter((row) => !items.some((kept) => kept.id === row.id)));
    if (!next?.hasMore || !rows.length) break;
  }
  return { ...answer, items };
}
const columnName = (id) => COLUMNS.find((column) => column.id === id)?.label;
const columnTone = (id) => COLUMNS.find((column) => column.id === id)?.tone ?? "neutral";
const tag = (event, key) => event.tags.find(([name]) => name === key)?.[1];
const messageChannel = (event) => {
  const tags = event.tags.filter(([name]) => name === "h");
  return tags.length === 1 && typeof tags[0][1] === "string" && CHANNEL.test(tags[0][1]) ? tags[0][1] : undefined;
};
const linked = (value) => value && typeof value.channel === "string" && CHANNEL.test(value.channel) && HEX.test(value.id)
  && (!value.root || HEX.test(value.root));
const messageLink = ({ channel, id, root }) => `buzz://message?${new URLSearchParams({
  channel, id, ...(root && { thread: root }),
})}`;
const cleanTitle = (value) => value.trim().replace(/\s+/g, " ").slice(0, 160).trimEnd().toWellFormed();
const lookupText = (value) => value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");

const LEGACY_OWNER = "__legacy__";

export function readSessionRoster(session, { viewer, label } = {}) {
  const humans = new Map();
  const agents = new Map();
  const archivedKeys = new Set();
  const missing = [];
  if (!session) return { humans, agents, archivedKeys, missing, hydrated: false };
  let profiles;
  try { profiles = session.profiles?.snapshot?.(); } catch { profiles = undefined; }
  const viewerKey = typeof viewer === "string" && HEX.test(viewer.toLowerCase()) ? viewer.toLowerCase() : null;
  const hydrated = !!(profiles && typeof profiles.size === "number" && profiles.size > 0);

  const seenMissing = new Set();
  try {
    const channels = session.channels?.list?.()?.channels ?? [];
    for (const ch of channels) {
      if (!ch || ch.archived || !Array.isArray(ch.members)) continue;
      for (const rawKey of ch.members) {
        if (typeof rawKey !== "string") continue;
        const key = rawKey.toLowerCase();
        if (!HEX.test(key)) continue;
        if (profiles && !profiles.has(rawKey) && !profiles.has(key) && !seenMissing.has(key)) {
          seenMissing.add(key);
          missing.push(key);
        }
      }
    }
  } catch {}

  if (profiles && typeof profiles.forEach === "function") {
    profiles.forEach((profile, rawKey) => {
      if (typeof rawKey !== "string") return;
      const pubkey = rawKey.toLowerCase();
      if (!HEX.test(pubkey)) return;
      if (!profile) return;
      if (profile.archived === true || profile.deleted === true || profile.removed === true) {
        archivedKeys.add(pubkey);
        return;
      }
      const isAgent = profile.isAgent === true;
      const rawName = !profile.nameIsFallback && typeof profile.name === "string" && profile.name.trim()
        ? profile.name.trim()
        : (typeof profile.displayName === "string" && profile.displayName.trim() ? profile.displayName.trim() : "");
      const name = rawName || (!isAgent && pubkey === viewerKey ? "You" : "");
      if (!name) return;
      const picture = typeof profile.picture === "string" && profile.picture.trim() ? profile.picture.trim() : undefined;
      const entry = {
        pubkey,
        name,
        picture,
        isAgent,
        isViewer: !isAgent && pubkey === viewerKey,
        ...(label ? { communityLabel: label } : {}),
      };
      if (isAgent) agents.set(pubkey, entry);
      else humans.set(pubkey, entry);
    });
  }
  return { humans, agents, archivedKeys, missing, hydrated };
}

export function collectCommunityRoster({ target, communityReader, targetBusiness = null, businesses = [] } = {}) {
  const viewer = typeof target?.viewer === "string" && HEX.test(target.viewer.toLowerCase())
    ? target.viewer.toLowerCase()
    : null;
  const activeSession = target?.session ?? null;
  const activeHost = hostOf(target?.origin);
  const humanMap = new Map();
  const agentMap = new Map();
  const byPubkey = new Map();
  const archivedKeys = new Set();
  const missingKeys = new Set();
  const hydratedHosts = new Set();
  const sessions = [];
  const missingBySession = new Map();
  const seenSessions = new Set();

  const mergeEntry = (bucket, pubkey, entry, staffOnly) => {
    const existing = bucket.get(pubkey);
    if (!existing) {
      const next = staffOnly ? { ...entry, staffOnly: true } : entry;
      bucket.set(pubkey, next);
      byPubkey.set(pubkey, next);
    } else if (!existing.picture && entry.picture) {
      const upgraded = { ...existing, picture: entry.picture };
      bucket.set(pubkey, upgraded);
      byPubkey.set(pubkey, upgraded);
    }
  };

  const ingest = (session, opts = {}) => {
    if (!session || seenSessions.has(session)) return;
    seenSessions.add(session);
    sessions.push(session);
    const { humans, agents, archivedKeys: sessionArchived, missing, hydrated } = readSessionRoster(session, { viewer, label: opts.label });
    if (hydrated && opts.host) hydratedHosts.add(opts.host);
    if (missing.length) {
      missingBySession.set(session, missing);
      for (const key of missing) missingKeys.add(key);
    }
    for (const key of sessionArchived) archivedKeys.add(key);
    for (const [pubkey, person] of humans) mergeEntry(humanMap, pubkey, person, opts.staffOnly);
    for (const [pubkey, bot] of agents) mergeEntry(agentMap, pubkey, bot, opts.staffOnly);
  };

  let inventory = null;
  try { inventory = communityReader?.snapshot?.() ?? null; } catch { inventory = null; }
  const readerViewer = inventory?.viewer ?? viewer;
  const retainedForHost = (host) => {
    if (!host || !communityReader || !readerViewer) return null;
    const membership = (inventory?.memberships ?? []).find((m) => m?.id && hostOf(m.id) === host);
    if (!membership) return null;
    try { return communityReader.retained?.({ viewer: readerViewer, communityOrigin: membership.id })?.session ?? null; }
    catch { return null; }
  };

  if (targetBusiness) {
    if (targetBusiness.host && targetBusiness.host === activeHost) {
      ingest(activeSession, { label: targetBusiness.name, host: activeHost });
    } else {
      const bizSession = retainedForHost(targetBusiness.host);
      if (bizSession) ingest(bizSession, { label: targetBusiness.name, host: targetBusiness.host });
      // Also allow assigning Black 4 staff humans or staff agents from the active Black 4 community.
      ingest(activeSession, { label: "Black 4", host: activeHost, staffOnly: !!bizSession });
    }
  } else {
    ingest(activeSession, { host: activeHost });
    for (const biz of businesses ?? []) {
      if (!biz?.host || biz.host === activeHost) continue;
      const bizSession = retainedForHost(biz.host);
      if (bizSession) ingest(bizSession, { label: biz.name, host: biz.host });
    }
  }

  const sortRoster = (entries) => [...entries].sort((a, b) => {
    if (a.isViewer !== b.isViewer) return a.isViewer ? -1 : 1;
    if (!!a.staffOnly !== !!b.staffOnly) return a.staffOnly ? 1 : -1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  const hasBusinessSession = targetBusiness?.host ? hydratedHosts.has(targetBusiness.host) : hydratedHosts.has(activeHost);
  return {
    humans: sortRoster(humanMap.values()),
    agents: sortRoster(agentMap.values()),
    byPubkey,
    activeAgentKeys: new Set(agentMap.keys()),
    archivedKeys,
    missingKeys,
    hydratedHosts,
    hasBusinessSession,
    sessions,
    missingBySession,
  };
}

export function resolveAssignee(item, rosterOrByPubkey, viewer) {
  if (!item) return null;
  const byPubkey = rosterOrByPubkey instanceof Map ? rosterOrByPubkey : rosterOrByPubkey?.byPubkey;
  const rawKey = typeof item.ownerPubkey === "string" && HEX.test(item.ownerPubkey.toLowerCase())
    ? item.ownerPubkey.toLowerCase()
    : null;
  const viewerKey = typeof viewer === "string" && HEX.test(viewer.toLowerCase()) ? viewer.toLowerCase() : null;
  if (rawKey) {
    const live = byPubkey?.get?.(rawKey);
    const name = live?.name || (typeof item.ownerName === "string" && item.ownerName.trim()) || `Buzz user (${rawKey.slice(0, 8)}…)`;
    return {
      pubkey: rawKey,
      name,
      picture: live?.picture,
      isViewer: !!viewerKey && rawKey === viewerKey,
    };
  }
  const fallback = typeof item.ownerName === "string" ? item.ownerName.trim() : "";
  if (fallback) return { pubkey: null, name: fallback, picture: undefined, isViewer: false };
  return null;
}

export function resolveAgentAssignee(item, rosterOrByPubkey, itemBusinessHost = "") {
  if (!item) return null;
  const isMap = rosterOrByPubkey instanceof Map;
  const byPubkey = isMap ? rosterOrByPubkey : rosterOrByPubkey?.byPubkey;
  const archivedKeys = isMap ? null : rosterOrByPubkey?.archivedKeys;
  const activeAgentKeys = isMap ? null : rosterOrByPubkey?.activeAgentKeys;
  const missingKeys = isMap ? null : rosterOrByPubkey?.missingKeys;
  const hydratedHosts = isMap ? null : rosterOrByPubkey?.hydratedHosts;
  const hasHostSession = itemBusinessHost
    ? !!hydratedHosts?.has?.(itemBusinessHost)
    : (!isMap && !!rosterOrByPubkey?.hasBusinessSession);

  const rawKey = typeof item.agentPubkey === "string" && HEX.test(item.agentPubkey.toLowerCase())
    ? item.agentPubkey.toLowerCase()
    : null;
  if (rawKey) {
    // Killed/archived agents gracefully fall off and appear unassigned.
    if (archivedKeys?.has?.(rawKey)) return null;
    const live = byPubkey?.get?.(rawKey);
    if (live && live.isAgent !== false) {
      return { pubkey: rawKey, name: live.name, picture: live.picture };
    }
    // When this business's community session is loaded and the agent is gone (killed or removed),
    // gracefully fall off as unassigned instead of rendering a dead ghost agent.
    if (hasHostSession && !missingKeys?.has?.(rawKey) && (!activeAgentKeys || !activeAgentKeys.has(rawKey))) {
      return null;
    }
    const name = (typeof item.agentName === "string" && item.agentName.trim()) || `Agent (${rawKey.slice(0, 8)}…)`;
    return { pubkey: rawKey, name, picture: undefined };
  }
  const fallback = typeof item.agentName === "string" ? item.agentName.trim() : "";
  if (fallback) return { pubkey: null, name: fallback, picture: undefined };
  return null;
}

export function buildAssigneeOptions(roster, currentPubkey, currentName, { emptyLabel = "No owner", fallbackPrefix = "Buzz user", dropMissing = false } = {}) {
  const normKey = typeof currentPubkey === "string" && HEX.test(currentPubkey.toLowerCase())
    ? currentPubkey.toLowerCase()
    : "";
  const trimmedName = typeof currentName === "string" ? currentName.trim() : "";
  const options = [{ id: "", label: emptyLabel }];
  const byId = new Map();
  for (const person of roster ?? []) {
    const label = person.isViewer
      ? `${person.name} (You)`
      : person.staffOnly
        ? `${person.name} (Black 4)`
        : person.name;
    options.push({ id: person.pubkey, label });
    byId.set(person.pubkey, person);
  }
  const keepMissingKey = normKey && !byId.has(normKey) && !dropMissing;
  const keepLegacy = !normKey && trimmedName && !dropMissing;
  if (keepMissingKey) {
    options.push({ id: normKey, label: trimmedName || `${fallbackPrefix} (${normKey.slice(0, 8)}…)` });
  } else if (keepLegacy) {
    options.push({ id: LEGACY_OWNER, label: trimmedName });
  }
  const value = normKey
    ? (byId.has(normKey) || keepMissingKey ? normKey : "")
    : (keepLegacy ? LEGACY_OWNER : "");
  const resolve = (nextId) => {
    if (!nextId) return { pubkey: "", name: "" };
    if (nextId === LEGACY_OWNER) return { pubkey: "", name: trimmedName };
    const found = byId.get(nextId);
    return {
      pubkey: nextId,
      name: (found?.name || (nextId === normKey ? trimmedName : "")).slice(0, 120),
    };
  };
  return { value, options, resolve };
}

async function hashPublicCardId(rawId) {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = new TextEncoder().encode(`black4-product-roadmap-card:v1\0${rawId}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function formatShortDate(iso) {
  if (!iso) return "";
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return "";
  }
}

function hasNamedTitle(card) {
  return !card.privateSource || card.title !== PRIVATE_TITLE;
}

function sameTitle(first, second) {
  return hasNamedTitle(first) && hasNamedTitle(second) && lookupText(first.title) === lookupText(second.title);
}

function searchCards(cards, query, column) {
  const normalized = lookupText(query);
  if (CARD_ID.test(normalized)) {
    const exact = cards.find((card) => card.id === normalized && (!column || card.column === column));
    return exact ? [exact] : [];
  }
  const terms = normalized.split(" ").filter(Boolean);
  return cards.flatMap((card) => {
    if (column && card.column !== column) return [];
    if (!normalized) return [{ card, rank: 0 }];
    const title = lookupText(card.title);
    if (title === normalized) return [{ card, rank: 0 }];
    if (terms.every((term) => title.includes(term))) return [{ card, rank: 1 }];
    const text = `${title} ${lookupText(card.details)}`;
    return terms.every((term) => text.includes(term)) ? [{ card, rank: 2 }] : [];
  }).sort((a, b) => a.rank - b.rank).map(({ card }) => card);
}

const cleanDetails = (value) => value.replace(/\r\n?/g, "\n").trim().slice(0, 1600).trimEnd().toWellFormed();
const escape = (value) => value.replace(/[\\`*_{}[\]<>#!|~]/g, "\\$&");
const formatDetails = (details) => details.split(/\r?\n/).map((line) => `> ${escape(line)}`).join("\n");

function renderBoard(cards) {
  const groups = COLUMNS.map(({ id, label }) => [
    `### ${label}`,
    ...cards.filter((card) => card.column === id).map((card) => {
      const links = [
        card.source && `[Source](${messageLink(card.source)})`,
        card.work && `[Work chat](${messageLink(card.work)})`,
      ].filter(Boolean);
      // '-' is legal unescaped in URLs but not inside an HTML comment pair.
      const record = encodeURIComponent(JSON.stringify(card)).replaceAll("-", "%2D");
      return [
        `- ${escape(card.title)}${links.length ? ` · ${links.join(" · ")}` : ""}`,
        card.details && `\n${formatDetails(card.details)}`,
        `\n${ENTRY}${record} -->`,
      ].filter(Boolean).join("\n");
    }),
  ].join("\n\n"));
  return [BEGIN, "## Roadmap", ...groups, END].join("\n\n");
}

function parseBoard(content) {
  const first = content.indexOf(BEGIN);
  const last = content.indexOf(END);
  if (first === -1 && last === -1) return {
    cards: [],
    write: (cards) => `${content}${content ? "\n\n" : ""}${renderBoard(cards)}\n`,
  };
  const invalid = () => new Error("The Roadmap section in Canvas was changed manually. Restore its last valid version in Canvas History.");
  if (first === -1 || last < first || content.indexOf(BEGIN, first + 1) !== -1
    || content.indexOf(END, last + 1) !== -1) throw invalid();
  const section = content.slice(first, last + END.length);
  const cards = [];
  const seen = new Set();
  for (const line of section.split("\n").filter((line) => line.startsWith(ENTRY))) {
    let card;
    try {
      if (!line.endsWith(" -->")) throw invalid();
      card = JSON.parse(decodeURIComponent(line.slice(ENTRY.length, -4)));
    } catch {
      throw invalid();
    }
    if (!card || !CARD_ID.test(card.id) || seen.has(card.id) || !columnName(card.column)
      || typeof card.title !== "string" || !card.title || cleanTitle(card.title) !== card.title
      || typeof card.details !== "string" || cleanDetails(card.details) !== card.details
      || (card.source && !linked(card.source)) || (card.work && !linked(card.work))
      || (card.command && !HEX.test(card.command)) || (card.privateSource && card.privateSource !== true)) throw invalid();
    seen.add(card.id);
    cards.push(card);
  }
  if (renderBoard(cards) !== section) throw invalid();
  return {
    cards,
    write: (items) => content.slice(0, first) + renderBoard(items) + content.slice(last + END.length),
  };
}

function commandOf(event) {
  if (event.kind !== 9 || !HEX.test(event.id) || !messageChannel(event) || event.content.length > 1700) return null;
  const hasMention = event.tags.some(([type, id]) => type === "p" && HEX.test(id));
  const command = event.content.trim().match(
    /^(?:(@[^\r\n]{1,160}?(?:[,:]\s*|\s+)))?(?:please\s+)?(?:add|save|put)\s+(?:that|this|it)\s+to\s+(?:the\s+)?roadmap(?:\s*[:—]\s*([^\r\n]+))?[.!?]?$/i,
  );
  if (!command || (command[1] && !hasMention)) return null;
  return { title: command[2] ? cleanTitle(command[2]) : undefined };
}

function threadRefs(event) {
  const refs = event.tags.filter(([name, id]) => name === "e" && HEX.test(id));
  const markedRoot = refs.find((ref) => ref[3] === "root")?.[1];
  const markedParent = refs.find((ref) => ref[3] === "reply")?.[1];
  if (markedRoot || markedParent) return { root: markedRoot || markedParent, parent: markedParent || markedRoot };
  const unmarked = refs.filter((ref) => !ref[3]);
  return { root: unmarked[0]?.[1], parent: unmarked.at(-1)?.[1] };
}

function eventText(event) {
  if (event.kind === 9) return event.content;
  try {
    const content = JSON.parse(event.content)?.content;
    return typeof content === "string" ? content : "";
  } catch {
    return "";
  }
}

function fromText(content) {
  const details = cleanDetails(content);
  const [first, ...rest] = details.split("\n");
  const firstLine = first.replace(/^\s*[>#*\-]+\s+/, "").trim();
  const title = cleanTitle(firstLine) || "Idea from Buzz";
  return { title, details: firstLine.length <= 160 ? rest.join("\n").trim() : details };
}

function readRoadmap(session) {
  const candidates = session.channels.list().channels.filter((item) =>
    item.name.replace(/^#/, "").toLowerCase() === "roadmap" && !item.archived
    && ["stream", "forum"].includes(item.channelType) && !item.metadataPending && !item.metadataCached);
  if (candidates.length > 1) throw new Error("More than one #roadmap channel is visible. Give the others a distinct name.");
  return candidates[0];
}

const writable = (session, channel) => !!session.canvas.available && !!channel
  && ["owner", "admin", "member"].includes(channel.viewerRole)
  && !channel.readOnly && !channel.cached && !channel.archived;

function sourceCanBeShared(session, channel, roadmap) {
  if (channel === roadmap.id) return true;
  const source = session.channels.get?.(channel);
  return !!source && source.visibility === "public" && !source.private && !source.hidden
    && !source.huddle && !source.metadataPending && !source.metadataCached && !source.cached
    && ["stream", "forum"].includes(source.channelType);
}

const sourceOf = (event) => ({ channel: messageChannel(event), id: event.id, root: threadRefs(event).root });
const eventMs = (event) => {
  const ms = Number(tag(event, "ms"));
  return Number.isSafeInteger(ms) && Math.floor(ms / 1000) === event.created_at ? ms : event.created_at * 1000;
};

async function findSource(session, command, signal) {
  const channel = messageChannel(command);
  const { root, parent } = threadRefs(command);
  const filters = [];
  if (parent) filters.push({ kinds: POST_KINDS, ids: [parent], "#h": [channel], limit: 1 });
  if (!parent || parent === root) filters.push({
    kinds: POST_KINDS, "#h": [channel], ...(root ? { "#e": [root] } : { top_level: true }),
    until: command.created_at, limit: 24,
  });
  const events = (await session.readRemote(filters, { signal })).filter((event) =>
    messageChannel(event) === channel && POST_KINDS.includes(event.kind)
    && !commandOf(event) && tag(event, "audience") !== "agents" && eventText(event).trim());
  const chosen = events.find((event) => event.id === parent && parent !== root);
  if (chosen) return chosen;
  return events.filter((event) => eventMs(event) < eventMs(command)
      && threadRefs(event).root === root && event.id !== command.id)
    .sort((a, b) => eventMs(b) - eventMs(a) || a.id.localeCompare(b.id))[0]
    ?? events.find((event) => event.id === parent);
}

function abortablePause(delay, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, { once: true });
  });
}

// Customer roadmap tickets sort by an integer position within each stage
// (0 to 100,000). Placing a ticket takes the midpoint of its new neighbours
// when there is room, so one save does it. Otherwise the whole column is
// renumbered with even gaps, which leaves room for later moves.
const ROADMAP_MAX_POSITION = 100_000;
const ROADMAP_POSITION_STEP = 1024;

/** The saves that put `moved` into `column` (that stage's tickets in board
 * order) before the ticket `beforeId`, or last when `beforeId` is null. */
export function planRoadmapOrder(column, moved, beforeId = null) {
  const rest = column.filter((item) => item.id !== moved.id);
  const found = beforeId ? rest.findIndex((item) => item.id === beforeId) : -1;
  const at = found < 0 ? rest.length : found;
  const order = [...rest.slice(0, at), moved, ...rest.slice(at)];
  const sameSpot = column.length === order.length && column.every((item, index) => item.id === order[index].id);
  if (sameSpot) return [];
  const prev = at > 0 ? rest[at - 1].position : null;
  const next = at < rest.length ? rest[at].position : null;
  const ascending = rest.every((item, index) => index === 0 || item.position >= rest[index - 1].position);
  if (ascending) {
    const low = prev ?? -1;
    const high = next ?? Math.min(ROADMAP_MAX_POSITION + 1, low + 2 * ROADMAP_POSITION_STEP);
    if (high - low >= 2) return [{ id: moved.id, position: Math.floor((low + high) / 2) }];
  }
  const step = Math.max(1, Math.min(ROADMAP_POSITION_STEP, Math.floor(ROADMAP_MAX_POSITION / order.length)));
  return order
    .map((item, index) => ({ item, position: index * step }))
    .filter(({ item, position }) => item.id === moved.id || item.position !== position)
    .map(({ item, position }) => ({ id: item.id, position }));
}

// All callers write objects against the latest Canvas revision. A local queue
// also avoids competing with this device's own unresolved Canvas outbox item.
export function createStore(session, active, lifetime) {
  let queue = Promise.resolve();
  const getChannel = () => {
    lifetime.throwIfAborted();
    if (!active()) throw new Error("The Buzz community changed. Open Roadmap again.");
    const roadmap = readRoadmap(session);
    if (!roadmap) throw new Error("Join a channel named #roadmap in this community.");
    return roadmap;
  };
  const assertWrite = (channel) => {
    if (getChannel().id !== channel || !writable(session, session.channels.get?.(channel)))
      throw new Error("You need write access to #roadmap.");
  };
  const readBoard = async () => {
    const channel = getChannel();
    const head = await session.canvas.read(channel.id);
    if (getChannel().id !== channel.id) throw new Error("The roadmap channel changed.");
    return { head, cards: parseBoard(head?.content ?? "").cards };
  };
  const read = async () => (await readBoard()).cards;
  const change = (update, signal = lifetime, preflight) => {
    const channel = getChannel().id;
    const work = queue.then(async () => {
      const bound = AbortSignal.any([signal, lifetime]);
      for (let turn = 0; turn < 4; turn++) {
        bound.throwIfAborted();
        assertWrite(channel);
        const head = await session.canvas.read(channel);
        const board = parseBoard(head?.content ?? "");
        const result = update(board.cards);
        if (result.cards === board.cards) return result.value;
        const sameSecond = head ? (head.created_at + 1) * 1000 - Date.now() : 0;
        if (sameSecond > 2200) throw new Error("The Canvas clock is ahead. Try again in a moment.");
        if (sameSecond > 0) await abortablePause(sameSecond, bound);
        bound.throwIfAborted();
        assertWrite(channel);
        preflight?.();
        try {
          await session.canvas.save(channel, board.write(result.cards), head?.id, { preserveApproval: true });
          return result.value;
        } catch (error) {
          const reason = errorText(error);
          // Only retry proven rejection. Ambiguous delivery stays with Buzz's Outbox.
          if (turn === 3 || (error?.name !== "CanvasConflictError"
            && !reason.startsWith("conflict:") && !reason.startsWith("Please wait a second"))) throw error;
        }
      }
    });
    queue = work.catch(() => {});
    return work;
  };
  const add = ({ title, details, column = "later", source, command, privateSource }, signal, preflight) => {
    const card = { id: command ?? source?.id ?? crypto.randomUUID(), title: cleanTitle(title),
      details: cleanDetails(details), column, ...(source && { source }), ...(command && { command }),
      ...(privateSource && { privateSource: true }) };
    if (!card.title || !columnName(card.column)) throw new Error("Enter a title and choose a column.");
    return change((cards) => {
      const existing = cards.find((item) => item.id === card.id
        || (card.source && item.source?.id === card.source.id && item.source.channel === card.source.channel))
        ?? cards.find((item) => sameTitle(item, card));
      return existing ? { cards, value: existing } : { cards: [...cards, card], value: card };
    }, signal, preflight);
  };
  const update = (id, changeCard, signal) => change((cards) => {
    const current = cards.find((card) => card.id === id);
    if (!current) throw new Error("This card is no longer on the roadmap.");
    const next = changeCard(current);
    if (lookupText(current.title) !== lookupText(next.title)
      && cards.some((card) => card.id !== id && sameTitle(card, next)))
      throw new Error("A roadmap card already has that title.");
    return { cards: next === current ? cards : cards.map((card) => card.id === id ? next : card), value: next };
  }, signal);
  const move = (id, targetColumn, beforeId, signal) => change((cards) => {
    if (!columnName(targetColumn)) throw new Error("Choose a valid column.");
    const current = cards.find((card) => card.id === id);
    if (!current) throw new Error("This card is no longer on the roadmap.");
    if (beforeId === id) return { cards, value: current };
    const updated = current.column === targetColumn ? current : { ...current, column: targetColumn };
    const rest = cards.filter((card) => card.id !== id);
    let insertAt = rest.length;
    if (beforeId) {
      const targetIndex = rest.findIndex((card) => card.id === beforeId && card.column === targetColumn);
      if (targetIndex >= 0) insertAt = targetIndex;
    } else {
      let lastInColumn = -1;
      for (let i = 0; i < rest.length; i++) if (rest[i].column === targetColumn) lastInColumn = i;
      if (lastInColumn >= 0) insertAt = lastInColumn + 1;
    }
    const nextCards = [...rest.slice(0, insertAt), updated, ...rest.slice(insertAt)];
    const unchanged = nextCards.length === cards.length && nextCards.every((card, index) => card === cards[index]);
    return { cards: unchanged ? cards : nextCards, value: updated };
  }, signal);
  const initialize = () => change((cards) => ({ cards: [...cards] }));
  return { getChannel, assertWrite, read, readBoard, initialize, add, update, move };
}

function privateSources(scope) {
  // Only the originating Buzz account on this computer gets the source link.
  // Never put a private channel ID, message ID or body in the shared Canvas.
  const key = (id) => `black4.roadmap.private-source.v1:${scope}:${id}`;
  return {
    save(id, source) {
      try { localStorage.setItem(key(id), JSON.stringify(source)); } catch { /* Shared card can still be saved. */ }
    },
    read(id) {
      try {
        const source = JSON.parse(localStorage.getItem(key(id)));
        return linked(source) ? source : undefined;
      } catch { return undefined; }
    },
  };
}

async function captureCommand(store, session, origins, command, signal) {
  const request = commandOf(command);
  if (!request) throw new Error("Send “Add that to the roadmap” to capture an idea.");
  const roadmap = store.getChannel();
  const sourceChannel = messageChannel(command);
  if (!sourceCanBeShared(session, sourceChannel, roadmap)) {
    const message = await findSource(session, command, signal).catch(() => undefined);
    signal.throwIfAborted();
    origins.save(command.id, sourceOf(message ?? command));
    return store.add({ title: request.title || PRIVATE_TITLE, details: "", privateSource: true, command: command.id }, signal);
  }
  const message = await findSource(session, command, signal).catch((error) => {
    if (!request.title) throw error;
  });
  signal.throwIfAborted();
  if (!message && !request.title) throw new Error("Pick the message to save or enter a title.");
  const draft = message ? fromText(eventText(message)) : { title: request.title, details: "" };
  return store.add({
    ...draft, title: request.title ?? draft.title,
    details: request.title && message ? eventText(message) : draft.details,
    source: sourceOf(message ?? command), command: command.id,
  }, signal, () => {
    if (!sourceCanBeShared(session, sourceChannel, roadmap))
      throw new Error("Access to the source changed. Send the request again.");
  });
}

function workBody(card) {
  return [`Roadmap · ${escape(card.title)}`, card.details && formatDetails(card.details),
    card.source && `[Open the source conversation](${messageLink(card.source)})`].filter(Boolean).join("\n\n");
}

export function createWorkStarter(store, session, lifetime) {
  const starting = new Map();
  return (card) => {
    if (starting.has(card.id)) return starting.get(card.id);
    const run = (async () => {
      const channel = store.getChannel().id;
      const current = (await store.read()).find((item) => item.id === card.id);
      if (!current) throw new Error("This card is no longer on the roadmap.");
      const outbox = session.outbox;
      const recovery = { key: `black4-roadmap:work:${channel}:${card.id.slice(0, 32)}`, value: card.id };
      let winningWork;
      const hold = async (id) => {
        const updated = await store.update(card.id, (item) => item.work ? item : {
          ...item, work: { channel, id, root: id },
        }, lifetime);
        if (updated.work.id !== id) {
          winningWork = updated.work;
          throw new Error("A teammate already started this chat.");
        }
      };
      let id = current.work?.id;
      if (id) {
        const [existing] = await session.readRemote([{
          kinds: [9], ids: [id], "#h": [channel], limit: 1, consistency: "strong",
        }], { signal: lifetime });
        if (existing?.id === id && messageChannel(existing) === channel) return current.work;
      }
      store.assertWrite(channel);
      if (!outbox?.supports(9) || !outbox.sendHeld) throw new Error("This Buzz cannot start a work chat. Update Buzz and retry.");
      const pending = await outbox.recovery(recovery.key);
      if (pending && pending.recovery?.value === recovery.value && (!id || pending.event.id === id)) {
        id = pending.event.id;
        if (["failed", "unknown"].includes(pending.delivery)) {
          if (!outbox.snapshot().some((item) => item.event.id === id))
            throw new Error("Retry this chat on the Buzz window that started it.");
          outbox.retry(id, () => !lifetime.aborted, hold);
        }
      } else if (id) {
        throw new Error("This chat is still being sent. Reopen the card on the device that started it to retry.");
      } else {
        id = outbox.sendHeld({ kind: 9, content: workBody(current), tags: [["h", channel]] },
          hold, recovery, () => !lifetime.aborted);
      }
      try {
        await session.channelWrites.delivered(id, () => !lifetime.aborted, false, false);
      } catch (error) {
        if (!winningWork) throw error;
        await outbox.dismiss(id, recovery);
        return winningWork;
      }
      await outbox.acknowledge(id).catch(() => {});
      return { channel, id, root: id };
    })();
    starting.set(card.id, run);
    run.finally(() => starting.delete(card.id)).catch(() => {});
    return run;
  };
}

function createRuntime(ctx, connected, relayService = ctx.relay) {
  const { session, origin, viewer } = connected;
  const lifetime = new AbortController();
  const active = () => !lifetime.signal.aborted && relayService.snapshot().session === session
    && relayService.snapshot().status === "ready";
  const store = createStore(session, active, lifetime.signal);
  const startWork = createWorkStarter(store, session, lifetime.signal);
  const origins = privateSources(session.scope);
  const notices = new Map();
  const listeners = new Set();
  const captures = new Map();
  const emit = (id, state) => {
    if (!active()) return;
    notices.set(id, state);
    if (notices.size > 100) notices.delete(notices.keys().next().value);
    listeners.forEach((listener) => listener(state));
  };
  const capture = (command) => {
    if (!active() || command.pubkey !== viewer || !commandOf(command)) return;
    if (captures.has(command.id)) return captures.get(command.id);
    emit(command.id, { pending: true });
    const run = captureCommand(store, session, origins, command, lifetime.signal).then((card) => {
      emit(command.id, { card });
      return card;
    }, (error) => {
      emit(command.id, { error: errorText(error) });
      throw error;
    });
    captures.set(command.id, run);
    run.finally(() => captures.delete(command.id)).catch(() => {});
    return run;
  };
  // The native outbox calls us after relay confirmation, including sends in
  // human chats and private Solo chats without an agent in the conversation.
  const stopSend = session.outbox?.observeSend((event) => {
    if (!commandOf(event)) return;
    return () => { capture(event)?.catch(() => {}); };
  });
  const stopLive = session.subscribeLive(({ events }) => {
    for (const event of events) {
      if (event.pubkey !== viewer || notices.has(event.id)) continue;
      if (commandOf(event)) capture(event)?.catch(() => {});
    }
  });
  const open = async (link) => {
    if (!active()) throw new Error("Open Roadmap again in the original community.");
    const nav = ctx.navigation ?? (() => { try { return ctx.reflect?.get?.("navigation"); } catch { return undefined; } })();
    if (!nav?.open) throw new Error("Buzz couldn’t open that conversation.");
    // Buzz replaces the whole page with "This page isn't available" when it can't
    // open a channel. Look the channel up first, and keep the card open if it isn't here.
    const channels = session.channels;
    if (channels?.get && channels.resolve && !channels.get(link.channel)) {
      try { await channels.resolve([link.channel], { priority: "foreground" }); } catch { /* still unknown below */ }
      if (!active()) throw new Error("Open Roadmap again in the original community.");
      if (!channels.get(link.channel)) throw new Error("This conversation is in a channel you can’t open from this community.");
    }
    const result = await nav.open({
      version: 1, kind: "conversation", scope: { viewer, communityOrigin: origin },
      channelId: link.channel, messageId: link.id, threadRootId: link.root,
    });
    if (result.status === "failed") throw new Error("Buzz couldn’t open that conversation.");
  };
  return {
    session, origin, viewer, active, store, capture, startWork, open, emit, origins,
    notice: (id) => notices.get(id),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      lifetime.abort();
      stopSend?.();
      stopLive();
      listeners.clear();
    },
  };
}

const originKey = (value) => {
  try {
    const url = new URL(value);
    url.protocol = url.protocol === "wss:" ? "https:" : url.protocol === "ws:" ? "http:" : url.protocol;
    return url.origin;
  } catch {
    return "";
  }
};

export function apply(ctx, mountWorkspace = null) {
  bindBuzzUi(ctx);
  const React = ctx.react;
  const h = React.createElement;
  const { useEffect, useState, useSyncExternalStore } = React;
  const ui = buzzUi(React, { nativeSelect: true });
  const relayService = ctx.relay;
  const agentsService = ctx.agents;
  const HostDialog = ctx.reflect.get("ui")?.Dialog;
  const HostMarkdown = ctx.conversation?.ui?.Markdown;
  const HostThread = ctx.conversation?.ui?.Thread;
  const HostDocumentEditor = ctx.conversation?.ui?.DocumentEditor;
  const optional = (name) => { try { return ctx.reflect.get(name); } catch { return undefined; } };
  const navigationService = ctx.navigation ?? optional("navigation");
  const shortcutsService = optional("shortcuts");
  const notificationsService = optional("notifications");
  const getCommunityReader = () => optional("communityReader");
  const ensuredProfileKeys = new WeakMap();
  const idleSubscribe = () => () => {};
  let runtime;

  const previewText = (details) => {
    if (!details) return "";
    return details
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, "")
      .replace(/[`*_~]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  };

  const channelLabel = (session, channelId) => {
    const raw = session?.channels?.get?.(channelId)?.name;
    if (!raw) return "";
    return raw.startsWith("#") ? raw : `#${raw}`;
  };

  const typing = () => {
    if (typeof document === "undefined") return false;
    const active = document.activeElement;
    if (!active) return false;
    const tagName = String(active.tagName ?? "").toUpperCase();
    return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT" || !!active.isContentEditable;
  };

  function CardMarkdown({ content, session }) {
    if (!content) return null;
    if (HostMarkdown) return h(HostMarkdown, { content, session, scale: "document" });
    return ui.Paragraph(content);
  }

  ctx.effect(() => {
    const connect = () => {
      const snapshot = relayService.snapshot();
      if (runtime?.active()) return;
      runtime?.stop();
      runtime = snapshot.status === "ready" && snapshot.origin && snapshot.viewer
        ? createRuntime(ctx, snapshot, relayService) : undefined;
    };
    const stop = relayService.subscribe(connect);
    connect();
    return () => {
      stop();
      runtime?.stop();
      runtime = undefined;
    };
  });

  const openBoard = () => navigationService?.open?.({ version: 1, kind: "page", pluginId: PLUGIN, pageId: "board" });

  function Dialog({ title, close, children }) {
    if (HostDialog) return h(HostDialog, {
      open: true, title, onOpenChange: (open) => { if (!open) close(); }, dismissOnOutsideClick: false,
    }, children);
    return h(ui.Notice, { title }, children, h(ui.Button, { onClick: close }, "Close"));
  }

  const connection = () => {
    try { return ctx.reflect.get("black4Roadmap") ?? null; }
    catch { return null; }
  };
  const observeBridge = (listener) => {
    try {
      return ctx.on?.("internal/service", (name) => {
        if (name === "black4Roadmap") listener();
      }) ?? idleSubscribe();
    } catch { return idleSubscribe(); }
  };
  const noIdentity = () => null;
  const staffBoard = (target, identity) => {
    if (!identity?.staff || !target?.active() || originKey(target.origin) !== BLACK4_ORIGIN) return false;
    try {
      return target.store.getChannel().id === BLACK4_ROADMAP
        && writable(target.session, target.session.channels.get?.(BLACK4_ROADMAP));
    } catch { return false; }
  };
  const hasEngagement = (bridge) => !!bridge?.supports?.("vote_product_roadmap_card");
  const hasCustomerRoadmap = (bridge) => !!bridge?.supports?.("list_roadmap_items");
  const canWriteCustomerRoadmap = (bridge) => !!bridge?.supports?.("save_roadmap_item");

  // Business directory cache for resolving the active community -> businessId
  // and powering Staff's cross-customer picker.
  let businessCache = { generation: null, loadedAt: 0, list: [], byHost: new Map(), ready: false };
  const businessListeners = new Set();
  const subscribeBusinesses = (listener) => { businessListeners.add(listener); return () => businessListeners.delete(listener); };
  const readBusinessCache = () => businessCache;
  let businessInFlight = null;
  const loadBusinesses = async (bridge, identity, { force = false } = {}) => {
    if (!bridge || !identity || !bridge.supports?.("list_businesses")) return businessCache;
    if (!force && businessCache.generation === identity.generation && businessCache.ready && Date.now() - businessCache.loadedAt < 60000) {
      return businessCache;
    }
    if (!force && businessInFlight && businessInFlight.generation === identity.generation) return businessInFlight.promise;
    const promise = bridge.call(identity, "list_businesses", {}).then((answer) => {
      const list = [];
      const byHost = new Map();
      for (const row of answer?.businesses ?? []) {
        if (typeof row?.businessId !== "string" || row.status === "retired") continue;
        const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : row.businessId;
        const host = hostOf(row.buzzCommunity?.communityId ?? row.buzzCommunity?.host);
        const entry = { id: row.businessId, name, host };
        list.push(entry);
        if (host) byHost.set(host, byHost.has(host) ? null : entry);
      }
      for (const [host, entry] of byHost) if (!entry) byHost.delete(host);
      list.sort((a, b) => a.name.localeCompare(b.name));
      businessCache = { generation: identity.generation, loadedAt: Date.now(), list, byHost, ready: true };
      for (const listener of [...businessListeners]) listener();
      return businessCache;
    }).catch(() => businessCache).finally(() => {
      if (businessInFlight?.promise === promise) businessInFlight = null;
    });
    businessInFlight = { generation: identity.generation, promise };
    return promise;
  };
  const businessForOrigin = (cache, origin) => {
    const host = hostOf(origin);
    if (host && cache?.byHost?.has(host)) return cache.byHost.get(host);
    if (cache?.list?.length === 1 && originKey(origin) !== BLACK4_ORIGIN) return cache.list[0];
    return null;
  };

  // Shared published-board cache so ProductBoard and Staff demand counts stay synchronized cleanly.
  let productCache = { generation: null, data: null, loadedAt: 0 };
  const productListeners = new Set();
  const subscribeProduct = (listener) => { productListeners.add(listener); return () => productListeners.delete(listener); };
  const readProductCache = () => productCache;
  const setProductCache = (generation, data) => {
    productCache = { generation, data, loadedAt: Date.now() };
    for (const listener of [...productListeners]) listener();
  };
  const patchCachedVote = (generation, cardId, voted, upvotes) => {
    if (productCache.generation !== generation || !productCache.data?.cards) return;
    setProductCache(generation, {
      ...productCache.data,
      cards: productCache.data.cards.map((item) => item.id === cardId ? { ...item, upvoted: voted, upvotes } : item),
    });
  };
  let productInFlight = null;
  const loadProductBoard = async (bridge, identity, { force = false } = {}) => {
    if (!bridge || !identity) return null;
    if (!force && productCache.generation === identity.generation && productCache.data && Date.now() - productCache.loadedAt < 30000) {
      return productCache.data;
    }
    if (!force && productInFlight && productInFlight.generation === identity.generation) return productInFlight.promise;
    const promise = bridge.call(identity, "read_product_roadmap").then((board) => {
      setProductCache(identity.generation, board);
      return board;
    }).finally(() => {
      if (productInFlight?.promise === promise) productInFlight = null;
    });
    productInFlight = { generation: identity.generation, promise };
    return promise;
  };

  // Closed-loop shipped notifications via Buzz OS notifications when a followed
  // card moves into Done on a subsequent refresh.
  let shippedCategory = null;
  try {
    shippedCategory = notificationsService?.register?.({ id: "roadmap-shipped", label: "Black 4 Roadmap shipped" }) ?? null;
  } catch { shippedCategory = null; }
  const shippedSeen = { generation: null, started: false, doneIds: new Set() };
  const notifyShippedItems = (generation, items) => {
    if (!shippedCategory) return;
    if (shippedSeen.generation !== generation) {
      shippedSeen.generation = generation;
      shippedSeen.started = false;
      shippedSeen.doneIds = new Set();
    }
    const newlyShipped = [];
    for (const item of items) {
      if (item.column !== "done") continue;
      if (shippedSeen.started && !shippedSeen.doneIds.has(item.id)) newlyShipped.push(item);
      shippedSeen.doneIds.add(item.id);
    }
    if (!shippedSeen.started) { shippedSeen.started = true; return; }
    for (const item of newlyShipped.slice(0, 3)) {
      try {
        Promise.resolve(shippedCategory.submit({
          sourceKey: `roadmap-shipped:${item.id}`,
          title: "Shipped on Black 4 Roadmap",
          body: item.title,
          target: { version: 1, kind: "page", pluginId: PLUGIN, pageId: "board" },
        })).catch(() => {});
      } catch {}
    }
  };

  // Scoped keyboard shortcuts (J/K, /, C, 1-4, Esc) bound when Roadmap is active.
  let boardFocused = false;
  let boardCommands = {};
  const onRoadmapPage = () => {
    try {
      const target = navigationService?.snapshot?.()?.entry?.target;
      return target?.kind === "page" && target.pluginId === PLUGIN && target.pageId === "board";
    } catch { return false; }
  };
  const shortcutsLive = () => (boardFocused || onRoadmapPage()) && !typing() && !boardCommands.modalOpen;
  const registerShortcut = (id, title, binding, run, ready) => {
    try {
      shortcutsService?.register?.({
        id: `roadmap.${id}`, title, binding, run,
        when: () => shortcutsLive() && (!ready || ready()),
      });
    } catch {}
  };
  registerShortcut("next", "Next roadmap card", [{ key: "j" }, { key: "ArrowDown" }], () => boardCommands.next?.(), () => !!boardCommands.next);
  registerShortcut("previous", "Previous roadmap card", [{ key: "k" }, { key: "ArrowUp" }], () => boardCommands.previous?.(), () => !!boardCommands.previous);
  registerShortcut("search", "Search roadmap", { key: "/" }, () => boardCommands.focusSearch?.(), () => !!boardCommands.focusSearch);
  registerShortcut("new", "New roadmap card", { key: "c" }, () => boardCommands.newCard?.(), () => !!boardCommands.newCard);
  registerShortcut("col-now", "Move card to Now", { key: "1" }, () => boardCommands.moveSelected?.("now"), () => !!boardCommands.moveSelected);
  registerShortcut("col-next", "Move card to Next", { key: "2" }, () => boardCommands.moveSelected?.("next"), () => !!boardCommands.moveSelected);
  registerShortcut("col-later", "Move card to Later", { key: "3" }, () => boardCommands.moveSelected?.("later"), () => !!boardCommands.moveSelected);
  registerShortcut("col-done", "Move card to Done", { key: "4" }, () => boardCommands.moveSelected?.("done"), () => !!boardCommands.moveSelected);
  registerShortcut("close", "Close card inspector", { key: "Escape" }, () => boardCommands.closeInspector?.(), () => !!boardCommands.closeInspector);

  function cardMeta(card, session, demandCount = 0) {
    const items = [];
    if (card.shippedAt) items.push(h(ui.TonePill, { key: "shipped", tone: "good" }, `Shipped ${formatShortDate(card.shippedAt)}`));
    if (demandCount > 0) items.push(h(ui.TonePill, {
      key: "demand", tone: "cyan", srSuffix: demandCount === 1 ? "customer" : "customers",
    }, `+${demandCount}`));
    if (card.work) items.push(h(ui.TonePill, { key: "work", tone: "teal" }, "Work chat"));
    if (card.source) items.push(h(ui.TonePill, { key: "source", tone: "neutral" }, channelLabel(session, card.source.channel) || "Source"));
    else if (card.privateSource) items.push(h(ui.TonePill, { key: "private", tone: "violet" }, "Private capture"));
    return items.length ? items : undefined;
  }

  function cardRowMeta(card, session, demandCount = 0) {
    const parts = [];
    if (demandCount > 0) parts.push(`+${demandCount} ${demandCount === 1 ? "customer" : "customers"}`);
    else if (card.upvotes > 0) parts.push(`+${card.upvotes}`);
    if (card.shippedAt) parts.push(`Shipped ${formatShortDate(card.shippedAt)}`);
    if (card.work) parts.push("Work chat");
    else if (card.source) parts.push(channelLabel(session, card.source.channel) || "Source");
    else if (card.privateSource) parts.push("Private capture");
    return parts.length ? parts.join(" · ") : undefined;
  }

  function stepFor(ordered, selectedId, onSelect) {
    if (!selectedId || !ordered.length) return undefined;
    const index = ordered.findIndex((item) => item.id === selectedId);
    if (index < 0) return undefined;
    return {
      position: index + 1,
      total: ordered.length,
      previous: index > 0 ? () => onSelect(ordered[index - 1].id) : undefined,
      next: index < ordered.length - 1 ? () => onSelect(ordered[index + 1].id) : undefined,
    };
  }

  function CardInspector({
    card, target, roadmapName, canWrite, step, onBack, onClose, refresh,
    demandCount = 0, publishedState = null, onVote, voting = false,
  }) {
    const [section, setSection] = useState("overview");
    const [editing, setEditing] = useState(false);
    const [editTitle, setEditTitle] = useState(card.title);
    const [editDetails, setEditDetails] = useState(card.details);
    const [editColumn, setEditColumn] = useState(card.column);
    const [editorSource, setEditorSource] = useState(false);
    const [editorLinkOpen, setEditorLinkOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const inFlight = React.useRef(false);

    useEffect(() => {
      setEditTitle(card.title);
      setEditDetails(card.details);
      setEditColumn(card.column);
    }, [card.id, card.title, card.details, card.column]);

    async function perform(run) {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError("");
      try { await run(); }
      catch (reason) { setError(errorText(reason)); }
      finally { inFlight.current = false; setBusy(false); }
    }

    function saveEdit(event) {
      event?.preventDefault?.();
      if (!cleanTitle(editTitle)) { setError("Enter a title."); return; }
      void perform(async () => {
        await target.store.update(card.id, (latest) => {
          if (latest.title !== card.title || latest.details !== card.details || latest.column !== card.column)
            throw new Error("A teammate changed this card. Refresh to edit the latest version.");
          return { ...latest, title: cleanTitle(editTitle), details: cleanDetails(editDetails), column: editColumn };
        });
        await refresh();
        setEditing(false);
      });
    }

    const privateLink = target && card.privateSource ? target.origins.read(card.id) : undefined;
    const source = card.source ?? privateLink;
    const sourceName = source && target ? channelLabel(target.session, source.channel) : "";
    const needsTitle = !!target && card.privateSource && card.title === PRIVATE_TITLE;
    const canEmbedThread = !!(target?.session && card.work && HostThread);
    const totalRequests = demandCount || card.upvotes || 0;

    const header = h(ui.PanelHeader, {
      title: editing ? "Edit card" : columnName(card.column),
      lead: editing ? undefined : [
        h(ui.TonePill, { key: "stage", tone: columnTone(card.column), dot: true }, columnName(card.column)),
        step ? h(ui.IconButton, { key: "prev", label: "Previous card", glyph: "up", disabled: !step.previous, onClick: step.previous }) : null,
        step ? h(ui.IconButton, { key: "next", label: "Next card", glyph: "down", disabled: !step.next, onClick: step.next }) : null,
      ].filter(Boolean),
      navigation: onBack ? h(ui.IconButton, { label: "Back to roadmap", glyph: "back", large: true, onClick: onBack }) : null,
      actions: [
        canWrite && !editing ? h(ui.Button, { key: "edit", size: "sm", variant: "subtle", disabled: busy, onClick: () => { setSection("overview"); setEditing(true); } }, "Edit") : null,
        onClose ? h(ui.IconButton, { key: "close", label: "Close card", glyph: "x", onClick: onClose }) : null,
      ].filter(Boolean),
    });

    const subbar = !editing && canEmbedThread
      ? h(ui.Toolbar, { flush: true }, h(ui.Tabs, {
          label: "Card view", value: section,
          items: [{ value: "overview", label: "Overview" }, { value: "work", label: "Work chat" }],
          onChange: setSection,
        }))
      : null;

    if (editing) {
      const formBody = h(ui.PanelBody, null,
        h(ui.Stack, { as: "form", gap: 4, onSubmit: saveEdit },
          h(ui.Input, {
            "aria-label": "Title", placeholder: "Title", value: editTitle, maxLength: 160, autoFocus: true,
            onChange: (event) => setEditTitle(event.target.value),
          }),
          HostDocumentEditor
            ? h(ui.Stack, { gap: 2 },
                ui.Caption("Context (Markdown · Cmd+Enter to save)"),
                h(HostDocumentEditor, {
                  value: editDetails,
                  onChange: setEditDetails,
                  source: editorSource,
                  onSourceChange: setEditorSource,
                  linkOpen: editorLinkOpen,
                  onLinkOpenChange: setEditorLinkOpen,
                  editing: true,
                  disabled: busy,
                  maxLength: 1600,
                  onSave: saveEdit,
                  label: "Context",
                  placeholder: "Add context, links, or notes…",
                }))
            : h(ui.TextField, {
                label: "Context", optional: true, rows: 6, maxLength: 1600,
                value: editDetails, onChange: setEditDetails,
              }),
          h(ui.Tabs, {
            variant: "segmented", label: "Roadmap column", value: editColumn,
            items: COLUMNS.map(({ id, label, tone }) => ({ value: id, label, tone })),
            onChange: setEditColumn,
          }),
          error && ui.ErrorLine(error)));
      const editFooter = h(ui.DecisionBar, { status: busy ? ui.Status("Saving changes") : ui.Caption("Saved to #roadmap Canvas") },
        h(ui.Button, { key: "save", variant: "prominent", loading: busy, onClick: saveEdit }, "Save changes"),
        h(ui.Button, { key: "cancel", variant: "outline", disabled: busy, onClick: () => { setError(""); setEditing(false); } }, "Cancel"));
      return h(ui.Subview, { header, footer: editFooter }, formBody);
    }

    const workFooter = target
      ? h(ui.DecisionBar, {
          status: error
            ? ui.Line(error, { role: "alert", danger: true })
            : busy
              ? ui.Status("Updating card")
              : ui.Caption(needsTitle ? "Add a shareable title first" : "J/K navigate · 1–4 move · C new"),
        },
        h(ui.Button, {
          key: "work", variant: "prominent", size: "sm", loading: busy, disabled: (!canWrite || needsTitle) && !card.work,
          onClick: () => perform(async () => {
            const destination = canWrite ? await target.startWork(card) : card.work;
            await refresh();
            await target.open(destination);
          }),
        }, card.work ? "Open work chat" : "Start work chat"))
      : onVote
        ? h(ui.DecisionBar, {
            status: ui.Caption(
              card.upvotes > 0
                ? `${card.upvotes} ${card.upvotes === 1 ? "person" : "people"} following this item`
                : "Published Black 4 roadmap",
            ),
          },
          h(ui.TonePill, {
            key: "vote", tone: "cyan", size: "md", active: !!card.upvoted, loading: voting,
            onClick: () => onVote(card),
          }, card.upvoted ? `Following · ${card.upvotes ?? 1}` : `+1 · Follow${card.upvotes ? ` (${card.upvotes})` : ""}`))
        : null;

    if (section === "work" && canEmbedThread) {
      return h(ui.Subview, { header, footer: workFooter },
        subbar,
        h(ui.Fill, null, h(HostThread, {
          key: card.work.id,
          session: target.session,
          scope: target.session.scope,
          channelId: card.work.channel,
          channelName: (roadmapName || "roadmap").replace(/^#/, ""),
          messageId: card.work.id,
        })));
    }

    const demandPills = [
      totalRequests > 0 && h(ui.TonePill, { key: "req", tone: "cyan" }, `+${totalRequests} ${totalRequests === 1 ? "customer request" : "customer requests"}`),
      publishedState === "published" && h(ui.TonePill, { key: "pub", tone: "good" }, "Published to customers"),
      publishedState === "draft" && h(ui.TonePill, { key: "draft", tone: "amber" }, "Draft · Not published"),
      card.shippedAt && h(ui.TonePill, { key: "ship", tone: "good" }, `Shipped ${formatShortDate(card.shippedAt)}`),
    ].filter(Boolean);

    const overviewBody = h(ui.PanelBody, null,
      h(ui.Stack, { gap: 4 },
        ui.Title(card.title),
        canWrite && target && h(ui.Tabs, {
          variant: "segmented", label: "Roadmap column", value: card.column,
          items: COLUMNS.map(({ id, label, tone }) => ({ value: id, label, tone })),
          onChange: (column) => perform(async () => {
            if (card.column === column) return;
            await target.store.update(card.id, (current) => current.column === column ? current : { ...current, column });
            await refresh();
          }),
        }),
        demandPills.length > 0 && h(ui.ChipRow, null, ...demandPills),
        needsTitle && h(ui.Notice, { title: "Private capture" },
          ui.Note("Edit the card with a customer-safe title before publishing or starting a work chat.")),
        h(ui.ContextBox, { label: "Context" },
          card.details
            ? h(CardMarkdown, { content: card.details, session: target?.session })
            : ui.Note(canWrite ? "No context added yet. Select Edit to add details or links." : "No additional context.")),
        (source || target) && h(ui.ContextBox, { label: "Linked conversation", inset: false, padded: false },
          h(ui.Group, null,
            source && h(ui.Row, {
              title: privateLink ? "Private source" : (sourceName || "Source conversation"),
              description: privateLink ? "Stored only on this device" : "Original discussion thread in Buzz",
              trailing: h(ui.Button, {
                size: "sm", variant: "subtle", disabled: busy,
                onClick: () => perform(() => target.open(source)),
              }, "Open thread →"),
            }),
            target && h(ui.Row, {
              title: "Work chat",
              description: card.work ? `Active thread in ${roadmapName || "#roadmap"}` : "No work thread started yet",
              trailing: card.work && canEmbedThread
                ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => setSection("work") }, "View chat")
                : null,
            })))));

    return h(ui.Subview, { header, footer: workFooter }, subbar, overviewBody);
  }

  function CardsWorkspace({
    label, cards, session, canWrite, layout, query, columnFilter, onColumnFilter,
    selected, onSelect, onAddInColumn, onMoveCard, onVote, votingId, demandByRawId, publishedIds, detail,
  }) {
    const [dragId, setDragId] = useState(null);
    const [dropCol, setDropCol] = useState(null);
    const [dropBeforeId, setDropBeforeId] = useState(null);
    const matched = searchCards(cards, query);
    const counts = Object.fromEntries(COLUMNS.map(({ id }) => [id, 0]));
    for (const card of matched) counts[card.column] = (counts[card.column] ?? 0) + 1;

    if (layout === "list") {
      const visible = columnFilter === "all" ? matched : matched.filter((card) => card.column === columnFilter);
      const stageTabs = h(ui.Tabs, {
        label: "Filter by stage", value: columnFilter,
        items: [
          { value: "all", label: `All · ${matched.length}` },
          ...COLUMNS.map((col) => ({ value: col.id, label: `${col.label} · ${counts[col.id]}`, tone: col.tone })),
        ],
        onChange: onColumnFilter,
      });
      const tableCols = [
        {
          key: "title", label: "Card", wrap: true,
          render: (card) => {
            const summary = previewText(card.details);
            const clipped = summary.length > 110 ? `${summary.slice(0, 108).trimEnd()}…` : summary;
            return ui.Lines(
              ui.Strong(card.title),
              clipped
                ? ui.Caption(clipped)
                : card.privateSource ? ui.Caption("Private capture — edit to add a shareable title") : null,
            );
          },
        },
        {
          key: "column", label: "Stage", width: "6.25rem",
          render: (card) => h(ui.TonePill, { tone: columnTone(card.column), dot: true }, columnName(card.column)),
        },
        {
          key: "demand", label: "Demand", width: "5.25rem", numeric: true,
          render: (card) => {
            const count = demandByRawId?.get(card.id) ?? card.upvotes ?? 0;
            if (count <= 0) return ui.Caption("—");
            return h(ui.TonePill, { tone: "cyan", srSuffix: count === 1 ? "customer" : "customers" }, `+${count}`);
          },
        },
        {
          key: "chat", label: "Chat", width: "9.5rem",
          render: (card) => {
            if (card.source) return h(ui.TonePill, { tone: "neutral" }, channelLabel(session, card.source.channel) || "Source");
            if (card.work) return h(ui.TonePill, { tone: "teal" }, "Work chat");
            if (card.privateSource) return h(ui.TonePill, { tone: "violet" }, "Private");
            return ui.Caption("—");
          },
        },
        {
          key: "status", label: "Status", width: "6.75rem",
          render: (card) => {
            if (card.shippedAt) return h(ui.TonePill, { tone: "good" }, `Shipped ${formatShortDate(card.shippedAt)}`);
            if (publishedIds) return publishedIds.has(card.id)
              ? h(ui.TonePill, { tone: "good" }, "Published")
              : ui.Caption("Draft");
            return ui.Caption(card.column === "done" ? "Done" : "Active");
          },
        },
      ];
      const listContent = h(ui.Stack, { gap: 4 },
        stageTabs,
        visible.length
          ? h(ui.ContextBox, { inset: false, padded: false },
              h(ui.DataTable, {
                label, columns: tableCols, rows: visible, selectedId: selected,
                onSelect: (card) => onSelect(card.id),
                onActivate: (card) => onSelect(card.id),
              }))
          : h(ui.EmptyState, {
              glyph: "route",
              title: query ? "No matching cards" : "No cards in this stage",
              description: query ? "Try another keyword or clear the search filter." : "Add a card or pick another stage.",
              frame: "none",
            }));
      return h(ui.BoardWorkspace, { label, board: listContent, detail, showing: !!detail });
    }

    const canDrag = !!(canWrite && onMoveCard);
    const board = query && !matched.length
      ? h(ui.EmptyState, {
          glyph: "route",
          title: "No matching cards",
          description: "Try a different keyword or clear the search filter.",
          frame: "none",
        })
      : h(ui.BoardColumns, { label }, COLUMNS.map((column) => {
          const items = matched.filter((card) => card.column === column.id);
          return h(ui.BoardColumn, {
            key: column.id,
            label: column.label,
            tone: column.tone,
            glyph: column.glyph,
            count: items.length,
            dropActive: canDrag && dropCol === column.id && !dropBeforeId,
            onDragOver: canDrag ? (event) => {
              event.preventDefault();
              if (dropCol !== column.id) setDropCol(column.id);
              if (dropBeforeId !== null) setDropBeforeId(null);
            } : undefined,
            onDragLeave: canDrag ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setDropCol((prev) => prev === column.id ? null : prev);
              }
            } : undefined,
            onDrop: canDrag ? (event) => {
              event.preventDefault();
              const movedId = dragId || event.dataTransfer?.getData?.("text/plain");
              setDragId(null);
              setDropCol(null);
              setDropBeforeId(null);
              if (movedId) void onMoveCard(movedId, column.id, null);
            } : undefined,
            action: canWrite && onAddInColumn
              ? h(ui.IconButton, { label: `Add card to ${column.label}`, glyph: "plus", onClick: () => onAddInColumn(column.id) })
              : null,
          }, items.map((card, index) => {
            const demandCount = demandByRawId?.get(card.id) ?? 0;
            const isPrivateUntitled = !!(card.privateSource && card.title === PRIVATE_TITLE);
            let trailing = null;
            if (canDrag) {
              const menuItems = [
                ...COLUMNS.filter((c) => c.id !== card.column).map((c) => ({
                  label: `Move to ${c.label}`,
                  onSelect: () => onMoveCard(card.id, c.id, null),
                })),
                ...(index > 0 ? [{ label: "Move up", onSelect: () => onMoveCard(card.id, card.column, items[index - 1].id) }] : []),
                ...(index < items.length - 1 ? [{
                  label: "Move down",
                  onSelect: () => onMoveCard(card.id, card.column, items[index + 2]?.id ?? null),
                }] : []),
              ];
              trailing = h(ui.Menu, { label: `Actions for ${card.title}`, variant: "ghost", items: menuItems });
            } else if (onVote) {
              trailing = h(ui.TonePill, {
                tone: "cyan",
                active: !!card.upvoted,
                loading: votingId === card.id,
                "aria-label": card.upvoted ? `Remove vote from ${card.title}` : `Upvote ${card.title}`,
                onClick: () => onVote(card),
              }, card.upvotes ? `▲ +${card.upvotes}` : "+1");
            }
            return h(ui.BoardCard, {
              key: card.id,
              title: card.title,
              variant: isPrivateUntitled ? "private" : "default",
              summary: previewText(card.details) || (isPrivateUntitled ? "Captured from private thread · Needs customer-safe title before publish." : ""),
              meta: cardMeta(card, session, demandCount),
              trailing,
              selected: selected === card.id,
              draggable: canDrag,
              dropBefore: canDrag && dropBeforeId === card.id && dragId !== card.id,
              onDragStart: canDrag ? (event) => {
                setDragId(card.id);
                try { event.dataTransfer?.setData?.("text/plain", card.id); } catch {}
              } : undefined,
              onDragEnd: canDrag ? () => { setDragId(null); setDropCol(null); setDropBeforeId(null); } : undefined,
              onDragOver: canDrag ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (dropCol !== column.id) setDropCol(column.id);
                if (dropBeforeId !== card.id) setDropBeforeId(card.id);
              } : undefined,
              onDragLeave: canDrag ? () => {
                setDropBeforeId((prev) => prev === card.id ? null : prev);
              } : undefined,
              onDrop: canDrag ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                const movedId = dragId || event.dataTransfer?.getData?.("text/plain");
                setDragId(null);
                setDropCol(null);
                setDropBeforeId(null);
                if (movedId && movedId !== card.id) void onMoveCard(movedId, column.id, card.id);
              } : undefined,
              onOpen: () => onSelect(card.id),
            });
          }));
        }));

    return h(ui.BoardWorkspace, { label, board, detail, showing: !!detail });
  }

  function ShippedWorkspace({ cards, selected, onSelect, detail }) {
    const done = [...cards]
      .filter((card) => card.column === "done")
      .sort((a, b) => (b.shippedAt ?? "").localeCompare(a.shippedAt ?? ""));
    const list = done.length
      ? h(ui.ListGroup, { label: "Recently shipped", count: done.length, spaced: true },
          ...done.map((card) => h(ui.BoardCard, {
            key: card.id,
            eyebrow: [
              h(ui.TonePill, { key: "ship", tone: "good" }, card.shippedAt ? `Shipped ${formatShortDate(card.shippedAt)}` : "Shipped"),
              card.upvotes > 0 ? h(ui.TonePill, { key: "up", tone: "cyan" }, `+${card.upvotes}`) : null,
            ].filter(Boolean),
            title: card.title,
            summary: previewText(card.details),
            selected: selected === card.id,
            onOpen: () => onSelect(card.id),
          })))
      : h(ui.EmptyState, {
          glyph: "sparkles", title: "Nothing shipped yet",
          description: "Completed roadmap items will appear here as Black 4 ships them.",
          frame: "none",
        });
    const fallbackDetail = h(ui.EmptyState, {
      glyph: "sparkles", title: done.length ? "Choose a shipped item" : "Changelog empty",
      description: done.length ? "Select a shipped item to read what landed." : undefined,
      frame: "none",
    });
    return h(ui.Split, {
      label: "Shipped changelog", list, showing: !!detail,
      detail: (narrow) => (typeof detail === "function" ? detail(narrow) : detail) ?? fallbackDetail,
    });
  }

  function useCommunityRoster({ target, targetBusiness = null, businesses = [] }) {
    const [, setTick] = useState(0);
    const reader = getCommunityReader();
    const collected = collectCommunityRoster({ target, communityReader: reader, targetBusiness, businesses });
    const sessionKey = collected.sessions.length;

    useEffect(() => {
      for (const [session, missing] of collected.missingBySession) {
        if (!missing.length || typeof session.profiles?.ensure !== "function") continue;
        let seen = ensuredProfileKeys.get(session);
        if (!seen) { seen = new Set(); ensuredProfileKeys.set(session, seen); }
        const fresh = missing.filter((key) => !seen.has(key));
        if (!fresh.length) continue;
        for (const key of fresh) seen.add(key);
        try { Promise.resolve(session.profiles.ensure(fresh)).catch(() => {}); } catch {}
      }
      const offs = [];
      const bump = () => setTick((n) => n + 1);
      if (typeof reader?.subscribe === "function") {
        try { const off = reader.subscribe(bump); if (typeof off === "function") offs.push(off); } catch {}
      }
      for (const session of collected.sessions) {
        if (typeof session.profiles?.subscribe === "function") {
          try { const off = session.profiles.subscribe(bump); if (typeof off === "function") offs.push(off); } catch {}
        }
      }
      return () => { for (const off of offs) { try { off(); } catch {} } };
    }, [target, targetBusiness?.id, targetBusiness?.host, reader, sessionKey]);

    return collected;
  }

  function CustomerItemForm({
    title: heading, bridge, identity, businesses, defaultBusinessId, initial, target, onSaved, close, note, submitLabel = "Save ticket",
  }) {
    const isStaff = !!identity?.staff;
    const isEdit = !!initial?.id;
    const [businessId, setBusinessId] = useState(initial?.businessId || defaultBusinessId || businesses?.[0]?.id || "");
    const [title, setTitle] = useState(initial?.title ?? "");
    const [details, setDetails] = useState(initial?.details ?? "");
    const [stage, setStage] = useState(initial?.stage ?? "later");
    const [kind, setKind] = useState(initial?.kind ?? "task");
    const [waitingOn, setWaitingOn] = useState(initial?.waitingOn ?? "black4");
    const [ownerPubkey, setOwnerPubkey] = useState(initial?.ownerPubkey ?? "");
    const [ownerName, setOwnerName] = useState(initial?.ownerName ?? "");
    const [agentPubkey, setAgentPubkey] = useState(initial?.agentPubkey ?? "");
    const [agentName, setAgentName] = useState(initial?.agentName ?? "");
    const [workstream, setWorkstream] = useState(initial?.workstream ?? "");
    const [visibility, setVisibility] = useState(initial?.visibility ?? "shared");
    const [decisionOutcome, setDecisionOutcome] = useState(initial?.decisionOutcome ?? "");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const inFlight = React.useRef(false);

    const activeBiz = businesses?.find((b) => b.id === businessId) ?? null;
    const customerLabel = activeBiz?.name || "Customer";
    const rosterState = useCommunityRoster({ target, targetBusiness: activeBiz, businesses });
    const ownerSelect = buildAssigneeOptions(rosterState.humans, ownerPubkey, ownerName, { emptyLabel: "No human owner", fallbackPrefix: "Buzz user" });
    const agentGone = !!agentPubkey && (
      rosterState.archivedKeys.has(agentPubkey.toLowerCase())
      || (rosterState.hasBusinessSession && !rosterState.missingKeys.has(agentPubkey.toLowerCase()) && !rosterState.activeAgentKeys.has(agentPubkey.toLowerCase()))
    );
    const agentSelect = buildAssigneeOptions(rosterState.agents, agentPubkey, agentName, {
      emptyLabel: "No agent", fallbackPrefix: "Agent", dropMissing: agentGone,
    });
    const effectiveAgentPubkey = agentGone ? "" : agentPubkey;
    const effectiveAgentName = agentGone ? "" : agentName;

    async function submit(event) {
      event.preventDefault();
      if (inFlight.current) return;
      const trimmedTitle = cleanTitle(title);
      if (!businessId) { setError("Choose a business for this roadmap ticket."); return; }
      if (!trimmedTitle) { setError("Enter a title."); return; }
      inFlight.current = true;
      setSaving(true);
      setError("");
      try {
        const payload = {
          businessId,
          ...(isEdit ? { id: initial.id } : {}),
          title: trimmedTitle,
          details: cleanItemDetails(details),
          stage,
          kind,
          waitingOn: stage === "done" ? "none" : waitingOn,
          ownerName: ownerName.trim().slice(0, 120),
          ...(ownerPubkey || initial?.ownerPubkey ? { ownerPubkey } : {}),
          ...(effectiveAgentPubkey || initial?.agentPubkey || effectiveAgentName.trim() || initial?.agentName
            ? { agentPubkey: effectiveAgentPubkey, agentName: effectiveAgentName.trim().slice(0, 120) }
            : {}),
          workstream: workstream.trim().slice(0, 80),
          ...(isStaff ? { visibility } : {}),
          ...(kind === "decision" || stage === "done" || decisionOutcome.trim()
            ? { decisionOutcome: decisionOutcome.trim().slice(0, 1000) }
            : {}),
          ...(!isEdit && initial?.sourceUrl ? { sourceUrl: initial.sourceUrl } : {}),
        };
        const res = await bridge.call(identity, "save_roadmap_item", payload);
        await onSaved(res?.item ?? res);
      } catch (reason) {
        setError(errorText(reason));
      } finally {
        inFlight.current = false;
        setSaving(false);
      }
    }

    return h(Dialog, { title: heading, close: () => { if (!inFlight.current) close(); } },
      h(ui.Stack, { as: "form", gap: 4, onSubmit: submit },
        note && ui.Note(note),
        !isEdit && !defaultBusinessId && businesses?.length > 1 && h(ui.Pill, {
          label: "Customer",
          value: businessId,
          options: businesses.map((b) => ({ id: b.id, label: b.name })),
          onChange: setBusinessId,
          disabled: saving,
          placeholder: "Choose business",
        }),
        h(ui.Input, {
          "aria-label": "Title", placeholder: "Short summary of the decision, blocker, or request",
          value: title, maxLength: 160, autoFocus: true, disabled: saving,
          onChange: (event) => setTitle(event.target.value),
        }),
        h(ui.TextField, {
          label: "Details", optional: true, rows: 4, maxLength: 4000,
          placeholder: "Context, next steps, or links…",
          value: details, disabled: saving, onChange: setDetails,
        }),
        h(ui.Tabs, {
          variant: "segmented", label: "Stage", value: stage,
          items: COLUMNS.map(({ id, label, tone }) => ({ value: id, label, tone })),
          onChange: setStage,
        }),
        h(ui.Actions, null,
          h(ui.Pill, {
            label: "Type", value: kind,
            options: ITEM_KINDS.map((k) => ({ id: k.id, label: k.label })),
            onChange: setKind, disabled: saving,
          }),
          stage !== "done" && h(ui.Pill, {
            label: "Waiting on", value: waitingOn,
            options: [
              { id: "black4", label: "Waiting on Black 4" },
              { id: "customer", label: `Waiting on ${customerLabel}` },
              { id: "none", label: "Not waiting" },
            ],
            onChange: setWaitingOn, disabled: saving,
          }),
          isStaff && h(ui.Pill, {
            label: "Visibility", value: visibility,
            options: VISIBILITY_OPTIONS,
            onChange: setVisibility, disabled: saving,
          })),
        h(ui.Actions, null,
          h(ui.Pill, {
            label: "Human owner",
            value: ownerSelect.value,
            options: ownerSelect.options,
            disabled: saving,
            placeholder: "No human owner",
            onChange: (nextId) => {
              const resolved = ownerSelect.resolve(nextId);
              setOwnerPubkey(resolved.pubkey);
              setOwnerName(resolved.name);
            },
          }),
          h(ui.Pill, {
            label: "Agent",
            value: agentSelect.value,
            options: agentSelect.options,
            disabled: saving,
            placeholder: "No agent",
            onChange: (nextId) => {
              const resolved = agentSelect.resolve(nextId);
              setAgentPubkey(resolved.pubkey);
              setAgentName(resolved.name);
            },
          }),
          h(ui.Input, {
            "aria-label": "Workstream", placeholder: "Area e.g. CRM, Sales (optional)", value: workstream, maxLength: 80,
            width: "12rem", disabled: saving, onChange: (event) => setWorkstream(event.target.value),
          })),
        (kind === "decision" || stage === "done") && h(ui.TextField, {
          label: "Decision outcome", optional: true, rows: 2, maxLength: 1000,
          placeholder: "What was decided or resolved…",
          value: decisionOutcome, disabled: saving, onChange: setDecisionOutcome,
        }),
        error && ui.ErrorLine(error),
        h(ui.Actions, null,
          h(ui.Button, { variant: "prominent", type: "submit", loading: saving }, submitLabel),
          h(ui.Button, { variant: "outline", disabled: saving, onClick: close }, "Cancel"))));
  }

  function CustomerItemInspector({
    item, bridge, identity, businesses, showBusiness, canWrite, target, step, onBack, onClose, onMutated,
  }) {
    const [editing, setEditing] = useState(false);
    const [confirmArchive, setConfirmArchive] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const inFlight = React.useRef(false);

    useEffect(() => { setConfirmArchive(false); setError(""); }, [item.id]);

    const itemBusiness = businesses?.find((b) => b.id === item.businessId) ?? null;
    const rosterState = useCommunityRoster({ target, targetBusiness: itemBusiness, businesses });
    const humanOwner = resolveAssignee(item, rosterState, target?.viewer);
    const agentAssignee = resolveAgentAssignee(item, rosterState, itemBusiness?.host);
    const ownerSelect = buildAssigneeOptions(rosterState.humans, item.ownerPubkey, item.ownerName, { emptyLabel: "No human owner", fallbackPrefix: "Buzz user" });
    const agentSelect = buildAssigneeOptions(
      rosterState.agents,
      agentAssignee?.pubkey ?? "",
      agentAssignee?.name ?? "",
      { emptyLabel: "No agent", fallbackPrefix: "Agent", dropMissing: !agentAssignee },
    );

    async function patch(fields) {
      if (inFlight.current || !canWrite) return;
      inFlight.current = true;
      setBusy(true);
      setError("");
      try {
        const res = await bridge.call(identity, "save_roadmap_item", {
          businessId: item.businessId,
          id: item.id,
          ...fields,
        });
        await onMutated(res?.item ?? null, !!fields.archived);
      } catch (reason) {
        setError(errorText(reason));
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    }

    const buzzSource = parseBuzzMessageUrl(item.sourceUrl);
    const waitText = item.stage !== "done" ? waitingLabel(item.waitingOn, item.businessName) : "";

    const header = h(ui.PanelHeader, {
      title: columnName(item.stage),
      lead: [
        h(ui.TonePill, { key: "stage", tone: columnTone(item.stage), dot: true }, columnName(item.stage)),
        step ? h(ui.IconButton, { key: "prev", label: "Previous ticket", glyph: "up", disabled: !step.previous, onClick: step.previous }) : null,
        step ? h(ui.IconButton, { key: "next", label: "Next ticket", glyph: "down", disabled: !step.next, onClick: step.next }) : null,
      ].filter(Boolean),
      navigation: onBack ? h(ui.IconButton, { label: "Back to roadmap", glyph: "back", large: true, onClick: onBack }) : null,
      actions: [
        canWrite ? h(ui.Button, { key: "edit", size: "sm", variant: "subtle", disabled: busy, onClick: () => setEditing(true) }, "Edit") : null,
        onClose ? h(ui.IconButton, { key: "close", label: "Close ticket", glyph: "x", onClick: onClose }) : null,
      ].filter(Boolean),
    });

    const footer = canWrite
      ? h(ui.DecisionBar, {
          status: error
            ? ui.Line(error, { role: "alert", danger: true })
            : busy
              ? ui.Status("Saving")
              : ui.Caption("J/K navigate · 1–4 move · C new"),
        },
        confirmArchive
          ? [
              h(ui.Button, { key: "yes", size: "sm", variant: "prominent", loading: busy, onClick: () => void patch({ archived: true }) }, "Confirm archive"),
              h(ui.Button, { key: "no", size: "sm", variant: "outline", disabled: busy, onClick: () => setConfirmArchive(false) }, "Cancel"),
            ]
          : h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setConfirmArchive(true) }, "Archive"))
      : null;

    const chips = [
      showBusiness && h(ui.TonePill, { key: "biz", tone: "neutral" }, item.businessName),
      h(ui.TonePill, { key: "kind", tone: itemKindTone(item.kind) }, itemKindLabel(item.kind)),
      waitText && h(ui.TonePill, { key: "wait", tone: waitingTone(item.waitingOn), dot: true }, waitText),
      item.workstream && h(ui.TonePill, { key: "ws", tone: "neutral" }, item.workstream),
      item.visibility === "internal" && h(ui.TonePill, { key: "vis", tone: "violet" }, "Black 4 internal"),
      item.completedAt && h(ui.TonePill, { key: "done", tone: "good" }, `Done ${formatShortDate(item.completedAt)}`),
    ].filter(Boolean);

    const body = h(ui.PanelBody, null,
      h(ui.Stack, { gap: 4 },
        ui.Title(item.title),
        canWrite && h(ui.Tabs, {
          variant: "segmented", label: "Stage", value: item.stage,
          items: COLUMNS.map(({ id, label, tone }) => ({ value: id, label, tone })),
          onChange: (next) => {
            if (next === item.stage) return;
            void patch({ stage: next, ...(next === "done" ? { waitingOn: "none" } : {}) });
          },
        }),
        chips.length > 0 && h(ui.ChipRow, null, ...chips),
        canWrite
          ? h(ui.Actions, null,
              item.stage !== "done" && h(ui.Pill, {
                label: "Waiting on", value: item.waitingOn,
                options: [
                  { id: "black4", label: "Waiting on Black 4" },
                  { id: "customer", label: `Waiting on ${item.businessName}` },
                  { id: "none", label: "Not waiting" },
                ],
                disabled: busy,
                onChange: (next) => { if (next !== item.waitingOn) void patch({ waitingOn: next }); },
              }),
              humanOwner && h(ui.Avatar, {
                name: humanOwner.name, picture: humanOwner.picture, size: "tiny", shape: "circle",
                label: `Human owner: ${humanOwner.name}`,
              }),
              h(ui.Pill, {
                label: "Human owner",
                value: ownerSelect.value,
                options: ownerSelect.options,
                disabled: busy,
                placeholder: "No human owner",
                onChange: (nextId) => {
                  if (nextId === ownerSelect.value) return;
                  const resolved = ownerSelect.resolve(nextId);
                  void patch({ ownerPubkey: resolved.pubkey, ownerName: resolved.name });
                },
              }),
              agentAssignee && h(ui.Avatar, {
                name: agentAssignee.name, picture: agentAssignee.picture, size: "tiny", shape: "squircle",
                label: `Assigned agent: ${agentAssignee.name}`,
              }),
              h(ui.Pill, {
                label: "Agent",
                value: agentSelect.value,
                options: agentSelect.options,
                disabled: busy,
                placeholder: "No agent",
                onChange: (nextId) => {
                  if (nextId === agentSelect.value) return;
                  const resolved = agentSelect.resolve(nextId);
                  void patch({ agentPubkey: resolved.pubkey, agentName: resolved.name });
                },
              }))
          : (humanOwner || agentAssignee) && h(ui.Actions, null,
              humanOwner && h(ui.AvatarCell, {
                avatar: h(ui.Avatar, { name: humanOwner.name, picture: humanOwner.picture, size: "tiny", shape: "circle" }),
              }, ui.Caption(`Owner: ${humanOwner.isViewer ? `${humanOwner.name} (You)` : humanOwner.name}`)),
              agentAssignee && h(ui.AvatarCell, {
                avatar: h(ui.Avatar, { name: agentAssignee.name, picture: agentAssignee.picture, size: "tiny", shape: "squircle" }),
              }, ui.Caption(`Agent: ${agentAssignee.name}`))),
        h(ui.ContextBox, { label: "Details" },
          item.details
            ? h(CardMarkdown, { content: item.details, session: target?.session })
            : ui.Note(canWrite ? "No details yet. Select Edit to add context or next steps." : "No additional details.")),
        item.decisionOutcome && h(ui.ContextBox, { label: "Decision outcome" },
          h(CardMarkdown, { content: item.decisionOutcome, session: target?.session })),
        buzzSource && target && h(ui.ContextBox, { label: "Source conversation", inset: false, padded: false },
          h(ui.Group, null,
            h(ui.Row, {
              title: channelLabel(target.session, buzzSource.channel) || "Source thread",
              description: "Original Buzz conversation",
              trailing: h(ui.Button, {
                size: "sm", variant: "subtle",
                onClick: () => { void target.open(buzzSource).catch((reason) => setError(errorText(reason))); },
              }, "Open thread →"),
            }))),
        ui.Caption([
          item.createdByAgent ? `Added by ${item.createdByAgent} (${item.createdBy})` : `Added by ${item.createdBy}`,
          item.updatedAt ? `Updated ${formatShortDate(item.updatedAt)}` : "",
        ].filter(Boolean).join(" · "))));

    return h(React.Fragment, null,
      h(ui.Subview, { header, footer }, body),
      editing && h(CustomerItemForm, {
        title: "Edit roadmap ticket",
        bridge, identity, businesses, target,
        defaultBusinessId: item.businessId,
        initial: item,
        submitLabel: "Save changes",
        close: () => setEditing(false),
        async onSaved(saved) { setEditing(false); await onMutated(saved, false); },
      }));
  }

  function CustomerRoadmapBoard({
    bridge, identity, target, panel = false, isBlack4Community, activeBusiness, businesses, navTabs, tab, onTab,
  }) {
    const isStaff = !!identity?.staff;
    const isPortfolio = isStaff && isBlack4Community;
    const canWrite = canWriteCustomerRoadmap(bridge);
    const [businessFilter, setBusinessFilter] = useState("all");
    const [quickFilter, setQuickFilter] = useState("all");
    const [layout, setLayout] = useState("board");
    const [columnFilter, setColumnFilter] = useState("all");
    const [query, setQuery] = useState("");
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [selected, setSelected] = useState(null);
    const [addingStage, setAddingStage] = useState(null);
    const [dragId, setDragId] = useState(null);
    const [dropCol, setDropCol] = useState(null);
    const [dropBeforeId, setDropBeforeId] = useState(null);
    const [loadingMore, setLoadingMore] = useState(false);
    const searchRef = React.useRef(null);
    const sequence = React.useRef(0);
    const pageSize = React.useRef({});

    const scopedBusinessId = isPortfolio
      ? (businessFilter === "all" ? undefined : businessFilter)
      : activeBusiness?.id;
    const scopedBusiness = scopedBusinessId
      ? (businesses.find((b) => b.id === scopedBusinessId) ?? activeBusiness)
      : null;
    const rosterState = useCommunityRoster({ target, targetBusiness: scopedBusiness, businesses });
    const hostByBusinessId = new Map((businesses ?? []).map((b) => [b.id, b.host]));
    const agentFor = (item) => resolveAgentAssignee(item, rosterState, hostByBusinessId.get(item.businessId) || scopedBusiness?.host || "");
    const viewerKey = typeof target?.viewer === "string" && HEX.test(target.viewer.toLowerCase())
      ? target.viewer.toLowerCase()
      : null;

    const buildArgs = React.useCallback((offset = 0, limit = ROADMAP_PAGE) => ({
      ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
      ...(quickFilter === "mine" && viewerKey ? { ownerPubkey: viewerKey } : {}),
      ...(quickFilter === "waiting_black4" ? { waitingOn: "black4" } : {}),
      ...(quickFilter === "waiting_customer" ? { waitingOn: "customer" } : {}),
      ...(quickFilter === "decisions" ? { kind: "decision" } : {}),
      ...(quickFilter === "blockers" ? { kind: "blocker" } : {}),
      ...(quickFilter === "internal" && isStaff ? { visibility: "internal" } : {}),
      ...(query.trim() ? { query: query.trim() } : {}),
      limit,
      offset,
    }), [scopedBusinessId, quickFilter, viewerKey, isStaff, query]);

    const refresh = React.useCallback(async () => {
      if (!identity || (!isPortfolio && !scopedBusinessId)) return;
      const attempt = ++sequence.current;
      try {
        const res = await readRoadmapPage((offset, limit) => bridge.call(identity, "list_roadmap_items", buildArgs(offset, limit)), 0, pageSize.current);
        if (attempt === sequence.current) {
          setData(res);
          setError("");
        }
      } catch (reason) {
        if (attempt === sequence.current) setError(errorText(reason));
      }
    }, [bridge, identity, isPortfolio, scopedBusinessId, buildArgs]);

    useEffect(() => {
      const timer = setTimeout(() => { void refresh(); }, query ? 180 : 0);
      return () => { clearTimeout(timer); ++sequence.current; };
    }, [refresh, query]);

    useEffect(() => {
      if (!identity || (!isPortfolio && !scopedBusinessId)) return;
      const timer = setInterval(() => {
        if (typeof document === "undefined" || document.visibilityState !== "hidden") void refresh();
      }, 20000);
      return () => clearInterval(timer);
    }, [identity, isPortfolio, scopedBusinessId, refresh]);

    const loadMore = async () => {
      if (!data?.hasMore || loadingMore || !identity) return;
      setLoadingMore(true);
      try {
        const next = await readRoadmapPage((offset, limit) => bridge.call(identity, "list_roadmap_items", buildArgs(offset, limit)), data.items.length, pageSize.current);
        setData((prev) => prev ? {
          ...next,
          items: [...prev.items, ...(next.items ?? []).filter((row) => !prev.items.some((e) => e.id === row.id))],
        } : next);
      } catch (reason) {
        setError(errorText(reason));
      } finally {
        setLoadingMore(false);
      }
    };

    const items = data?.items ?? [];
    const counts = data?.counts;
    const ordered = COLUMNS.flatMap((col) => items.filter((item) => item.stage === col.id));
    const effectiveSelected = !panel && layout === "list"
      ? (selected && ordered.some((item) => item.id === selected) ? selected : ordered[0]?.id ?? null)
      : selected;
    const current = items.find((item) => item.id === effectiveSelected) ?? null;
    const step = stepFor(ordered, effectiveSelected, setSelected);
    // Order within a column only when the board shows every ticket of one
    // business: a search, quick filter or unloaded page hides tickets whose
    // positions a reorder would have to step around.
    const canReorder = canWrite && !query.trim() && quickFilter === "all" && !data?.hasMore
      && items.length > 0 && items.every((item) => item.businessId === items[0].businessId);

    const handleReorder = React.useCallback(async (item, nextStage, beforeId) => {
      if (!canWrite || !item) return;
      const column = items.filter((row) => row.stage === nextStage);
      const moves = canReorder ? planRoadmapOrder(column, item, beforeId) : [];
      const stageChange = item.stage !== nextStage;
      if (!moves.length && !stageChange) return;
      if (stageChange && !moves.some((move) => move.id === item.id)) moves.push({ id: item.id });
      const stageFields = stageChange ? { stage: nextStage, ...(nextStage === "done" ? { waitingOn: "none" } : {}) } : {};
      const planned = new Map(moves.map((move) => [move.id, move.position]));
      const rank = (row) => COLUMNS.findIndex((col) => col.id === row.stage);
      setData((prev) => prev ? {
        ...prev,
        items: prev.items
          .map((row) => !planned.has(row.id) ? row : {
            ...row,
            // A stage change the server places sits last until the refresh.
            position: planned.get(row.id) ?? Number.MAX_SAFE_INTEGER,
            ...(row.id === item.id ? stageFields : {}),
          })
          .sort((a, b) => rank(a) - rank(b) || a.position - b.position),
      } : prev);
      try {
        for (const move of moves) {
          await bridge.call(identity, "save_roadmap_item", {
            businessId: item.businessId,
            id: move.id,
            ...(move.position === undefined ? {} : { position: move.position }),
            ...(move.id === item.id ? stageFields : {}),
          });
        }
        await refresh();
      } catch (reason) {
        setError(errorText(reason));
        await refresh();
      }
    }, [canWrite, canReorder, items, bridge, identity, refresh]);

    const handleMove = React.useCallback(async (item, nextStage) => {
      if (!canWrite || !item || item.stage === nextStage) return;
      setData((prev) => prev ? {
        ...prev,
        items: prev.items.map((row) => row.id === item.id ? {
          ...row, stage: nextStage, ...(nextStage === "done" ? { waitingOn: "none" } : {}),
        } : row),
      } : prev);
      try {
        await bridge.call(identity, "save_roadmap_item", {
          businessId: item.businessId,
          id: item.id,
          stage: nextStage,
          ...(nextStage === "done" ? { waitingOn: "none" } : {}),
        });
        await refresh();
      } catch (reason) {
        setError(errorText(reason));
        await refresh();
      }
    }, [canWrite, bridge, identity, refresh]);

    useEffect(() => {
      if (panel) return;
      boardCommands = {
        modalOpen: !!addingStage,
        next: ordered.length ? () => {
          const idx = ordered.findIndex((c) => c.id === effectiveSelected);
          setSelected(ordered[Math.min(idx + 1, ordered.length - 1)].id);
        } : undefined,
        previous: ordered.length ? () => {
          const idx = ordered.findIndex((c) => c.id === effectiveSelected);
          setSelected(ordered[idx <= 0 ? 0 : idx - 1].id);
        } : undefined,
        focusSearch: () => searchRef.current?.focus?.(),
        newCard: canWrite ? () => setAddingStage("later") : undefined,
        moveSelected: canWrite && current ? (stage) => { void handleMove(current, stage); } : undefined,
        closeInspector: layout === "board" && selected ? () => setSelected(null) : undefined,
      };
      return () => { boardCommands = {}; };
    });

    const boardTitle = isPortfolio
      ? (scopedBusiness ? `${scopedBusiness.name} Roadmap` : "Customer Roadmaps")
      : (activeBusiness ? `${activeBusiness.name} Roadmap` : "Customer Roadmap");
    const customerFilterLabel = scopedBusiness ? `Waiting on ${scopedBusiness.name}` : "Waiting on customer";
    const waitB4Count = counts?.waitingOnBlack4 ?? 0;

    const filterItems = [
      { value: "all", label: "All" },
      ...(viewerKey ? [{ value: "mine", label: "Assigned to me" }] : []),
      { value: "waiting_black4", label: waitB4Count > 0 ? `Waiting on Black 4 · ${waitB4Count}` : "Waiting on Black 4" },
      { value: "waiting_customer", label: counts?.waitingOnCustomer ? `${customerFilterLabel} · ${counts.waitingOnCustomer}` : customerFilterLabel },
      { value: "decisions", label: counts?.decisions ? `Decisions · ${counts.decisions}` : "Decisions" },
      { value: "blockers", label: counts?.blockers ? `Blockers · ${counts.blockers}` : "Blockers" },
      ...(isStaff ? [{ value: "internal", label: "Internal" }] : []),
    ];

    const showBizPill = isPortfolio && !scopedBusinessId;
    const itemPills = (item) => {
      const pills = [];
      const humanOwner = resolveAssignee(item, rosterState, viewerKey);
      const agentAssignee = agentFor(item);
      if (showBizPill) pills.push(h(ui.TonePill, { key: "biz", tone: "neutral" }, item.businessName));
      if (item.kind !== "task") pills.push(h(ui.TonePill, { key: "kind", tone: itemKindTone(item.kind) }, itemKindLabel(item.kind)));
      if (item.stage !== "done" && item.waitingOn !== "none") {
        pills.push(h(ui.TonePill, { key: "wait", tone: waitingTone(item.waitingOn), dot: true }, waitingLabel(item.waitingOn, showBizPill ? "" : item.businessName)));
      }
      if (humanOwner) {
        pills.push(h(ui.TonePill, { key: "owner", tone: humanOwner.isViewer ? "cyan" : "neutral" }, humanOwner.name));
      }
      if (agentAssignee) {
        pills.push(h(ui.TonePill, { key: "agent", tone: "teal" }, agentAssignee.name));
      }
      if (item.workstream) pills.push(h(ui.TonePill, { key: "ws", tone: "neutral" }, item.workstream));
      if (item.visibility === "internal") pills.push(h(ui.TonePill, { key: "int", tone: "violet" }, "Internal"));
      return pills.length ? pills : undefined;
    };

    const detail = current ? (narrow) => h(CustomerItemInspector, {
      key: current.id,
      item: current,
      bridge, identity, businesses,
      showBusiness: isPortfolio,
      canWrite,
      target,
      step,
      onBack: narrow ? () => setSelected(null) : undefined,
      onClose: !narrow && layout === "board" ? () => setSelected(null) : undefined,
      async onMutated(saved, archived) {
        if (archived) setSelected(null);
        else if (saved?.id) setSelected(saved.id);
        await refresh();
      },
    }) : null;

    if (panel) {
      if (current) {
        return h(ui.Surface, { label: boardTitle }, detail(true));
      }
      const panelHeader = h(ui.PanelHeader, {
        title: boardTitle, glyph: "route",
        actions: [
          h(ui.Button, { key: "full", size: "sm", variant: "outline", onClick: openBoard }, "Full board"),
          h(ui.IconButton, { key: "refresh", label: "Refresh roadmap", glyph: "refresh", onClick: refresh }),
          canWrite && h(ui.IconButton, { key: "add", label: "New roadmap ticket", glyph: "plus", onClick: () => setAddingStage("later") }),
        ].filter(Boolean),
      });
      const panelToolbar = h(ui.Toolbar, null,
        h(ui.SearchField, { label: "Search roadmap", placeholder: "Search roadmap…", value: query, onChange: setQuery, width: "100%" }),
        h(ui.Tabs, {
          label: "Filter by stage", value: columnFilter,
          items: [{ value: "all", label: "All" }, ...COLUMNS.map((c) => ({ value: c.id, label: c.label, tone: c.tone }))],
          onChange: setColumnFilter,
        }));
      const visibleCols = columnFilter === "all" ? COLUMNS : COLUMNS.filter((c) => c.id === columnFilter);
      const groups = visibleCols.map((col) => ({ ...col, rows: items.filter((item) => item.stage === col.id) })).filter((g) => g.rows.length > 0);
      const panelBody = error && !data
        ? h(ui.Failure, { message: error, retry: refresh })
        : !data
          ? h(ui.Skeleton, { layout: "list" })
          : groups.length
            ? h(ui.Stack, { gap: 4 }, ...groups.map((group) =>
                h(ui.ListGroup, { key: group.id, label: group.label, count: group.rows.length },
                  ...group.rows.map((item) => {
                    const humanOwner = resolveAssignee(item, rosterState, viewerKey);
                    const agentAssignee = agentFor(item);
                    return h(ui.SelectRow, {
                      key: item.id,
                      title: item.title,
                      subtitle: previewText(item.details),
                      avatar: humanOwner
                        ? h(ui.Avatar, { name: humanOwner.name, picture: humanOwner.picture, size: "tiny", shape: "circle" })
                        : agentAssignee
                          ? h(ui.Avatar, { name: agentAssignee.name, picture: agentAssignee.picture, size: "tiny", shape: "squircle" })
                          : undefined,
                      // Under the title, where they wrap: beside it they left a long title no room.
                      chips: [
                        showBizPill ? item.businessName : "",
                        item.kind !== "task" ? itemKindLabel(item.kind) : "",
                        item.stage !== "done" && item.waitingOn !== "none" ? waitingLabel(item.waitingOn, "") : "",
                        humanOwner ? humanOwner.name : "",
                        agentAssignee ? agentAssignee.name : "",
                      ].filter(Boolean).map((label) => ({ label })),
                      onOpen: () => setSelected(item.id),
                    });
                  }))))
            : h(ui.EmptyState, { glyph: "route", title: query ? "No matching tickets" : "No roadmap tickets yet", frame: "none" });
      return h(ui.Surface, { label: boardTitle },
        h(ui.Subview, { header: panelHeader }, panelToolbar, h(ui.PanelBody, null, panelBody)),
        addingStage && canWrite && h(CustomerItemForm, {
          title: "New roadmap ticket", bridge, identity, businesses, target,
          defaultBusinessId: scopedBusinessId,
          initial: { stage: addingStage },
          close: () => setAddingStage(null),
          async onSaved(saved) { setAddingStage(null); if (saved?.id) setSelected(saved.id); await refresh(); },
        }));
    }

    const header = h(ui.PanelHeader, {
      // The tab below says whose it is, and the columns carry their own counts: only a wait is worth a pill.
      title: navTabs ? "Roadmap" : boardTitle, glyph: "route",
      meta: data && waitB4Count > 0 ? h(ui.TonePill, { tone: "amber", dot: true }, `${waitB4Count} waiting on Black 4`) : null,
      actions: [
        h(ui.Tabs, {
          key: "layout", variant: "segmented", label: "View layout", value: layout,
          items: [{ value: "board", label: "Board" }, { value: "list", label: "List" }],
          onChange: setLayout,
        }),
        h(ui.IconButton, { key: "refresh", label: "Refresh roadmap", glyph: "refresh", onClick: refresh }),
        canWrite && h(ui.Button, { key: "add", size: "sm", variant: "prominent", onClick: () => setAddingStage("later") }, "New ticket"),
      ].filter(Boolean),
    });

    const toolbar = h(ui.Toolbar, {
      flush: true,
      trailing: [
        isPortfolio && businesses.length > 0 && h(ui.Pill, {
          key: "biz", label: "Customer", value: businessFilter,
          options: [{ id: "all", label: "All customers" }, ...businesses.map((b) => ({ id: b.id, label: b.name }))],
          onChange: (next) => { setBusinessFilter(next); setSelected(null); },
        }),
        h(ui.FilterPills, {
          key: "filter", label: "Quick filter", value: quickFilter,
          items: filterItems, onChange: setQuickFilter,
        }),
        h(ui.SearchField, {
          key: "search", inputRef: searchRef, label: "Search roadmap", placeholder: "Search tickets…",
          value: query, onChange: setQuery, shortcut: "/",
        }),
      ].filter(Boolean),
    }, navTabs ? h(ui.Tabs, { label: "Roadmap view", value: tab, items: navTabs, onChange: onTab }) : null);

    let body;
    if (!identity) {
      body = h(ui.PanelBody, null, h(ui.EmptyState, {
        glyph: "route", title: "Sign in to Black 4",
        description: "Sign in to view and manage this roadmap.",
        frame: "none", action: h(bridge.SignInPrompt),
      }));
    } else if (!isPortfolio && !scopedBusinessId) {
      body = h(ui.PanelBody, null, h(ui.EmptyState, {
        glyph: "route", title: "Community not linked to a business",
        description: "Link this Buzz community to a business in Black 4 to use its customer roadmap.",
        frame: "none",
      }));
    } else if (error && !data) {
      body = h(ui.PanelBody, null, h(ui.Failure, { message: error, retry: refresh }));
    } else if (!data) {
      body = h(ui.Skeleton, { layout: layout === "board" ? "board" : "list" });
    } else if (layout === "list") {
      const visible = columnFilter === "all" ? items : items.filter((item) => item.stage === columnFilter);
      const stageCounts = Object.fromEntries(COLUMNS.map(({ id }) => [id, items.filter((i) => i.stage === id).length]));
      const tableCols = [
        ...(showBizPill ? [{
          key: "business", label: "Customer", width: "9.5rem",
          render: (item) => ui.Strong(item.businessName),
        }] : []),
        {
          key: "title", label: "Ticket", wrap: true,
          render: (item) => {
            const summary = previewText(item.details);
            const clipped = summary.length > 100 ? `${summary.slice(0, 98).trimEnd()}…` : summary;
            return ui.Lines(ui.Strong(item.title), clipped ? ui.Caption(clipped) : null);
          },
        },
        {
          key: "stage", label: "Stage", width: "6rem",
          render: (item) => h(ui.TonePill, { tone: columnTone(item.stage), dot: true }, columnName(item.stage)),
        },
        {
          key: "kind", label: "Type", width: "6.5rem",
          render: (item) => h(ui.TonePill, { tone: itemKindTone(item.kind) }, itemKindLabel(item.kind)),
        },
        {
          key: "waiting", label: "Waiting on", width: "9.5rem",
          render: (item) => item.stage !== "done" && item.waitingOn !== "none"
            ? h(ui.TonePill, { tone: waitingTone(item.waitingOn), dot: true }, item.waitingOn === "black4" ? "Black 4" : item.businessName)
            : ui.Caption("—"),
        },
        {
          key: "owner", label: "Owner & agent", width: "11rem",
          render: (item) => {
            const humanOwner = resolveAssignee(item, rosterState, viewerKey);
            const agentAssignee = agentFor(item);
            if (!humanOwner && !agentAssignee) return ui.Caption("—");
            return ui.Lines(
              humanOwner
                ? h(ui.AvatarCell, {
                    avatar: h(ui.Avatar, { name: humanOwner.name, picture: humanOwner.picture, size: "tiny", shape: "circle" }),
                  }, ui.Caption(humanOwner.isViewer ? `${humanOwner.name} (You)` : humanOwner.name))
                : null,
              agentAssignee
                ? h(ui.AvatarCell, {
                    avatar: h(ui.Avatar, { name: agentAssignee.name, picture: agentAssignee.picture, size: "tiny", shape: "squircle" }),
                  }, ui.Caption(agentAssignee.name))
                : null,
            );
          },
        },
      ];
      const listContent = h(ui.Stack, { gap: 4 },
        h(ui.Tabs, {
          label: "Filter by stage", value: columnFilter,
          items: [
            { value: "all", label: `All · ${items.length}` },
            ...COLUMNS.map((col) => ({ value: col.id, label: `${col.label} · ${stageCounts[col.id]}`, tone: col.tone })),
          ],
          onChange: setColumnFilter,
        }),
        visible.length
          ? h(ui.ContextBox, { inset: false, padded: false },
              h(ui.DataTable, {
                label: boardTitle, columns: tableCols, rows: visible, selectedId: effectiveSelected,
                onSelect: (item) => setSelected(item.id),
                onActivate: (item) => setSelected(item.id),
              }))
          : h(ui.EmptyState, {
              glyph: "route",
              title: query || quickFilter !== "all" ? "No matching tickets" : "No tickets yet",
              description: query || quickFilter !== "all"
                ? "Try clearing your search or filter."
                : "Ask an agent to add something to the roadmap or click + New ticket.",
              frame: "none",
            }),
        data.hasMore && h(ui.Actions, null,
          h(ui.Button, { size: "sm", variant: "outline", loading: loadingMore, onClick: loadMore }, `Load more (${items.length} of ${data.total})`)));
      body = h(ui.BoardWorkspace, { label: boardTitle, board: listContent, detail, showing: !!detail });
    } else {
      const board = (query || quickFilter !== "all") && !items.length
        ? h(ui.EmptyState, {
            glyph: "route", title: "No matching tickets",
            description: "Try another keyword or switch filters.",
            frame: "none",
          })
        : h(ui.Stack, { gap: 4 },
            h(ui.BoardColumns, { label: boardTitle }, COLUMNS.map((column) => {
              const colItems = items.filter((item) => item.stage === column.id);
              return h(ui.BoardColumn, {
                key: column.id,
                label: column.label,
                tone: column.tone,
                glyph: column.glyph,
                count: colItems.length,
                dropActive: canWrite && dropCol === column.id && !dropBeforeId,
                onDragOver: canWrite ? (event) => {
                  event.preventDefault();
                  if (dropCol !== column.id) setDropCol(column.id);
                  if (dropBeforeId !== null) setDropBeforeId(null);
                } : undefined,
                onDragLeave: canWrite ? (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDropCol((prev) => prev === column.id ? null : prev); } : undefined,
                onDrop: canWrite ? (event) => {
                  event.preventDefault();
                  const movedId = dragId || event.dataTransfer?.getData?.("text/plain");
                  setDragId(null);
                  setDropCol(null);
                  setDropBeforeId(null);
                  const moved = items.find((i) => i.id === movedId);
                  if (moved) void handleReorder(moved, column.id, null);
                } : undefined,
                action: canWrite
                  ? h(ui.IconButton, { label: `Add ticket to ${column.label}`, glyph: "plus", onClick: () => setAddingStage(column.id) })
                  : null,
              }, colItems.map((item, index) => {
                const menuItems = canWrite ? [
                  ...COLUMNS.filter((c) => c.id !== item.stage).map((c) => ({
                    label: `Move to ${c.label}`,
                    onSelect: () => handleMove(item, c.id),
                  })),
                  ...(canReorder && index > 0 ? [
                    { label: "Move to top", onSelect: () => handleReorder(item, item.stage, colItems[0].id) },
                    { label: "Move up", onSelect: () => handleReorder(item, item.stage, colItems[index - 1].id) },
                  ] : []),
                  ...(canReorder && index < colItems.length - 1 ? [
                    { label: "Move down", onSelect: () => handleReorder(item, item.stage, colItems[index + 2]?.id ?? null) },
                    { label: "Move to bottom", onSelect: () => handleReorder(item, item.stage, null) },
                  ] : []),
                ] : [];
                return h(ui.BoardCard, {
                  key: item.id,
                  title: item.title,
                  summary: previewText(item.details) || (item.decisionOutcome ? `Decision: ${previewText(item.decisionOutcome)}` : ""),
                  meta: itemPills(item),
                  trailing: canWrite ? h(ui.Menu, { label: `Actions for ${item.title}`, variant: "ghost", items: menuItems }) : null,
                  selected: effectiveSelected === item.id,
                  draggable: canWrite,
                  dropBefore: canReorder && dropBeforeId === item.id && dragId !== item.id,
                  onDragStart: canWrite ? (event) => {
                    setDragId(item.id);
                    try { event.dataTransfer?.setData?.("text/plain", item.id); } catch {}
                  } : undefined,
                  onDragEnd: canWrite ? () => { setDragId(null); setDropCol(null); setDropBeforeId(null); } : undefined,
                  onDragOver: canReorder ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (dropCol !== column.id) setDropCol(column.id);
                    if (dropBeforeId !== item.id) setDropBeforeId(item.id);
                  } : undefined,
                  onDragLeave: canReorder ? () => { setDropBeforeId((prev) => prev === item.id ? null : prev); } : undefined,
                  onDrop: canReorder ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const movedId = dragId || event.dataTransfer?.getData?.("text/plain");
                    setDragId(null);
                    setDropCol(null);
                    setDropBeforeId(null);
                    const moved = items.find((i) => i.id === movedId);
                    if (moved && moved.id !== item.id) void handleReorder(moved, column.id, item.id);
                  } : undefined,
                  onOpen: () => setSelected(item.id),
                });
              }));
            })),
            data.hasMore && h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "outline", loading: loadingMore, onClick: loadMore }, `Load more (${items.length} of ${data.total})`)));
      body = h(ui.BoardWorkspace, { label: boardTitle, board, detail, showing: !!detail });
    }

    return h(ui.Page, {
      label: boardTitle, fill: true, header,
      onFocus: () => { boardFocused = true; },
      onBlur: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) boardFocused = false; },
    },
      toolbar,
      error && data && ui.ErrorLine(error),
      body,
      addingStage && canWrite && h(CustomerItemForm, {
        title: "New roadmap ticket",
        bridge, identity, businesses, target,
        defaultBusinessId: scopedBusinessId,
        initial: { stage: addingStage },
        close: () => setAddingStage(null),
        async onSaved(saved) { setAddingStage(null); if (saved?.id) setSelected(saved.id); await refresh(); },
      }));
  }

  function ProductBoard({ bridge, identity, navTabs, tab, onTab }) {
    const engagement = hasEngagement(bridge);
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [layout, setLayout] = useState("board");
    const [query, setQuery] = useState("");
    const [columnFilter, setColumnFilter] = useState("all");
    const [selected, setSelected] = useState(null);
    const [votingId, setVotingId] = useState(null);
    const searchRef = React.useRef(null);
    const sequence = React.useRef(0);
    const refresh = React.useCallback(async () => {
      if (!identity) return;
      const attempt = ++sequence.current;
      try {
        const board = await loadProductBoard(bridge, identity, { force: true });
        if (attempt === sequence.current) {
          setData(board);
          setError("");
          const followed = (board?.cards ?? []).filter((card) => card.upvoted);
          notifyShippedItems(identity.generation, followed);
        }
      } catch (reason) {
        if (attempt === sequence.current) setError(errorText(reason));
      }
    }, [bridge, identity]);
    useEffect(() => { void refresh(); return () => { ++sequence.current; }; }, [refresh]);

    const cards = data?.cards ?? [];
    const matched = searchCards(cards, query, layout === "list" && columnFilter !== "all" ? columnFilter : undefined);
    const ordered = layout === "shipped"
      ? [...matched].filter((card) => card.column === "done").sort((a, b) => (b.shippedAt ?? "").localeCompare(a.shippedAt ?? ""))
      : COLUMNS.flatMap((col) => matched.filter((card) => card.column === col.id));
    const effectiveSelected = (layout === "list" || layout === "shipped")
      ? (selected && ordered.some((card) => card.id === selected) ? selected : ordered[0]?.id ?? null)
      : selected;
    const current = cards.find((card) => card.id === effectiveSelected);
    const step = stepFor(ordered, effectiveSelected, setSelected);

    async function toggleVote(card) {
      if (!engagement || !identity || votingId) return;
      const nextVoted = !card.upvoted;
      const optimisticUpvotes = Math.max(0, (card.upvotes ?? 0) + (nextVoted ? 1 : -1));
      setVotingId(card.id);
      setData((prev) => prev ? {
        ...prev,
        cards: prev.cards.map((item) => item.id === card.id ? { ...item, upvoted: nextVoted, upvotes: optimisticUpvotes } : item),
      } : prev);
      try {
        const res = await bridge.call(identity, "vote_product_roadmap_card", { cardId: card.id, voted: nextVoted });
        patchCachedVote(identity.generation, card.id, res.voted, res.upvotes);
        setData((prev) => prev ? {
          ...prev,
          cards: prev.cards.map((item) => item.id === card.id ? { ...item, upvoted: res.voted, upvotes: res.upvotes } : item),
        } : prev);
      } catch (reason) {
        setError(errorText(reason));
        await refresh();
      } finally {
        setVotingId(null);
      }
    }

    useEffect(() => {
      boardCommands = {
        modalOpen: false,
        next: ordered.length ? () => {
          const idx = ordered.findIndex((c) => c.id === effectiveSelected);
          setSelected(ordered[Math.min(idx + 1, ordered.length - 1)].id);
        } : undefined,
        previous: ordered.length ? () => {
          const idx = ordered.findIndex((c) => c.id === effectiveSelected);
          setSelected(ordered[idx <= 0 ? 0 : idx - 1].id);
        } : undefined,
        focusSearch: () => searchRef.current?.focus?.(),
        closeInspector: layout === "board" && selected ? () => setSelected(null) : undefined,
      };
      return () => { boardCommands = {}; };
    });

    const layoutItems = [
      { value: "board", label: "Board" },
      { value: "list", label: "List" },
      { value: "shipped", label: "Shipped" },
    ];

    const header = h(ui.PanelHeader, {
      title: "Black 4 Public Roadmap", glyph: "route",
      meta: data?.publication
        ? h(ui.TonePill, { tone: "teal", dot: true }, `${cards.length} ${cards.length === 1 ? "item" : "items"}`)
        : null,
      actions: [
        identity && data?.publication && h(ui.Tabs, {
          key: "layout", variant: "segmented", label: "View layout", value: layout,
          items: layoutItems, onChange: setLayout,
        }),
        identity && h(ui.IconButton, { key: "refresh", label: "Refresh Black 4 Roadmap", glyph: "refresh", onClick: refresh }),
      ].filter(Boolean),
    });

    const toolbar = (navTabs || (identity && data?.publication))
      ? h(ui.Toolbar, {
          flush: true,
          trailing: identity && data?.publication ? [
            query && ui.Caption(`${matched.length} of ${cards.length}`),
            h(ui.SearchField, { key: "search", inputRef: searchRef, label: "Search Black 4 Roadmap", placeholder: "Search roadmap…", value: query, onChange: setQuery, shortcut: "/" }),
          ].filter(Boolean) : undefined,
        },
        navTabs ? h(ui.Tabs, { label: "Roadmap view", value: tab, items: navTabs, onChange: onTab }) : null)
      : null;

    const cardDetail = current ? (narrow) => h(CardInspector, {
      key: current.id,
      card: current,
      canWrite: false,
      step,
      onVote: engagement ? toggleVote : undefined,
      voting: votingId === current.id,
      onBack: narrow ? () => setSelected(null) : undefined,
      onClose: !narrow && layout === "board" ? () => setSelected(null) : undefined,
    }) : null;

    let body;
    if (!identity) body = h(ui.PanelBody, null, h(ui.EmptyState, {
      glyph: "route", title: "Black 4 Roadmap",
      description: "The product board is available through your Black 4 account.",
      frame: "none", action: h(bridge.SignInPrompt),
    }));
    else if (error && !data) body = h(ui.PanelBody, null, h(ui.Failure, { message: error, retry: refresh }));
    else if (!data) body = h(ui.Skeleton, { layout: layout === "board" ? "board" : "list" });
    else if (!data.publication) body = h(ui.PanelBody, null, h(ui.EmptyState, {
      glyph: "route", title: "Black 4 has yet to publish the roadmap", frame: "none",
    }));
    else if (layout === "shipped") body = h(ShippedWorkspace, {
      cards: matched, selected: effectiveSelected, onSelect: setSelected, detail: cardDetail,
    });
    else body = h(CardsWorkspace, {
      label: "Black 4 Roadmap",
      cards,
      canWrite: false,
      layout,
      query,
      columnFilter,
      onColumnFilter: setColumnFilter,
      selected: effectiveSelected,
      onSelect: setSelected,
      onVote: engagement ? toggleVote : undefined,
      votingId,
      detail: cardDetail,
    });

    return h(ui.Page, {
      label: "Black 4 Roadmap", fill: true, header,
      onFocus: () => { boardFocused = true; },
      onBlur: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) boardFocused = false; },
    },
      toolbar,
      body);
  }

  function PublishBoard({ bridge, identity, target, close, onPublished }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [receipt, setReceipt] = useState(null);
    const publishing = React.useRef(false);
    async function publish() {
      if (publishing.current) return;
      publishing.current = true;
      setBusy(true);
      setError("");
      try {
        if (!staffBoard(target, identity)) throw new Error("Open the Black 4 roadmap again.");
        let board = await target.store.readBoard();
        if (!board.head) {
          await target.store.initialize();
          board = await target.store.readBoard();
        }
        if (!staffBoard(target, identity) || !board.head) throw new Error("Refresh the Black 4 roadmap and try again.");
        const { head, cards } = board;
        const result = await bridge.call(identity, "publish_product_roadmap", {
          revision: head.id, createdAt: head.created_at,
          cards: cards.map(({ id, title, details, column }) => ({ id, title, details, column })),
        });
        setReceipt(result);
        onPublished?.(result);
      } catch (reason) { setError(errorText(reason)); }
      finally { publishing.current = false; setBusy(false); }
    }
    return h(Dialog, { title: "Publish the Black 4 roadmap", close: () => { if (!publishing.current) close(); } },
      h(ui.Stack, null, receipt ? h("p", { role: "status" }, "The whole board is visible to signed-in Black 4 customers.")
        : ui.Note("Customers will see every card’s title, context, and column. Publish again after making changes."),
        error && ui.ErrorLine(error),
        h(ui.Actions, null, !receipt && h(ui.Button, { loading: busy, variant: "prominent", onClick: publish }, "Publish to customers"),
          h(ui.Button, { disabled: busy, onClick: close }, receipt ? "Done" : "Cancel"))));
  }

  function CardForm({ title: heading, initial, save, onDone, close, note, submitLabel = "Save" }) {
    const [title, setTitle] = useState(initial.title);
    const [details, setDetails] = useState(initial.details);
    const [column, setColumn] = useState(initial.column ?? "later");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const inFlight = React.useRef(false);
    async function submit(event) {
      event.preventDefault();
      if (inFlight.current) return;
      if (!cleanTitle(title)) { setError("Enter a title."); return; }
      inFlight.current = true;
      setSaving(true);
      setError("");
      try { await onDone(await save({ title, details, column })); }
      catch (reason) { setError(errorText(reason)); }
      finally { inFlight.current = false; setSaving(false); }
    }
    return h(Dialog, { title: heading, close: () => { if (!inFlight.current) close(); } },
      h(ui.Stack, { as: "form", gap: 4, onSubmit: submit },
        note && ui.Line(note),
        h(ui.Input, {
          "aria-label": "Title", placeholder: "Title", value: title, maxLength: 160, autoFocus: true,
          onChange: (event) => setTitle(event.target.value),
        }),
        h(ui.TextField, { label: "Context", optional: true, rows: 4, maxLength: 1600, value: details, onChange: setDetails }),
        h(ui.Tabs, {
          variant: "segmented", label: "Roadmap column", value: column,
          items: COLUMNS.map(({ id, label, tone }) => ({ value: id, label, tone })),
          onChange: setColumn,
        }),
        error && ui.Line(error, { role: "alert", danger: true }),
        h(ui.Actions, null, h(ui.Button, { variant: "prominent", type: "submit", loading: saving }, submitLabel),
          h(ui.Button, { disabled: saving, onClick: close }, "Cancel"))));
  }

  function CaptureForm({ message, session, close, command }) {
    const target = runtime;
    const bridge = useSyncExternalStore(observeBridge, connection, connection);
    const identity = useSyncExternalStore(bridge?.subscribe ?? idleSubscribe, bridge?.snapshot ?? noIdentity, noIdentity);
    const bizCache = useSyncExternalStore(subscribeBusinesses, readBusinessCache, readBusinessCache);
    useEffect(() => {
      if (bridge && identity && hasCustomerRoadmap(bridge)) void loadBusinesses(bridge, identity);
    }, [bridge, identity]);

    if (!target || session !== target.session) return h(Dialog, { title: "Save to roadmap", close }, ui.Line("Connect to this Buzz community to save."));
    const isBlack4 = originKey(target.origin) === BLACK4_ORIGIN;
    const activeBiz = !isBlack4 && identity && bizCache.generation === identity.generation
      ? businessForOrigin(bizCache, target.origin)
      : null;

    if (activeBiz && bridge && identity && canWriteCustomerRoadmap(bridge)) {
      const ch = session.channels.get?.(message.channelId);
      const isPublic = !!ch && ch.visibility === "public" && !ch.private && !ch.hidden && !ch.huddle;
      const sourceUrl = isPublic ? messageLink({ channel: message.channelId, id: message.id, root: message.threadRootId }) : undefined;
      const parsed = !command && isPublic ? fromText(message.content) : { title: "", details: "" };
      return h(CustomerItemForm, {
        title: `Save to ${activeBiz.name} Roadmap`,
        bridge, identity, target,
        businesses: bizCache.list,
        defaultBusinessId: activeBiz.id,
        initial: { title: parsed.title, details: parsed.details, stage: "later", kind: "request", waitingOn: "black4", sourceUrl },
        note: isPublic
          ? `Saves directly to ${activeBiz.name}'s roadmap with a link to this message.`
          : `Enter what to track on ${activeBiz.name}'s roadmap. Private chat text stays here.`,
        submitLabel: "Save to roadmap",
        close,
        onSaved() {
          close();
          if (!command) void openBoard();
        },
      });
    }

    let roadmap;
    try {
      roadmap = target.store.getChannel();
    } catch (error) {
      return h(Dialog, { title: "Save to roadmap", close }, ui.Line(errorText(error), { role: "alert", danger: true }));
    }
    const shareable = sourceCanBeShared(session, message.channelId, roadmap);
    const source = shareable ? { channel: message.channelId, id: message.id, root: message.threadRootId } : undefined;
    const initial = !command && shareable ? fromText(message.content) : { title: "", details: "" };
    return h(CardForm, {
      title: "Save to roadmap", initial, close,
      note: shareable ? `Saves to #${roadmap.name.replace(/^#/, "")} with a link to this message.`
        : "Enter what you want to share in #roadmap. The private conversation stays here.",
      async save(fields) {
        if (target.store.getChannel().id !== roadmap.id) throw new Error("The roadmap channel changed. Open this form again.");
        return target.store.add({ ...fields, source, command: (command || !shareable) ? message.id : undefined, privateSource: !shareable }, undefined,
          source ? () => {
            if (!sourceCanBeShared(session, message.channelId, roadmap)) throw new Error("Access to the source changed. Open this form again.");
          } : undefined);
      },
      onDone(card) {
        if (!shareable && card.id === message.id) target.origins.save(card.id, {
          channel: message.channelId, id: message.id, root: message.threadRootId,
        });
        if (command) target.emit(message.id, { card });
        close();
        if (!command) void openBoard();
      },
    });
  }

  function CommandReceipt({ session, message }) {
    const target = runtime;
    const [editing, setEditing] = useState(false);
    const state = useSyncExternalStore(target?.subscribe ?? idleSubscribe, () => target?.notice(message?.id));
    if (!message || target?.session !== session || !state) return null;
    if (state.pending) return ui.Status("Saving to Roadmap");
    if (state.card) return h(ui.Button, { variant: "link", size: "text", onClick: openBoard },
      `${state.card.command === message.id ? "Saved to Roadmap" : "Already on Roadmap"} · ${columnName(state.card.column)}`);
    return h(ui.Actions, null, ui.Line(state.error, { role: "status" }),
      h(ui.Button, { size: "sm", onClick: () => setEditing(true) }, "Finish saving"),
      editing && h(CaptureForm, { message, session, command: true, close: () => setEditing(false) }));
  }

  function ConnectedBoard({ target, panel, bridge, identity, navTabs, tab, onTab }) {
    const list = useSyncExternalStore(
      target.session.channels.subscribeList, target.session.channels.list, target.session.channels.list,
    );
    const [data, setData] = useState(undefined);
    const [error, setError] = useState("");
    const [layout, setLayout] = useState("board");
    const [query, setQuery] = useState("");
    const [quickFilter, setQuickFilter] = useState("all");
    const [columnFilter, setColumnFilter] = useState("all");
    const [selected, setSelected] = useState(undefined);
    const [addingColumn, setAddingColumn] = useState(null);
    const [publishing, setPublishing] = useState(false);
    const [publishedMeta, setPublishedMeta] = useState(null);
    const [demandByRawId, setDemandByRawId] = useState(() => new Map());
    const [publishedRawIds, setPublishedRawIds] = useState(null);
    const searchRef = React.useRef(null);
    const generation = React.useRef(0);
    let roadmap, channelError;
    try { roadmap = readRoadmap(target.session); }
    catch (reason) { channelError = errorText(reason); }
    const channelId = roadmap?.id;
    const roadmapName = roadmap ? `#${roadmap.name.replace(/^#/, "")}` : "#roadmap";
    const canWrite = writable(target.session, roadmap);
    const canTriage = canWrite && channelId === BLACK4_ROADMAP && staffBoard(target, identity);
    const refresh = React.useCallback(async () => {
      if (!channelId) return;
      const stamp = ++generation.current;
      try {
        const board = await target.store.readBoard();
        if (generation.current === stamp) {
          setData({ channelId, headId: board.head?.id ?? null, cards: board.cards });
          setError("");
        }
      } catch (reason) {
        if (generation.current === stamp) { setError(errorText(reason)); setData(undefined); }
      }
    }, [channelId, target]);

    const refreshStaffMeta = React.useCallback(async (force = false) => {
      if (!canTriage || !bridge || !identity) return;
      try {
        const published = await loadProductBoard(bridge, identity, { force });
        if (published) setPublishedMeta(published);
      } catch {}
    }, [canTriage, bridge, identity]);

    useEffect(() => {
      if (!channelId) return;
      void refresh();
      const stop = target.session.subscribeLive(({ events }) => {
        if (events.some((event) => event.kind === 40100 && messageChannel(event) === channelId)) void refresh();
      });
      // Canvas changes do not travel on every relay's conversation stream.
      const stopReceipts = target.subscribe((state) => { if (state.card) void refresh(); });
      const timer = setInterval(() => { if (typeof document === "undefined" || document.visibilityState !== "hidden") void refresh(); }, 15000);
      return () => { ++generation.current; stop(); stopReceipts(); clearInterval(timer); };
    }, [channelId, refresh, target]);

    useEffect(() => {
      if (!canTriage) return;
      void refreshStaffMeta(false);
      const timer = setInterval(() => {
        if (typeof document === "undefined" || document.visibilityState !== "hidden") void refreshStaffMeta(true);
      }, 60000);
      return () => clearInterval(timer);
    }, [canTriage, refreshStaffMeta]);

    const cards = channelId && data?.channelId === channelId ? data.cards : undefined;

    // Map published card demand counts and publication status back to local #roadmap cards via SHA-256(rawId).
    useEffect(() => {
      if (!cards?.length || !publishedMeta?.cards?.length) {
        setDemandByRawId(new Map());
        setPublishedRawIds(publishedMeta ? new Set() : null);
        return;
      }
      let cancelled = false;
      const byPublic = new Map(publishedMeta.cards.map((item) => [item.id, item.upvotes ?? 0]));
      Promise.all(cards.map(async (card) => [card.id, await hashPublicCardId(card.id)])).then((pairs) => {
        if (cancelled) return;
        const map = new Map();
        const pubSet = new Set();
        for (const [rawId, pubId] of pairs) {
          if (!pubId) continue;
          if (byPublic.has(pubId)) pubSet.add(rawId);
          const count = byPublic.get(pubId) ?? 0;
          if (count > 0) map.set(rawId, count);
        }
        setDemandByRawId(map);
        setPublishedRawIds(pubSet);
      }).catch(() => {});
      return () => { cancelled = true; };
    }, [cards, publishedMeta]);

    const filteredCards = React.useMemo ? cards : cards;
    const applyQuickFilter = (listCards) => {
      if (!listCards) return [];
      if (quickFilter === "work") return listCards.filter((card) => !!card.work);
      if (quickFilter === "requested") return listCards.filter((card) => (demandByRawId.get(card.id) ?? 0) > 0);
      if (quickFilter === "needs_title") return listCards.filter((card) => card.privateSource && card.title === PRIVATE_TITLE);
      return listCards;
    };
    const scopedCards = applyQuickFilter(filteredCards);
    const matched = cards ? searchCards(scopedCards, query, (panel || layout === "list") && columnFilter !== "all" ? columnFilter : undefined) : [];
    const ordered = COLUMNS.flatMap((col) => matched.filter((card) => card.column === col.id));
    const effectiveSelected = !panel && layout === "list"
      ? (selected && ordered.some((card) => card.id === selected) ? selected : ordered[0]?.id)
      : selected;
    const current = cards?.find((card) => card.id === effectiveSelected);
    const step = stepFor(ordered, effectiveSelected, setSelected);
    const hasUnpublished = Boolean(canTriage && data?.headId && publishedMeta && publishedMeta.publication?.revision !== data.headId);

    const handleMoveCard = React.useCallback(async (cardId, targetColumn, beforeId) => {
      if (!canWrite) return;
      try {
        await target.store.move(cardId, targetColumn, beforeId);
        await refresh();
      } catch (reason) {
        setError(errorText(reason));
      }
    }, [canWrite, target, refresh]);

    useEffect(() => {
      if (panel) return;
      boardCommands = {
        modalOpen: !!addingColumn || publishing,
        next: ordered.length ? () => {
          const idx = ordered.findIndex((c) => c.id === effectiveSelected);
          setSelected(ordered[Math.min(idx + 1, ordered.length - 1)].id);
        } : undefined,
        previous: ordered.length ? () => {
          const idx = ordered.findIndex((c) => c.id === effectiveSelected);
          setSelected(ordered[idx <= 0 ? 0 : idx - 1].id);
        } : undefined,
        focusSearch: () => searchRef.current?.focus?.(),
        newCard: canWrite ? () => setAddingColumn("later") : undefined,
        moveSelected: canWrite && current ? (col) => {
          if (current.column !== col) void handleMoveCard(current.id, col, null);
        } : undefined,
        closeInspector: layout === "board" && selected ? () => setSelected(undefined) : undefined,
      };
      return () => { boardCommands = {}; };
    });

    // Channel drawer/tab panel: narrow drill-in list (like Buzz's ReviewPanel).
    if (panel) {
      if (current) {
        return h(ui.Surface, { label: "Roadmap" },
          h(CardInspector, {
            key: current.id, card: current, target, roadmapName, canWrite, step, refresh,
            demandCount: demandByRawId.get(current.id) ?? 0,
            publishedState: publishedRawIds ? (publishedRawIds.has(current.id) ? "published" : "draft") : null,
            onBack: () => setSelected(undefined),
          }));
      }
      const panelHeader = h(ui.PanelHeader, {
        title: "Roadmap", glyph: "route",
        actions: [
          h(ui.Button, { key: "full", size: "sm", variant: "outline", onClick: openBoard }, "Full board"),
          channelId && h(ui.IconButton, { key: "refresh", label: "Refresh roadmap", glyph: "refresh", onClick: refresh }),
          canWrite && h(ui.IconButton, { key: "add", label: "Add roadmap card", glyph: "plus", onClick: () => setAddingColumn("later") }),
        ].filter(Boolean),
      });
      const panelToolbar = cards ? h(ui.Toolbar, null,
        h(ui.SearchField, { label: "Search roadmap", placeholder: "Search roadmap…", value: query, onChange: setQuery, width: "100%" }),
        h(ui.Tabs, {
          label: "Filter by stage", value: columnFilter,
          items: [
            { value: "all", label: "All" },
            ...COLUMNS.map((col) => ({ value: col.id, label: col.label, tone: col.tone })),
          ],
          onChange: setColumnFilter,
        })) : null;
      let panelContent;
      if (channelError || error) panelContent = h(ui.Failure, { message: channelError || error, retry: channelError ? undefined : refresh });
      else if (!channelId) panelContent = list.status === "ready"
        ? h(ui.EmptyState, { glyph: "route", title: "Join #roadmap", description: "Roadmap uses the shared Canvas in a channel named #roadmap.", frame: "none" })
        : h(ui.Skeleton, { layout: "list" });
      else if (!cards) panelContent = h(ui.Skeleton, { layout: "list" });
      else {
        const visibleColumns = columnFilter === "all" ? COLUMNS : COLUMNS.filter(({ id }) => id === columnFilter);
        const groups = visibleColumns
          .map((col) => ({ ...col, items: matched.filter((card) => card.column === col.id) }))
          .filter((group) => group.items.length > 0);
        panelContent = groups.length
          ? h(ui.Stack, { gap: 4 }, ...groups.map((group) =>
              h(ui.ListGroup, { key: group.id, label: group.label, count: group.items.length },
                ...group.items.map((card) => h(ui.SelectRow, {
                  key: card.id,
                  title: card.title,
                  subtitle: previewText(card.details),
                  meta: cardRowMeta(card, target.session, demandByRawId.get(card.id) ?? 0),
                  onOpen: () => setSelected(card.id),
                })))))
          : h(ui.EmptyState, { glyph: "route", title: query ? "No matching cards" : "No cards yet", frame: "none" });
      }
      return h(ui.Surface, { label: "Roadmap" },
        h(ui.Subview, { header: panelHeader },
          panelToolbar,
          h(ui.PanelBody, null, panelContent)),
        addingColumn && canWrite && h(CardForm, {
          title: "Add roadmap card", initial: { title: "", details: "", column: addingColumn }, save: target.store.add,
          close: () => setAddingColumn(null), async onDone(card) { setAddingColumn(null); setSelected(card.id); await refresh(); },
        }));
    }

    const publishTone = hasUnpublished ? "amber" : publishedMeta?.publication ? "good" : "neutral";
    const publishText = hasUnpublished ? "Publish · Unsaved" : publishedMeta?.publication ? "Published" : "Publish";

    const header = h(ui.PanelHeader, {
      title: "Roadmap", glyph: "route",
      meta: cards ? h(ui.TonePill, { tone: "teal", dot: true }, `${roadmapName} · ${cards.length} ${cards.length === 1 ? "card" : "cards"}`) : null,
      actions: [
        cards && h(ui.Tabs, {
          key: "layout", variant: "segmented", label: "View layout", value: layout,
          items: [{ value: "board", label: "Board" }, { value: "list", label: "List" }],
          onChange: setLayout,
        }),
        canTriage && h(ui.TonePill, {
          key: "publish", tone: publishTone, dot: true, size: "md",
          onClick: () => setPublishing(true),
        }, publishText),
        channelId && h(ui.IconButton, { key: "refresh", label: "Refresh roadmap", glyph: "refresh", onClick: () => { void refresh(); void refreshStaffMeta(true); } }),
        canWrite && h(ui.Button, { key: "add", size: "sm", variant: "prominent", onClick: () => setAddingColumn("later") }, "+ New card"),
      ].filter(Boolean),
    });

    const toolbar = (navTabs || cards)
      ? h(ui.Toolbar, {
          flush: true,
          trailing: cards ? [
            h(ui.FilterPills, {
              key: "filter", label: "Quick filter", value: quickFilter,
              items: STAFF_FILTERS, onChange: setQuickFilter,
            }),
            (query || quickFilter !== "all") && ui.Caption(`${matched.length} of ${cards.length}`),
            h(ui.SearchField, { key: "search", inputRef: searchRef, label: "Search roadmap", placeholder: "Search roadmap…", value: query, onChange: setQuery, shortcut: "/" }),
          ].filter(Boolean) : undefined,
        },
        navTabs ? h(ui.Tabs, { label: "Roadmap view", value: tab, items: navTabs, onChange: onTab })
          : ui.Caption(`${cards?.length ?? 0} ${cards?.length === 1 ? "card" : "cards"} in ${roadmapName}`))
      : null;

    let body;
    if (channelError || error) {
      body = h(ui.PanelBody, null, h(ui.Failure, { message: channelError || error, retry: channelError ? undefined : refresh }));
    } else if (!channelId) {
      body = list.status === "ready"
        ? h(ui.PanelBody, null, h(ui.EmptyState, {
            glyph: "route", title: "Join #roadmap",
            description: "Roadmap uses the shared Canvas in a channel named #roadmap.",
            frame: "none",
          }))
        : h(ui.Skeleton, { layout: "board" });
    } else if (!cards) {
      body = h(ui.Skeleton, { layout: layout === "list" ? "list" : "board" });
    } else {
      body = h(CardsWorkspace, {
        label: "Roadmap",
        cards: scopedCards,
        session: target.session,
        canWrite,
        layout,
        query,
        columnFilter,
        onColumnFilter: setColumnFilter,
        selected: effectiveSelected,
        onSelect: setSelected,
        onAddInColumn: canWrite ? (colId) => setAddingColumn(colId) : undefined,
        onMoveCard: canWrite ? handleMoveCard : undefined,
        demandByRawId,
        publishedIds: publishedRawIds,
        detail: current ? (narrow) => h(CardInspector, {
          key: current.id,
          card: current,
          target,
          roadmapName,
          canWrite,
          step,
          demandCount: demandByRawId.get(current.id) ?? 0,
          publishedState: publishedRawIds ? (publishedRawIds.has(current.id) ? "published" : "draft") : null,
          refresh,
          onBack: narrow ? () => setSelected(undefined) : undefined,
          onClose: !narrow && layout === "board" ? () => setSelected(undefined) : undefined,
        }) : null,
      });
    }

    return h(ui.Page, {
      label: "Roadmap", fill: true, header,
      onFocus: () => { boardFocused = true; },
      onBlur: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) boardFocused = false; },
    },
      toolbar,
      body,
      canTriage && publishing && h(PublishBoard, {
        bridge, identity, target,
        onPublished: () => { void refreshStaffMeta(true); },
        close: () => setPublishing(false),
      }),
      addingColumn && canWrite && h(CardForm, {
        title: "Add roadmap card", initial: { title: "", details: "", column: addingColumn }, save: target.store.add,
        close: () => setAddingColumn(null), async onDone(card) { setAddingColumn(null); setSelected(card.id); await refresh(); },
      }));
  }

  function Board({ panel = false, workspaceBusiness = null }) {
    const snapshot = useSyncExternalStore(relayService.subscribe, relayService.snapshot, relayService.snapshot);
    const bridge = useSyncExternalStore(observeBridge, connection, connection);
    const identity = useSyncExternalStore(bridge?.subscribe ?? idleSubscribe, bridge?.snapshot ?? noIdentity, noIdentity);
    const bizCache = useSyncExternalStore(subscribeBusinesses, readBusinessCache, readBusinessCache);
    const [view, setView] = useState(null);
    const select = (tab) => setView({ scope: snapshot.scope, tab });
    const isBlack4Community = originKey(snapshot.origin) === BLACK4_ORIGIN;
    const customerCapable = !!bridge && hasCustomerRoadmap(bridge);

    useEffect(() => {
      if (bridge && identity && customerCapable) void loadBusinesses(bridge, identity);
    }, [bridge, identity, customerCapable]);

    const businesses = identity && bizCache.generation === identity.generation ? bizCache.list : [];
    const activeBusiness = !isBlack4Community && identity && bizCache.generation === identity.generation
      ? businessForOrigin(bizCache, snapshot.origin)
      : null;
    const target = runtime;
    const connected = snapshot.status === "ready" && snapshot.session === target?.session;

    const showCustomerDefault = customerCapable && (
      (!isBlack4Community) || (isBlack4Community && !!identity?.staff)
    );
    const defaultTab = showCustomerDefault ? "customer" : (isBlack4Community ? "local" : "product");
    const tab = view && view.scope === snapshot.scope ? view.tab : defaultTab;

    const customerTabLabel = isBlack4Community
      ? "Customer roadmaps"
      : (activeBusiness ? `${activeBusiness.name} roadmap` : "Customer roadmap");

    const navTabs = !panel && bridge
      ? (isBlack4Community
          ? [
              ...(customerCapable && identity?.staff ? [{ value: "customer", label: customerTabLabel }] : []),
              { value: "local", label: "Black 4 roadmap" },
              { value: "product", label: "Public view" },
            ]
          : [
              ...(customerCapable ? [{ value: "customer", label: customerTabLabel }] : []),
              { value: "product", label: "Black 4 public roadmap" },
              ...(!customerCapable && connected ? [{ value: "local", label: "Community roadmap" }] : []),
            ])
      : null;

    const viewKey = `${snapshot.scope ?? ""}:${identity?.generation ?? "signed-out"}`;

    // A workspace choice never becomes the staff portfolio or a public board.
    if (workspaceBusiness) {
      if (!identity || !customerCapable) return h(ui.EmptyState, { title: "Business roadmap unavailable", frame: "none" });
      const business = { ...workspaceBusiness, id: workspaceBusiness.businessId };
      return h(CustomerRoadmapBoard, {
        key: viewKey + business.id, bridge, identity, target: connected ? target : null, panel,
        isBlack4Community: false, activeBusiness: business, businesses, navTabs: null, tab: "customer", onTab: select,
      });
    }
    if (panel && customerCapable && !isBlack4Community && identity && activeBusiness) {
      return h(CustomerRoadmapBoard, {
        key: `${viewKey}:panel`, bridge, identity, target: connected ? target : null, panel: true,
        isBlack4Community: false, activeBusiness, businesses, navTabs: null, tab: "customer", onTab: select,
      });
    }
    if (!panel && bridge && customerCapable && tab === "customer") {
      return h(CustomerRoadmapBoard, {
        key: `${viewKey}:customer`, bridge, identity, target: connected ? target : null, panel: false,
        isBlack4Community, activeBusiness, businesses, navTabs, tab, onTab: select,
      });
    }
    if (!panel && bridge && tab === "product") {
      return h(ProductBoard, { key: viewKey, bridge, identity, navTabs, tab, onTab: select });
    }
    if (connected) {
      return h(ConnectedBoard, { key: viewKey, target, panel, bridge, identity, navTabs, tab, onTab: select });
    }
    return h(ui.Page, { label: "Roadmap", header: h(ui.PanelHeader, { title: "Roadmap", glyph: "route" }) },
      h(ui.EmptyState, { glyph: "route", title: "Open a Buzz community", frame: "none" }));
  }

  mountWorkspace?.(Board);
  ctx.pages.register({
    id: "board", title: "Roadmap", primary: !mountWorkspace, conversationNavigation: !!mountWorkspace, placement: "dock", layout: "workspace",
    icon: ui.glyphImage("route"), component: Board,
  });
  ctx.panels.register({
    id: "board", title: "Roadmap", matches: (target) => target === PANEL,
    component: () => h(Board, { panel: true }), channelPlacement: "tab",
    channelLauncher: ({ context, available, toggle, pressed }) => {
      if (context?.channelName?.replace(/^#/, "").toLowerCase() !== "roadmap" || !available()) return null;
      return h(ui.IconButton, { glyph: "route", label: "Open Roadmap", "aria-expanded": pressed,
        "data-channel-panel-toggle": "", onClick: () => toggle(PANEL) });
    },
  });
  ctx.conversation.registerMessageAction({
    id: "save-to-roadmap", title: "Save to roadmap",
    matches: (message, session) => runtime?.session === session && !!message.content.trim()
      && (!message.delivery || ["accepted", "seen"].includes(message.delivery)) && message.audience !== "agents",
    component: CaptureForm,
  });
  ctx.conversation.registerAccessory({ id: "roadmap-receipt", title: "Roadmap receipt", placement: "message", component: CommandReceipt });
  const currentAgentTarget = (client, context) => {
    const target = runtime;
    const agent = agentsService.snapshot().running.find((item) => item.key === client.key);
    if (!target?.active() || !agent || client.owner !== target.viewer
      || originKey(agent.relay) !== originKey(target.origin) || typeof context.channel !== "string" || !CHANNEL.test(context.channel))
      throw new Error("Use Roadmap in the owner's current Buzz community.");
    client.signal?.throwIfAborted();
    return target;
  };
  const ownerRequestError = "Use the owner's recent, signed Roadmap request in this conversation.";
  const readOwnerRequest = async (target, client, context, id) => {
    if (typeof id !== "string" || !HEX.test(id)) throw new Error(ownerRequestError);
    const request = (await client.query([{ kinds: [9], ids: [id], "#h": [context.channel], limit: 1 }])).find((event) =>
      event.id === id && event.kind === 9 && event.pubkey === target.viewer && messageChannel(event) === context.channel);
    client.signal?.throwIfAborted();
    if (!request || Math.abs(Date.now() / 1000 - request.created_at) > 900) throw new Error(ownerRequestError);
    return request;
  };

  ctx.agents.addTool({
    name: "roadmap_search",
    description: "Search the current community roadmap by keywords or exact card ID, including Done. Omit the query to list cards. Pass the ID of the owner's request about the roadmap in its channel.",
    inputSchema: {
      type: "object",
      properties: {
        request_id: { type: "string", pattern: "^[0-9a-f]{64}$" },
        query: { type: "string", maxLength: 200 },
        column: { type: "string", enum: COLUMNS.map(({ id }) => id) },
      },
      required: ["request_id"],
      additionalProperties: false,
    },
    async call(client, context, args) {
      const target = currentAgentTarget(client, context);
      if (target.store.getChannel().id !== context.channel)
        throw new Error("Open the roadmap channel to search its cards.");
      const request = await readOwnerRequest(target, client, context, args.request_id);
      if (!/\broadmap\b/i.test(request.content)) throw new Error(ownerRequestError);
      const cards = await target.store.read();
      client.signal?.throwIfAborted();
      const matches = searchCards(cards, args.query ?? "", args.column);
      const results = matches.slice(0, 15).map(({ id, title, details, column, source, work }) => {
        const summary = lookupText(args.query ?? "") === id ? details : details.slice(0, 480).toWellFormed();
        return {
          id, title, column, details: summary, ...(summary.length < details.length && { detailsTruncated: true }),
          ...(source && { source: messageLink(source) }), ...(work && { work: messageLink(work) }),
        };
      });
      return JSON.stringify({ total: matches.length, cards: results, truncated: results.length < matches.length });
    },
  });

  ctx.agents.addTool({
    name: "roadmap_search_product",
    description: "Search Black 4's published public roadmap (Now, Next, Later, Done). Pass the ID of the owner's recent message in this conversation.",
    inputSchema: {
      type: "object",
      properties: {
        request_id: { type: "string", pattern: "^[0-9a-f]{64}$" },
        query: { type: "string", maxLength: 200 },
        column: { type: "string", enum: COLUMNS.map(({ id }) => id) },
      },
      required: ["request_id"],
      additionalProperties: false,
    },
    async call(client, context, args) {
      const target = currentAgentTarget(client, context);
      await readOwnerRequest(target, client, context, args.request_id);
      const bridge = connection();
      const identity = bridge?.snapshot?.();
      if (!bridge || !identity) throw new Error("Sign in to Black 4 in Buzz to search the Black 4 product roadmap.");
      const board = await loadProductBoard(bridge, identity);
      client.signal?.throwIfAborted();
      const matches = searchCards(board?.cards ?? [], args.query ?? "", args.column);
      const results = matches.slice(0, 15).map(({ id, title, details, column, upvotes, shippedAt }) => {
        const summary = lookupText(args.query ?? "") === id ? details : details.slice(0, 480).toWellFormed();
        return {
          id, title, column, details: summary,
          ...(summary.length < details.length && { detailsTruncated: true }),
          ...(typeof upvotes === "number" && { upvotes }),
          ...(shippedAt && { shippedAt }),
        };
      });
      return JSON.stringify({
        published: !!board?.publication,
        total: matches.length,
        cards: results,
        truncated: results.length < matches.length,
      });
    },
  });

  ctx.agents.addTool({
    name: "roadmap_capture",
    description: "Save an idea from the owner's explicit “Add that to the roadmap” request in this conversation. Use the request message ID. Returns the saved card or what the owner needs to confirm.",
    inputSchema: {
      type: "object", properties: { command_id: { type: "string", pattern: "^[0-9a-f]{64}$" } },
      required: ["command_id"], additionalProperties: false,
    },
    async call(client, context, args) {
      const target = currentAgentTarget(client, context);
      const command = await readOwnerRequest(target, client, context, args.command_id);
      if (!commandOf(command)) throw new Error(ownerRequestError);
      const card = await target.capture(command);
      if (!card) throw new Error("Roadmap is unavailable in this community.");
      return `${card.command === command.id ? "Saved to Roadmap" : "Already on Roadmap"} · ${columnName(card.column)}: ${card.title}`;
    },
  });
  // Desktop-plugin-local #roadmap tools only (ADR-023): Customer Roadmap
  // (list_roadmap_items / save_roadmap_item) rules live in Black 4 MCP so
  // cloud and local agents behave identically.
  ctx.agents.addInstructions({
    id: "roadmap-capture",
    text: "For the Black 4 Public Roadmap plugin tools in Black 4's #roadmap channel, use roadmap_search_product to search public roadmap items, call roadmap_search before adding a card, and call roadmap_capture when your owner says “Add that to the roadmap”. Customer business roadmaps use Black 4 MCP (list_roadmap_items / save_roadmap_item).",
  });
}
