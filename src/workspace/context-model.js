// ---- Black 4 Context: pure data model, URL routing and formatting ----------
// Zero React, zero network, zero DOM. Tested directly against plugins/black4/plugin.js.

const CONTEXT_PAGE = "black4-context";
const CONTEXT_TITLE = "Context";
const CONTEXT_PANEL_ID = "black4-context";
const CONTEXT_ORIGIN = "https://app.black4.ai";
const CONTEXT_HOME = `${CONTEXT_ORIGIN}/context`;

const CONTEXT_GROUPS_ORDER = Object.freeze([
  "Foundations",
  "Business & goals",
  "Customers & market",
  "Operations & rules",
  "Notes & decisions",
  "Sources & evidence",
  "Meetings",
  "Additional context",
  "Business", "Goals", "Brand", "Catalog", "Customer",
  "Marketing", "Sales", "Operations", "Finance", "Context", "Internal", "Sources", "General",
]);

const CONTEXT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
// Buzz refuses a request over 1 MiB, and a file grows by a third inside one. So only a small file goes
// with the save itself; the rest goes first, in the pieces Black 4 expects (its CONTEXT_FILE_PART_BYTES).
const CONTEXT_INLINE_FILE_BYTES = 256 * 1024;
const CONTEXT_FILE_PART_BYTES = 720 * 1024;

function contextFileBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
async function contextFileSha256(bytes) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The file a person picked, read into memory. Throws the words to show when it can't be sent. */
async function contextReadFile(rawFile) {
  const sizeBytes = Number(rawFile.size ?? 0);
  if (!sizeBytes) throw new Error("Choose a nonempty file.");
  if (sizeBytes > CONTEXT_UPLOAD_MAX_BYTES) throw new Error(`File is ${contextFormatBytes(sizeBytes)} — the largest is ${Math.round(CONTEXT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB.`);
  const bytes = new Uint8Array(await rawFile.arrayBuffer());
  return { name: String(rawFile.name || "document"), contentType: String(rawFile.type || "application/octet-stream"), sizeBytes: bytes.byteLength, sizeLabel: contextFormatBytes(bytes.byteLength), bytes };
}
/** A file as save_context_document takes it: with the save when it's small, else sent ahead in pieces small enough for Buzz. */
async function contextFilePayload(invoke, { businessId, path, file, onProgress = (_share) => {} }) {
  const { name, bytes } = file, contentType = file.contentType || "application/octet-stream";
  if (bytes.length <= CONTEXT_INLINE_FILE_BYTES) return { name, contentType, contentBase64: contextFileBase64(bytes) };
  const prepared = await invoke("prepare_context_upload", { businessId, path, name, contentType, sizeBytes: bytes.length, sha256: await contextFileSha256(bytes) });
  const uploadId = prepared?.uploadId;
  if (!uploadId) throw new Error("Black 4 didn't take the file. Try again.");
  const parts = Math.ceil(bytes.length / CONTEXT_FILE_PART_BYTES);
  let next = 0, sent = 0, failed = false;
  onProgress(0);
  const send = async () => {
    while (next < parts && !failed) {
      const part = next++;
      const args = { businessId, uploadId, part, contentBase64: contextFileBase64(bytes.subarray(part * CONTEXT_FILE_PART_BYTES, (part + 1) * CONTEXT_FILE_PART_BYTES)) };
      // Sending a piece twice changes nothing, so one lost answer doesn't cost the whole file.
      try { await invoke("send_context_file_part", args).catch(() => invoke("send_context_file_part", args)); } catch (error) { failed = true; throw error; }
      sent++;
      onProgress(sent / parts);
    }
  };
  await Promise.all([send(), send(), send()]);
  return { name, contentType, uploadId };
}

const CONTEXT_GROUP_DEFS = Object.freeze([
  { id: "Business & goals", label: "Business & goals", folder: "context", description: "Business identity, goals, agreements, people, brand narrative and shared language." },
  { id: "Customers & market", label: "Customers & market", folder: "context", description: "Customers, competitors, common questions and online presence." },
  { id: "Operations & rules", label: "Operations & rules", folder: "operations", description: "Operating playbooks, commercial rules, policies and processes." },
  { id: "Notes & decisions", label: "Notes & decisions", folder: "notes", description: "Decisions, corrections, learning, opportunities and experiments." },
  { id: "Sources & evidence", label: "Sources & evidence", folder: "sources", description: "Source documents, research, evidence and uploaded files." },
  { id: "Meetings", label: "Meetings", folder: "sources/meetings", description: "Meeting notes, walkthroughs and call takeaways." },
  { id: "Additional context", label: "Additional context", folder: "context", description: "Supporting background docs and reference notes." },
]);

