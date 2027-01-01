// ---- Black 4 Company, Brand: the kit agents work from, in a person's words ---
// Zero React, zero network. Platform Control keeps the kit and decides who may change it.

/** What this person may do in Company beside people. Every role can read the Brand Kit. */
export function companyPermissions(account, businessId) {
  return { staff: account?.kind === "staff", brand: workspaceCan(account, businessId, "business:manage") };
}

const BRAND_RULES = Object.freeze([["identity", "Who you are"], ["voice", "Voice"], ["application", "Using the brand"], ["imagery", "Picture style"], ["layout", "Layout"], ["motion", "Motion"]]);
const BRAND_STATUS = { approved: "Approved", suggested: "Suggested", observed: "From a source" };
const BRAND_STATUS_MEANS = { approved: "A person approved it. It wins over everything else.", suggested: "Agents use it. Nobody has approved it yet.", observed: "Black 4 found it on your website or in a file. Nobody has approved it yet." };
/** Each kind of entry a person can write, and what Black 4 asks for. */
const BRAND_KINDS = Object.freeze({
  color: { add: "Add a color", title: "Color", list: "colors", fields: [
    { id: "name", label: "Name", max: 200, placeholder: "Moss" }, { id: "value", label: "Color", max: 200, placeholder: "#2d7a58" },
    { id: "role", label: "What it's for", max: 200, placeholder: "Buttons and links" }, { id: "usage", label: "How to use it", max: 2000, rows: 3, optional: true }] },
  font: { add: "Add a font", title: "Font", list: "typography", fields: [
    { id: "family", label: "Font", max: 300, placeholder: "Inter" }, { id: "role", label: "What it's for", max: 200, placeholder: "Headlines" },
    { id: "size", label: "Size", max: 100, optional: true, placeholder: "32px" }, { id: "weight", label: "Weight", max: 100, optional: true, placeholder: "600" }] },
  rule: { add: "Add guidance", title: "Guidance", list: "rules", fields: [
    { id: "title", label: "Title", max: 200, placeholder: "Sound like a neighbor" }, { id: "guidance", label: "What agents should do", max: 6000, rows: 6 },
    { id: "appliesWhen", label: "Only when", max: 500, optional: true, placeholder: "An order is late", description: "Leave it empty if it always applies." }] },
  file: { add: "Add a logo or file", title: "Picture", list: "assets", fields: [
    { id: "role", label: "What it's for", max: 200, placeholder: "Logo for dark backgrounds" }, { id: "usage", label: "How to use it", max: 2000, rows: 3, optional: true }] },
});

const BRAND_COLOR = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|hsl)a?\([\d.,%\s/a-z-]+\))$/i;
export const brandColorOk = (value) => BRAND_COLOR.test(String(value ?? "").trim());
/** A color as a small picture, since a screen never sets its own styles. Null for anything that isn't a color. */
export function brandSwatch(value) {
  if (!brandColorOk(value)) return null;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x=".5" y=".5" width="23" height="23" rx="5" fill="${String(value).trim()}" stroke="#808080" stroke-opacity=".4"/></svg>`)}`;
}
const brandOnDark = (asset) => brandLogoFor(asset) === "dark" || (!brandLogoFor(asset) && /reversed|white|dark|inverse/i.test(`${asset?.role ?? ""} ${asset?.name ?? ""}`));
/** A logo on the background it was made for, whatever theme Buzz is in. Other pictures fill their own frame. */
export function brandPicture(src, asset) {
  if (!src || asset?.kind !== "logo") return src;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 240"><rect width="480" height="240" rx="16" fill="${brandOnDark(asset) ? "#18181b" : "#fff"}"/><image href="${src}" x="40" y="40" width="400" height="160"/></svg>`)}`;
}

