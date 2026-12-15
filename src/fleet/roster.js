const FLEET_KEY = /^[0-9a-f]{64}$/;
/** Buzz presence follows at most this many subjects per session. */
const FLEET_PRESENCE_CAP = 256;
function fleetMs(value) {
  if (typeof value === "string") { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : null; }
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value < 1e12 ? value * 1000 : value;
}
/** A community's name as people say it. Buzz's own name wins (the person's rename, then the relay's published name),
 * unless it is only the address; then the one business that holds it, then the first part of the address
 * (a community at bravo-goods.… reads "Bravo Goods"). The full address stays on the community as `host`. */
function fleetCommunityName(membership, business) {
  const host = fleetHost(membership?.id);
  const isAddress = (value) => !value || value.toLowerCase() === host || value === membership?.id || /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(value);
  const named = [membership?.localName, membership?.publishedName, membership?.name].map((v) => typeof v === "string" ? v.trim() : "").find((v) => v && !isAddress(v));
  if (named) return named;
  if (business?.name) return business.name;
  const label = host.split(".")[0] ?? "";
  if (label) return label.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  return host || String(membership?.id ?? "");
}
const fleetIsoAt = (ms) => new Date(ms).toISOString();

/** How a retained session reads for the model: live, cached, offline or not-open. */
function fleetSessionState(snapshot) {
  if (!snapshot) return "not-open";
  if (snapshot.status === "ready") return snapshot.cached ? "cached" : "live";
  if (snapshot.cached || snapshot.restoring) return "cached";
  return "offline";
}

/** This computer's own agents' turns in one session, by agent: the newest signal and what it is doing.
 * Other owners' turns are encrypted to them, so this only ever names the viewer's agents. */
function fleetActivity(session, now) {
  const found = new Map();
  let snapshot;
  try { snapshot = session.agentActivity?.snapshot?.(); } catch { snapshot = undefined; }
  if (!snapshot) return found;
  const put = (agent, next) => {
    const prior = found.get(agent);
    if (!prior || (fleetMs(next.at) ?? 0) > (fleetMs(prior.at) ?? 0) || (next.running && !prior.running)) found.set(agent, next);
  };
  for (const work of snapshot.local ?? []) {
    if (!FLEET_KEY.test(work?.agent ?? "")) continue;
    const step = work.step ? [work.step.tool, work.step.target].filter(Boolean).join(" ") : undefined;
    put(work.agent, { at: fleetIsoAt(fleetMs(work.lastAction?.occurredAt ?? work.startedAt) ?? now), channelId: work.channelId, threadId: work.threadRootId,
      summary: step ?? (work.state === "error" ? work.error : undefined), running: work.state === "working" || work.state === "waiting" });
  }
  for (const turn of snapshot.turns ?? []) {
    if (!FLEET_KEY.test(turn?.agent ?? "")) continue;
    put(turn.agent, { at: fleetIsoAt(fleetMs(turn.timestamp) ?? now), channelId: turn.channelId ?? undefined, threadId: turn.threadRootId, running: turn.state === "working" });
  }
  return found;
}

/** Whether a channel is a named, verified shared, writable channel on Buzz's ChannelSummary. */
function fleetSharedWritableChannel(channel, pubkey, viewer) {
  if (!channel?.id || !Array.isArray(channel.members) || !channel.members.includes(pubkey)) return false;
  const name = typeof channel.name === "string" ? channel.name.trim() : "";
  if (!name) return false;
  if (viewer && !channel.members.includes(viewer) && channel.viewerMembership?.joined !== true) return false;
  if (channel.readOnly || channel.archived || channel.cached) return false;
  if (channel.viewerRole === "guest" || channel.type === "system") return false;
  return true;
}

/** Reads one retained community session: its agent members with owner, channel count, status line,
 * typing, presence and (for this computer's own agents) their turns. `follow` keeps the presence
 * subscriptions and typing clocks; `mounted` false reads without subscribing to anything. */