const CONTEXT_ROUTE = Object.freeze({
  version: 1,
  validate: (params) => !!params && typeof params === "object" && !Array.isArray(params)
    && Object.entries(params).every(([key, value]) =>
      ["business", "path", "doc", "mode"].includes(key) && typeof value === "string" && value.length <= 240),
});

/** Unwrap an MCP tools/call answer, handling both `{ data }` envelopes and raw JSON. */
function contextUnwrap(result) {
  if (result?.ok === false || result?.structuredContent?.ok === false) throw new Error("Black 4 declined the request.");
  const parsed = result;
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "data" in parsed) {
    const keys = Object.keys(parsed);
    if (keys.every((k) => k === "data" || k === "ok" || k === "meta")) return parsed.data;
  }
  return parsed;
}

/** Business records and table CSVs need the requesting person's browser session on the app host. */
function workspaceDownloadUrl(link) {
  const prefix = `${CONTEXT_ORIGIN}/api/v1/client/downloads/`;
  const url = link?.url;
  if (typeof url !== "string" || !url.startsWith(prefix) || !/^[\w-]+\.[\w-]+$/.test(url.slice(prefix.length))) {
    throw new Error("Black 4 didn't send a link for this file. Try again.");
  }
  return url;
}

/** Parse a Platform Control Context URL or internal Context panel target.
 * Brand Kit URLs (/context/brand) open Company > Brand and return null here. */
function contextUrlParse(target) {
  if (typeof target !== "string") return null;
  const raw = target.trim();
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.origin !== CONTEXT_ORIGIN) return null;
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  if (pathname === "/context") {
    const businessId = (url.searchParams.get("business") ?? url.searchParams.get("businessId"))?.trim() || null;
    const doc = (url.searchParams.get("doc") ?? url.searchParams.get("path"))?.trim() || null;
    const mode = url.searchParams.get("mode")?.trim() || null;
    return { url: url.toString(), home: !businessId && !doc, businessId, doc, mode };
  }
  const match = pathname.match(/^\/businesses\/([^/]+)\/(?:context|brain)$/);
  if (!match) return null;
  let businessId;
  try { businessId = decodeURIComponent(match[1]).trim(); } catch { return null; }
  if (!businessId) return null;
  const doc = (url.searchParams.get("doc") ?? url.searchParams.get("path"))?.trim() || null;
  const mode = url.searchParams.get("mode")?.trim() || null;
  return { url: url.toString(), home: false, businessId, doc, mode };
}

/** Canonical URL for a business Context document (opens in Buzz side panel AND Platform Control web). */
function contextUrlFor({ businessId, doc, path, mode } = {}) {
  const params = new URLSearchParams();
  const ref = doc || path;
  if (ref) params.set("doc", ref);
  if (mode) params.set("mode", mode);
  const query = params.toString();
  if (!businessId) return query ? `${CONTEXT_HOME}?${query}` : CONTEXT_HOME;
  const base = `${CONTEXT_ORIGIN}/businesses/${encodeURIComponent(businessId)}/context`;
  return query ? `${base}?${query}` : base;
}

/** Black 4's one folder screen, opened for "sharepoint" or "google-drive": linking a folder is the only part of Context that stays on the web. */
function contextFoldersUrl(businessId, from) {
  if (!businessId) return CONTEXT_HOME;
  return `${CONTEXT_ORIGIN}/businesses/${encodeURIComponent(businessId)}/context?inbox=${encodeURIComponent(from)}`;
}

/** Who may see the Link a folder screen, and who may link one for this business. */
function contextSourcePermissions(account, businessId) {
  return {
    view: workspaceCanSee(account, businessId, "context"),
    connect: workspaceCan(account, businessId, "business:manage"),
  };
}

