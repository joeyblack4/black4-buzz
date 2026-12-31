// ---- 1h: Private hint when mentioning someone else's personal or staff agent ----
// Uses the same live bindings + bindingWorksFor/bindingOwnerDisplayName source as
// "Works for" on the agent's profile (src/fleet/builder.js) — no second source.
// Rules (Q2, Q3):
//   - Only the message author ever sees the hint (private viewer-local accessory).
//   - Black 4 team members may work with Black 4 staff agents (Q2); customers cannot.
//   - Inside the same company, a coworker's personal agent (cloud or laptop) may name
//     its owner and suggest an active team agent to ask instead (Q3).
//   - Outside the company, never reveal the personal owner's name.
//   - Fail closed: when the business's bindings or directory evidence are incomplete,
//     or the agent runs on a host without a confirmed binding, show nothing rather
//     than risk naming a coworker for a team agent.

function personalHintMentionKeys(message) {
  const keys = [];
  const seen = new Set();
  const add = (raw) => {
    const key = String(raw ?? "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key) || seen.has(key)) return;
    seen.add(key);
    keys.push(key);
  };
  for (const m of Array.isArray(message?.mentions) ? message.mentions : []) {
    if (typeof m === "string") add(m);
    else if (m && typeof m === "object") add(m.pubkey ?? m.id ?? m.key);
  }
  for (const ref of Array.isArray(message?.mentionReferences) ? message.mentionReferences : []) {
    add(ref?.pubkey ?? ref?.id ?? ref?.key);
  }
  return keys;
}

function personalHintTeamSuggestion(bindings, { businessIds = [], excludeKeys = new Set(), profileName = (/** @type {string} */ _key) => null } = {}) {
  const bizSet = new Set((businessIds ?? []).filter(Boolean));
  const candidates = (Array.isArray(bindings) ? bindings : []).filter((b) => {
    if (!b || b.revokedAt || b.inEffect === false || b.worksFor !== "team") return false;
    const key = String(b.agentKey ?? "").toLowerCase();
    if (!key || excludeKeys.has(key)) return false;
    if (!bizSet.size) return true;
    return Array.isArray(b.businessIds) && b.businessIds.some((id) => bizSet.has(id));
  });
  if (!candidates.length) return null;
  const named = candidates
    .map((b) => {
      const key = String(b.agentKey ?? "").toLowerCase();
      const label = (typeof b.label === "string" && b.label.trim()) || profileName(key) || null;
      return label ? { key, label } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.label.localeCompare(b.label));
  return named[0]?.label ?? null;
}

/**
 * Pure 1h evaluator: returns one private hint line per mentioned agent that will not
 * answer this author (or [] when every mentioned agent is allowed or cannot be classified).
 */
function personalAgentMentionHints({
  mentions = [],
  bindings = [],
  bindingsComplete = false,
  directoryReady = false,
  bindingLookup = (/** @type {string} */ _key) => undefined,
  people = [],
  businesses = [],
  viewer = null,
  viewerPubkey = null,
  communityBusinessId = null,
  hostOf = (/** @type {string} */ _key) => null,
  newerThanHosts = (/** @type {string} */ _key) => false,
  ownerOf = (/** @type {string} */ _key) => undefined,
  ownerTeam = (/** @type {string} */ _key) => null,
  profileName = (/** @type {string} */ _key) => null,
} = {}) {
  const meKey = String(viewerPubkey ?? "").toLowerCase();
  if (!meKey || !viewer) return [];
  const targets = mentions
    .map((k) => String(k ?? "").toLowerCase())
    .filter((k) => /^[0-9a-f]{64}$/.test(k) && k !== meKey);
  if (!targets.length) return [];

  const mentionedSet = new Set(targets);
  const byKey = new Map();
  for (const b of Array.isArray(bindings) ? bindings : []) {
    const key = String(b?.agentKey ?? "").toLowerCase();
    if (!key) continue;
    const prior = byKey.get(key);
    if (!prior || (prior.revokedAt && !b.revokedAt)) byKey.set(key, b);
  }

  const isStaff = Boolean(viewer.staff);
  const viewerBizIds = new Set(
    (Array.isArray(viewer.businesses) ? viewer.businesses : [])
      .map((b) => (typeof b === "string" ? b : b?.businessId ?? b?.id))
      .filter(Boolean),
  );
  const viewerOrgIds = new Set([
    ...(viewer.organizationId ? [viewer.organizationId] : []),
    ...(Array.isArray(viewer.businesses) ? viewer.businesses.map((b) => b?.organizationId).filter(Boolean) : []),
  ]);
  const fallbackBizScope = communityBusinessId && (isStaff || viewerBizIds.has(communityBusinessId))
    ? [communityBusinessId]
    : [...viewerBizIds];

  const hints = [];
  for (const key of targets) {
    let binding = byKey.get(key) ?? null;
    if (!binding) {
      // Fail closed for agents absent from the bulk list (which omits revoked rows by
      // default and is server-capped at 500): require complete bindings, a fresh ready
      // directory, no cloud/hardware host, AND a targeted per-key lookup (includeRevoked)
      // confirming whether this exact key is bound or truly unbound.
      if (!bindingsComplete || !directoryReady) continue;
      if (hostOf(key) || newerThanHosts(key)) continue;
      const looked = bindingLookup(key);
      if (!looked) continue;
      if (looked.bound) {
        if (!looked.binding) continue;
        binding = looked.binding;
      }
    }

    if (binding) {
      // Suppress hints (including NIP-OA owner fallback) for team agents, revoked bindings,
      // and any binding not yet in effect — e.g. a delegated personal assignment awaiting
      // acceptance (delegated: true, acceptedAt: null, inEffect: false) or a staff binding
      // recorded before enforcement. Platform Control marks all of these inactive.
      if (binding.revokedAt || binding.inEffect === false || (binding.worksFor === "person" && binding.delegated && !binding.acceptedAt)) continue;
      if (binding.worksFor === "team") continue;
      const agentName = (typeof binding.label === "string" && binding.label.trim()) || profileName(key) || "That agent";

      if (binding.worksFor === "staff") {
        // Q2: Black 4 teammates may work with Black 4 agents; customers cannot.
        if (isStaff) continue;
        const teamAgent = personalHintTeamSuggestion(bindings, { businessIds: fallbackBizScope, excludeKeys: mentionedSet, profileName });
        hints.push(teamAgent
          ? `${agentName} works only for Black 4 staff. Ask ${teamAgent} instead.`
          : `${agentName} works only for Black 4 staff. Ask a team agent instead.`);
        continue;
      }

      if (binding.worksFor === "person") {
        // Reuse exact "Works for" source from src/fleet/bindings.js / src/fleet/builder.js.
        const wf = bindingWorksFor(binding, { people, businesses, viewerEmail: viewer.email ?? null });
        if (wf.you) continue;

        const bindingBizIds = Array.isArray(binding.businessIds) ? binding.businessIds.filter(Boolean) : [];
        const sharedBizIds = bindingBizIds.filter((id) => viewerBizIds.has(id));
        const sameOrg = Boolean(binding.organizationId && viewerOrgIds.has(binding.organizationId));
        const sameCompany = sharedBizIds.length > 0 || sameOrg;
        const suggestScope = sharedBizIds.length ? sharedBizIds : fallbackBizScope;
        const teamAgent = personalHintTeamSuggestion(bindings, { businessIds: suggestScope, excludeKeys: mentionedSet, profileName });

        if (sameCompany) {
          const ownerName = bindingOwnerDisplayName(wf, false);
          if (ownerName) {
            hints.push(teamAgent
              ? `${agentName} works only for ${ownerName}. Ask ${teamAgent} instead.`
              : `${agentName} works only for ${ownerName}. Ask ${ownerName} directly or use a team agent instead.`);
          } else {
            hints.push(teamAgent
              ? `${agentName} works only for its owner. Ask ${teamAgent} instead.`
              : `${agentName} works only for its owner. Ask a team agent instead.`);
          }
        } else {
          // Q3: People outside the company never see the owner's name.
          hints.push(teamAgent
            ? `${agentName} works only for its owner. Ask ${teamAgent} instead.`
            : `${agentName} works only for its owner. Ask a team agent instead.`);
        }
      }
      continue;
    }

    // Confirmed unbound laptop agent: fall back to verified NIP-OA owner attestation.
    const ownerKey = ownerOf(key);
    if (!ownerKey || String(ownerKey).toLowerCase() === meKey) continue;
    const ownerLower = String(ownerKey).toLowerCase();
    const ot = ownerTeam(ownerLower);
    const agentName = profileName(key) || "That agent";

    // Q2: Black 4 teammates may work with Black 4 agents.
    if (ot?.staff) {
      if (isStaff) continue;
      const teamAgent = personalHintTeamSuggestion(bindings, { businessIds: fallbackBizScope, excludeKeys: mentionedSet, profileName });
      hints.push(teamAgent
        ? `${agentName} works only for Black 4 staff. Ask ${teamAgent} instead.`
        : `${agentName} works only for Black 4 staff. Ask a team agent instead.`);
      continue;
    }

    // Q3: Same company coworker's laptop agent may name its owner; outsiders see no name.
    const sameCompany = Boolean(ot?.businessId && viewerBizIds.has(ot.businessId));
    const suggestScope = sameCompany ? [ot.businessId] : fallbackBizScope;
    const teamAgent = personalHintTeamSuggestion(bindings, { businessIds: suggestScope, excludeKeys: mentionedSet, profileName });
    if (sameCompany) {
      const ownerName = profileName(ownerLower);
      if (ownerName) {
        hints.push(teamAgent
          ? `${agentName} works only for ${ownerName}. Ask ${teamAgent} instead.`
          : `${agentName} works only for ${ownerName}. Ask ${ownerName} directly or use a team agent instead.`);
      } else {
        hints.push(teamAgent
          ? `${agentName} works only for its owner. Ask ${teamAgent} instead.`
          : `${agentName} works only for its owner. Ask a team agent instead.`);
      }
    } else {
      hints.push(teamAgent
        ? `${agentName} works only for its owner. Ask ${teamAgent} instead.`
        : `${agentName} works only for its owner. Ask a team agent instead.`);
    }
  }

  return hints;
}

export { personalHintMentionKeys, personalHintTeamSuggestion, personalAgentMentionHints };
