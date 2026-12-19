const MAP_MARKS = {
  wordpress: {
    id: "wordpress",
    name: "WordPress",
    color: "#21759B",
    tint: "rgba(33, 117, 155, 0.13)",
    border: "rgba(33, 117, 155, 0.32)",
    shape: "rounded",
    paths: [
      "M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20Z",
      "M5.2 9.2l3.4 9.2",
      "M10.4 9.2l3.1 8.8",
      "M15.8 9.2l-2.3 8.8",
      "M10.4 9.2l-1.8 9.2",
      "M16.2 7.2c1.2 1.2 1.4 3 .5 5.2l-1.2 3.2",
    ],
  },
  framer: {
    id: "framer",
    name: "Framer",
    color: "#0099FF",
    tint: "rgba(0, 153, 255, 0.13)",
    border: "rgba(0, 153, 255, 0.32)",
    shape: "rounded",
    paths: [
      "M6 3h12v6h-6z",
      "M6 9h6l6 6H6z",
      "M6 15h6v6z",
    ],
  },
  hubspot: {
    id: "hubspot",
    name: "HubSpot",
    color: "#FF7A59",
    tint: "rgba(255, 122, 89, 0.14)",
    border: "rgba(255, 122, 89, 0.35)",
    shape: "rounded",
    paths: [
      "M16.5 7.5a2 2 0 1 0 0-4a2 2 0 0 0 0 4Z",
      "M16.5 7.5v3",
      "M16.5 14a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7Z",
      "M13.2 12.2l-4.2 2.4",
      "M6.5 17a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5Z",
      "M16.5 14v4",
      "M16.5 20a1.5 1.5 0 1 0 0-3a1.5 1.5 0 0 0 0 3Z",
    ],
  },
  gtm: {
    id: "gtm",
    name: "Google Tag Manager",
    color: "#4285F4",
    tint: "rgba(66, 133, 244, 0.13)",
    border: "rgba(66, 133, 244, 0.32)",
    shape: "rounded",
    paths: [
      "M12 3l8 8l-8 8l-8-8z",
      "M12 8v8",
      "M8 12h8",
    ],
  },
  ga4: {
    id: "ga4",
    name: "Google Analytics 4",
    color: "#F9AB00",
    tint: "rgba(249, 171, 0, 0.14)",
    border: "rgba(249, 171, 0, 0.36)",
    shape: "rounded",
    paths: [
      "M18 20V6a2 2 0 0 0-4 0v14",
      "M12 20v-8a2 2 0 0 0-4 0v8",
      "M6 20a2 2 0 1 0 0-4a2 2 0 0 0 0 4Z",
    ],
  },
  "google-ads": {
    id: "google-ads",
    name: "Google & Paid Ads",
    color: "#34A853",
    tint: "rgba(52, 168, 83, 0.13)",
    border: "rgba(52, 168, 83, 0.32)",
    shape: "rounded",
    paths: [
      "M4 18l6-12l4 8",
      "M14 6l6 12",
      "M6 18a2 2 0 1 0 0-4a2 2 0 0 0 0 4Z",
    ],
  },
  sheets: {
    id: "sheets",
    name: "Google Sheets",
    color: "#0F9D58",
    tint: "rgba(15, 157, 88, 0.13)",
    border: "rgba(15, 157, 88, 0.32)",
    shape: "rounded",
    paths: [
      "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z",
      "M4 10h16",
      "M4 15h16",
      "M10 10v10",
    ],
  },
  slack: {
    id: "slack",
    name: "Slack",
    color: "#E01E5A",
    tint: "rgba(224, 30, 90, 0.13)",
    border: "rgba(224, 30, 90, 0.32)",
    shape: "rounded",
    paths: [
      "M9 4v16",
      "M15 4v16",
      "M4 9h16",
      "M4 15h16",
    ],
  },
  shipstation: {
    id: "shipstation",
    name: "ShipStation",
    color: "#67B246",
    tint: "rgba(103, 178, 70, 0.14)",
    border: "rgba(103, 178, 70, 0.34)",
    shape: "rounded",
    paths: [
      "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Z",
      "M12 12l8-4.5",
      "M12 12v9",
      "M12 12L4 7.5",
    ],
  },
  sage: {
    id: "sage",
    name: "Sage ERP",
    color: "#00D639",
    tint: "rgba(0, 214, 57, 0.13)",
    border: "rgba(0, 214, 57, 0.34)",
    shape: "rounded",
    paths: [
      "M16.5 7.5c-.8-1.5-2.6-2.5-4.5-2.5c-2.5 0-4.5 1.5-4.5 3.4c0 2 1.8 2.8 4.5 3.4c2.8 .6 4.5 1.5 4.5 3.6c0 2-2 3.6-4.7 3.6c-2.2 0-4-.9-4.8-2.4",
      "M12 3v2",
      "M12 19v2",
    ],
  },
  warehouse: {
    id: "warehouse",
    name: "Black 4 Warehouse",
    color: "#8B5CF6",
    tint: "rgba(139, 92, 246, 0.14)",
    border: "rgba(139, 92, 246, 0.34)",
    shape: "rounded",
    paths: [
      "M12 5c4.4 0 8 1.3 8 3s-3.6 3-8 3s-8-1.3-8-3s3.6-3 8-3Z",
      "M4 8v8c0 1.7 3.6 3 8 3s8-1.3 8-3V8",
      "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
    ],
  },
  agent: {
    id: "agent",
    name: "AI Agent",
    color: "#5F55FA",
    tint: "rgba(95, 85, 250, 0.14)",
    border: "rgba(95, 85, 250, 0.36)",
    shape: "squircle",
    paths: [
      "M6 7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7Z",
      "M12 2v3",
      "M9.5 9.5h.01",
      "M14.5 9.5h.01",
      "M9 14v5",
      "M15 14v5",
    ],
  },
  human: {
    id: "human",
    name: "Sales / Human",
    color: "#0EA5E9",
    tint: "rgba(14, 165, 233, 0.14)",
    border: "rgba(14, 165, 233, 0.34)",
    shape: "circle",
    paths: [
      "M12 11a4 4 0 1 0 0-8a4 4 0 0 0 0 8Z",
      "M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1",
    ],
  },
};

