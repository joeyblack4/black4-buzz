// ---- Team directory: the evidence fleetTeam needs, for any signed-in person --------
// The customer's Agents page, the mention picker and message bylines label agents
// for people who have no Command Center: a customer signed in to Black 4 included.
// Everything here is evidence the viewer is entitled to and nobody can fake:
//   - the hosts they may reach answer which agents they run (agentctl `list`);
//   - Black 4 says which owner keys are staff and which are their company's people
//     (get_buzz_audience, from links people made themselves and live membership);
//   - an agent's owner is the NIP-OA owner whose signature over that agent key we
//     checked here. A profile's ownerPubkey is only a hint: Buzz itself calls it
//     "display metadata, never authorization", and anyone can type a staff key there.

const FLEET_TEAM_MAX_AGE_MS = 5 * 60 * 1000;
const FLEET_TEAM_RETRY_MS = 60 * 1000;
const FLEET_HEX64 = /^[0-9a-f]{64}$/;
const FLEET_HEX128 = /^[0-9a-f]{128}$/;

// BIP-340 Schnorr verification over secp256k1, for NIP-OA owner attestations. Buzz runs
// plug-ins without packages, and WebCrypto has no secp256k1, so this is the textbook check.
const SECP_P = 2n ** 256n - 0x1000003d1n;
const SECP_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SECP_G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n, 1n];
const secpMod = (a) => { const r = a % SECP_P; return r >= 0n ? r : r + SECP_P; };
const secpPow = (base, exp) => { let r = 1n; let b = secpMod(base); let e = exp; while (e > 0n) { if (e & 1n) r = (r * b) % SECP_P; b = (b * b) % SECP_P; e >>= 1n; } return r; };
const SECP_ZERO = [0n, 1n, 0n];
function secpDouble([x, y, z]) {
  if (z === 0n || y === 0n) return SECP_ZERO;
  const yy = (y * y) % SECP_P;
  const s = (4n * x * yy) % SECP_P;
  const m = (3n * x * x) % SECP_P;
  const x3 = secpMod(m * m - 2n * s);
  return [x3, secpMod(m * (s - x3) - 8n * yy * yy), (2n * y * z) % SECP_P];
}
function secpAdd(a, b) {
  if (a[2] === 0n) return b;
  if (b[2] === 0n) return a;
  const z1z1 = (a[2] * a[2]) % SECP_P, z2z2 = (b[2] * b[2]) % SECP_P;
  const u1 = (a[0] * z2z2) % SECP_P, u2 = (b[0] * z1z1) % SECP_P;
  const s1 = (a[1] * b[2] * z2z2) % SECP_P, s2 = (b[1] * a[2] * z1z1) % SECP_P;
  if (u1 === u2) return s1 === s2 ? secpDouble(a) : SECP_ZERO;
  const hh = secpMod(u2 - u1), r = secpMod(s2 - s1);
  const h2 = (hh * hh) % SECP_P, h3 = (hh * h2) % SECP_P, v = (u1 * h2) % SECP_P;
  const x3 = secpMod(r * r - h3 - 2n * v);
  return [x3, secpMod(r * (v - x3) - s1 * h3), (hh * a[2] * b[2]) % SECP_P];
}
function secpMul(point, k) {
  let out = SECP_ZERO;
  let add = point;
  for (let e = k; e > 0n; e >>= 1n) { if (e & 1n) out = secpAdd(out, add); add = secpDouble(add); }
  return out;
}
const fleetHexBytes = (hex) => Uint8Array.from(hex.match(/../g).map((b) => parseInt(b, 16)));
const fleetBytesHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fleetSha256 = async (bytes) => new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));

/** True when `sigHex` is a BIP-340 signature by x-only key `keyHex` over the 32 bytes `message`. */
async function fleetSchnorrVerify(sigHex, message, keyHex) {
  if (!FLEET_HEX128.test(sigHex) || !FLEET_HEX64.test(keyHex) || message?.length !== 32) return false;
  const x = BigInt(`0x${keyHex}`);
  if (x >= SECP_P) return false;
  const c = secpMod(x * x * x + 7n);
  let y = secpPow(c, (SECP_P + 1n) / 4n);
  if ((y * y) % SECP_P !== c) return false;
  if (y & 1n) y = SECP_P - y;
  const r = BigInt(`0x${sigHex.slice(0, 64)}`), s = BigInt(`0x${sigHex.slice(64)}`);
  if (r >= SECP_P || s >= SECP_N) return false;
  const tag = await fleetSha256(new TextEncoder().encode("BIP0340/challenge"));
  const e = BigInt(`0x${fleetBytesHex(await fleetSha256(new Uint8Array([...tag, ...tag, ...fleetHexBytes(sigHex.slice(0, 64)), ...fleetHexBytes(keyHex), ...message])))}`) % SECP_N;
  const point = secpAdd(secpMul(SECP_G, s), secpMul([x, y, 1n], (SECP_N - e) % SECP_N));
  if (point[2] === 0n) return false;
  const zi = secpPow(point[2], SECP_P - 2n), zi2 = (zi * zi) % SECP_P;
  const ax = (point[0] * zi2) % SECP_P, ay = (point[1] * zi2 * zi) % SECP_P;
  return (ay & 1n) === 0n && ax === r;
}

