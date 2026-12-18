// A small React: enough to draw a screen of the plugin, click what it drew, and draw it again.
import assert from "node:assert/strict";

/** `screen(react)` returns the component to draw, with `props`. */
export function drawn(screen, props) {
  const cells = new Map();
  let path = "", at = 0, effects = [];
  const cell = (make) => { const key = `${path}#${at++}`; if (!cells.has(key)) cells.set(key, make()); return [key, cells.get(key)]; };
  const react = { Fragment: "fragment", createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), createContext: () => null,
    useState(first) { const [key, value] = cell(() => ({ value: typeof first === "function" ? first() : first })); return [value.value, (next) => { cells.get(key).value = typeof next === "function" ? next(cells.get(key).value) : next; }]; },
    useEffect(run, deps) { const [, held] = cell(() => ({})); const now = JSON.stringify(deps); if (held.deps !== now) { held.deps = now; effects.push(run); } },
    useLayoutEffect() { at += 1; }, useRef: (v) => cell(() => ({ current: v }))[1], useMemo: (f) => f(), useCallback: (f) => f, useId: () => `${path}#id${at++}`, useSyncExternalStore: (_, read) => read(), useContext: () => null };
  const View = screen(react);
  const paint = () => {
    const nodes = []; effects = [];
    const walk = (node, where) => {
      if (Array.isArray(node)) return node.forEach((child, i) => walk(child, `${where}.${child?.props?.key ?? i}`));
      if (node == null || typeof node === "boolean") return;
      if (typeof node !== "object") { nodes.push({ text: String(node) }); return; }
      if (typeof node.type === "function") { const [was, count] = [path, at]; path = `${where}/${node.type.name}`; at = 0; const out = node.type({ ...node.props, children: node.props.children?.length === 1 ? node.props.children[0] : node.props.children }); [path, at] = [was, count]; return walk(out, `${where}/${node.type.name}`); }
      nodes.push(node); walk(node.props.children, `${where}/${String(node.type)}`);
    };
    walk({ type: View, props }, "root");
    for (const run of effects) run();
    return nodes;
  };
  const settle = async () => { for (let i = 0; i < 4; i += 1) { paint(); await new Promise((done) => setImmediate(done)); } return paint(); };
  const words = (node) => node?.text ?? (Array.isArray(node) ? node.map(words).join("") : node && typeof node === "object" ? words(node.props?.children) : node == null || typeof node === "boolean" ? "" : String(node));
  return { settle, text: async () => (await settle()).filter((n) => n.text).map((n) => n.text).join(" | "),
    async click(label) { const hit = (await settle()).find((n) => n.type === "button" && (n.props["aria-label"] === label || words(n) === label)); assert.ok(hit, `a ${label} button`); assert.ok(!hit.props.disabled, `${label} can be pressed`); await hit.props.onClick({ stopPropagation() {} }); },
    /** Opens the closed section called `title`. */
    async expand(title) { const hit = (await settle()).find((n) => n.type === "button" && n.props["aria-expanded"] === false && words(n).startsWith(title)); assert.ok(hit, `a closed ${title} section`); hit.props.onClick(); },
    /** Types into the field with this label. */
    async type(label, value) { const nodes = await settle(), field = nodes.find((n) => n.type === "label" && words(n).startsWith(label)); assert.ok(field, `a ${label} field`); const box = nodes.find((n) => (n.type === "input" || n.type === "textarea") && n.props.id === field.props.htmlFor); assert.ok(box, `${label} can be typed in`); box.props.onChange({ target: { value }, currentTarget: { value } }); },
    /** Opens nothing: the list is drawn beside its pill, so this picks `option` from the dropdown called `label`. */
    async choose(label, option) { const nodes = await settle(), box = nodes.find((n) => n.props?.role === "combobox" && n.props["aria-label"] === label)?.props, id = box?.["aria-controls"]; assert.ok(id, `a ${label} dropdown`); assert.ok(!box.disabled, `${label} can be changed`);
      const from = nodes.findIndex((n) => n.props?.id === id && n.props.role === "listbox"), hit = nodes.slice(from).find((n) => n.props?.role === "option" && words(n).startsWith(option)); assert.ok(hit, `${option} in ${label}`); hit.props.onClick(); },
    async pick(title) { const nodes = await settle(); const at = nodes.findIndex((n) => n.props?.className === "buzz-choice-label" && words(n) === title); assert.ok(at > 0, `a ${title} choice`); nodes.slice(0, at).findLast((n) => n.props?.role === "radio").props.onClick(); } };
}
