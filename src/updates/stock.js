// The release packer flips this only in stock Buzz's Core download.
// A managed policy owns its own pins and consent prompts.
const STOCK_BUZZ_DOWNLOAD = false;
// The staging download must not offer the current production build as an upgrade.
// Promotion preserves this pin and the next production revision is still offered.
const STOCK_PREVIOUS_CORE = "";
const STOCK_RELEASE_FEED = "https://api.black4.ai/api/v1/agent-hosts/buzz/plugins";
const STOCK_SUBSCRIPTIONS_PAGE = "https://app.black4.ai/api/v1/agent-hosts/buzz/plugins/subscriptions";
const STOCK_PLUGINS = [
  { key: "core", id: "ai.black4", file: "black4-core.json" },
  { key: "subscriptions", id: "ai.black4.subscriptions", file: "black4-local-subscriptions.json" },
];
// Staging and production Core are the same packed bytes (promotion copies the
// staged file), so a build cannot know its channel from a constant. Core is
// on staging when its installed SHA-256 is one of the staging feed's builds
// and not the production build. A production install never matches, so
// customers see exactly what they saw before.
const STOCK_STAGING_FEED = "https://api.black4.ai/api/v1/agent-hosts/buzz/plugins/staging";
const STOCK_STAGING_FEED_MAX = 64 * 1024;
const STOCK_STAGING_BUILDS_MAX = 30;
const STOCK_STAGING_NOTICE_MAX = 200;
/** "What's new" lines shown for a staging update; the rest are counted. */
export const STAGING_CHANGES_SHOWN = 8;

const sha256Pattern = /^[a-f0-9]{64}$/;

/** A pinned release asset of this repository, or null. */
function releaseAssetUrl(value, tagPattern, file) {
  if (typeof value !== "string") return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  const [, owner, repo, releasePath, download, tag, asset, extra] = url.pathname.split("/");
  if (url.origin !== "https://github.com" || url.username || url.password || url.search || url.hash
    || owner !== "joeyblack4" || repo !== "black4-buzz" || releasePath !== "releases" || download !== "download"
    || typeof tag !== "string" || !tagPattern(tag) || asset !== file || extra !== undefined) return null;
  return url.href;
}

/** One change line of a staging build, or null. Its notice is plain text on one line. */
function stagingChange(entry) {
  const number = entry?.number;
  if (!Number.isSafeInteger(number) || number <= 0 || typeof entry.url !== "string" || typeof entry.notice !== "string") return null;
  const url = `https://github.com/joeyblack4/black4-buzz/pull/${number}`;
  if (entry.url !== url) return null;
  let notice = entry.notice.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (!notice) return null;
  if (notice.length > STOCK_STAGING_NOTICE_MAX) notice = `${notice.slice(0, STOCK_STAGING_NOTICE_MAX - 1).trimEnd()}…`;
  return { number, url, notice };
}

/**
 * Parses the staging feed (newest build first). Anything off-contract
 * rejects the whole feed, as the production feed does: null.
 */
export function parseStagingFeed(body) {
  if (typeof body !== "string" || body.length > STOCK_STAGING_FEED_MAX) return null;
  let payload;
  try { payload = JSON.parse(body); } catch { return null; }
  const production = payload?.production;
  if (production !== null && !(typeof production?.sha256 === "string" && sha256Pattern.test(production.sha256))) return null;
  const builds = payload?.builds;
  if (!Array.isArray(builds) || builds.length === 0 || builds.length > STOCK_STAGING_BUILDS_MAX) return null;
  const parsed = [];
  for (const build of builds) {
    const commit = build?.commit;
    if (typeof commit !== "string" || !/^[a-f0-9]{40}$/.test(commit)) return null;
    const core = build.core;
    if (core?.id !== "ai.black4" || typeof core.sha256 !== "string" || !sha256Pattern.test(core.sha256)) return null;
    const url = releaseAssetUrl(core.url, (tag) => tag === `staging-${commit}`, "black4-core.json");
    if (!url) return null;
    if (!Array.isArray(build.changes)) return null;
    const changes = [];
    for (const entry of build.changes) {
      const change = stagingChange(entry);
      if (!change) return null;
      changes.push(change);
    }
    parsed.push({ commit, core: { id: core.id, url, sha256: core.sha256 }, changes });
  }
  return { production: production ? production.sha256 : null, builds: parsed };
}

/**
 * Where an installed Core stands on the staging feed: null when it is not a
 * staging build (production, unknown, or the production digest), else the
 * newest staging build and what changed since the installed one, newest
 * first, one line per pull request, capped at STAGING_CHANGES_SHOWN.
 */
export function stagingStanding({ installed, feed, productionCore, productionSeen = new Set() }) {
  if (!feed || typeof installed !== "string" || installed === feed.production || installed === productionCore
    || productionSeen.has(installed)) return null;
  const index = feed.builds.findIndex((build) => build.core.sha256 === installed);
  if (index < 0) return null;
  const seen = new Set();
  const lines = [];
  for (const build of feed.builds.slice(0, index)) {
    for (const change of build.changes) {
      if (seen.has(change.number)) continue;
      seen.add(change.number);
      lines.push(change);
    }
  }
  return {
    newest: feed.builds[0],
    changes: lines.slice(0, STAGING_CHANGES_SHOWN),
    more: Math.max(0, lines.length - STAGING_CHANGES_SHOWN),
  };
}