/** NIP-OA conditions ("kind=0&created_at<1800000000") hold for `event`; "" always does. */
function fleetAuthConditions(conditions, event) {
  if (conditions === "") return true;
  return conditions.split("&").every((clause) => {
    const m = /^(kind=|created_at<|created_at>)(0|[1-9][0-9]*)$/.exec(clause);
    if (!m) return false;
    const n = Number(m[2]);
    return m[1] === "kind=" ? event.kind === n : m[1] === "created_at<" ? event.created_at < n : event.created_at > n;
  });
}

/** The owner a signed NIP-OA `auth` tag on `event` attests for `event.pubkey`, or null. */
async function fleetAgentOwner(event) {
  const target = String(event?.pubkey ?? "").toLowerCase();
  const tags = (Array.isArray(event?.tags) ? event.tags : []).filter((tag) => Array.isArray(tag) && tag[0] === "auth");
  if (!FLEET_HEX64.test(target) || tags.length !== 1) return null;
  const [, owner, conditions, sig] = tags[0];
  if (tags[0].length !== 4 || !FLEET_HEX64.test(owner ?? "") || owner === target || typeof conditions !== "string" || !fleetAuthConditions(conditions, event)) return null;
  try {
    const digest = await fleetSha256(new TextEncoder().encode(`nostr:agent-auth:${target}:${conditions}`));
    return (await fleetSchnorrVerify(sig ?? "", digest, owner)) ? owner : null;
  } catch { return null; }
}

/**
 * One directory per signed-in Buzz. `call(name, args)` is a Black 4 MCP call; `hosts()` the hosts this
 * person may reach and `askMachine(host, request, opts)` asks one; `community()` the active community's
 * origin and `session()` its relay session (to read an agent's profile for its owner attestation).
 */