const brandFamily = (type) => String(type?.family ?? "").split(",")[0].replace(/["']/g, "").trim() || "Font";
const brandFontLine = (type) => [type.role, type.size, type.weight && `weight ${type.weight}`].filter(Boolean).join(" · ");
/** What a file's role says it is for, or "" while it only carries Black 4's own word for the kind of file. */
const brandAssetSays = (asset) => { const role = String(asset?.role ?? "").trim(); return /^(?:logo candidate|image|example|font|other|guide|template)$/i.test(role) ? "" : role; };
const brandAssetName = (asset) => brandAssetSays(asset) || String(asset?.name ?? "").trim() || "Picture";

/** What a person can add as a file: a picture (a logo or not), or a guide to read. Null for anything else. */
export const BRAND_FILE_ACCEPT = ".svg,.png,.jpg,.jpeg,.webp,.gif,.pdf";
export function brandFileKind(file) {
  const type = String(file?.contentType ?? ""), name = String(file?.name ?? "");
  if (/^image\/(?:svg\+xml|png|jpeg|webp|gif)$/i.test(type) || /\.(?:svg|png|jpe?g|webp|gif)$/i.test(name)) return "picture";
  return /^application\/pdf$/i.test(type) || /\.pdf$/i.test(name) ? "guide" : null;
}
/** The name Black 4 keeps a kit's own files under. Context leaves these out of its list, and the same file is only kept once. */
const brandFilePath = async (file) => `brand/asset-${await contextFileSha256(file.bytes)}.${file.name.split(".").pop().replace(/[^a-z0-9]/gi, "").slice(0, 10) || "bin"}`;
/** The background a chosen logo is for, read from its role as Black 4 does, or null. */
export function brandLogoFor(asset) {
  if (asset?.kind !== "logo" || asset.status !== "approved" || /alternate/i.test(asset.role ?? "")) return null;
  return /dark|reversed|inverse/i.test(asset.role ?? "") ? "dark" : /primary/i.test(asset.role ?? "") ? "light" : null;
}
/** What agents suggested and nobody has approved yet. */
export const brandWaiting = (kit) => (kit?.state !== "recorded" ? [] : Object.entries(BRAND_KINDS).flatMap(([kind, { list }]) =>
  (Array.isArray(kit[list]) ? kit[list] : []).filter((entry) => entry?.id && entry.status === "suggested" && entry.palette !== false).map((entry) => ({ kind, entry }))));

/** The kit as the screen lists it: what guides agents first, then what was only seen on a website. */
export function brandParts(kit) {
  if (kit?.state !== "recorded") return null;
  const list = (name) => (Array.isArray(kit[name]) ? kit[name].filter((row) => row?.id) : []);
  const rules = list("rules"), assets = list("assets"), fonts = list("typography");
  // What a website read measured is evidence for agents, not something a person wrote or chose.
  const seen = (row) => row.status === "observed";
  return {
    colors: list("colors").filter((color) => color.palette !== false),
    logos: assets.filter((asset) => asset.kind === "logo"),
    pictures: assets.filter((asset) => ["image", "example"].includes(asset.kind) && asset.preview),
    files: assets.filter((asset) => ["guide", "template"].includes(asset.kind)),
    fonts: fonts.filter((font) => !seen(font)), seenFonts: fonts.filter(seen),
    rules: BRAND_RULES.map(([id, label]) => ({ id, label, rows: rules.filter((rule) => rule.category === id && !seen(rule)) })).filter((group) => group.rows.length),
    seenRules: rules.filter(seen),
  };
}
/** What the kit still lacks, in words. */
export function brandMissing(kit) {
  const parts = brandParts(kit);
  if (!parts) return [];
  return [!parts.logos.length && "a logo", !parts.colors.length && "colors", !parts.fonts.length && !parts.seenFonts.length && "fonts",
    !parts.rules.some((group) => group.id === "voice") && "how you sound"].filter(Boolean);
}
const brandList = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

function brandFind(kit, id) {
  for (const [kind, { list }] of Object.entries(BRAND_KINDS)) {
    const entry = (Array.isArray(kit?.[list]) ? kit[list] : []).find((row) => row?.id === id);
    if (entry) return { kind, entry };
  }
  return null;
}
const brandEntryName = (kind, entry) => (kind === "font" ? brandFamily(entry) : kind === "file" ? brandAssetName(entry) : String((kind === "rule" ? entry.title : entry.name) ?? "").trim() || BRAND_KINDS[kind].title);

/** Why this entry can't be changed here, or null. Only someone who may approve changes what a person approved.
 * Black 4 sends long website readings cut short, so saving one would lose the rest. */
export function brandLocked(kind, entry, approver = false) {
  if (entry?.status === "approved") return approver ? null : "approved";
  return kind === "rule" && entry?.status === "observed" ? "seen" : null;
}

const brandDraft = (kind, entry) => ({ ...Object.fromEntries(BRAND_KINDS[kind].fields.map(({ id }) => [id, String(entry?.[id] ?? "")])), ...(kind === "rule" ? { category: entry?.category ?? "voice" } : {}) });
/** What's wrong with what was typed, or null. `entry`: the one being changed. */
export function brandDraftProblem(kind, draft, kit, entry = null) {
  const empty = BRAND_KINDS[kind].fields.find((field) => !field.optional && !draft[field.id]?.trim());
  if (empty) return { field: null, text: `Fill in “${empty.label}” first.` };
  if (kind === "color" && !brandColorOk(draft.value)) return { field: "value", text: "Use a color code like #2d7a58." };
  if (entry) return null;
  // Black 4 would change the one it has instead of adding a second.
  const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const taken = kind === "rule" ? kit?.rules?.some((r) => r.category === draft.category && same(r.title, draft.title))
    : kind === "color" ? kit?.colors?.some((c) => c.palette !== false && same(c.value, draft.value))
    : kind === "font" ? kit?.typography?.some((t) => same(t.role, draft.role) && same(t.family, draft.family)) : false;
  return taken ? { field: null, text: "The kit already has this one. Open it to change it." } : null;
}
/** What one saved entry sends. Only the fields on the form: Black 4 keeps the rest. */
export function brandEdit(kind, draft, entry = null) {
  const fields = Object.fromEntries(BRAND_KINDS[kind].fields.map(({ id }) => [id, draft[id].trim()]));
  return { [BRAND_KINDS[kind].list]: [{ ...(entry ? { id: entry.id } : {}), ...(kind === "rule" ? { category: draft.category } : {}), ...fields }] };
}

/** "larkfield.example" as an address Black 4 can read, or null. */
export function brandWebsite(text) {
  const typed = String(text ?? "").trim();
  if (!typed) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
const brandHost = (url) => String(url ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");
const brandSlug = (name) => String(name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");

/** What a finished website read found, in words. */
export function brandFound(found) {
  if (!found) return "";
  const parts = [[found.logos, "logo", "logos"], [found.palette, "color", "colors"], [found.fonts, "font", "fonts"], [found.images, "picture", "pictures"]]
    .filter(([count]) => count > 0).map(([count, one, many]) => toolsPlural(count, one, many));
  return parts.length ? `Found ${brandList(parts)} on ${toolsPlural(found.pages, "page", "pages")}.` : `Read ${toolsPlural(found.pages, "page", "pages")} and found no logo, colors or fonts.`;
}
/** Where a website read stands: "none", "running", "ready" to add, "added", or "failed". */
const brandReadState = (run) => (!run ? "none" : run.status === "running" ? "running" : run.status !== "succeeded" ? "failed" : run.appliedAt ? "added" : "ready");

export function brandProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "offline") return "Black 4 couldn't confirm that. Check what's here before you try again.";
  if (["brand_kit_changed", "brand_changed_here", "brand_revision_conflict"].includes(code)) return "Someone changed this while you had it open. Go back and check it, then make your change again.";
  if (code === "customer_admin_required") return "Your role doesn't include changing the brand. Ask an admin at your company.";
  if (code === "brand_revision_required") return "You already have a brand with this name.";
  if (code === "workspace_branding_changed" || code === "workspace_logo_changed") return "Someone changed this while you had it open. It shows the latest now. Try again.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