function fleetCommunityMembers(communityId, session, { now, follow, viewer, mounted = true }) {
  const profiles = session.profiles?.snapshot?.();
  if (!profiles?.forEach) return [];
  const roster = session.channels?.list?.()?.channels ?? [];
  const typing = new Map();
  for (const entry of session.typing?.snapshot?.() ?? []) if (entry?.pubkey && !typing.has(entry.pubkey)) typing.set(entry.pubkey, entry);
  const statuses = session.statuses?.snapshot?.();
  const activity = fleetActivity(session, now);
  const members = [];
  profiles.forEach((profile, pubkey) => {
    if (!profile?.isAgent || !FLEET_KEY.test(pubkey)) return;
    let ownerKey = null;
    try { ownerKey = session.profiles.owner?.(pubkey) ?? profile.ownerPubkey ?? null; } catch { ownerKey = profile.ownerPubkey ?? null; }
    const channels = roster
      .filter((channel) => Array.isArray(channel.members) && channel.members.includes(pubkey))
      .sort((a, b) => (fleetMs(b.lastActivityAt) ?? 0) - (fleetMs(a.lastActivityAt) ?? 0) || String(a.name ?? a.id ?? "").localeCompare(String(b.name ?? b.id ?? "")));
    const lastChannelActivity = channels.reduce((latest, channel) => Math.max(latest, fleetMs(channel.lastActivityAt) ?? 0), 0);
    const typed = typing.get(pubkey);
    const turn = activity.get(pubkey);
    if (!typed) follow.typingStopped(communityId, pubkey);
    const about = typeof profile.about === "string" && profile.about.trim() ? profile.about.trim() : undefined;
    const answerChannels = channels
      .filter((channel) => fleetSharedWritableChannel(channel, pubkey, viewer))
      .map((channel) => ({ id: channel.id, name: channel.name.trim() }));
    members.push({
      communityId, pubkey, bot: true,
      name: profile.nameIsFallback ? undefined : profile.name, picture: profile.picture,
      ...(about ? { about } : {}),
      owner: ownerKey ? { pubkey: ownerKey, name: profiles.get(ownerKey)?.name ?? (ownerKey === viewer ? "You" : undefined) } : undefined,
      channels: channels.length,
      ...(answerChannels.length ? { answerChannels } : {}),
      status: statuses?.get?.(pubkey)?.text || undefined,
      typing: typed ? { channelId: typed.channelId, threadId: typed.threadRootId, at: follow.typingSince(communityId, pubkey, now) } : undefined,
      activity: turn,
      // Most recently active first, for the presence window.
      recent: Math.max(typed ? now : 0, turn ? fleetMs(turn.at) ?? 0 : 0, lastChannelActivity),
    });
  });
  const presence = session.presence;
  if (presence?.status) {
    if (mounted && presence.subscribe) {
      const wanted = [...members].sort((a, b) => b.recent - a.recent).slice(0, FLEET_PRESENCE_CAP).map((m) => m.pubkey);
      follow.presence(communityId, presence, wanted);
    }
    for (const member of members) {
      let status;
      try { status = presence.status(member.pubkey); } catch { status = undefined; }
      if (status === "online" || status === "away" || status === "offline") member.presence = status;
    }
  }
  for (const member of members) delete member.recent;
  return members;
}

/** Hosts belonging to the selected business on Team Agents.
 * Staff viewing Black 4 itself see Black 4 hardware and hosts explicitly assigned to Black 4,
 * never customer cloud boxes; staff viewing a customer business see only that business's hosts. */
function fleetHostsForBusiness(activeHosts = [], { account = null, business = null } = {}) {
  const hosts = Array.isArray(activeHosts) ? activeHosts : [];
  if (account?.kind !== "staff" || !business?.businessId) return hosts;
  if (business.businessId === "business-black4") {
    // A cloud host without a business has no evidence of belonging to Black 4.
    return hosts.filter(host => host?.businessId === business.businessId || (host?.kind === "hardware" && !host.businessId));
  }
  return hosts.filter((host) => host?.businessId === business.businessId);
}

/** Whether an agent belongs on the currently selected business's Team Agents page.
 * Guards against unbound hosts (e.g. a shared hardware machine) carrying agents scoped to another business. */