function fleetTeamDirectory({ call, hosts = () => [], askMachine, community = () => null, session = () => null,
  account = () => null,
  now = () => Date.now(), maxAgeMs = FLEET_TEAM_MAX_AGE_MS, later = (fn) => setTimeout(fn, 25) } = {}) {
  const listeners = new Set();
  let version = 0;
  let remote = null; // { at, community, available, audienceKnown, businessesKnown, hostAgents, hostsComplete, audience, names, communityBusiness }
  let reading = null;
  let failedAt = 0;
  let bindingsCache = null; // { at, community, businessId, data }
  let readingBindings = null;
  let bindingsFailed = null; // { at, community, businessId }
  let wantBindings = false;
  const keyBindings = new Map(); // `${community}|${businessId}|${agentKey}` -> { at, bound, binding }
  const readingKeyBindings = new Map(); // cacheKey -> Promise
  const keyBindingsFailed = new Map(); // cacheKey -> ms of failed read
  const owners = new Map(); // agent key -> verified owner key, or null for none
  // agent key -> ms its newest profile was published. A host list read before an agent's profile
  // existed can't say the agent isn't on a host: it was likely just created there.
  const profileAt = new Map();
  const recheckedFor = new Map(); // agent key -> the host list read that was asked for on its account
  const pending = new Map(); // session -> Set of agent keys
  let flushing = null;
  const ownerFailed = new Map(); // agent key -> ms of a read that failed
  const bump = () => { version += 1; for (const listener of [...listeners]) { try { listener(); } catch {} } };
  const hostList = () => { try { const list = hosts(); return Array.isArray(list) ? list : []; } catch { return []; } };
  const callDecoded = async (name, args) => fleetAnswer(await call(name, args));
  const answer = async (name, args) => { try { return await callDecoded(name, args); } catch { return null; } };

  const readHosts = async () => {
    const list = hostList();
    if (!list.length || typeof askMachine !== "function") return { hostAgents: new Map(), hostsComplete: !list.length };
    const hostAgents = new Map();
    let complete = true;
    await Promise.all(list.map(async (host) => {
      try {
        const reply = await askMachine(host, { op: "list" }, { timeoutMs: 15_000 });
        if (reply && reply.ok === false) throw new Error(reply.error || "refused");
        for (const row of reply?.agents ?? []) {
          if (!FLEET_HEX64.test(String(row?.pubkey ?? "").toLowerCase())) continue;
          const key = row.pubkey.toLowerCase();
          const kind = host.kind === "hardware" ? "hardware" : "cloud";
          const businessId = row.respondTo === "business" ? row.audience?.businessId ?? row.businessId : undefined;
          const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : undefined;
          const prior = hostAgents.get(key);
          // A customer's cloud host outranks a Black 4 machine, as in the fleet model.
          const model = fleetModelName(row.model);
          if (!prior || kind === "cloud") hostAgents.set(key, {
            ...(model ? { model } : {}),
            host: { kind, businessId: host.businessId ?? undefined, ...(name ? { name } : prior?.host?.name ? { name: prior.host.name } : {}) },
            businessId: typeof businessId === "string" && businessId ? businessId : prior?.businessId,
          });
        }
      } catch { complete = false; }
    }));
    return { hostAgents, hostsComplete: complete };
  };

  const readRemote = () => {
    if (reading) return reading;
    const where = fleetHost(community());
    reading = (async () => {
      const [audience, businesses, machines] = await Promise.all([answer("get_buzz_audience", {}), answer("list_businesses", {}), readHosts()]);
      const names = businesses ? fleetBusinessNames(businesses) : new Map();
      const held = businesses ? fleetBusinesses(businesses).get(where) ?? null : null;
      const keys = new Map();
      const take = (data) => { for (const entry of data?.keys ?? []) { const k = String(entry?.pubkey ?? "").toLowerCase(); if (FLEET_HEX64.test(k) && !keys.has(k)) keys.set(k, { kind: entry.kind === "staff" ? "staff" : "customer", businessId: entry.businessId ?? undefined }); } };
      take(audience);
      // Staff see only staff keys unless they name a business: name the one that holds this community.
      if (held && audience && !(audience.keys ?? []).some((entry) => entry?.businessId === held.id)) take(await answer("get_buzz_audience", { businessId: held.id }));
      const available = Boolean(audience || machines.hostAgents.size);
      remote = {
        at: now(), community: where, available,
        audienceKnown: Boolean(audience), businessesKnown: Boolean(businesses),
        ...machines, audience: keys, names, communityBusiness: held,
      };
      if (!available) failedAt = now();
      reading = null;
      if (wantBindings) freshBindings();
      bump();
    })().catch(() => { reading = null; failedAt = now(); });
    return reading;
  };
  const fresh = () => {
    const where = fleetHost(community());
    if (reading) return;
    const remoteComplete = Boolean(remote?.available && remote?.audienceKnown && remote?.businessesKnown);
    if (remote && remote.community === where && now() - remote.at < (remoteComplete ? maxAgeMs : FLEET_TEAM_RETRY_MS)) return;
    if (!remote && failedAt && now() - failedAt < FLEET_TEAM_RETRY_MS) return;
    void readRemote();
  };

  const flush = () => {
    flushing = null;
    for (const [relay, keys] of [...pending]) {
      pending.delete(relay);
      const authors = [...keys];
      void Promise.resolve().then(() => relay.readRemote([{ kinds: [0], authors, limit: authors.length * 2 }])).then(async (events) => {
        const newest = new Map();
        for (const event of Array.isArray(events) ? events : []) {
          const key = String(event?.pubkey ?? "").toLowerCase();
          if (event?.kind !== 0 || !keys.has(key)) continue;
          if (!newest.has(key) || newest.get(key).created_at < event.created_at) newest.set(key, event);
        }
        for (const key of authors) {
          owners.set(key, newest.has(key) ? await fleetAgentOwner(newest.get(key)) : null);
          const at = Number(newest.get(key)?.created_at);
          if (Number.isFinite(at)) profileAt.set(key, at * 1000);
        }
        bump();
      }, () => { for (const key of authors) ownerFailed.set(key, now()); });
    }
  };
  /** The verified owner of `pubkey`: a key, null for none, undefined while unread (it is then asked for). */
  const ownerOf = (pubkey, relay = session()) => {
    const key = String(pubkey ?? "").toLowerCase();
    if (owners.has(key)) return owners.get(key);
    if (!relay || typeof relay.readRemote !== "function" || now() - (ownerFailed.get(key) ?? -Infinity) < FLEET_TEAM_RETRY_MS) return undefined;
    if (!pending.has(relay)) pending.set(relay, new Set());
    pending.get(relay).add(key);
    flushing ??= later(flush);
    return undefined;
  };

  /** True while the host list predates `key`'s profile (with a minute's slack for clocks) and a
   * fresh read is under way. Each agent gets one such read; after it, its owner decides. */
  const newerThanHosts = (key) => {
    const at = profileAt.get(key);
    if (at === undefined || !hostList().length || remote.at >= at + FLEET_TEAM_RETRY_MS) return false;
    const asked = recheckedFor.get(key);
    if (asked !== undefined && remote.at > asked) return false; // the read asked for it is in: it isn't on a host
    if (asked === undefined) { recheckedFor.set(key, remote.at); void readRemote(); }
    return true;
  };

  const readBindings = () => {
    if (readingBindings) return readingBindings;
    const where = fleetHost(community());
    // Wait until list_businesses has resolved this community's business before asking for
    // business-scoped bindings, so cold starts never cache a business-less list.
    if (!remote || remote.community !== where || !remote.businessesKnown) return null;
    const bizId = remote.communityBusiness?.id ?? null;
    const person = account();
    const viewer = typeof bindingViewerOf === "function" ? bindingViewerOf(person, bizId) : null;
    if (!viewer || typeof loadLiveBindings !== "function") return null;
    readingBindings = (async () => {
      const data = await loadLiveBindings(callDecoded, /** @type {any} */ ({ viewer, businessId: bizId }));
      const currentWhere = fleetHost(community());
      const currentBiz = remote?.community === currentWhere && remote.businessesKnown ? (remote.communityBusiness?.id ?? null) : undefined;
      if (currentWhere === where && currentBiz === bizId) {
        bindingsCache = { at: now(), community: where, businessId: bizId, data };
        if (!data?.supported || data?.businessBindingsFailed) bindingsFailed = { at: now(), community: where, businessId: bizId };
        else bindingsFailed = null;
      }
      readingBindings = null;
      bump();
    })().catch(() => {
      readingBindings = null;
      if (bindingsCache && bindingsCache.community === where && bindingsCache.businessId === bizId) bindingsCache = null;
      bindingsFailed = { at: now(), community: where, businessId: bizId };
      bump();
    });
    return readingBindings;
  };
  const remoteFresh = (where) => {
    if (!remote || remote.community !== where) return false;
    const complete = Boolean(remote.available && remote.audienceKnown && remote.businessesKnown);
    return now() - remote.at < (complete ? maxAgeMs : FLEET_TEAM_RETRY_MS);
  };
  const freshBindings = () => {
    const where = fleetHost(community());
    if (readingBindings) return;
    if (!remote || remote.community !== where || !remote.businessesKnown) return;
    const bizId = remote.communityBusiness?.id ?? null;
    const validCache = Boolean(bindingsCache && bindingsCache.community === where && bindingsCache.businessId === bizId);
    const ttl = validCache && bindingsCache.data?.supported && !bindingsCache.data?.businessBindingsFailed ? maxAgeMs : FLEET_TEAM_RETRY_MS;
    if (validCache && now() - bindingsCache.at < ttl) return;
    if (bindingsFailed && bindingsFailed.community === where && bindingsFailed.businessId === bizId && now() - bindingsFailed.at < FLEET_TEAM_RETRY_MS) return;
    void readBindings();
  };

  const readKeyBinding = (where, bizId, viewer, key, cacheKey) => {
    if (readingKeyBindings.has(cacheKey)) return readingKeyBindings.get(cacheKey);
    const args = viewer.staff
      ? { agentKey: key, includeRevoked: true }
      : { agentKey: key, businessId: bizId, includeRevoked: true };
    const p = (async () => {
      const res = await callDecoded(BINDING_OPERATIONS.list, args);
      if (!Array.isArray(res?.bindings)) {
        throw Object.assign(new Error("list_agent_bindings returned no bindings array."), { code: "invalid_response" });
      }
      const rows = res.bindings;
      let binding = null;
      if (rows.length > 0) {
        const matched = rows.filter((b) => String(b?.agentKey ?? "").toLowerCase() === key);
        if (!matched.length) {
          throw Object.assign(new Error("list_agent_bindings returned mismatched agentKey."), { code: "invalid_response" });
        }
        binding = matched.find((b) => !b.revokedAt) ?? matched[0];
      }
      keyBindings.set(cacheKey, { at: now(), bound: Boolean(binding), binding });
      keyBindingsFailed.delete(cacheKey);
    })().catch(() => {
      keyBindings.delete(cacheKey);
      keyBindingsFailed.set(cacheKey, now());
    }).finally(() => {
      readingKeyBindings.delete(cacheKey);
      bump();
    });
    readingKeyBindings.set(cacheKey, p);
    return p;
  };

  return {
    version: () => version,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    refresh() { remote = null; failedAt = 0; bindingsCache = null; bindingsFailed = null; wantBindings = false; keyBindings.clear(); keyBindingsFailed.clear(); return readRemote(); },
    ownerOf,
    viewer() {
      const person = account();
      const where = fleetHost(community());
      const bizId = remote?.community === where && remote.businessesKnown ? (remote.communityBusiness?.id ?? null) : null;
      const base = typeof bindingViewerOf === "function" ? bindingViewerOf(person, bizId) : null;
      if (!base) return null;
      return {
        ...base,
        organizationId: person?.organizationId ?? null,
        businesses: Array.isArray(person?.businesses) ? person.businesses : [],
      };
    },
    communityBusinessId() {
      fresh();
      const where = fleetHost(community());
      return remote?.community === where && remote.businessesKnown ? (remote.communityBusiness?.id ?? null) : null;
    },
    directoryReady() {
      fresh();
      const where = fleetHost(community());
      return Boolean(remoteFresh(where) && remote.available && remote.audienceKnown && remote.businessesKnown && remote.hostsComplete);
    },
    newerThanHosts(pubkey) {
      const where = fleetHost(community());
      if (!remote || remote.community !== where) return true;
      return newerThanHosts(String(pubkey ?? "").toLowerCase());
    },
    bindingsSnapshot() {
      wantBindings = true;
      fresh();
      freshBindings();
      const where = fleetHost(community());
      if (!remoteFresh(where) || !remote.businessesKnown) return null;
      const bizId = remote.communityBusiness?.id ?? null;
      if (!bindingsCache || bindingsCache.community !== where || bindingsCache.businessId !== bizId) return null;
      const ttl = bindingsCache.data?.supported && !bindingsCache.data?.businessBindingsFailed ? maxAgeMs : FLEET_TEAM_RETRY_MS;
      if (now() - bindingsCache.at >= ttl) return null;
      return bindingsCache.data ?? null;
    },
    /** Targeted per-key confirmation (with includeRevoked: true) for an agent absent from the bulk list.
     * Returns `{ bound, binding }` when fresh, or `undefined` while unread/refreshing/expired/failed/unauthorized. */
    bindingLookup(pubkey) {
      const key = String(pubkey ?? "").toLowerCase();
      if (!FLEET_HEX64.test(key)) return undefined;
      fresh();
      const where = fleetHost(community());
      if (!remoteFresh(where) || !remote.businessesKnown) return undefined;
      const bizId = remote.communityBusiness?.id ?? null;
      const person = account();
      const viewer = typeof bindingViewerOf === "function" ? bindingViewerOf(person, bizId) : null;
      if (!viewer || (!viewer.staff && !(viewer.admin && bizId))) return undefined;
      const cacheKey = `${where}|${bizId ?? ""}|${key}`;
      const cached = keyBindings.get(cacheKey);
      if (cached && now() - cached.at < maxAgeMs) return { bound: cached.bound, binding: cached.binding };
      if (!readingKeyBindings.has(cacheKey) && now() - (keyBindingsFailed.get(cacheKey) ?? -Infinity) >= FLEET_TEAM_RETRY_MS) {
        void readKeyBinding(where, bizId, viewer, key, cacheKey);
      }
      return undefined;
    },
    /** What Black 4 says of an owner key: { staff, businessId } or null. */
    ownerTeam(ownerKey) {
      fresh();
      const entry = ownerKey ? remote?.audience?.get(String(ownerKey).toLowerCase()) : null;
      return entry ? { staff: entry.kind === "staff", ...(entry.businessId ? { businessId: entry.businessId } : {}) } : null;
    },
    /** The Black 4 cloud or hardware host currently known to run `pubkey`, or null. */
    hostOf(pubkey) {
      fresh();
      const key = String(pubkey ?? "").toLowerCase();
      return FLEET_HEX64.test(key) ? (remote?.hostAgents?.get(key)?.host ?? null) : null;
    },
    /** Like `hostOf`, awaiting the first host list read for this community if it has not completed yet. */
    async ensureHostOf(pubkey) {
      const key = String(pubkey ?? "").toLowerCase();
      if (!FLEET_HEX64.test(key)) return null;
      const hit = remote?.hostAgents?.get(key)?.host ?? null;
      if (hit) return hit;
      const where = fleetHost(community());
      if (reading) await reading;
      else if ((!remote || remote.community !== where) && (!failedAt || now() - failedAt >= FLEET_TEAM_RETRY_MS)) await readRemote();
      return remote?.hostAgents?.get(key)?.host ?? null;
    },
    /** The model a Black 4 host says `pubkey` runs, in words, or null. */
    modelOf(pubkey) {
      fresh();
      return remote?.hostAgents?.get(String(pubkey ?? "").toLowerCase())?.model ?? null;
    },
    /** Snapshot of all agents currently known to run on Black 4 cloud or hardware hosts: Map<pubkey, host>. */
    hostedAgents() {
      fresh();
      const out = new Map();
      for (const [key, entry] of remote?.hostAgents ?? []) if (entry?.host) out.set(key, entry.host);
      return out;
    },
    /** Like `hostedAgents`, awaiting the first host list read for this community if it has not completed yet. */
    async ensureHostedAgents() {
      const where = fleetHost(community());
      if (reading) await reading;
      else if ((!remote || remote.community !== where) && (!failedAt || now() - failedAt >= FLEET_TEAM_RETRY_MS)) await readRemote();
      const out = new Map();
      for (const [key, entry] of remote?.hostAgents ?? []) if (entry?.host) out.set(key, entry.host);
      return out;
    },
    /** The team of `pubkey`, or null when nothing is known yet or it isn't an agent (`agent` false). */
    teamOf(pubkey, { agent = true, relay } = {}) {
      fresh();
      const key = String(pubkey ?? "").toLowerCase();
      // Its profile is read alongside Black 4 and the hosts, not after them.
      if (agent && !remote?.hostAgents?.has(key)) ownerOf(key, relay);
      if (!remote?.available) return null;
      const entry = remote.hostAgents.get(key);
      if (!entry && !agent) return null;
      if (!entry && newerThanHosts(key)) return null; // asked the hosts again: no label beats a wrong one
      const owner = entry?.host ? null : ownerOf(key, relay);
      if (!entry && owner === undefined) return null; // still reading its profile: no label beats a wrong one
      const known = owner ? remote.audience.get(owner) : null;
      return fleetTeam({
        host: entry?.host ?? null,
        businessId: entry?.businessId ?? null,
        owner: known ? { staff: known.kind === "staff", ...(known.businessId ? { businessId: known.businessId } : {}) } : null,
        hostsComplete: remote.hostsComplete,
        businessName: (id) => remote.names.get(id),
        communityBusiness: remote.communityBusiness,
      });
    },
  };
}

