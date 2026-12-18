// Black 4 Plugin QA, Milestone 4: a picture of the verified surface, drawn
// in-process. The surface is cloned, everything the snapshot would leave out
// is cut from the clone, secrets are scrubbed, and media whose contents
// cannot be checked (images, video, canvases, frames, CSS backgrounds) is
// replaced with a plain placeholder, so the clone never fetches anything
// and no pixel comes from outside the boundary. Then SVG foreignObject is
// drawn to a canvas. Where the webview refuses to export that canvas, the
// tool says so instead of pretending.

const QA_OPAQUE = new Set(["IMG", "PICTURE", "VIDEO", "AUDIO", "CANVAS", "IFRAME", "OBJECT", "EMBED", "WEBVIEW", "SVG", "IMAGE"]);
/** Live pages drawn by another browser view: a screenshot can only show them as grey, never their content. */
const QA_EMBEDDED = new Set(["IFRAME", "OBJECT", "EMBED", "WEBVIEW"]);
const QA_DROP = new Set(["SCRIPT", "LINK", "STYLE", "SOURCE", "TRACK", "META", "NOSCRIPT", "TEMPLATE"]);
const QA_CAPTURE_NODES = 4000;
const QA_PLACEHOLDER = "#9ca3af";

/** A computed style written inline, minus every url(): nothing in the clone may load anything. A url() background becomes the placeholder colour. */
function qaInlineStyle(style) {
  if (!style) return { css: "", media: false };
  const out = [];
  let media = false;
  for (let i = 0; i < style.length; i++) {
    const name = style[i];
    const value = style.getPropertyValue(name);
    if (/url\(|image-set\(|element\(/i.test(value)) { if (/background|mask|border-image|list-style/i.test(name)) media = true; continue; }
    if (name === "content" || name === "cursor") continue;
    out.push(`${name}:${value}`);
  }
  if (media) out.push(`background-color:${QA_PLACEHOLDER}`);
  return { css: out.join(";"), media };
}

/**
 * The cleaned clone of `root`: `exclude` subtrees cut, secret fields and
 * secret-looking text scrubbed, opaque media replaced by sized placeholders,
 * styles inlined without any url(). `report` counts what was removed.
 */
export function qaPrepareCapture(root, { doc = root?.ownerDocument ?? globalThis.document, exclude = () => false, inlineStyles = true } = {}) {
  const report = { excluded: 0, media: 0, embeddedViews: 0, secrets: 0, nodes: 0, truncated: false };
  const view = doc?.defaultView;
  const copyOf = (orig) => {
    report.nodes += 1;
    if (report.nodes > QA_CAPTURE_NODES) { report.truncated = true; return null; }
    if (orig.nodeType === 3) {
      const raw = String(orig.data ?? orig.textContent ?? "");
      const clean = qaScrub(raw);
      if (clean !== raw) report.secrets += 1;
      return doc.createTextNode(clean);
    }
    if (orig.nodeType !== 1) return null;
    const tag = String(orig.tagName).toUpperCase();
    if (QA_DROP.has(tag)) return null;
    const box = orig.getBoundingClientRect?.() ?? { width: 0, height: 0 };
    const imageInput = tag === "INPUT" && String(orig.getAttribute?.("type") ?? "").toLowerCase() === "image";
    // Buzz draws live pages (review and report previews) as a div with data-browser-session under a native view.
    const browserView = orig.getAttribute?.("data-browser-session") != null;
    if (QA_OPAQUE.has(tag) || imageInput || browserView) {
      report.media += 1;
      if (QA_EMBEDDED.has(tag) || browserView) report.embeddedViews += 1;
      const stand = doc.createElement("div");
      stand.setAttribute("data-qa-placeholder", browserView ? "live-page" : tag.toLowerCase());
      // Keep where the media sat (position, flex, grid), so the grey box covers the same spot.
      const computed = view?.getComputedStyle?.(orig);
      const kept = inlineStyles ? qaInlineStyle(computed).css : "";
      const display = computed?.display === "inline" || !computed ? "display:inline-block;" : "";
      stand.setAttribute("style", `${kept}${kept ? ";" : ""}${display}width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;background-image:none;background-color:${QA_PLACEHOLDER}`);
      return stand;
    }
    const copy = doc.createElement(tag.toLowerCase());
    for (const attr of ["role", "aria-label", "aria-checked", "aria-selected", "aria-expanded", "type", "disabled", "colspan", "rowspan"]) {
      const value = orig.getAttribute?.(attr);
      if (value != null) copy.setAttribute(attr, value);
    }
    if (inlineStyles) {
      const style = qaInlineStyle(view?.getComputedStyle?.(orig));
      if (style.media) report.media += 1;
      if (style.css) copy.setAttribute("style", style.css);
    }
    // A text box built from contenteditable or role=textbox is scrubbed like an input.
    if (isTextField(orig) && isSecretField(orig, fieldLabels(orig, doc, root, exclude))) {
      report.secrets += 1;
      copy.appendChild(doc.createTextNode("[REDACTED]"));
      return copy;
    }
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      const secret = isSecretField(orig, fieldLabels(orig, doc, root, exclude));
      const raw = String(orig.value ?? "");
      const scrubbed = qaScrub(raw);
      if (secret || scrubbed !== raw) report.secrets += 1;
      const value = secret ? "[REDACTED]" : scrubbed;
      if (tag === "TEXTAREA") copy.appendChild(doc.createTextNode(value));
      else copy.setAttribute("value", value);
      return copy;
    }
    // foreignObject draws a scrolled box from its top: shift its content by the scroll so the picture matches the screen.
    const scrolled = (orig.scrollTop ?? 0) > 0 || (orig.scrollLeft ?? 0) > 0;
    let target = copy;
    if (scrolled) {
      target = doc.createElement("div");
      target.setAttribute("data-qa-scroll", "");
      // Keep the box's own layout (flex, grid, gaps) on the shifted wrapper, so its children lay out as on screen.
      const computed = view?.getComputedStyle?.(orig);
      const layout = inlineStyles && computed ? ["display", "flex-direction", "flex-wrap", "justify-content", "align-items", "align-content", "gap", "row-gap", "column-gap",
        "grid-template-columns", "grid-template-rows", "grid-auto-flow", "grid-auto-columns", "grid-auto-rows"]
        .map((name) => [name, computed.getPropertyValue?.(name)]).filter(([, value]) => value && value !== "normal" && !/url\(/i.test(value))
        .map(([name, value]) => `${name}:${value}`).join(";") : "";
      target.setAttribute("style", `${layout}${layout ? ";" : ""}min-width:100%;transform:translate(${-Math.round(orig.scrollLeft ?? 0)}px,${-Math.round(orig.scrollTop ?? 0)}px)`);
      copy.setAttribute("style", `${copy.getAttribute?.("style") ?? ""};overflow:hidden`);
      copy.appendChild(target);
    }
    for (const child of [...(orig.childNodes ?? orig.children ?? [])]) {
      if (child.nodeType === 1 && (exclude(child) || child.getAttribute?.("aria-hidden") === "true" || child.hasAttribute?.("hidden"))) { report.excluded += 1; continue; }
      const next = copyOf(child);
      if (next) target.appendChild(next);
      if (report.truncated) break;
    }
    return copy;
  };
  const clone = root ? copyOf(root) : null;
  // The root sits at the drawing's origin, whatever offset it had on screen.
  if (clone && inlineStyles) clone.setAttribute("style", `${clone.getAttribute?.("style") ?? ""};margin:0;position:relative;top:0;left:0;right:auto;bottom:auto;transform:none`);
  return { clone, report };
}

/** Draws a prepared clone to PNG through SVG foreignObject. Resolves to base64 PNG, or throws with a reason. */
export async function qaRasterize(clone, { doc = globalThis.document, width, height, maxWidth = 1280 } = {}) {
  const view = doc?.defaultView ?? globalThis;
  const w = Math.max(1, Math.min(Math.round(width), maxWidth));
  const scale = w / Math.max(1, width);
  const h = Math.max(1, Math.min(Math.round(height * scale), 4000));
  clone.setAttribute?.("xmlns", "http://www.w3.org/1999/xhtml");
  const markup = new view.XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${Math.round(width)}" height="${Math.round(height)}" transform="scale(${scale})">${markup}</foreignObject></svg>`;
  const image = new view.Image();
  image.decoding = "sync";
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("render_failed"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = doc.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(image, 0, 0, w, h);
  let url;
  try { url = canvas.toDataURL("image/png"); } catch { throw new Error("export_blocked"); }
  if (typeof url !== "string" || !url.startsWith("data:image/png;base64,")) throw new Error("export_blocked");
  return url.slice("data:image/png;base64,".length);
}