/** Whether a Context document is Black 4 staff-internal (hidden from customers). */
function contextIsInternal(doc) {
  if (!doc) return false;
  if (doc.audience === "internal") return true;
  const p = String(doc.path ?? "").toLowerCase();
  return p.startsWith("internal/") || p.startsWith("sources/meetings/");
}

/** Derive a clean display group for a Context document. */
function contextDocGroup(doc) {
  const assigned = doc?.contextGrouping?.groups?.[0] ?? doc?.contextMetadata?.groups?.[0];
  if (typeof assigned === "string" && assigned.trim()) return assigned.trim();
  const p = String(doc?.path ?? "").trim();
  if (!p) return "General";
  const lower = p.toLowerCase();
  if (/^(profile|goals|rules|notes)\.md$/.test(lower)) return "Foundations";
  if (lower.startsWith("sources/meetings/")) return "Meetings";
  if (lower.startsWith("operations/") || lower.startsWith("playbooks/") || lower.startsWith("policies/") || lower.startsWith("runbooks/")) return "Operations & rules";
  if (lower.startsWith("notes/") || lower.startsWith("decisions/") || lower.startsWith("learnings/")) return "Notes & decisions";
  if (lower.startsWith("internal/")) return "Internal";
  if (lower.startsWith("sources/")) return "Sources & evidence";
  if (lower.startsWith("goals/")) return "Business & goals";
  if (lower.startsWith("brand/")) return "Brand";
  if (lower.startsWith("context/")) return "Additional context";
  if (p.includes("/")) {
    const first = p.slice(0, p.indexOf("/")).trim();
    if (first) return first.charAt(0).toUpperCase() + first.slice(1);
  }
  return "General";
}