// Keep the original map's stage geometry and nested ports. IDs of forms and
// workflows are scoped to the parent since separate tools may reuse an ID.
const MAP_STATES = { live: "Live", attention: "Attention", risk: "At risk", planned: "Planned", staged: "Staged", retiring: "Retiring" };
const MAP_DOTS = { live: "var(--icon-categorical-green)", attention: "var(--text-standard)", risk: "var(--text-danger)", planned: "var(--text-subtle)", staged: "var(--text-secondary)", retiring: "var(--text-secondary)" };
const mapMark = id => Object.hasOwn(MAP_MARKS, id) ? MAP_MARKS[id] : null;
const mapPort = (id, child) => JSON.stringify([id, child]);
const mapTool = n => n.toolLabel || mapMark(n.tool)?.name || n.tool;

export function moneyMapLayout(map, query = "", filter = "all", expanded = new Map(), tool = "all") {
  const term = query.trim().toLowerCase();
  const order = (a, b) => a.order - b.order;
  const lanes = new Map([...map.lanes].sort(order).map(lane => [lane.id, { ...lane, nodes: [] }]));
  const match = n => {
    if (filter === "attention") return ["attention", "risk", "retiring"].includes(n.status) || ["disconnected", "warning"].includes(n.connectionHealth);
    if (filter === "live") return ["live", "risk", "retiring"].includes(n.status);
    return filter === "all" || n.status === filter;
  };
  for (const node of [...map.nodes].sort(order)) {
    const records = [node, ...(node.children ?? [])];
    if (!records.some(match) || (tool !== "all" && !records.some(n => n.tool === tool))) continue;
    if (term && !records.some(n => [n.title, n.subtitle, n.tool, mapTool(n), n.summary, n.externalId, n.meta, ...(n.fields ?? []),
      ...Object.values(n.attributes ?? {})].some(v => String(v ?? "").toLowerCase().includes(term)))) continue;
    lanes.get(node.laneId)?.nodes.push(node);
  }
  const columns = [...lanes.values()].filter(l => l.nodes.length);
  const points = new Map(), ports = new Map();
  let height = 0;
  for (const [i, lane] of columns.entries()) {
    let y = 80;
    const x = 44 + i * 406;
    for (const node of lane.nodes) {
      const count = node.children?.length ?? 0;
      const open = count > 0 && (expanded.get(node.id) ?? (!!node.defaultExpanded || !!term || (tool !== "all" && tool !== node.tool)));
      const head = (node.subtitle || node.summary || "").length > 42 ? 136 : 122;
      const size = head + (count ? 31 : 0) + (open ? 13 + count * 49 : 0);
      points.set(node.id, { node, x, y, w: 278, h: size, head, open });
      if (open) node.children.forEach((child, idx) => ports.set(mapPort(node.id, child.id), y + head + 62 + idx * 49));
      y += size + 18;
    }
    lane.x = x - 16;
    lane.height = Math.max(380, y - 4);
    height = Math.max(height, lane.height + 40);
  }
  const visible = e => points.has(e.fromNodeId) && points.has(e.toNodeId);
  const edges = map.edges.filter(visible);
  const explicit = new Set(edges.map(e => JSON.stringify([e.fromNodeId, e.fromChildId, e.toNodeId])));
  for (const { node } of points.values()) for (const c of node.children ?? []) {
    for (const id of c.targetNodeIds ?? []) {
      const key = JSON.stringify([node.id, c.id, id]);
      if (!points.has(id) || explicit.has(key)) continue;
      edges.push({ id: key, fromNodeId: node.id, fromChildId: c.id, toNodeId: id, status: c.status });
      explicit.add(key);
    }
  }
  const covered = new Set(edges.filter(e => e.fromChildId && points.get(e.fromNodeId).open)
    .map(e => mapPort(e.fromNodeId, e.toNodeId)));
  const wires = edges.filter(e => e.fromChildId || e.toChildId || !covered.has(mapPort(e.fromNodeId, e.toNodeId)));
  return { columns, points, ports, edges, wires, width: columns.length * 406 - 28, height };
}

