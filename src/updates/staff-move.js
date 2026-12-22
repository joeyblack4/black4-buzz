// Black 4 Operations (`ai.black4.staff`, formerly Black 4 Staff) moved out of this
// public repository into its own private release (black4-buzz-staff), served to
// signed-in staff by Platform Control as a checksum-pinned download. A staff Buzz
// still on the old Git copy gets one card saying so, and its button installs the
// new release over the old one in place.

export const STAFF_PLUGIN_ID = "ai.black4.staff";
export const STAFF_MOVE_SEEN_KEY = "ai.black4.staff-move-seen";
export const STAFF_MOVE_REMIND_MS = 24 * 60 * 60 * 1000;
const STAFF_DOWNLOAD = /^\/api\/v1\/agent-hosts\/buzz\/staff-plugin\/download\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\/black4-staff\.json$/;

/** Platform Control's answer as an install source, or null when it isn't one we trust. */
export function staffReleaseSource(body) {
  if (!body || body.id !== STAFF_PLUGIN_ID || typeof body.url !== "string" || !/^[a-f0-9]{64}$/.test(body.sha256 ?? "")) return null;
  let url;
  try { url = new URL(body.url); } catch { return null; }
  if (url.origin !== "https://api.black4.ai" || url.username || url.password || url.search || url.hash || !STAFF_DOWNLOAD.test(url.pathname)) return null;
  return Object.freeze({ id: STAFF_PLUGIN_ID, url: url.href, sha256: body.sha256 });
}

/** The newest Black 4 Operations release for this signed-in staff member (`GET /v1/agent-hosts/buzz/staff-plugin`).
 * Throws Platform Control's own words when it refuses. */
export async function fetchStaffPluginRelease({ request, session, apiOrigin = "https://api.black4.ai", timeoutMs = 12_000 } = {}) {
  if (typeof request !== "function" || typeof session?.accessToken !== "function") throw new Error("This Buzz can't reach Black 4.");
  const ask = async (retried) => {
    const token = await session.accessToken({ force: retried });
    const response = await request({
      url: `${apiOrigin}/v1/agent-hosts/buzz/staff-plugin`,
      method: "GET",
      timeoutMs,
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    });
    if (response.status === 401 && !retried) return ask(true);
    let body;
    try { body = JSON.parse(response.body ?? ""); } catch { body = null; }
    if (response.status !== 200) throw new Error(body?.message || `Black 4 didn't return the Black 4 Operations release (HTTP ${response.status}).`);
    const source = staffReleaseSource(body);
    if (!source) throw new Error("Black 4 returned a Black 4 Operations release this Buzz can't verify.");
    return source;
  };
  return ask(false);
}

/** True when Black 4 Operations (`ai.black4.staff`) is installed here from Git (the old public copy) and this Buzz can install the new release. */
export function staffNeedsMove(installer) {
  try {
    return Array.isArray(installer?.sources) && installer.sources.includes("url")
      && typeof installer.requestInstall === "function"
      && installer.getInstallationSource?.(STAFF_PLUGIN_ID) === "git";
  } catch { return false; }
}

/** The "Black 4 Operations moved" card: shown while `eligible()` (a staff sign-in) and the old copy is installed,
 * at most once a day after it's closed. */
export function createStaffMove({ installer, notices, fetchRelease, eligible, storage, now = () => Date.now(), onError = () => {} }) {
  let showing = null;
  let installing = false;
  let stopped = false;
  const seenAt = () => { try { return Number(storage?.getItem?.(STAFF_MOVE_SEEN_KEY)) || 0; } catch { return 0; } };
  const markSeen = () => { try { storage?.setItem?.(STAFF_MOVE_SEEN_KEY, String(now())); } catch {} };

  async function move() {
    if (installing) return "busy";
    installing = true;
    try {
      const source = await fetchRelease();
      return await installer.requestInstall(source);
    } catch (error) {
      onError(error);
      return "failed";
    } finally {
      installing = false;
    }
  }

  function check() {
    if (stopped) return;
    const due = Boolean(eligible?.()) && staffNeedsMove(installer);
    if (!due) { showing?.abort(); showing = null; return; }
    if (showing || installing || typeof notices?.show !== "function") return;
    const seen = seenAt();
    if (seen && now() - seen < STAFF_MOVE_REMIND_MS) return;
    const controller = new AbortController();
    showing = controller;
    let shown;
    try {
      shown = notices.show({
        title: "Black 4 Operations moved",
        description: "Black 4 Operations (formerly Black 4 Staff) now comes from its own private release. Update once to switch; after that it updates itself.",
        actions: [{ id: "move", label: "Update now", prominent: true }, { id: "later", label: "Later" }],
      }, { signal: controller.signal });
    } catch { showing = null; return; }
    Promise.resolve(shown).then((picked) => {
      if (showing === controller) showing = null;
      if (controller.signal.aborted || stopped) return;
      markSeen();
      if (picked === "move") void move();
    }, () => { if (showing === controller) showing = null; });
  }

  return {
    check,
    move,
    stop() { stopped = true; showing?.abort(); showing = null; },
  };
}