/**
 * Every Core digest the production feed has named on this device. A Core
 * that was ever production here is never taken for staging, even when the
 * staging feed lists it (a deleted stable release, or a server whose cached
 * lists lag a promotion by a few minutes).
 */
export const PRODUCTION_CORES_KEY = "ai.black4.production-cores";
const PRODUCTION_CORES_KEPT = 200;

function productionCores(storage) {
  const read = () => {
    try {
      const value = JSON.parse(storage?.getItem(PRODUCTION_CORES_KEY) ?? "[]");
      return Array.isArray(value) ? value.filter((sha) => typeof sha === "string" && /^[a-f0-9]{64}$/.test(sha)) : [];
    } catch { return []; }
  };
  let known = read();
  return {
    has: (sha) => known.includes(sha),
    add(sha) {
      known = read();
      if (known.includes(sha)) return;
      known = [...known, sha].slice(-PRODUCTION_CORES_KEPT);
      try { storage?.setItem(PRODUCTION_CORES_KEY, JSON.stringify(known)); } catch {}
    },
  };
}

export function stockUpdateChecks({ installer, request, storage = (() => { try { return globalThis.localStorage; } catch { return undefined; } })() }) {
  if (!installer?.sources?.includes("url") || typeof installer.getInstallationArtifactHash !== "function"
    || typeof installer.getInstallationSource !== "function" || typeof installer.requestInstall !== "function") return;

  const productionSeen = productionCores(storage);
  let release = null;
  let staging = null; // the parsed staging feed, while it answers
  let checking;
  const listeners = new Set();
  const reviewing = new Set();
  const candidates = () => STOCK_PLUGINS.flatMap(({ key, id }) => {
    if (!release?.[key] || installer.getInstallationSource(id) !== "url") return [];
    const { status, sha256: installedRevision } = installer.getInstallationArtifactHash(id);
    if (status !== "available") return [];
    const standing = key === "core" ? stagingStanding({ installed: installedRevision, feed: staging, productionCore: release.core.sha256, productionSeen }) : null;
    if (standing) {
      // A staging install follows staging; the newest staging build is always at or past production.
      const source = standing.newest.core;
      return installedRevision !== source.sha256
        ? [{ id, installedRevision, candidateRevision: source.sha256, token: `${id}:${source.sha256}`, source,
          staging: { changes: standing.changes, more: standing.more } }]
        : [];
    }
    const source = release[key];
    return installedRevision !== source.sha256
      && (key !== "core" || source.sha256 !== STOCK_PREVIOUS_CORE)
      ? [{ id, installedRevision, candidateRevision: source.sha256, token: `${id}:${source.sha256}`, source }]
      : [];
  });

  /** The staging feed, or null when it cannot be had: then Core behaves as before. */
  const fetchStaging = async () => {
    try {
      const response = await request({ url: STOCK_STAGING_FEED, method: "GET", timeoutMs: 10_000 });
      return response?.status === 200 ? parseStagingFeed(response.body) : null;
    } catch { return null; }
  };

  const refresh = async () => {
    const response = await request({ url: STOCK_RELEASE_FEED, method: "GET", timeoutMs: 10_000 });
    if (response.status !== 200 || typeof response.body !== "string" || response.body.length > 4096) return;
    const payload = JSON.parse(response.body);
    const pins = {};
    for (const { key, id, file } of STOCK_PLUGINS) {
      const source = payload?.[key];
      if (source?.id !== id || typeof source.url !== "string" || typeof source.sha256 !== "string"
        || !/^[a-f0-9]{64}$/.test(source.sha256)) return;
      const url = new URL(source.url);
      const [, owner, repo, releasePath, download, tag, asset, extra] = url.pathname.split("/");
      if (url.origin !== "https://github.com" || url.username || url.password || url.search || url.hash
        || owner !== "joeyblack4" || repo !== "black4-buzz" || releasePath !== "releases" || download !== "download"
        || !/^stable-\d{4}-\d{2}-\d{2}-[a-f0-9]{7}$/.test(tag) || asset !== file || extra !== undefined) return;
      pins[key] = { id, url: url.href, sha256: source.sha256 };
    }
    // Only once the production check works is staging asked about, and never
    // by a Core that is, or ever was on this device, the production build.
    productionSeen.add(pins.core.sha256);
    const core = installer.getInstallationSource("ai.black4") === "url" ? installer.getInstallationArtifactHash("ai.black4") : null;
    staging = core?.status === "available" && core.sha256 !== pins.core.sha256 && !productionSeen.has(core.sha256)
      ? await fetchStaging() : null;
    release = pins;
    for (const listener of listeners) listener();
  };

  return {
    getSnapshot: () => ({ candidates: candidates().map(({ source: _source, ...candidate }) => candidate) }),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    refresh() {
      checking ??= refresh().catch(() => {}).finally(() => { checking = undefined; });
      return checking;
    },
    queueUpdates(tokens) {
      const candidate = candidates().find(({ token }) => tokens.includes(token));
      if (!candidate || reviewing.has(candidate.id)) return false;
      reviewing.add(candidate.id);
      void Promise.resolve().then(() => installer.requestInstall(candidate.source)).catch(() => {}).finally(() => {
        reviewing.delete(candidate.id);
        for (const listener of listeners) listener();
      });
      return true;
    },
  };
}