/** Case-insensitive multi-token filter across title, path, description, groups and headings. */
function contextDocMatches(doc, query) {
  const tokens = String(query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = [
    doc?.title,
    doc?.file?.name,
    doc?.path,
    doc?.description,
    ...(doc?.headings ?? []),
    ...(doc?.contextGrouping?.groups ?? []),
    ...(doc?.contextMetadata?.groups ?? []),
  ].filter(Boolean).join("\n").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** Organize documents and foundation topics into searchable, filtered groups. */
function contextOrganize(documents = [], defaults = null, { filter = "all", search = "", sort = "recent" } = {}) {
  const allDocs = Array.isArray(documents) ? documents.filter((d) => d && typeof d.path === "string") : [];
  const byPath = new Map();
  for (const doc of allDocs) byPath.set(doc.path.toLowerCase(), doc);

  const topics = Array.isArray(defaults?.topics) ? defaults.topics : [];
  const foundationPaths = new Set();
  const rawFoundations = topics.map((topic) => {
    const docPath = topic.document?.path ?? topic.path;
    const matched = (docPath && byPath.get(String(docPath).toLowerCase()))
      || (topic.path && byPath.get(String(topic.path).toLowerCase()))
      || (topic.alternatePaths ?? []).map((p) => byPath.get(String(p).toLowerCase())).find(Boolean)
      || null;
    if (matched) foundationPaths.add(matched.path.toLowerCase());
    const coverageState = topic.coverage?.state ?? (matched ? "document" : topic.state === "present" ? "document" : "missing");
    return {
      id: topic.id,
      title: topic.title || topic.path,
      path: topic.path,
      description: topic.description || "",
      template: topic.template || "",
      capture: Array.isArray(topic.capture) ? topic.capture : [],
      group: topic.group || "Foundations",
      coverageState,
      coveragePath: topic.coverage?.path ?? matched?.path ?? null,
      coverageHeading: topic.coverage?.heading ?? null,
      document: matched,
    };
  });

  const q = String(search ?? "").trim();
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const topicMatches = (topic) => {
    if (!tokens.length) return true;
    const hay = [topic.title, topic.path, topic.description, topic.document?.title, ...(topic.document?.headings ?? [])].filter(Boolean).join("\n").toLowerCase();
    return tokens.every((t) => hay.includes(t));
  };

  let internalCount = 0;
  let customerCount = 0;
  for (const doc of allDocs) {
    if (contextIsInternal(doc)) internalCount++;
    else customerCount++;
  }
  const missingFoundationsCount = rawFoundations.filter((t) => t.coverageState === "missing").length;

  const foundations = (filter === "all" || filter === "foundations")
    ? rawFoundations.filter(topicMatches)
    : [];

  const libraryPool = allDocs.filter((doc) => {
    if (filter === "foundations") return false;
    if (filter === "internal" && !contextIsInternal(doc)) return false;
    if (filter === "customer" && contextIsInternal(doc)) return false;
    if (filter === "all" && !q && foundationPaths.has(doc.path.toLowerCase())) return false;
    return contextDocMatches(doc, q);
  });

  const cmp = (a, b) => {
    if (sort === "name") return String(a.title || a.path).localeCompare(String(b.title || b.path));
    const ta = Date.parse(a.updatedAt ?? "") || 0;
    const tb = Date.parse(b.updatedAt ?? "") || 0;
    if (tb !== ta) return tb - ta;
    return String(a.path).localeCompare(String(b.path));
  };

  const groupMap = new Map();
  for (const doc of libraryPool) {
    const name = contextDocGroup(doc);
    if (!groupMap.has(name)) groupMap.set(name, []);
    groupMap.get(name).push(doc);
  }
  const groupRank = (name) => {
    const idx = CONTEXT_GROUPS_ORDER.indexOf(name);
    return idx >= 0 ? idx : CONTEXT_GROUPS_ORDER.length + 1;
  };
  const groups = [...groupMap.entries()]
    .sort((a, b) => (groupRank(a[0]) - groupRank(b[0])) || a[0].localeCompare(b[0]))
    .map(([name, items]) => ({ name, documents: items.sort(cmp) }));

  const shownCount = libraryPool.length + foundations.filter((f) => f.document).length;
  return {
    foundations,
    groups,
    totalCount: allDocs.length,
    shownCount,
    internalCount,
    customerCount,
    missingFoundationsCount,
  };
}

/** Find a document in a list by either exact document id or case-insensitive path. */
function contextFindDoc(documents = [], ref) {
  if (!ref || !Array.isArray(documents)) return null;
  const target = String(ref).trim();
  if (!target) return null;
  const lower = target.toLowerCase();
  return documents.find((d) => d?.id === target)
    ?? documents.find((d) => String(d?.path ?? "").toLowerCase() === lower)
    ?? null;
}

/** Normalize a Buzz community host or relay URL to lowercase host. */
function contextNormalizeHost(value) {
  const raw = String(value ?? "").replace(/^relay:/, "").trim();
  if (!raw) return "";
  try {
    return new URL(raw.includes("://") ? raw : `wss://${raw}`).host.toLowerCase();
  } catch {
    return "";
  }
}

/** Resolve the active business: explicit request > community host match > remembered > first active. */
function contextPickBusiness(businesses = [], { requestedId, communityOrigin, rememberedId } = {}) {
  const active = (Array.isArray(businesses) ? businesses : [])
    .filter((b) => b && typeof b.businessId === "string" && b.status !== "retired");
  if (!active.length) return null;
  if (requestedId) {
    const exact = active.find((b) => b.businessId === requestedId);
    if (exact) return exact;
  }
  if (communityOrigin) {
    const host = contextNormalizeHost(communityOrigin);
    if (host) {
      const matched = active.filter((row) =>
        contextNormalizeHost(row.buzzCommunity?.communityId ?? row.buzzCommunity?.host) === host);
      if (matched.length === 1) return matched[0];
    }
  }
  if (rememberedId) {
    const remembered = active.find((b) => b.businessId === rememberedId);
    if (remembered) return remembered;
  }
  return active[0];
}

/** Use the same relative times as Jobs and Goals. */
function contextFormatAge(iso, now = Date.now()) {
  return workAgo(iso, now) ?? "—";
}

/** Human byte size ("420 B", "3.4 KB"). */
function contextFormatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// History can contain internal actor references. Never show those as names.
function contextAuthorLabel(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return !text || /[@|:]|^[a-f0-9]{64}$|^npub1/i.test(text) ? "" : text;
}

/** Who saved a revision themselves: their name, or the address Black 4 recorded for them. */
function contextPersonLabel(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return contextAuthorLabel(text) || (/^[^\s@|:]+@[^\s@|:]+$/.test(text) ? text : "");
}

function contextManualAuthor(name, staff) {
  const author = contextAuthorLabel(name);
  const team = staff ? "Black 4" : "Business team";
  return author ? author.slice(0, 100) + " · " + team : team;
}

function contextRevisionByline(rev) {
  if (!rev) return { actor: "Unknown", badge: "Edit", detail: "" };
  if (rev.changeSource === "sync") {
    return {
      actor: "SharePoint sync",
      badge: "Synced",
      detail: rev.origin?.version ? `v${rev.origin.version}` : "",
    };
  }
  const name = contextAuthorLabel(rev.changedBy);
  const requester = contextAuthorLabel(rev.requestedBy);
  // Until Black 4 could tell a person's save from an agent's, a manual save was recorded as an agent operation.
  if (rev.agent === "Black 4 in Buzz" && rev.model === "Manual edit (no AI)") {
    return { actor: requester || "Signed-in Buzz user", badge: "Manual edit", detail: "" };
  }
  if (rev.changeSource === "import") return { actor: name || "Import", badge: "Import", detail: "" };
  if (rev.changeSource === "agent" || rev.agent) {
    return {
      actor: contextAuthorLabel(rev.agent) || name || "Agent",
      badge: "Agent",
      detail: [rev.model, requester && `asked by ${requester}`].filter(Boolean).join(" · "),
    };
  }
  const customer = rev.changeSource === "customer";
  return { actor: contextPersonLabel(rev.changedBy) || (customer ? "Business team" : "Black 4 staff"), badge: customer ? "Customer" : "Staff", detail: "" };
}

function contextDocAuthor(doc, history) {
  if (!doc?.revision || !Array.isArray(history?.revisions)) return "";
  const rev = history.revisions.find(r => r.revision === doc.revision && (!r.path || r.path === doc.path));
  return rev ? contextRevisionByline(rev).actor : "";
}

/** Summarize agent delivery receipts for a specific document id. */
function contextDeliverySummary(deliveries = [], docId) {
  if (!docId || !Array.isArray(deliveries)) return { total: 0, mcpCount: 0, latest: null };
  const hits = [];
  for (const delivery of deliveries) {
    const entry = delivery?.manifest?.documents?.find((d) => d.id === docId);
    if (!entry) continue;
    const current = delivery?.current?.find((c) => c.documentId === docId) ?? null;
    hits.push({
      id: delivery.id,
      purpose: delivery.purpose,
      createdAt: delivery.createdAt,
      deliveredRevision: entry.revision,
      status: current?.status ?? "unchanged",
      currentRevision: current?.revision ?? entry.revision,
    });
  }
  hits.sort((a, b) => (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0));
  const mcpHits = hits.filter((h) => h.purpose === "mcp");
  return {
    total: hits.length,
    mcpCount: mcpHits.length,
    latest: mcpHits[0] ?? hits[0] ?? null,
    recent: hits.slice(0, 8),
  };
}

/** Turn arbitrary text into a clean kebab-case file slug. */
function contextSlug(text, fallback = "note") {
  const clean = String(text ?? "")
    .toLowerCase()
    .replace(/[`*_~#[\]()<>]/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || fallback;
}

/** Build a clean, sourced Context draft from a Buzz chat message. */
function contextDraftFromMessage(message, { channelName = "", isPublic = false, now = new Date() } = {}) {
  const raw = String(message?.content ?? "").trim();
  const dateStr = now.toISOString().slice(0, 10);
  const firstLine = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "Note from Buzz";
  const cleanedTitle = firstLine
    .replace(/^#+\s*/, "")
    .replace(/^[@#][A-Za-z0-9._-]+\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72) || "Note from Buzz";
  const sourceLink = isPublic && message?.channelId && message?.id
    ? `buzz://message?channel=${encodeURIComponent(message.channelId)}&id=${encodeURIComponent(message.id)}`
    : null;
  const where = channelName ? `#${channelName.replace(/^#/, "")}` : "Buzz";
  const sourceLine = sourceLink
    ? `_Source: ${where} (${dateStr}) — ${sourceLink}_`
    : `_Captured from private Buzz chat (${dateStr}); link omitted._`;
  const body = `# ${cleanedTitle}\n\n${raw}\n\n${sourceLine}\n`;
  const appendBlock = `## ${dateStr} — ${cleanedTitle}\n\n${raw}\n\n${sourceLine}`;
  const slug = contextSlug(cleanedTitle, `note-${dateStr}`);
  return {
    title: cleanedTitle,
    newPath: `context/${slug}.md`,
    body,
    appendBlock,
    note: sourceLink ? `Captured from ${where} (${sourceLink})` : `Captured from Buzz (${dateStr})`,
    sourceLink,
  };
}

/** Check whether an error looks like an optimistic-concurrency revision conflict. */
function contextIsRevisionConflict(error) {
  const code = String(error?.serverCode ?? error?.code ?? "").toLowerCase();
  const status = Number(error?.status ?? error?.httpStatus ?? 0);
  const msg = String(error?.message ?? error ?? "").toLowerCase();
  return status === 409 || code.includes("revision") || code.includes("conflict") || /expectedrevision|revision (?:mismatch|conflict)|stale revision|changed since you read/i.test(msg);
}

/** Look up a plain-English description for a Context group (from defaults or canonical table). */
function contextGroupDescription(name, defaults = null) {
  const target = String(name ?? "").trim().toLowerCase();
  if (!target) return "";
  const fromDefaults = (Array.isArray(defaults?.groups) ? defaults.groups : [])
    .find((g) => String(g?.name ?? "").trim().toLowerCase() === target);
  if (fromDefaults?.description) return fromDefaults.description;
  const fallback = CONTEXT_GROUP_DEFS.find((g) => g.id.toLowerCase() === target);
  return fallback?.description ?? "";
}

/** Auto-derive a clean Context file path from a title (or uploaded filename), group, and visibility. */
function contextPathForDraft({ title = "", group = "Operations & rules", audience = "customer", fileName = "" } = {}) {
  const baseName = String(title || "").trim()
    || String(fileName || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  const slug = contextSlug(baseName, "document");
  if (audience === "internal") return `internal/${slug}.md`;
  const def = CONTEXT_GROUP_DEFS.find((g) => g.id === group) ?? CONTEXT_GROUP_DEFS[2];
  const folder = def.folder || "context";
  return `${folder}/${slug}.md`;
}

/** Extract Notion-style section outline entries from doc.headings or Markdown headings. */
function contextExtractHeadings(doc) {
  const titleNorm = String(doc?.title ?? "").trim().toLowerCase();
  const out = [];
  const body = String(doc?.body ?? "");
  if (body) {
    let inFence = false;
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (/^```/.test(line)) { inFence = !inFence; continue; }
      if (inFence) continue;
      const m = /^(#{1,3})\s+(.+?)\s*#*$/.exec(line);
      if (!m) continue;
      const level = m[1].length;
      const text = m[2].replace(/[`*_~]/g, "").trim();
      if (!text) continue;
      if (level === 1 && out.length === 0 && text.toLowerCase() === titleNorm) continue;
      out.push({ level, text });
    }
  }
  if (!out.length && Array.isArray(doc?.headings)) {
    for (const heading of doc.headings) {
      const text = String(heading ?? "").trim();
      if (!text || text.toLowerCase() === titleNorm) continue;
      out.push({ level: 2, text });
    }
  }
  return out.slice(0, 20);
}

/** Strip a duplicate leading `# Title` line when the reader already renders `doc.title` as its H1. */
function contextStripLeadingTitle(body, title) {
  const raw = String(body ?? "");
  const cleanTitle = String(title ?? "").trim().toLowerCase();
  if (!raw || !cleanTitle) return raw;
  const lines = raw.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i += 1;
  const m = /^#\s+(.+?)\s*#*$/.exec(lines[i]?.trim() ?? "");
  if (!m) return raw;
  const h1 = m[1].replace(/[`*_~]/g, "").trim().toLowerCase();
  if (h1 !== cleanTitle) return raw;
  const rest = lines.slice(i + 1);
  while (rest.length && !rest[0].trim()) rest.shift();
  return rest.join("\n");
}

/** Append a new section cleanly to an existing markdown document body. */
function contextAppendMarkdown(existingBody, addition) {
  const base = String(existingBody ?? "").trimEnd();
  const extra = String(addition ?? "").trim();
  if (!base) return `${extra}\n`;
  if (!extra) return `${base}\n`;
  return `${base}\n\n${extra}\n`;
}

/** Normalize existing contextMetadata into a clean v1 object preserving groups, links and about tags. */
function contextNormalizeMetadata(existing) {
  const groups = Array.isArray(existing?.groups)
    ? [...new Set(existing.groups.map((g) => String(g ?? "").trim()).filter(Boolean))].slice(0, 20)
    : [];
  const rawLinks = Array.isArray(existing?.links) ? existing.links : [];
  const seenIds = new Set();
  const links = [];
  for (const l of rawLinks) {
    if (!l?.targetDocumentId) continue;
    const id = String(l.id || `lnk_${l.targetDocumentId}`).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 160);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    links.push({
      id,
      targetDocumentId: String(l.targetDocumentId),
      mode: l.mode === "reference" ? "reference" : "read_with",
    });
  }
  const rawAbout = Array.isArray(existing?.about) ? existing.about : [];
  const seenAbout = new Set();
  const about = [];
  for (const a of rawAbout) {
    if (!a || !a.kind) continue;
    if ((a.kind === "object" || a.kind === "metric") && typeof a.key === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(a.key)) {
      const k = `${a.kind}:${a.key}`;
      if (seenAbout.has(k)) continue;
      seenAbout.add(k);
      about.push({ kind: a.kind, key: a.key });
    } else if (a.kind === "board_box" && a.boardId && a.boxId) {
      const k = `board_box:${a.boardId}:${a.boxId}`;
      if (seenAbout.has(k)) continue;
      seenAbout.add(k);
      about.push({ kind: "board_box", boardId: String(a.boardId), boxId: String(a.boxId) });
    }
  }
  return { version: 1, groups, links, ...(about.length ? { about } : {}) };
}

/** Replace the document's presentation group while preserving authored links and about tags. */
function contextWithGroup(existing, group) {
  const base = contextNormalizeMetadata(existing);
  const g = String(group ?? "").trim();
  return { ...base, groups: g ? [g] : [] };
}

/** Add or update a document link ("read_with" or "reference") in contextMetadata. */
function contextUpsertLink(existing, targetDocumentId, mode = "read_with") {
  const base = contextNormalizeMetadata(existing);
  const target = String(targetDocumentId ?? "").trim();
  if (!target) return base;
  const nextMode = mode === "reference" ? "reference" : "read_with";
  const found = base.links.find((l) => l.targetDocumentId === target);
  if (found) {
    return {
      ...base,
      links: base.links.map((l) => (l.targetDocumentId === target ? { ...l, mode: nextMode } : l)),
    };
  }
  let id = `lnk_${target.replace(/[^A-Za-z0-9_-]/g, "_")}`.slice(0, 160);
  const used = new Set(base.links.map((l) => l.id));
  let n = 2;
  while (used.has(id)) id = `lnk_${target.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 140)}_${n++}`;
  return { ...base, links: [...base.links, { id, targetDocumentId: target, mode: nextMode }] };
}

/** Remove an authored link by link id or targetDocumentId. */
function contextRemoveLink(existing, idOrTarget) {
  const base = contextNormalizeMetadata(existing);
  return {
    ...base,
    links: base.links.filter((l) => l.id !== idOrTarget && l.targetDocumentId !== idOrTarget),
  };
}

/** Validate a glossary semantic key (lowercase snake_case). */
function contextAboutKeyProblem(key) {
  const trimmed = String(key ?? "").trim();
  if (!trimmed) return "Enter a glossary key like orders or net_revenue.";
  if (!/^[a-z][a-z0-9_]{0,79}$/.test(trimmed)) return "Use lowercase letters, digits and underscores, starting with a letter.";
  return "";
}

/** Add a glossary object or metric tag to contextMetadata.about. */
function contextAddAbout(existing, kind, key) {
  const base = contextNormalizeMetadata(existing);
  const k = String(key ?? "").trim();
  if ((kind !== "object" && kind !== "metric") || contextAboutKeyProblem(k)) return base;
  const prev = base.about ?? [];
  if (prev.some((a) => a.kind === kind && a.key === k)) return base;
  return { ...base, about: [...prev, { kind, key: k }] };
}

/** Remove a glossary object or metric tag from contextMetadata.about. */
function contextRemoveAbout(existing, kind, key) {
  const base = contextNormalizeMetadata(existing);
  const next = (base.about ?? []).filter((a) => !(a.kind === kind && a.key === key));
  const out = { version: 1, groups: base.groups, links: base.links };
  if (next.length) out.about = next;
  return out;
}