/** Keep registered Buzz marks subscribed while replacing all evidence on a sign-in or relay change. */
function fleetTeamSession() {
  let current = null;
  let unsubscribe;
  const listeners = new Set();
  const notify = () => { for (const listener of listeners) listener(); };
  return {
    use(directory) {
      if (directory === current) return;
      unsubscribe?.();
      current = directory;
      unsubscribe = current?.subscribe(notify);
      notify();
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    teamOf: (...args) => current?.teamOf(...args) ?? null,
    ownerOf: (...args) => current?.ownerOf(...args),
    ownerTeam: (...args) => current?.ownerTeam(...args) ?? null,
    hostOf: (...args) => current?.hostOf?.(...args) ?? null,
    modelOf: (...args) => current?.modelOf?.(...args) ?? null,
    ensureHostOf: (...args) => current?.ensureHostOf?.(...args) ?? Promise.resolve(null),
    hostedAgents: (...args) => current?.hostedAgents?.(...args) ?? new Map(),
    ensureHostedAgents: (...args) => current?.ensureHostedAgents?.(...args) ?? Promise.resolve(new Map()),
    viewer: (...args) => current?.viewer?.(...args) ?? null,
    communityBusinessId: (...args) => current?.communityBusinessId?.(...args) ?? null,
    directoryReady: (...args) => current?.directoryReady?.(...args) ?? false,
    newerThanHosts: (...args) => current?.newerThanHosts?.(...args) ?? true,
    bindingsSnapshot: (...args) => current?.bindingsSnapshot?.(...args) ?? null,
    bindingLookup: (...args) => current?.bindingLookup?.(...args),
  };
}

/** Puts the team, and the model where it is known, beside agents' names in Buzz itself: the mention
 * picker (an identity mark), every message byline (a message action's marker, the one byline slot Buzz gives plug-ins) and, for the
 * model alone, beside @mention tags in messages. The byline's menu entry says why. Draws nothing until the directory knows. */
function fleetTeamMarks(ctx, teams) {
  const React = ctx.react;
  const conversation = ctx.conversation;
  if (!React || !conversation) return;
  const h = React.createElement;
  const ui = buzzUi(React);
  const local = fleetLocalModels(ctx.agents);
  const subscribe = (listener) => { const offs = [teams.subscribe(listener), local.subscribe(listener)]; return () => { for (const off of offs) off(); }; };
  const useTeams = () => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => subscribe(() => setTick((n) => n + 1)), []);
  };
  const isAgent = (profiles, pubkey) => { try { return profiles?.snapshot?.()?.get?.(pubkey)?.isAgent === true; } catch { return false; } };
  const relayOf = (session) => (typeof session?.readRemote === "function" ? session : undefined);
  // The model comes first: agents may share a name, and it says which one this is (Joey, 2026-12-19).
  // It is the setting now, not a record of the turn that wrote this message: the tooltip says so.
  const ModelBadge = ({ pubkey, inText }) => {
    const model = teams.modelOf?.(pubkey) ?? local.modelOf(pubkey);
    const name = model ?? local.providerOf(pubkey);
    return name ? h(ui.StatusBadge, { dot: false, inText, title: model ? `Runs on ${model} now. Older messages may have used another model.`
      : `Runs on ${name}. Its exact model isn't known here.` }, fleetModelMark(h, name), name) : null;
  };
  /** `short`: the mention picker's rows are narrow, and the labels must leave room for the name. */
  const Badge = ({ team, pubkey, short = false }) => h(ui.ChipRow, null, h(ModelBadge, { pubkey }),
    h(ui.StatusBadge, { tone: fleetTeamTone(team), title: team.why }, short && team.kind === "staff" ? "Black 4" : fleetTeamLabel(team)));

  function TeamMark({ pubkey, profiles }) {
    useTeams();
    const team = teams.teamOf(pubkey, { agent: isAgent(profiles, pubkey) });
    return team ? h(Badge, { team, pubkey, short: true }) : null;
  }
  conversation.registerIdentityMark?.({ id: "black4-team", title: "Black 4 team", component: TeamMark });

  // Buzz draws @mention tags itself and has no slot in them, so the model sits in the text beside the tag.
  // Where Buzz stops marking its tags with an address, nothing is drawn.
  function MentionModel({ text }) {
    useTeams();
    const ref = React.useRef(null);
    const [beside, setBeside] = React.useState({ before: null, after: null });
    React.useLayoutEffect(() => {
      const now = ref.current ? fleetMentionsBeside(ref.current) : { before: null, after: null };
      setBeside((old) => old.before === now.before && old.after === now.after ? old : now);
    });
    const badge = (pubkey, inText) => pubkey ? h(ModelBadge, { pubkey, inText }) : null;
    return h("span", { ref }, badge(beside.before, "after"), text, badge(beside.after, "before"));
  }
  conversation.registerInline?.({
    id: "black4-mention-model",
    title: "Model beside an @mention",
    matches: ({ text, message, reaction }) => {
      if (reaction || !text || !(message?.mentions?.length || message?.mentionReferences?.length)) return [];
      const ranges = /^[\s,.!?;)'’]/.test(text) ? [{ start: 0, end: 1 }] : [];
      if (/[\s(]$/.test(text) && (text.length > 1 || !ranges.length)) ranges.push({ start: text.length - 1, end: text.length });
      return ranges;
    },
    component: MentionModel,
  });

  const teamFor = (message, session) => teams.teamOf(message?.authorId, { agent: isAgent(session?.profiles, message?.authorId) || message?.agentEnvelope === true, relay: relayOf(session) });
  conversation.registerMessageAction?.({
    id: "black4-team",
    title: "Whose agent is this?",
    matches: (message, session) => Boolean(teamFor(message, session)),
    subscribe,
    marker: function TeamMarker({ message, session }) {
      useTeams();
      const team = teamFor(message, session);
      return team ? h(Badge, { team, pubkey: message.authorId }) : null;
    },
    component: function TeamWhy({ message, session, close }) {
      useTeams();
      const team = teamFor(message, session);
      return h(ui.Stack, { gap: 2 },
        team ? h(Badge, { team, pubkey: message?.authorId }) : null,
        ui.Line(team?.why ?? "Black 4 can't confirm whose computer runs it."),
        ui.Caption("Black 4 staff agents run on Black 4's own computers. A customer's agents run on the cloud host Black 4 set up for them, or on their own computers."),
        h(ui.Actions, null, h(ui.Button, { size: "sm", onClick: close }, "Close")));
    },
  });

  /** 1h: Private one-line hint under the author's own message when they @mention
   * someone else's personal agent (Q3) or a Black 4 staff agent as a customer (Q2).
   * Zero-hook fast path for messages authored by anyone else or with no @mentions. */
  function PersonalAgentHintBody({ mentionKeys, viewerPubkey, session }) {
    useTeams();
    const viewer = teams.viewer?.();
    if (!viewer) return null;
    const snap = teams.bindingsSnapshot?.();
    if (!snap || snap.supported !== true) return null;
    const directoryReady = Boolean(teams.directoryReady?.());
    const relay = relayOf(session);
    const profiles = session?.profiles?.snapshot?.();
    const profileName = (key) => {
      try {
        const p = profiles?.get?.(key);
        return (typeof p?.name === "string" && p.name.trim()) ? p.name.trim() : null;
      } catch {
        return null;
      }
    };
    const hints = personalAgentMentionHints({
      mentions: mentionKeys,
      bindings: snap.bindings ?? [],
      bindingsComplete: Boolean(snap.businessBindingsComplete),
      directoryReady,
      bindingLookup: (key) => {
        if (!isAgent(session?.profiles, key)) return undefined;
        return teams.bindingLookup?.(key);
      },
      people: snap.people ?? [],
      businesses: (viewer.businesses ?? []).map((b) => ({ id: b.businessId ?? b.id, name: b.name })),
      viewer,
      viewerPubkey,
      communityBusinessId: teams.communityBusinessId?.() ?? null,
      hostOf: (key) => teams.hostOf?.(key) ?? null,
      newerThanHosts: (key) => teams.newerThanHosts?.(key) ?? false,
      ownerOf: (key) => {
        if (!isAgent(session?.profiles, key)) return null;
        return teams.ownerOf?.(key, relay);
      },
      ownerTeam: (ownerKey) => teams.ownerTeam?.(ownerKey) ?? null,
      profileName,
    });
    if (!hints.length) return null;
    return h(ui.Stack, { gap: 1 }, ...hints.map((line, i) => h(ui.QuietLine, { key: `hint-${i}`, glyph: "lock" }, line)));
  }

  function PersonalAgentHint({ message, session }) {
    if (!message || message.agentEnvelope === true) return null;
    const mentionKeys = personalHintMentionKeys(message);
    if (!mentionKeys.length) return null;
    let viewerPubkey = null;
    try { viewerPubkey = ctx.relay?.snapshot?.()?.viewer ?? null; } catch {}
    if (!viewerPubkey || String(message.authorId ?? "").toLowerCase() !== String(viewerPubkey).toLowerCase()) return null;
    return h(PersonalAgentHintBody, { mentionKeys, viewerPubkey, session });
  }

  if (typeof conversation.registerAccessory === "function") {
    conversation.registerAccessory({
      id: "black4-personal-agent-hint",
      title: "Personal agent hint",
      order: -5,
      placement: "message",
      component: PersonalAgentHint,
    });
  }
}