function fleetAgentBelongsToBusiness(agent, { account = null, business = null, binding = null } = {}) {
  if (account?.kind !== "staff" || !business?.businessId) return true;
  const targetId = business.businessId;
  const hostBiz = agent?.machine?.businessId || null;
  if (hostBiz && hostBiz !== targetId) return false;
  const audienceBiz = agent?.audience?.businessId || agent?.businessId || null;
  if (audienceBiz && audienceBiz !== targetId) return false;
  const team = agent?.team ?? null;
  if (team?.kind === "customer" && team.business?.id && team.business.id !== targetId) return false;
  const activeBinding = binding && !binding.revokedAt ? binding : null;
  if (activeBinding && Array.isArray(activeBinding.businessIds) && activeBinding.businessIds.length > 0) {
    if (!activeBinding.businessIds.includes(targetId)) return false;
  }
  if (targetId !== "business-black4") {
    if (team?.kind === "staff" && !(activeBinding && Array.isArray(activeBinding.businessIds) && activeBinding.businessIds.includes(targetId))) {
      return false;
    }
    if (activeBinding?.worksFor === "staff") return false;
  }
  return true;
}

/** Resolve missing avatars for this roster only. A retained session can
 * outlive a viewer switch. Never use another viewer's cached profiles. */
function fleetRetainedProfiles(buzzCtx, keys) {
  const missing = new Set(keys);
  const byKey = new Map();
  const put = (key, entry) => {
    if (!missing.has(key) || typeof entry?.picture !== "string" || !entry.picture.trim()) return;
    byKey.set(key, { picture: entry.picture.trim() });
    missing.delete(key);
  };
  if (!missing.size) return byKey;
  let relay, reader, snap;
  try { relay = buzzCtx?.relay?.snapshot?.(); } catch {}
  try {
    reader = buzzCtx?.reflect?.get?.("communityReader");
    snap = reader?.snapshot?.();
  } catch {}
  const viewer = snap?.viewer ?? relay?.viewer;
  const read = source => {
    if (source?.viewer && source.viewer !== viewer) return;
    try {
      const profiles = source?.session?.profiles?.snapshot?.();
      for (const key of missing) put(key, profiles?.get?.(key));
    } catch {}
  };
  read(relay);
  if (viewer && reader?.retained) {
    for (const m of snap?.memberships ?? []) {
      if (!missing.size) break;
      if (!m?.id) continue;
      try { read(reader.retained({ viewer, communityOrigin: m.id })); } catch {}
    }
  }
  if (missing.size) {
    try {
      for (const agent of buzzCtx?.agents?.snapshot?.()?.agents ?? []) put(agent?.pubkey?.toLowerCase(), agent);
    } catch {}
  }
  return byKey;
}

/** First real avatar picture for an agent: host settings, active community member, or any retained Buzz profile. */
function fleetResolveAgentPicture(agent, { member = null, profilesByKey = null } = {}) {
  const key = String(agent?.pubkey ?? "").trim().toLowerCase();
  const candidates = [
    agent?.picture,
    member?.picture,
    profilesByKey?.get?.(key)?.picture,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

/** One short, non-repeating line under an agent card's name. Never repeats the top-left badge
 * ("Team agent" / "Black 4 staff") or double-states "Running · Working" so tile cards stay legible. */
function fleetAgentCardDetail(agent, { isCustomer = false, bView = null, activity = null, harnessLabel = null, fallbackDetail = null } = {}) {
  const statusWord = bView?.revoked
    ? "Revoked"
    : bView?.status?.id === "waiting"
      ? bView.status.label
      : activity || (bView?.status?.id === "later" ? bView.status.label : bView?.status?.label) || null;
  if (isCustomer) {
    return [statusWord, agent?.machine?.label].filter(Boolean).join(" · ") || undefined;
  }
  const second = bView
    ? (harnessLabel || agent?.machine?.label || (!agent?.isCloud ? fallbackDetail : null))
    : (fallbackDetail || harnessLabel || agent?.machine?.label);
  return [statusWord, second].filter(Boolean).join(" · ") || undefined;
}

/** What kind of conversation waits, one word per row, in the order Activity's filters name them: a DM (the channel is
 * one, whatever else the message is), a mention of you, a reply in a thread you follow, else something marked unread. */
export { fleetCommunityName, fleetSessionState, fleetActivity, fleetCommunityMembers, fleetHostsForBusiness, fleetAgentBelongsToBusiness, fleetRetainedProfiles, fleetResolveAgentPicture, fleetAgentCardDetail, FLEET_PRESENCE_CAP };