export async function readMoneyMap(call, businessId, mapKey) {
  const map = contextUnwrap(await call("get_money_map", { businessId, ...(mapKey ? { mapKey } : {}) }));
  if (!map?.mapKey || map.businessId !== businessId || (mapKey && map.mapKey !== mapKey) ||
      ![map.lanes, map.nodes, map.edges, map.notes].every(Array.isArray)) throw new Error("Map unavailable");
  return map;
}

export function moneyMapScreen(React, call, { access, tools, data, loading }) {
  const h = React.createElement, ui = buzzUi(React);
  const button = (text, onClick, props) => h(ui.Button, { size: "sm", variant: "outline", onClick, ...props }, text);
  const label = node => Object.hasOwn(MAP_STATES, node.status) ? MAP_STATES[node.status] : "Unknown";
  const trim = (value, size) => value?.length > size ? value.slice(0, size - 1) + "…" : value;
  const ink = "var(--text-standard)", muted = "var(--text-secondary)", accent = "var(--text-standard)";
  const panel = "var(--surface-panel)", inset = "var(--surface-inset)", border = "var(--border-standard)";
  const text = (x, y, value, size = 12, weight = 400, fill = muted, extra) =>
    h("text", { x, y, fontSize: size, fontWeight: weight, fill, ...extra }, value);
  const tile = (tool, size = 22) => {
    const t = mapMark(tool);
    const logo = !t && typeof bindingToolLogo === "function" && bindingToolLogo(tool)?.src;
    return h("svg", { width: size, height: size, viewBox: "0 0 30 30", "aria-hidden": true },
      h("rect", { x: 1, y: 1, width: 28, height: 28, rx: t?.shape === "circle" ? 14 : 7, fill: t?.tint ?? inset, stroke: t?.border ?? border }),
      t ? h("g", { transform: "translate(6 6) scale(.75)", fill: "none", stroke: t.color, strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" },
        t.paths.map((d, i) => h("path", { key: i, d }))) :
        logo ? h("image", { x: 5, y: 5, width: 20, height: 20, href: logo }) : text(15, 20, tool?.slice(0, 2).toUpperCase(), 13, 600, ink, { textAnchor: "middle" }));
  };
  const activate = (name, fn) => ({ role: "button", tabIndex: 0, "aria-label": name, cursor: "pointer",
    onClick: e => { e.stopPropagation(); fn(); }, onKeyDown: e => { if (["Enter", " "].includes(e.key)) { e.preventDefault(); fn(); } } });

  function Diagram({ layout, selected, child, choose, toggle, camera, setCamera, view, measure, map }) {
    const { columns, points, ports, wires, width, height } = layout;
    const [hover, highlight] = React.useState(null);
    const ref = React.useRef(null), drag = React.useRef(null);
    const pattern = React.useId().replace(/[^a-zA-Z0-9]/g, "") + "grid";
    React.useLayoutEffect(() => {
      const el = ref.current;
      if (!el || typeof ResizeObserver !== "function") return undefined;
      const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (width && height) measure({ width, height });
      });
      observer.observe(el);
      return () => observer.disconnect();
    }, []);
    const focus = hover?.id || selected, sub = hover ? hover.child : child;
    const active = e => (focus === e.fromNodeId && (!sub || sub === e.fromChildId)) || (focus === e.toNodeId && (!sub || sub === e.toChildId));
    const related = new Set([focus]);
    for (const e of wires) if (active(e)) { related.add(e.fromNodeId); related.add(e.toNodeId); }
    const { x, y, scale } = camera;
    const wire = (edge, i) => {
      const a = points.get(edge.fromNodeId), b = points.get(edge.toNodeId);
      const same = a.x === b.x, on = active(edge);
      const ax = same ? a.x : a.x + a.w, bx = b.x;
      const ay = ports.get(mapPort(a.node.id, edge.fromChildId)) ?? a.y + 62;
      const by = ports.get(mapPort(b.node.id, edge.toChildId)) ?? b.y + 62;
      const dx = Math.max(46, Math.abs(bx - ax) * .48);
      const d = same ? `M${ax} ${ay} C${ax-46} ${ay} ${bx-46} ${by} ${bx} ${by}`
        : `M${ax} ${ay} C${ax+dx} ${ay} ${bx-dx} ${by} ${bx} ${by}`;
      const status = edge.status ?? a.node.status, color = MAP_DOTS[status] ?? accent;
      const mx = same ? ax - 34 : (ax + bx) / 2, my = (ay + by) / 2;
      return h("g", { key: i, opacity: on ? 1 : focus ? .09 : .49 },
        h("title", null, edge.label || a.node.title + " → " + b.node.title),
        h("path", { d, stroke: color, strokeWidth: on ? 2.7 : 1.7, fill: "none", strokeDasharray: status === "live" ? undefined : "6 4" }),
        h("path", { d: `M${bx} ${by}l-8 -4v8z`, fill: color }),
        on && edge.label ? h("g", null, h("rect", { x: mx - 45, y: my - 11, width: 90, height: 21, rx: 9, fill: panel, stroke: color }),
          text(mx, my + 3, trim(edge.label, 14), 10, 500, ink, { textAnchor: "middle" })) : null);
    };
    const card = ({ node: n, x, y, w, h: height, head, open }) => {
      const picked = selected === n.id, count = n.children?.length ?? 0;
      const tone = MAP_DOTS[n.status] ?? muted;
      const status = ["warning", "disconnected"].includes(n.connectionHealth) ? "Check tool" : label(n);
      const detail = n.subtitle || n.summary || n.connectionStatus || "";
      const cut = detail.length > 42 ? Math.max(24, detail.lastIndexOf(" ", 42)) : detail.length;
      const notes = map.notes.filter(note => note.nodeId === n.id).length;
      return h("g", { key: n.id, transform: `translate(${x} ${y})`, opacity: focus && !related.has(n.id) ? .33 : 1,
        onMouseLeave: () => highlight(null) },
        h("rect", { width: w, height, rx: 13, fill: panel, stroke: picked ? accent : n.status === "risk" ? tone : focus === n.id ? muted : border,
          strokeWidth: picked ? 2.4 : 1.3, strokeDasharray: n.status === "planned" ? "6 4" : undefined }),
        h("g", { ...activate(n.title + ", " + status, () => choose(n.id)), onMouseEnter: () => highlight({ id: n.id }), "aria-pressed": picked && !child },
          h("title", null, [n.title, detail].filter(Boolean).join(" · ")),
          h("rect", { width: w, height: head, fill: "transparent" }),
          h("g", { transform: "translate(13 12)" }, tile(n.tool, 24)),
          text(44, 28, trim(mapTool(n), 19), 11.5, 500),
          h("rect", { x: 181, y: 13, width: 85, height: 21, rx: 11, fill: tone, fillOpacity: .12, stroke: tone, strokeOpacity: .32 }),
          h("circle", { cx: 192, cy: 23.5, r: 3.5, fill: tone }), text(201, 27, status, 10.5, 600, ink),
          text(13, 57, trim(n.title, 31), 14, 600, ink), text(13, 77, trim(detail.slice(0, cut), 42), 11.5),
          cut < detail.length ? text(13, 92, trim(detail.slice(cut).trim(), 42), 11.5) : null,
          text(13, head - 14, trim(n.externalId || n.connectionStatus || n.metrics?.[0]?.value, 28), 10.5, 500, muted, { fontFamily: "monospace" }),
          notes ? text(258, head - 14, notes === 1 ? "1 note" : notes + " notes", 11, 500, accent, { textAnchor: "end" }) : null),
        count ? h("g", { ...activate((open ? "Collapse " : "Expand ") + n.title, () => toggle(n)), "aria-expanded": open,
          onMouseEnter: () => highlight({ id: n.id }) },
          h("rect", { x: 1, y: head, width: w - 2, height: 30, rx: 8, fill: inset }),
          text(14, head + 20, count + " " + trim(n.expandableLabel || "items", 20), 12, 500, ink),
          text(262, head + 20, open ? "Collapse  ▴" : "Expand  ▾", 11.5, 500, muted, { textAnchor: "end" })) : null,
        open ? n.children.map((c, i) => h("g", { key: c.id, transform: `translate(9 ${head + 40 + i * 49})`,
          ...activate(c.title, () => choose(n.id, c.id)), onMouseEnter: () => highlight({ id: n.id, child: c.id }) },
          h("rect", { width: 260, height: 44, rx: 9, fill: inset, stroke: picked && child === c.id ? accent : border }),
          h("g", { transform: "translate(8 12)" }, tile(c.tool || n.tool, 20)),
          text(36, 18, trim(c.title, 30), 12, 500, ink), text(36, 33, trim(c.meta || c.externalId || c.summary, 35), 10.5),
          h("circle", { cx: 247, cy: 22, r: 4, fill: MAP_DOTS[c.status] ?? muted }))) : null);
    };
    const mini = Math.min(150 / width, 96 / height);
    const reset = () => setCamera(null);
    return h("svg", { ref, width: "100%", height: "100%", role: "group", "aria-label": "Business flow", cursor: "grab",
      onPointerDown: e => {
        if (e.button !== 0 || e.target.closest('[role="button"]')) return;
        drag.current = { x: e.clientX - x, y: e.clientY - y };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: e => { if (drag.current) setCamera({ scale, x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); },
      onLostPointerCapture: () => { drag.current = null; },
      onDoubleClick: e => { if (!e.target.closest('[role="button"]')) reset(); },
      onWheel: e => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (e.ctrlKey || e.metaKey) setCamera(zoomAt(camera, e.deltaY < 0 ? 1.09 : .92, e.clientX - rect.left, e.clientY - rect.top));
        else setCamera({ scale, x: x - e.deltaX, y: y - e.deltaY });
      } },
      h("defs", null, h("pattern", { id: pattern, width: 18, height: 18, patternUnits: "userSpaceOnUse", x: x % 18, y: y % 18 },
        h("circle", { cx: 2, cy: 2, r: 1, fill: muted, opacity: .14 }))),
      h("rect", { width: "100%", height: "100%", fill: inset, rx: 12 }),
      h("rect", { width: "100%", height: "100%", fill: "url(#" + pattern + ")" }),
      h("g", { transform: `translate(${x} ${y}) scale(${scale})` },
        columns.map(l => h("g", { key: l.id }, h("rect", { x: l.x, y: 16, width: 310, height: l.height, rx: 16, fill: panel, fillOpacity: .52, stroke: border, strokeDasharray: "5 4" }),
          text(l.x + 16, 41, trim(l.title, 36), 13, 600, ink), text(l.x + 16, 58, trim(l.subtitle || l.nodes.length + " steps", 42), 11))),
        wires.map(wire), [...points.values()].map(card)),
      view.width > 550 && (x > 175 || y + scale * height < view.height - height * mini - 20 || scale * width > view.width || scale * height > view.height) ? h("g", { transform: `translate(14 ${view.height - height * mini - 17})`, role: "button", "aria-label": "Overview. Click to center, Enter to fit.",
        tabIndex: 0, cursor: "crosshair", onKeyDown: e => { if (e.key === "Enter") reset(); },
        onClick: e => {
          const r = e.currentTarget.getBoundingClientRect();
          setCamera({ scale, x: view.width / 2 - (e.clientX - r.left - 6) / mini * scale, y: view.height / 2 - (e.clientY - r.top - 6) / mini * scale });
        } },
        h("rect", { x: -6, y: -6, width: width * mini + 12, height: height * mini + 12, rx: 7, fill: panel, stroke: border }),
        [...points.values()].map(b => h("rect", { key: b.node.id, x: b.x * mini, y: b.y * mini, width: b.w * mini, height: b.h * mini, rx: 2,
          fill: selected === b.node.id ? accent : MAP_DOTS[b.node.status], fillOpacity: selected === b.node.id ? 1 : .5 }))) : null);
  }

  function zoomAt(camera, factor, mx, my) {
    const scale = Math.max(.2, Math.min(2.5, camera.scale * factor)), ratio = scale / camera.scale;
    return { scale, x: mx - (mx - camera.x) * ratio, y: my - (my - camera.y) * ratio };
  }
  function Sources({ businessId, node, openTab }) {
    React.useSyncExternalStore(data.subscribe, () => data.revision, () => data.revision);
    React.useEffect(() => { void data.load(businessId, { loading: true }); }, [businessId, node.connectionId]);
    const s = data.stateOf(businessId);
    if (s.loadingError) return ui.Note("Loading history unavailable.");
    const sources = s.loading?.sources.filter(source => source.connectionId === node.connectionId) ?? [];
    return sources.length ? h(ui.Group, null, sources.map(source => h(ui.Row, { key: source.sourceKey, title: source.tool,
      description: dataSourceLine(source), trailing: button("History", () => openTab("data", { params: { source: source.sourceKey } })) }))) : null;
  }

  function Inspector({ map, node, child, choose, toggle, open, openTab, copyText, openExternal, save, busy, note, setNote, links }) {
    const [tab, switchTab] = React.useState("overview"), [copied, setCopied] = React.useState("");
    const byId = new Map(map.nodes.map(n => [n.id, n]));
    const target = node.children?.find(c => c.id === child) ?? node;
    const item = target !== node;
    const notes = map.notes.filter(n => n.nodeId === node.id);
    const attrs = [...(target.metrics ?? []), ...Object.entries(target.attributes ?? {}).map(([key, value]) => ({ label: key, value }))];
    const inbound = links.filter(e => e.toNodeId === node.id && (!item || e.toChildId === child));
    const outbound = links.filter(e => e.fromNodeId === node.id && (!item || e.fromChildId === child));
    const paths = (rows, out) => rows.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: out ? "Downstream" : "Upstream" }),
      rows.map((edge, i) => {
        const next = byId.get(out ? edge.toNodeId : edge.fromNodeId);
        const nextChild = out ? edge.toChildId : edge.fromChildId;
        const name = next?.children?.find(c => c.id === nextChild)?.title || next?.title;
        return next && h(ui.NavItem, { key: i, label: name, icon: tile(next.tool, 18), trailing: trim(edge.label, 20),
          onClick: () => choose(next.id, nextChild, true) });
      })) : null;
    const copy = async () => {
      const value = [`Money Map · ${map.businessName || map.title} · ${map.mapKey}`, `Business ${map.businessId} · Node ${node.id}`,
        item && "Item " + target.id, target.title, target.externalId, target.url].filter(Boolean).join("\n");
      try { await copyText(value); setCopied("Copied"); } catch { setCopied("Copy failed"); }
    };
    const tabs = [{ value: "overview", label: "Overview" },
      ...(!item && node.children?.length ? [{ value: "items", label: node.expandableLabel || "Items", count: node.children.length }] : []),
      { value: "notes", label: "Notes", count: notes.length }];
    const toolName = item && target.tool ? mapTool(target) : mapTool(node);
    return h(ui.PanelBody, null,
      h(ui.StatusHeader, { mark: tile(target.tool || node.tool, 30), title: target.title, detail: [toolName, label(target)].join(" · "),
        action: button("Close", () => choose(null), { disabled: busy || !!note }) }),
      item ? button("← " + node.title, () => choose(node.id), { disabled: !!note || busy }) : null,
      h(ui.Actions, null,
        copyText && button(copied || "Copy for agent", copy),
        /^https:\/\//i.test(target.url ?? "") && openExternal ? button("Open in " + toolName, () => openExternal(target.url)) : null),
      h(ui.Tabs, { label: "Step details", fit: true, value: tab, items: tabs, onChange: value => { if (!note && !busy) switchTab(value); } }),
      tab === "notes" ? h(ui.Stack, { gap: 4 },
        item ? ui.Note("Notes are shared with " + node.title + ".") : null,
        notes.length ? notes.map(n => h(ui.Stack, { gap: 2, key: n.id }, ui.Paragraph(n.text), ui.Note([n.author, n.createdAt?.slice(0, 10)].filter(Boolean).join(" · ")))) : ui.Note("No notes yet."),
        access === "edit" ? h(ui.Stack, { gap: 2 }, h(ui.TextField, { label: "Add a note", value: note, onChange: setNote, rows: 4, disabled: busy }),
          h(ui.Actions, null, button("Save note", () => save({ action: "add_note", nodeId: node.id, noteText: note.trim() }),
            { variant: "prominent", disabled: !note.trim() || busy }), note ? button("Cancel", () => setNote(""), { disabled: busy }) : null)) : null)
      : tab === "items" ? h(ui.Stack, { gap: 2 }, (node.children ?? []).map(c =>
        h(ui.NavItem, { key: c.id, label: c.title, icon: tile(c.tool || node.tool, 18), trailing: label(c), onClick: () => choose(node.id, c.id, true) })))
      : h(ui.Stack, { gap: 4 },
        (target.summary || target.meta || node.subtitle) && ui.Paragraph(target.summary || target.meta || node.subtitle),
        h(ui.Group, null,
          h(ui.Row, { title: "Tool", trailing: ui.Value(toolName) }),
          target.externalId ? h(ui.Row, { title: "Object ID", description: target.externalId }) : null,
          !item && node.connectionStatus ? h(ui.Row, { title: "Connection", trailing: ui.Value(node.connectionStatus) }) : null,
          !item && node.verifiedAt ? h(ui.Row, { title: "Verified", description: [node.verifiedAt.slice(0, 10), node.verifiedBy].filter(Boolean).join(" · ") }) : null,
          ...attrs.map((a, i) => h(ui.Row, { key: i, title: a.label, description: String(a.value ?? "—") }))),
        target.fields?.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Fields" }), ui.Paragraph(target.fields.join(" · "))) : null,
        !item && node.connectionId && tools.view ? button("Open connection", () => openTab("tools", { params: { tool: node.connectionId } })) :
          !item && !node.connectionId && tools.manage ? button("Connect a tool", () => openTab("tools", { params: { view: "add" } })) : null,
        !item && loading && node.connectionId ? h(Sources, { businessId: map.businessId, node, openTab }) : null,
        !item && node.children?.length ? button((open ? "Collapse " : "Expand ") + node.children.length + " " + (node.expandableLabel || "items") + " on map", () => toggle(node)) : null,
        paths(inbound, false), paths(outbound, true)));
  }
  return function MoneyMap({ businessId, compact = false, params = {}, openTab, copyText, openExternal, registerCommands }) {
    const [map, setMap] = React.useState(null), [error, setError] = React.useState("");
    const [selected, select] = React.useState(params.node), [term, search] = React.useState(""), [filter, setFilter] = React.useState("all");
    const [child, pickChild] = React.useState(params.child), [tool, setTool] = React.useState("all");
    const [expanded, expand] = React.useState(new Map()), [manual, setCamera] = React.useState(null);
    const [view, measure] = React.useState({ width: 1100, height: 700 });
    const [note, setNote] = React.useState(""), [busy, setBusy] = React.useState(false);
    const [key, setKey] = React.useState(params.mapKey), [reload, refresh] = React.useState(0);
    const writing = React.useRef(false);
    React.useEffect(() => {
      if (!access) return undefined;
      let valid = true, pending = false;
      const load = async () => {
        if (pending || writing.current || !valid) return;
        pending = true;
        try {
          const result = await readMoneyMap(call, businessId, key);
          if (valid && !writing.current) { setMap(result); setError(""); }
        } catch {
          if (valid) { setMap(null); setNote(""); setError("Couldn’t open Money Map. Check your access and try again."); }
        } finally { pending = false; }
      };
      void load();
      const timer = setInterval(load, 60000);
      timer.unref?.();
      globalThis.addEventListener?.("focus", load);
      return () => { valid = false; clearInterval(timer); globalThis.removeEventListener?.("focus", load); };
    }, [businessId, key, reload]);
    const node = map?.nodes.find(n => n.id === selected);
    React.useEffect(() => {
      registerCommands?.({ editing: !!note || busy, getParams: () => ({ ...(key ? { mapKey: key } : {}), ...(selected ? { node: selected } : {}), ...(child ? { child } : {}) }) });
      return () => registerCommands?.(null);
    }, [registerCommands, selected, child, key, note, busy]);
    React.useEffect(() => { if (map && !node) setNote(""); }, [map, node]);
    const reloadMap = () => { setError(""); setMap(null); refresh(n => n + 1); };
    if (!access) return h(ui.EmptyState, { title: "Money Map is unavailable." });
    if (!map) return h(ui.PanelBody, null, error ? h(ui.Failure, { message: error, retry: reloadMap }) : ui.Status("Loading Money Map"));
    const blocked = !!note || busy;
    const save = async change => {
      if (writing.current || access !== "edit") return;
      writing.current = true;
      setBusy(true);
      try {
        const result = contextUnwrap(await call("update_money_map", { businessId, mapKey: map.mapKey, ...change }));
        if (!result?.ok || result.businessId !== businessId || result.mapKey !== map.mapKey) throw new Error("No confirmation");
        setNote(""); refresh(n => n + 1);
      } catch {
        setMap(null); setNote(""); setError("Couldn’t confirm the change. Reload the map to check before trying again.");
      } finally { writing.current = false; setBusy(false); }
    };
    const layout = moneyMapLayout(map, term, filter, expanded, tool);
    const full = term || filter !== "all" || tool !== "all" ? moneyMapLayout(map, "", "all", expanded) : layout;
    const scale = Math.max(.36, Math.min(1, (view.width - 12) / Math.max(1, layout.width), (view.height - 12) / Math.max(1, layout.height)));
    const camera = manual ?? { scale, x: Math.max(0, (view.width - layout.width * scale) / 2), y: Math.max(0, (view.height - layout.height * scale) / 2) };
    const zoom = factor => setCamera(zoomAt(camera, factor, view.width / 2, view.height / 2));
    const clear = () => { search(""); setTool("all"); setFilter("all"); setCamera(null); };
    const choose = (id, item, focus = false) => {
      if (blocked) return;
      select(id); pickChild(item);
      const point = full.points.get(id);
      if (!point) return;
      if (point.node.children?.length) expand(new Map(expanded).set(id, true));
      if (focus) {
        clear();
        const scale = Math.min(1.1, Math.max(.75, camera.scale));
        setCamera({ scale, x: view.width / 2 - (point.x + 139) * scale, y: view.height / 2 - (point.y + 65) * scale });
      }
    };
    const toggle = n => {
      if (blocked) return;
      const open = layout.points.get(n.id)?.open;
      expand(new Map(expanded).set(n.id, !open));
      select(n.id); pickChild(null);
    };
    const expandable = [...layout.points.values()].filter(p => p.node.children?.length);
    const collapse = expandable.every(p => p.open);
    const marks = new Map();
    for (const n of map.nodes) for (const c of [n, ...(n.children ?? [])]) {
      if (c.tool) marks.set(c.tool, { name: mapTool(c), count: (marks.get(c.tool)?.count ?? 0) + 1 });
    }
    const maps = new Map([[map.mapKey, map.title], ...(map.availableMaps ?? []).map(m => [m.mapKey, m.title])]);
    const narrow = compact || view.width < 700;
    const modes = [{ value: "all", label: "All" }, { value: "live", label: "Live" }, { value: "staged", label: "Staged" },
      { value: "attention", label: "Attention" }, { value: "planned", label: "Planned" }];
    const change = (set, value) => { if (!blocked) { choose(null); set(value); setCamera(null); } };
    return h(React.Fragment, null,
      h(ui.Toolbar, null,
        ui.Caption("by Black 4"),
        maps.size > 1 ? h(ui.Native, { label: "Map", value: map.mapKey, disabled: blocked,
          options: [...maps].map(([id, label]) => ({ id, label })), onChange: id => { choose(null); clear(); expand(new Map()); setKey(id); reloadMap(); } }) : null,
        narrow ? h(ui.Native, { label: "Map view", value: filter, disabled: blocked, onChange: mode => change(setFilter, mode),
          options: modes.map(({ value, label }) => ({ id: value, label })) }) : h(ui.FilterPills, { label: "Map view", items: modes, value: filter, onChange: mode => change(setFilter, mode) }),
        h(ui.SearchField, { label: "Search map", placeholder: "Find form, workflow, ID…", value: term, disabled: blocked, width: "13rem", onChange: value => change(search, value) }),
        marks.size && (narrow || marks.size > 15) ? h(ui.Native, { label: "Filter by tool", value: tool, disabled: blocked,
          options: [{ id: "all", label: "All tools" }, ...[...marks].map(([id, m]) => ({ id, label: m.name + " (" + m.count + ")" }))],
          onChange: id => change(setTool, id) }) : null,
        expandable.length ? button(collapse ? "Collapse all" : "Expand all", () => {
          expand(new Map([...expanded, ...expandable.map(p => [p.node.id, !collapse])])); pickChild(null); setCamera(null);
        }, { disabled: blocked }) : null,
        button("−", () => zoom(.84), { "aria-label": "Zoom out" }),
        button(Math.round(camera.scale * 100) + "%", () => setCamera(null), { title: "Fit map", "aria-label": "Fit map" }),
        button("+", () => zoom(1.18), { "aria-label": "Zoom in" }),
        button("Refresh", reloadMap, { disabled: blocked }),
        access === "edit" ? button("Sync connections", () => save({ action: "sync_connections" }), { disabled: blocked }) : ui.Note("View only")),
      marks.size && !narrow && marks.size <= 15 ? h(ui.Toolbar, null,
        button("All tools", () => change(setTool, "all"), { variant: tool === "all" ? "subtle" : "ghost", disabled: blocked }),
        ...[...marks].map(([id, m]) => button(h(React.Fragment, null, tile(id, 18), m.name, ui.Value(m.count)),
          () => change(setTool, tool === id ? "all" : id), { key: id, variant: id === tool ? "prominent" : "outline", disabled: blocked }))) : null,
      h(ui.BoardWorkspace, { label: "Money Map", showing: !!node,
        board: layout.points.size ? h(Diagram, { layout, selected, child, choose, toggle, camera, setCamera, view, measure, map }) :
          h(ui.EmptyState, { title: map.nodes.length ? "No matching steps" : "No connections on this map",
            action: map.nodes.length ? button("Clear filters", clear) : tools.manage ? button("Connect a tool", () => openTab("tools", { params: { view: "add" } })) : null }),
        detail: node ? h(Inspector, { key: mapPort(node.id, child), map, node, child, choose, toggle, open: layout.points.get(node.id)?.open,
          openTab, copyText, openExternal, save, busy, note, setNote, links: full.edges }) : null }));
  };
}