const FLEET_BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
/** The hex key in a mention tag's "nostr:npub1…" address, or null. Buzz wrote the address, so its checksum isn't read again. */
function fleetMentionKey(target) {
  const data = /^nostr:npub1([02-9ac-hj-np-z]{58})$/.exec(target ?? "")?.[1].slice(0, 52);
  if (!data) return null;
  const bits = [...data].map((c) => FLEET_BECH32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return bits.slice(0, 256).match(/.{4}/g).map((b) => parseInt(b, 2).toString(16)).join("");
}

/** The node beside `node` on the same line, stepping out of inline wrappers. `side` is "previousSibling" or "nextSibling". */
function fleetBeside(node, side) {
  for (let at = node; at; at = at.parentElement) {
    let next = at[side];
    while (next && next.nodeType === 3 && !next.data) next = next[side];
    if (next) return next;
    if (at.parentElement?.tagName !== "SPAN") return null;
  }
  return null;
}

/**
 * The agents whose @mention tags touch `node`, the one character beside them that this plugin draws.
 * A tag's model goes after it. A tag that ends its line has nothing after it to draw in, so it goes before.
 */
function fleetMentionsBeside(node) {
  const keyOf = (el) => fleetMentionKey(el?.getAttribute?.("data-profile-target"));
  const next = fleetBeside(node, "nextSibling");
  const after = next && keyOf(next) ? fleetBeside(next, "nextSibling") : null;
  return { before: keyOf(fleetBeside(node, "previousSibling")), after: next && (!after || after.tagName === "BR") ? keyOf(next) : null };
}

export { fleetMentionKey, fleetMentionsBeside, fleetTeamSession, fleetTeamDirectory, fleetTeamMarks, fleetAgentOwner, fleetSchnorrVerify, FLEET_TEAM_MAX_AGE_MS };
