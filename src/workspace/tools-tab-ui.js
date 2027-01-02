// ---- Black 4 Tools: what is connected, what needs a person, and adding more ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function toolsTabScreens(React, store, { permissions = { view: true, manage: false, people: false }, staff = false } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const mark = (id, label, provider) => {
    const logo = typeof bindingToolLogo === "function" ? bindingToolLogo(id, label, provider) : null;
    return logo?.src ? h(ui.LogoTile, { src: logo.src, size: 32, title: label }) : h(ui.GlyphTile, { glyph: "key", label });
  };
  const ToolSettings = toolsSettingsParts(React, ui, store);
  const back = (label, onClick) => h(ui.BackButton, { label, onClick });
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  /** For an account someone else owns: they open the link and sign in, with no Black 4 account needed. */
  function CopyLink({ link, label = "Copy link for its owner" }) {
    const [said, setSaid] = React.useState(null);
    return small(said ?? label, async () => {
      try { await globalThis.navigator.clipboard.writeText(link); setSaid("Copied"); } catch { setSaid("Couldn't copy"); }
    });
  }
  function CopyNoteButton({ text, label = "Copy message for IT", copyText, variant = "prominent" }) {
    const [said, setSaid] = React.useState(null);
    return small(said ?? label, async () => {
      try {
        if (typeof copyText === "function") await copyText(text);
        else await globalThis.navigator.clipboard.writeText(text);
        setSaid("Copied");
      } catch { setSaid("Couldn't copy"); }
    }, { variant });
  }
  /** Plain-English IT handoff card from `connectionView.nextAction.handoff` / `resumableSetup.handoff`. */
  function HandoffCard({ handoff, copyText, onVerify, busy }) {
    if (!handoff) return null;
    return h(ui.Stack, { gap: 2 },
      h(ui.Callout, {
        tone: "attention",
        eyebrow: `Who can help: ${handoff.whoCanHelp}`,
        title: handoff.headline,
        detail: handoff.explanation || undefined,
        action: h(ui.Actions, null,
          handoff.forwardableMessage ? h(CopyNoteButton, { text: handoff.forwardableMessage, copyText }) : null,
          onVerify ? small("Check again", onVerify, { disabled: busy }) : null),
      }),
      handoff.adminSteps.length ? h(ui.Disclosure, { title: "Steps for IT" },
        h(ui.Stack, { gap: 2 },
          handoff.savedTarget ? ui.Caption(`Target: ${handoff.savedTarget}`) : null,
          ...handoff.adminSteps.map((step, idx) => h(React.Fragment, { key: idx }, ui.Paragraph(`${idx + 1}. ${step}`))))) : null);
  }
  /** Folders are connected, chosen, and shared on one screen, in Context. */
  const chooseFolders = (openTab, businessId, product) => openTab?.("context", {
    businessId,
    params: { mode: "source", ...(product ? { product } : {}) },
  });
  function ExplanationNote({ explanation, title = "Why" }) {
    if (!explanation) return null;
    return h(ui.Disclosure, { title },
      h(ui.Stack, { gap: 1 },
        explanation.reason ? ui.Paragraph(explanation.reason) : null,
        explanation.nextStep ? ui.Caption(`Next step: ${explanation.nextStep}`) : null,
        explanation.responsibleRoleLabel ? ui.Caption(`Owner: ${explanation.responsibleRoleLabel}`) : null));
  }
  /** Canonical 3b Look / Draft / Publish tool card, shared across connected tools and Add Tool.
   * Shows only what each action kind is (never predicts runtime allow/review/paused outcomes). */
  function ToolCardPanel({ record, catalog = null, defaultOpen = false }) {
    const card = toolsCardSummary(record, { catalog });
    if (!card) return null;
    const actionDescription = (item) => [
      item.money ? "Spends credits or money" : null,
      item.blocked ? "Blocked on this tool" : null,
    ].filter(Boolean).join(" · ") || undefined;
    const kindPill = (bucket) => h(ui.SignalPill, {
      tone: bucket.kind === "look" ? "good" : bucket.kind === "draft" ? "moving" : "attention",
    }, bucket.title);
    const capItems = [
      card.counts.look ? { label: `Look (${card.counts.look})`, tone: "on" } : null,
      card.counts.draft ? { label: `Draft (${card.counts.draft})`, tone: "on" } : null,
      card.counts.publish ? { label: `Publish (${card.counts.publish})`, tone: "gate" } : null,
    ].filter(Boolean);
    return h(ui.Disclosure, {
      title: "Look, Draft, and Publish",
      summary: card.summaryLine || undefined,
      defaultOpen,
    }, h(ui.Stack, { gap: 3 },
      capItems.length ? h(ui.CapPills, { items: capItems }) : null,
      card.what ? ui.Paragraph(card.what) : null,
      card.unproven ? ui.Caption("Default card — Black 4 hasn't read this tool's action list yet.") : null,
      card.hasMoney ? ui.Caption("Actions marked “Spends credits or money” use your provider balance when they run.") : null,
      card.hasBlocked ? ui.Caption("Actions marked “Blocked on this tool” cannot run through this integration.") : null,
      ...card.buckets.map((bucket) => h(ui.Stack, { key: bucket.kind, gap: 1 },
        h(ui.SectionTitle, { title: bucket.title, subtitle: bucket.subtitle }),
        h(ui.Group, null, ...bucket.items.map((item) => h(ui.Row, {
          key: item.id,
          title: item.name,
          description: actionDescription(item),
          trailing: kindPill(bucket),
        })))))));
  }
  /** Google Ads rolling 24-hour API allowance meter from `get_business_connections.adAccess` or `check_ad_access`. */
  function AllowanceCard({ allowance }) {
    if (!allowance) return null;
    const usageText = allowance.limit
      ? `${allowance.usedLast24h.toLocaleString()} / ${allowance.limit.toLocaleString()} ops`
      : `${allowance.usedLast24h.toLocaleString()} ops`;
    const metaParts = [
      allowance.thisBusiness != null ? `This business: ${allowance.thisBusiness.toLocaleString()}` : null,
      allowance.shared ? "Shared allowance" : null,
      allowance.refusedAt ? `Refused ${reviewsTabFormatAge(allowance.refusedAt)}` : null,
      allowance.asOf ? `As of ${reviewsTabFormatAge(allowance.asOf)}` : null,
    ].filter(Boolean).join(" · ");
    return h(ui.StudioCard, { padded: true },
      h(ui.Stack, { gap: 2 },
        h(ui.Row, {
          title: allowance.label,
          description: allowance.summary || undefined,
          trailing: h(ui.SignalPill, { tone: allowance.pillTone }, allowance.stateLabel),
        }),
        h(ui.ProgressBar, {
          percent: allowance.percent,
          value: `${allowance.percent}%`,
          label: usageText,
          tone: allowance.tone,
        }),
        metaParts ? ui.Caption(metaParts) : null));
  }
  /** Ad-network access details & optional live account check/binding (`check_ad_access`). */
  function AdAccessPanel({ businessId, state, adInfo, allowBind = false, copyText }) {
    const [accountId, setAccountId] = React.useState("");
    const [customerNumber, setCustomerNumber] = React.useState("");
    if (!adInfo) return null;
    const liveState = state.adNetworks?.get(adInfo.network) ?? null;
    const checking = Boolean(liveState?.loading);
    const isMicrosoft = adInfo.network === "microsoft-ads";
    const runCheck = () => void store.loadAdNetwork(businessId, adInfo.network, { check: true, force: true });
    const runBind = () => {
      if (!accountId.trim() || checking) return;
      void store.loadAdNetwork(businessId, adInfo.network, {
        check: true,
        accountId: accountId.trim(),
        ...(isMicrosoft && customerNumber.trim() ? { customerNumber: customerNumber.trim() } : {}),
      });
    };
    const lookup = adInfo.lookup;
    return h(ui.Disclosure, {
      title: `${adInfo.label} access`,
      summary: adInfo.accounts.length
        ? `${toolsPlural(adInfo.accounts.length, "account", "accounts")} · ${adInfo.routeLabel}`
        : adInfo.routeLabel,
      defaultOpen: adInfo.access === "access_removed" || Boolean(lookup),
    }, h(ui.Stack, { gap: 3 },
      adInfo.summary ? ui.Paragraph(adInfo.summary) : null,
      adInfo.detail ? ui.ErrorLine(adInfo.detail) : null,
      liveState?.error ? h(ui.Failure, { message: liveState.error, retry: runCheck }) : null,
      adInfo.identity?.value ? h(ui.Group, null, h(ui.Row, {
        title: adInfo.identity.label,
        description: adInfo.identity.value,
        trailing: h(CopyNoteButton, { text: adInfo.identity.value, label: "Copy ID", copyText, variant: "outline" }),
      })) : null,
      adInfo.accounts.length ? h(ui.Group, null, ...adInfo.accounts.map((acct) => h(ui.Row, {
        key: acct.id,
        title: acct.name,
        description: [acct.id !== acct.name ? acct.id : null, acct.routeLabel].filter(Boolean).join(" · "),
        trailing: acct.reachable === true
          ? h(ui.SignalPill, { tone: "good" }, "Reachable")
          : acct.reachable === false
            ? h(ui.SignalPill, { tone: "attention" }, "Not reachable")
            : h(ui.SignalPill, { tone: "off" }, "Unchecked"),
      }))) : ui.Caption("No ad accounts are selected for this business yet."),
      adInfo.steps.length ? h(ui.Stack, { gap: 1 },
        h(ui.SectionTitle, { title: "How to grant access" }),
        ...adInfo.steps.map((step, i) => h(React.Fragment, { key: i }, ui.Paragraph(`${i + 1}. ${step}`)))) : null,
      lookup ? h(ui.Callout, {
        tone: lookup.found || lookup.binding === "bound_now" || lookup.binding === "already_selected" ? "good" : "attention",
        title: lookup.name ? `${lookup.name} (${lookup.id})` : lookup.id,
        detail: [
          lookup.message,
          lookup.linkRequest ? `Link request: ${lookup.linkRequest.status}${lookup.linkRequest.detail ? ` — ${lookup.linkRequest.detail}` : ""}` : null,
          Array.isArray(lookup.causes) && lookup.causes.length ? `Possible causes: ${lookup.causes.join("; ")}` : null,
        ].filter(Boolean).join(" "),
      }) : null,
      adInfo.checkedAt ? ui.Caption(`Last checked ${reviewsTabFormatAge(adInfo.checkedAt)}`) : null,
      h(ui.Actions, null,
        small("Check live", runCheck, { disabled: checking || !!state.busy, loading: checking })),
      allowBind ? h(ui.FormSheet, {
        title: "Check or link an account ID",
        subtitle: `Ask Black 4 to verify and link one ${adInfo.label} account for this business.`,
        onSubmit: runBind,
        actions: h(ui.Button, { type: "submit", size: "sm", variant: "brand", disabled: !accountId.trim() || checking || !!state.busy, loading: checking }, "Check & link"),
      },
        h(ui.TextField, { label: adInfo.accountLabel || "Account ID", rows: 1, placeholder: "e.g. 123-456-7890", value: accountId, disabled: checking, onChange: setAccountId }),
        isMicrosoft ? h(ui.TextField, { label: "Customer number", optional: true, rows: 1, placeholder: "Microsoft Ads customer number", value: customerNumber, disabled: checking, onChange: setCustomerNumber }) : null) : null));
  }
  /** Monthly paid-tool provider costs from `get_tool_costs` (staff only). */
  function StaffCostsPanel({ cost, error, onRetry }) {
    if (!cost && !error) return null;
    if (error) return h(ui.Failure, { message: error, retry: onRetry });
    const summaryParts = [
      cost.month ? `${cost.month}` : null,
      cost.usdText,
      cost.calls ? toolsPlural(cost.calls, "call", "calls") : null,
      cost.credits != null ? `${cost.credits.toLocaleString()} credits` : null,
    ].filter(Boolean).join(" · ");
    return h(ui.Disclosure, {
      title: "Provider costs (staff)",
      summary: summaryParts || undefined,
    }, h(ui.Stack, { gap: 2 },
      h(ui.Group, null,
        h(ui.Row, {
          title: cost.month ? `Month ${cost.month}` : "Current month",
          description: [
            cost.calls ? toolsPlural(cost.calls, "recorded call", "recorded calls") : null,
            cost.credits != null ? `${cost.credits.toLocaleString()} credits` : null,
            cost.unpricedCosts ? `${cost.unpricedCosts} unpriced` : null,
            cost.pendingCosts ? `${cost.pendingCosts} pending` : null,
            cost.asOf ? `As of ${reviewsTabFormatAge(cost.asOf)}` : null,
          ].filter(Boolean).join(" · ") || undefined,
          trailing: h(ui.SignalPill, { tone: cost.tone }, cost.usdText),
        }),
        cost.googleAds ? h(ui.Row, {
          title: "Google Ads calls",
          description: [
            toolsPlural(cost.googleAds.costs, "call", "calls"),
            cost.googleAds.pendingCosts ? `${cost.googleAds.pendingCosts} pending` : null,
            cost.googleAds.unnamedCosts ? `${cost.googleAds.unnamedCosts} unnamed` : null,
          ].filter(Boolean).join(" · "),
          trailing: h(ui.SignalPill, { tone: "off" }, connectionFormatUsdMicro(cost.googleAds.usdMicro) ?? "Unknown"),
        }) : null),
      cost.breakdown.length ? h(ui.Stack, { gap: 1 },
        h(ui.SectionTitle, { title: "Breakdown by target" }),
        h(ui.Group, null, ...cost.breakdown.slice(0, 10).map((row, i) => h(ui.Row, {
          key: `${row.target ?? "other"}-${row.agent ?? i}`,
          title: row.target || "Unattributed call",
          description: [row.agent ? `Agent: ${row.agent}` : null, toolsPlural(row.costs, "call", "calls"), row.pendingCosts ? `${row.pendingCosts} pending` : null].filter(Boolean).join(" · "),
          trailing: h(ui.SignalPill, { tone: row.pendingCosts ? "attention" : "off" }, connectionFormatUsdMicro(row.usdMicro) ?? "Pending"),
        })))) : null));
  }
  /** 5-bucket effects matrix from `connectionView.allowedEffects` — shows destructive and paid actions honestly. */
  function EffectsPanel({ effects }) {
    if (!effects?.buckets?.length) return null;
    const summaryParts = [
      effects.counts.read ? `${effects.counts.read} read` : null,
      effects.counts.nativeDrafts ? `${effects.counts.nativeDrafts} draft` : null,
      effects.counts.directOrPaidActions ? `${effects.counts.directOrPaidActions} direct/paid` : null,
      effects.counts.reviewGatedActions ? `${effects.counts.reviewGatedActions} review-gated` : null,
      effects.counts.destructiveActions ? `${effects.counts.destructiveActions} destructive` : null,
    ].filter(Boolean).join(" · ");
    return h(ui.Disclosure, {
      title: "Allowed actions & guardrails",
      summary: summaryParts || undefined,
      defaultOpen: effects.hasDestructive || effects.hasDirectOrPaid,
    }, h(ui.Stack, { gap: 3 },
      effects.hasUnverified ? ui.Caption("Some actions are not yet verified on this connection.") : null,
      ...effects.buckets.map((bucket) => h(ui.Stack, { key: bucket.key, gap: 1 },
        h(ui.SectionTitle, { title: bucket.title }),
        h(ui.Group, null, ...bucket.items.map((item) => h(ui.Row, {
          key: item.id ?? item.label,
          title: item.destructive ? `${item.label} (destructive)` : item.label,
          description: [
            item.lockedMessage,
            item.spendWarning,
            item.payer ? `Paid by ${item.payer}` : null,
            item.verifiedState !== "verified" ? `Status: ${item.verifiedState}` : null,
            item.explanation?.reason,
            item.explanation?.nextStep ? `Next: ${item.explanation.nextStep}` : null,
          ].filter(Boolean).join(" · ") || undefined,
          trailing: h(ui.SignalPill, { tone: item.modeTone }, item.modeLabel),
        })))))));
  }
  /** Honest usage & spend section: unknown/pending spend never shows as $0, and fundingExplanation renders independently of usage. */
  function UsagePanel({ usage = null, fundingOwner = null, fundingExplanation = null, missingUsage = false }) {
    const info = connectionUsageSummary(usage);
    if (!info && !fundingExplanation && !missingUsage) return null;
    if (!info) {
      const payerLabel = fundingOwner === "black4" ? "Black 4" : fundingOwner === "business" ? "Business" : "Payer unknown";
      return h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Usage & billing" }),
        h(ui.Group, null,
          h(ui.Row, {
            title: payerLabel,
            trailing: missingUsage ? h(ui.SignalPill, { tone: "off" }, "Spend unknown") : undefined,
          })),
        h(ExplanationNote, { explanation: fundingExplanation, title: "Why" }));
    }
    const showSeparateFunding = Boolean(
      fundingExplanation && (!info.explanation || fundingExplanation.reason !== info.explanation.reason),
    );
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: "Usage & billing" }),
      h(ui.Group, null,
        h(ui.Row, {
          title: info.payer,
          description: [info.period, info.activity].filter(Boolean).join(" · ") || undefined,
          trailing: h(ui.SignalPill, { tone: info.tone }, info.spendText),
        })),
      h(ExplanationNote, { explanation: info.explanation, title: "Why spend is shown this way" }),
      showSeparateFunding
        ? h(ExplanationNote, {
            explanation: fundingExplanation,
            title: info.explanation ? "Why payer is shown this way" : "Why spend is shown this way",
          })
        : null);
  }
  /** Until Google approves Black 4's app, it warns first and shows each permission as a box to tick. */
  function GoogleSteps() {
    return h(ui.Stack, { gap: 1 },
      ui.Line("1. Pick the Google account that opens it. If somebody else has that account, copy the link and send it to them."),
      ui.Line("2. If Google says it hasn't verified this app, press Advanced, then Go to Black 4."),
      ui.Line("3. Tick every box, then press Continue."));
  }
  /** The sign-in the person is finishing in their browser, wherever in Tools they are. */
  function SignInCard({ businessId, signIn, openExternal }) {
    return h(ui.Notice, { title: `Finish signing in to ${signIn.label}` },
      h(ui.Stack, { gap: 2 },
        signIn.problem ? ui.Line(signIn.problem, { role: "alert", danger: true })
          : ui.Line("Sign in on the page that opened in your browser, then come back here. This updates by itself."),
        signIn.googleTool ? h(GoogleSteps) : null,
        h(ui.Actions, null,
          small("Check now", () => store.check(businessId), { loading: !!signIn.checking }),
          small("Open the page again", () => openExternal(signIn.link)),
          signIn.googleTool || ((signIn.multiAccount || TOOLS_BY_ACCOUNT.has(signIn.catalogId)) && !signIn.connectionId) ? h(CopyLink, { key: signIn.link, link: signIn.link, label: signIn.googleTool ? "Copy link to send" : undefined }) : null,
          small("Cancel", () => store.cancelSignIn(businessId), { variant: "ghost" }))));
  }
  function Messages({ businessId, state, openExternal, onOpen }) {
    const notice = state.notice;
    return h(React.Fragment, null,
      state.signIn ? h(SignInCard, { businessId, signIn: state.signIn, openExternal }) : null,
      !notice ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" })
        : notice.choose && notice.connectionId && onOpen ? h(ui.Callout, { tone: "attention", title: notice.text, detail: notice.detail || "Choose which accounts agents can use and which actions are on. Publishing or changing anything live still asks in Reviews first.", action: small("Choose", () => onOpen(notice.connectionId), { variant: "prominent" }) })
        : ui.Line(notice.text, { role: "status" }));
  }

  /** One Google tool's state in a word or two, the same in the list and on its own page. */
  const googleLabel = (g) => g.status === "active" ? "Connected" : g.broken ? "Needs reconnect" : g.tool === "ads" ? "Needs linking" : g.status === "attention" ? "Needs sign-in" : "Not signed in";
  function ToolList({ businessId, state, open, reconnect, selectedTool = null, selectedGoogle = null }) {
    const [query, setQuery] = React.useState("");
    const google = permissions.manage ? toolsGoogleCards(state.google) : [];
    const groups = toolsGroups(state.connections, { google: state.google });
    const wanted = query.trim().toLowerCase();
    const match = (...words) => !wanted || words.some((word) => String(word ?? "").toLowerCase().includes(wanted));
    const statusPill = (c, status, standing) => {
      if (standing?.authoritative) return h(ui.SignalPill, { tone: standing.tone }, standing.label);
      if (status === "attention") return h(ui.SignalPill, { tone: "attention" }, "Needs reconnect");
      if (status === "off") return h(ui.SignalPill, { tone: "off" }, "Disconnected");
      const tone = c.access?.writes ? "good" : c.access?.reads ? "moving" : "off";
      return h(ui.SignalPill, { tone }, toolsAccessWords(c.access));
    };
    const toolRow = (c) => {
      const label = toolsName(c.displayName), status = toolsStatus(c), standing = connectionStanding(c);
      const markTone = standing.authoritative ? standing.tone : status === "attention" ? "attention" : status === "off" ? "off" : c.access?.reads === false ? "off" : "good";
      const markLabel = standing.authoritative ? standing.label : status === "attention" ? "Needs attention" : status === "off" ? "Disconnected" : "Connected";
      const rowSubtitle = toolsRowSubtitle(c);
      return match(label, c.connectedAccountLabel, c.connectorName) ? { label, row: h(ui.SelectRow, { key: c.id,
        avatar: h(ui.Marked, { tone: markTone, label: markLabel }, mark(c.id, label, c.connectorName)), title: label,
        subtitle: rowSubtitle,
        meta: statusPill(c, status, standing), quiet: status === "off", selected: selectedTool === c.id,
        onOpen: () => open({ tool: c.id }) }) } : null;
    };
    const googleRow = (g) => {
      const tone = g.status === "attention" ? "attention" : g.status === "active" ? "good" : "off";
      const pillLabel = googleLabel(g);
      return match(g.label, "google", g.summary) ? { label: g.label, row: h(ui.SelectRow, { key: g.provider,
        avatar: h(ui.Marked, { tone, label: g.status === "attention" ? "Needs attention" : "Connected" }, mark(g.provider, g.label, g.provider)),
        title: g.label, subtitle: g.summary || undefined,
        meta: h(ui.SignalPill, { tone }, pillLabel),
        selected: selectedGoogle === g.provider, onOpen: () => open({ google: g.provider }) }) } : null;
    };
    const list = (tools, cards) => [...tools.map(toolRow), ...cards.map(googleRow)].filter(Boolean).sort((a, b) => a.label.localeCompare(b.label)).map((entry) => entry.row);
    const attentionGoogle = google.filter((g) => g.status === "attention");
    const activeGoogle = google.filter((g) => g.status === "active");
    const pausedTools = groups.active.filter(toolsIsPaused);
    const connectedTools = groups.active.filter((c) => !toolsIsPaused(c));
    const attention = list(groups.attention, attentionGoogle);
    const connected = list(connectedTools, activeGoogle);
    const paused = list(pausedTools, []);
    const off = list(groups.off, []);
    const attentionCount = groups.attention.length + attentionGoogle.length;
    const pausedCount = pausedTools.length;
    const connectedCount = connectedTools.length + activeGoogle.length;
    const offCount = groups.off.length;
    const total = attentionCount + connectedCount + pausedCount + offCount;
    const attentionBanner = toolsAttentionSummary(groups, google);
    const adsAllowance = toolsGoogleAdsAllowance(state.adAccess, state.google);
    if (!total) {
      return h(ui.EmptyState, { glyph: "key", title: "No tools connected yet", frame: "none",
        description: "Connect your store, ads, email or CRM so your agents can work with your real numbers.",
        action: permissions.manage ? h(ui.Button, { variant: "brand", onClick: () => open({ view: "add" }) }, "Add a tool") : undefined });
    }
    return h(ui.Stack, { gap: 4 },
      !wanted ? h(ui.SignalSummary, {
        label: "Connected tools status",
        items: [
          { tone: "attention", label: "Needs attention", count: attentionCount },
          { tone: "good", label: "Connected", count: connectedCount },
          { tone: "off", label: "Paused", count: pausedCount },
          { tone: "off", label: "Disconnected", count: offCount },
        ],
      }) : null,
      !wanted && attentionBanner ? h(ui.Callout, {
        tone: "attention",
        eyebrow: attentionBanner.brokenCount > 0 ? "Action needed" : "Check status",
        title: attentionBanner.title,
        detail: attentionBanner.detail,
      }) : null,
      !wanted && adsAllowance && adsAllowance.state !== "ok" ? h(AllowanceCard, { allowance: adsAllowance }) : null,
      total > 5 ? h(ui.SearchField, { width: "100%", label: "Find a tool", placeholder: "Find a tool", value: query, onChange: setQuery }) : null,
      state.googleError ? ui.Line(`Google couldn't be read. ${state.googleError}`) : null,
      attention.length ? h(ui.ListGroup, { label: "Needs attention", count: attention.length, tone: "attention" }, ...attention) : null,
      connected.length ? h(ui.ListGroup, { label: "Connected", count: connected.length }, ...connected) : null,
      paused.length ? h(ui.ListGroup, { label: "Paused", count: paused.length }, ...paused) : null,
      wanted && !attention.length && !connected.length && !paused.length && !off.length ? ui.Caption(`No tool matches “${query.trim()}”.`) : null,
      off.length ? h(ui.Disclosure, { key: wanted ? "found" : "off", title: `Disconnected (${off.length})`, defaultOpen: !!wanted }, h(ui.ListGroup, null, ...off)) : null);
  }

  /** Steps someone follows on the tool's own site before they come back here. */
  function Steps({ setup }) {
    const steps = Array.isArray(setup?.steps) ? setup.steps : [];
    return h(React.Fragment, null,
      setup?.keyName ? h(ui.Stack, { gap: 1 }, h(ui.SectionTitle, { title: "Credential needed" }), ui.Paragraph(setup.keyName)) : null,
      setup?.whoCanCreate ? h(ui.Stack, { gap: 1 }, h(ui.SectionTitle, { title: "Who can do this" }), ui.Paragraph(setup.whoCanCreate)) : null,
      setup?.settings ? h(ui.Stack, { gap: 1 }, h(ui.SectionTitle, { title: "Permissions & expiry" }), ui.Paragraph(setup.settings)) : null,
      steps.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "What to do" }), ...steps.map((step, i) => h(React.Fragment, { key: i }, ui.Paragraph(`${i + 1}. ${step}`)))) : null,
      setup?.checkedAt ? ui.Caption(`Setup guide verified ${reviewsTabFormatAge(setup.checkedAt)}`) : null);
  }
  /** The key, typed here. What is typed lives in this form alone and goes when it closes. */
  function KeyForm({ businessId, state, tool, connectionId, onDone, openExternal, other = null }) {
    const [values, setValues] = React.useState({}), [problem, setProblem] = React.useState(null);
    React.useEffect(() => { void store.loadKeyForm(businessId, tool.catalogId, connectionId); }, [businessId, tool.catalogId, connectionId]);
    // A save renews the form Black 4 describes; what was typed stays until it works.
    const form = store.keyForm(businessId, tool.catalogId, connectionId), shown = React.useRef(null);
    if (form?.fields) shown.current = form.fields;
    const fields = form?.fields ?? shown.current;
    if (!fields && form?.error) {
      return form.browser ? h(ui.Actions, null, ui.Line(form.error), h(ui.Button, { variant: "brand", onClick: () => openExternal(toolsWebUrl(businessId, tool.catalogId, connectionId)) }, "Continue in browser"), other)
        : h(ui.Failure, { message: form.error, retry: () => store.loadKeyForm(businessId, tool.catalogId, connectionId, { force: true }) });
    }
    if (!fields) return h(ui.Skeleton, { layout: "list" });
    const known = Object.fromEntries(fields.map((field) => [field.key, field.value ?? values[field.key] ?? ""]));
    const ready = fields.every((field) => known[field.key].trim()), saving = state.busy === `key:${tool.catalogId}`, page = toolsKeyPage(tool.setup, known);
    const save = async (event) => {
      event?.preventDefault?.();
      if (!ready || state.busy) return;
      setProblem(null);
      const result = await store.saveKey(businessId, { catalogId: tool.catalogId, connectionId, label: tool.label, setup: tool.setup }, known);
      if (result.ok) onDone(result.connectionId); else setProblem(result.problem);
    };
    return h(ui.Stack, { gap: 4 },
      h(Steps, { setup: tool.setup }),
      page ? h(ui.Actions, null, small("Open that page", () => openExternal(page))) : null,
      h(ui.FormSheet, {
        title: connectionId ? `Replace ${tool.label} key` : `Enter ${tool.label} key`,
        subtitle: "Black 4 keeps this encrypted. Agents can use the tool, but they never see what you type here.",
        error: problem || undefined,
        onSubmit: save,
        actions: h(React.Fragment, null,
          h(ui.Button, { type: "submit", variant: "brand", disabled: !ready || !!state.busy, loading: saving }, connectionId ? "Save the new key" : `Connect ${tool.label}`),
          other),
      },
        ...fields.map((field) => field.value ? h(React.Fragment, { key: field.key }, ui.Line(`${field.label}: ${toolsResourceName(field.value)}`))
          : h(ui.TextField, { key: field.key, label: field.label, rows: 1, secret: field.secret === true, placeholder: field.placeholder, description: field.help, value: values[field.key] ?? "", disabled: saving,
              onChange: (value) => setValues((held) => ({ ...held, [field.key]: value })) }))));
  }

  function AddTool({ businessId, state, open, show, connect, connectGoogle, openExternal, openTab }) {
    const [query, setQuery] = React.useState(""), [chosen, setChosen] = React.useState(null), [given, setGiven] = React.useState(""), [worksAs, setWorksAs] = React.useState("");
    React.useEffect(() => { void store.loadCatalog(businessId); }, [businessId]);
    if (state.catalogError) return h(ui.Failure, { message: state.catalogError, retry: () => store.loadCatalog(businessId, { force: true }) });
    if (!state.catalog || !state.connections) return h(ui.Skeleton, { layout: "list" });
    const wanted = query.trim().toLowerCase();
    const google = state.google ? toolsGoogleCards(state.google).filter((g) => g.status === "none").map((g) => ({ ...g, group: "Google", catalogId: g.provider, name: g.provider, way: g.tool === "ads" ? "web" : "signin" })) : [];
    const tools = [...google, ...toolsAddable(state.catalog, state.connections)];
    // A key the tool didn't accept still leaves a connection, which takes the tool off this list; its form stays open.
    const picked = tools.find((tool) => tool.catalogId === chosen?.catalogId) ?? (chosen?.key ? chosen : undefined);
    if (picked) {
      const another = h(ui.Button, { variant: "ghost", disabled: !!state.busy, onClick: () => { setChosen(null); setGiven(""); setWorksAs(""); } }, "Choose another");
      const typed = store.canTakeKeys && (picked.way === "key" || chosen?.key);
      const question = picked.way === "signin" ? toolsQuestion(picked.catalogId) : null, answer = toolsAnswer(picked.catalogId, given), ways = question?.ways ?? null;
      const folders = toolsFolderProduct(picked);
      const ready = !question || (!!answer.value && (!ways || !!worksAs));
      const start = () => folders ? chooseFolders(openTab, businessId, folders) : picked.way !== "signin" ? openExternal(toolsWebUrl(businessId, picked.catalogId)) : picked.provider ? connectGoogle(picked) : connect({ ...picked, answer: answer.value, ...(ways ? { worksAs } : {}) });
      const caps = picked.capabilities ?? catalogEntryCapabilities(picked);
      const capabilityLine = [caps.draftLabel, caps.spendLabel].filter(Boolean).join(" · ");
      const guide = picked.setupSpec?.setupGuide ?? null;
      const guideSteps = Array.isArray(guide?.steps) ? guide.steps.map((s) => String(s ?? "").trim()).filter(Boolean) : [];
      const lowerName = String(picked.name ?? picked.provider ?? picked.catalogId ?? "").toLowerCase();
      const personalEcosystem = Boolean(picked.provider || lowerName.includes("google") || lowerName.includes("youtube") || lowerName.includes("microsoft") || lowerName.includes("sharepoint") || lowerName.includes("outlook"));
      const scopeHint = picked.provider || lowerName.includes("google") || lowerName.includes("youtube")
        ? "Shared with authorized agents for this business. Separate from your personal Google account (Gmail, Calendar, Drive, Docs, Sheets, Slides) in You."
        : lowerName.includes("microsoft") || lowerName.includes("sharepoint") || lowerName.includes("outlook")
          ? "Shared with authorized agents for this business. Separate from your personal Microsoft 365 account (Outlook, Calendar, OneDrive) in You."
          : "Shared with authorized agents for this business.";
      const fallbackSetup = !picked.setup && guideSteps.length ? { whoCanCreate: guide.whoCanCreate, steps: guideSteps } : picked.setup;
      const warehouseSources = Array.isArray(picked.warehouseSources) ? picked.warehouseSources.filter(Boolean) : [];
      const toolTypes = Array.isArray(picked.toolTypes) ? picked.toolTypes.filter(Boolean) : [];
      const preConnectPills = [
        caps.draftLabel ? { label: caps.draftLabel, tone: caps.draftStatus === "verified_drafts" ? "on" : "off" } : null,
        caps.spendLabel ? { label: caps.spendLabel, tone: "gate" } : null,
        caps.supportsMultiInstance ? { label: "Multiple accounts", tone: "off" } : null,
        warehouseSources.length ? { label: `Feeds ${toolsPlural(warehouseSources.length, "data source", "data sources")}`, tone: "on" } : null,
      ].filter(Boolean);
      return h(ui.Stack, { gap: 4 },
        h(ui.Group, null, h(ui.Row, { icon: mark(picked.catalogId, picked.label, picked.name), title: picked.label,
          description: folders ? `Files stay in ${folders === "sharepoint" ? "SharePoint" : "Google Drive"}. Agents read only the folders you choose, for the people you let in.` : picked.toolCard?.what ?? caps.plainSummary ?? picked.what ?? (typed ? "You'll make a key on their site and enter it here." : picked.way !== "signin" ? "Finish this one in your browser." : question?.setup ? "An admin sets this up in your own org, then you connect it here." : "You'll sign in on their site, then come back here.") }),
          h(ui.Row, {
            title: "For this business",
            description: scopeHint,
            trailing: personalEcosystem && openTab ? small("Open your accounts", () => openTab("you", { businessId })) : undefined,
          }),
          !folders && (capabilityLine || caps.publishBoundary) ? h(ui.Row, { title: "Before you connect", description: caps.publishBoundary || undefined, trailing: capabilityLine ? h(ui.SignalPill, { tone: caps.draftStatus === "verified_drafts" ? "good" : "off" }, capabilityLine) : undefined }) : null,
          !folders && warehouseSources.length ? h(ui.Row, { title: "Data warehouse sources", description: warehouseSources.join(", ") }) : null,
          !folders && toolTypes.length ? h(ui.Row, { title: "Tool types", description: toolTypes.join(", ") }) : null,
          guide?.whoCanCreate && !folders ? h(ui.Row, { title: "Who can set this up", description: guide.whoCanCreate }) : null),
        !folders && preConnectPills.length ? h(ui.CapPills, { items: preConnectPills }) : null,
        !folders && picked.toolCard ? h(ToolCardPanel, { record: picked }) : null,
        folders ? null : h(React.Fragment, null,
          h(ExplanationNote, { explanation: caps.draftExplanation, title: "Why draft access works this way" }),
          h(ExplanationNote, { explanation: caps.spendExplanation, title: "Why spend is shown this way" }),
          h(ExplanationNote, { explanation: caps.guideExplanation, title: "Why this setup is required" })),
        typed ? h(KeyForm, { key: picked.catalogId, businessId, state, tool: picked, openExternal, onDone: (id) => show({ tool: id }), other: another }) : h(React.Fragment, null,
        question?.setup ? null : h(Steps, { setup: fallbackSetup }),
        !question || state.signIn ? null : question.choices
          ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: question.label }),
              h(ui.ChoiceCards, { label: question.label, value: given, options: question.choices, disabled: !!state.busy, onChange: setGiven }))
          : h(ui.TextField, { label: question.label, rows: 1, maxLength: 200, value: given, placeholder: question.placeholder, description: question.why,
              error: answer.problem ?? undefined, disabled: !!state.busy, onChange: setGiven }),
        !ways || state.signIn ? null : h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: ways.label }),
          h(ui.ChoiceCards, { label: ways.label, value: worksAs, options: ways.choices, disabled: !!state.busy, onChange: setWorksAs })),
        // What to do differs by the answer. It stays up while the sign-in page is open, since that page asks for it.
        question?.setup && worksAs ? h(Steps, { setup: question.setup(worksAs) }) : null,
        h(ui.Actions, null,
          // While a sign-in is open in the browser, its card above is what to do next.
          state.signIn ? null : h(ui.Button, { variant: "brand", disabled: !!state.busy || !ready, loading: !!state.busy, onClick: start }, folders === "sharepoint" ? "Connect SharePoint" : folders ? "Choose folders" : picked.way !== "signin" ? "Continue in browser" : `Connect ${picked.label}`),
          store.canTakeKeys && toolsTakesKey(picked) && !state.signIn ? small("Use a key instead", () => setChosen({ ...picked, key: true }), { disabled: !!state.busy }) : null,
          another)));
    }
    const unavailable = toolsUnavailableCatalog(state.catalog).filter((tool) => !wanted || [tool.label, tool.name, tool.reason].some((word) => String(word ?? "").toLowerCase().includes(wanted)));
    const shown = tools.filter((tool) => !wanted || [tool.label, tool.name, tool.group].some((word) => String(word ?? "").toLowerCase().includes(wanted)));
    const names = [...new Set(shown.map((tool) => tool.group))].sort((a, b) => (a === "More") - (b === "More") || a.localeCompare(b));
    return h(ui.Stack, { gap: 4 },
      state.catalogMeta && state.catalogMeta.nangoReachable === false ? h(ui.Callout, {
        tone: "attention",
        title: "Some sign-in integrations are temporarily unavailable",
        detail: state.catalogMeta.error || "Black 4 couldn't reach its OAuth service just now. API-key tools still work.",
      }) : null,
      h(ui.SearchField, { label: "Find a tool to add", placeholder: "Shopify, HubSpot, Google Ads…", value: query, onChange: setQuery }),
      !shown.length ? h(ui.EmptyState, { title: `No tool matches “${query.trim()}”`, description: "Ask Black 4 to add it.", frame: "none" }) : null,
      ...names.map((name) => h(ui.ListGroup, { key: name, label: name }, ...shown.filter((tool) => tool.group === name).map((tool) =>
        h(ui.SelectRow, { key: tool.catalogId, avatar: mark(tool.catalogId, tool.label, tool.name), title: tool.label,
          subtitle: tool.another ? "Add another account" : tool.what, onOpen: () => { setGiven(""); setWorksAs(""); setChosen({ ...tool, key: tool.way === "key" }); } })))),
      unavailable.length ? h(ui.Disclosure, { title: `Unavailable right now (${unavailable.length})` },
        h(ui.Group, null, ...unavailable.map((tool) => h(ui.Row, {
          key: tool.catalogId,
          icon: mark(tool.catalogId, tool.label, tool.name),
          title: tool.label,
          description: tool.reason,
          trailing: h(ui.SignalPill, { tone: "off" }, "Unavailable"),
        })))) : null);
  }

  function People({ businessId, state, connection, openTab, canWrite = true }) {
    React.useEffect(() => { if (permissions.people) void store.loadPeople(businessId); }, [businessId]);
    if (!permissions.people) return null;
    const teams = toolsTeams(state.people, connection.id);
    const people = toolsPeople(state.people, connection.id);
    const busy = !!state.busy;
    const toolEntry = companyTools(state.people)?.find((t) => t.id === connection.id)
      ?? { id: connection.id, provider: connection.connectorName, label: toolsName(connection.displayName) };
    const subtitle = canWrite
      ? "Each person's agents get the same access they do."
      : "Each person's agents get their access, capped to read only because this connection is read only.";
    return h(ui.Stack, { gap: 3 },
      h(ui.SectionTitle, { title: "Who can use it", subtitle }),
      state.peopleError ? h(ui.Failure, { message: state.peopleError, retry: () => store.loadPeople(businessId, { force: true }) })
        : !state.people ? h(ui.Skeleton, { layout: "list" })
        : !people && state.people.memberships?.length ? ui.Line("Black 4 couldn't read who can use it just now.")
        : h(ui.Stack, { gap: 3 },
            teams?.length
              ? h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Teams" }),
                  h(ui.Group, null, ...teams.map((team) => {
                    const teamLevelOptions = companyLevelOptions(toolEntry, team.levelId, null).filter((o) => canWrite || o.id !== "edit");
                    const levelValue = (!canWrite || toolEntry.provider === COMPANY_FINANCE) && team.levelId === "edit" ? "read" : team.levelId;
                    return h(ui.Row, {
                      key: team.groupId,
                      icon: h(ui.GlyphTile, { glyph: "people", tone: "purple", label: team.name }),
                      title: team.name,
                      description: `${toolsPlural(team.memberCount, "person", "people")}${team.all ? " · Automatically included" : ""}`,
                      trailing: team.all
                        ? h(ui.Actions, null,
                            h(ui.Chip, { label: "Every connected tool", tone: "blue" }),
                            openTab ? small("Manage", () => openTab("company", { businessId, params: { team: team.groupId } }), { variant: "ghost", disabled: busy }) : null)
                        : h(ui.Actions, null,
                            h(ui.Pill, {
                              label: `Access for ${team.name}`,
                              value: levelValue,
                              options: teamLevelOptions,
                              disabled: busy,
                              onChange: (next) => { void store.setTeamToolAccess(businessId, team.group, connection.id, next); },
                            }),
                            openTab ? small("Manage", () => openTab("company", { businessId, params: { team: team.groupId } }), { variant: "ghost", disabled: busy }) : null),
                    });
                  })))
              : null,
            !people?.length
              ? ui.Line("Nobody at the company has a sign-in yet.")
              : h(ui.Stack, { gap: 2 },
                  teams?.length ? h(ui.SectionTitle, { title: "People" }) : null,
                  h(ui.ListGroup, null, ...people.map((person) => h(ui.SelectRow, { key: person.id, title: person.name,
                    subtitle: person.name === person.email ? undefined : person.email,
                    meta: !canWrite && person.level === 3 ? "Edit role (read only here)" : person.words,
                    onOpen: () => openTab?.("company", { businessId, params: { person: person.id, view: "tools" } }) }))),
                  ui.Line("Open someone to change what they can use."))));
  }

  const ACCESS = [
    { id: "edit", title: "Read and edit", description: "Agents can look things up and make changes.", reads: true, writes: true },
    { id: "read", title: "Read only", description: "Agents can look things up, never change anything.", reads: true, writes: false },
    { id: "off", title: "Paused", description: "Agents can't use it. It stays signed in.", reads: false, writes: false },
  ];
  function ToolDetail({ businessId, state, connection, reconnect, openTab, openExternal, copyText, entering = false, show, signIn }) {
    const [leaving, setLeaving] = React.useState(false);
    const refreshedMismatchRef = React.useRef(null);
    const label = toolsName(connection.displayName), status = toolsStatus(connection), standing = connectionStanding(connection), busy = !!state.busy;
    const view = connection.connectionView ?? null;
    const handoff = connectionHandoff(view);
    const effects = connectionEffectsSummary(connection);
    const disconnectGuard = connectionDisconnectGuard(view);
    const nextIntent = connectionNextIntent(view);
    const summaryLine = connectionSummaryLine(connection);
    const draftInspection = state.drafts?.get(connection.id) ?? null;
    const verifiedDraftValue = draftInspection?.value
      && typeof draftInspection.value.businessId === "string" && draftInspection.value.businessId.trim() === businessId
      && typeof draftInspection.value.connectionId === "string" && draftInspection.value.connectionId.trim() === connection.id
      ? draftInspection.value
      : null;
    const draftIdentityError = draftInspection?.value && !verifiedDraftValue
      ? "Black 4 couldn't verify which connection these actions belong to. Try again."
      : null;
    const switchableTools = toolsSwitchableActions(verifiedDraftValue);
    const directAccessCheck = verifiedDraftValue ? toolsDirectToolAccess(businessId, connection, verifiedDraftValue) : null;
    const mismatchKey = directAccessCheck && (directAccessCheck.code === "revision_mismatch" || directAccessCheck.code === "inspection_mismatch")
      ? `${businessId}:${connection.id}:${connection.access?.updatedAt ?? ""}:${verifiedDraftValue?.toolAccess?.updatedAt ?? ""}`
      : null;
    React.useEffect(() => { if (permissions.manage) void store.loadCatalog(businessId); }, [businessId]);
    React.useEffect(() => { if (staff) void store.loadToolCosts(businessId); }, [businessId, staff]);
    React.useEffect(() => {
      if (!mismatchKey || draftInspection?.loading || refreshedMismatchRef.current === mismatchKey) return;
      refreshedMismatchRef.current = mismatchKey;
      void store.refreshDraftPermissions(businessId, connection.id);
    }, [mismatchKey, draftInspection?.loading, businessId, connection.id]);
    const entry = state.catalog?.find((item) => item.catalogId === connection.catalogId), takesKey = store.canTakeKeys && toolsTakesKey(entry);
    if (entering && permissions.manage) {
      const others = h(React.Fragment, null,
        entry && toolsConnectWay(entry) === "signin" ? small("Sign in instead", () => { show({ tool: connection.id }); signIn(connection, label); }, { disabled: busy }) : null,
        small("Cancel", () => show({ tool: connection.id }), { variant: "ghost", disabled: busy }));
      if (!entry) return state.catalogError ? h(ui.Failure, { message: state.catalogError, retry: () => store.loadCatalog(businessId, { force: true }) }) : h(ui.Skeleton, { layout: "list" });
      return h(ui.Stack, { gap: 4 },
        h(ui.Group, null, h(ui.Row, { icon: mark(connection.id, label, connection.connectorName), title: connection.connectedAccountLabel || label, description: "The new key replaces the old one as soon as it's saved." })),
        h(KeyForm, { businessId, state, tool: { ...entry, label }, connectionId: connection.id, openExternal, onDone: () => show({ tool: connection.id }), other: others }));
    }
    const access = connection.access?.writes ? "edit" : connection.access?.reads ? "read" : "off";
    const draftCap = toolsDraftCapability(connection);
    const draftsWithoutReview = toolsDraftsWithoutReview(connection);
    const enabledSwitchableCount = switchableTools.filter((item) => item.autoAllowed === true).length;
    const canToggleDraftsWithoutReview = typeof connection.access?.reads === "boolean" && typeof connection.access?.writes === "boolean" && connection.access.writes === true;
    const checked = connection.lastVerifiedAt ? `Last checked ${reviewsTabFormatAge(connection.lastVerifiedAt)}` : "Not checked yet";
    const detailTone = standing.authoritative ? standing.tone : status === "attention" ? "attention" : status === "off" ? "off" : access === "off" ? "off" : "good";
    const detailLabel = standing.authoritative ? standing.label : status === "attention" ? "Needs reconnect" : status === "off" ? "Disconnected" : toolsAccessWords(connection.access);
    const fundingExplanation = connectionFundingExplanation(view);
    const detailCaps = view?.catalogCapabilitySummary ? catalogEntryCapabilities({ catalogCapabilitySummary: view.catalogCapabilitySummary }) : null;
    const managedInternal = toolsIsManagedInternal(connection);
    const isManagedWarehouse = managedInternal && (connection.connectorName === "mdw-warehouse" || connection.catalogId === "catalog-mdw-warehouse");
    const canWrite = toolsCanWrite(connection, state.catalog);
    const readOnlyNote = toolsReadOnlyExplanation(connection, state.catalog);
    const facts = toolsConnectionFacts(connection, { catalog: state.catalog, canWrite, standing });
    const hasToolCard = Boolean(toolsCardSummary(connection, { catalog: state.catalog }));
    const verification = state.verifications?.get(connection.id) ?? null;
    const scopeInfo = toolsScopeSummary(connection, verification);
    const selectedResources = toolsSelectedResources(connection);
    const transportLabel = toolsTransportLabel(connection.transport);
    const adInfo = toolsConnectionAdAccess(connection, state.adAccess, state.adNetworks);
    const staffCost = staff ? toolsConnectionCostSummary(connection, state.toolCosts) : null;
    const cleanupPending = toolsIsCleanupPending(connection);
    const disconnectedPause = toolsIsDisconnectedPause(connection);
    const accessEditable = status !== "off" && !cleanupPending && !disconnectedPause;
    const accessOptions = canWrite ? ACCESS : ACCESS.filter((choice) => !choice.writes);
    const policyIssue = standing.reason === "reads_off" || cleanupPending || nextIntent?.kind === "open_policy";
    const verifyIssue = standing.reason === "verification_failed" || standing.standing === "unknown" || nextIntent?.kind === "run_verify";
    const folders = toolsFolderProduct(connection);
    const headerAction = !permissions.manage ? undefined
      : managedInternal
        ? (isManagedWarehouse && openTab ? small("Open Data", () => openTab("data", { businessId }), { disabled: busy }) : undefined)
      : cleanupPending
        ? small(nextIntent?.label || "Check removal", () => store.refreshConnections(businessId), { variant: "prominent", disabled: busy || state.loading, loading: state.loading })
      : nextIntent?.kind === "open_secure_web"
        ? small(nextIntent.label || "Open in browser", () => openExternal(toolsWebUrl(businessId, connection.catalogId, connection.id)), { variant: "prominent", disabled: busy })
      : nextIntent?.kind === "open_setup" || disconnectedPause
        ? small(nextIntent?.label || "Reconnect", () => reconnect(connection), { variant: "brand", disabled: busy, loading: state.busy === `connect:${connection.catalogId}` })
      : nextIntent?.kind === "run_verify" || standing.reason === "verification_failed"
        ? small(nextIntent?.label || "Check again", () => store.verify(businessId, connection), { variant: "brand", disabled: busy, loading: state.busy === `verify:${connection.id}` })
      : policyIssue
        ? undefined
      : (status === "active" || standing.standing === "unknown")
        ? small("Check now", () => store.verify(businessId, connection), { variant: standing.standing === "unknown" ? "brand" : "outline", disabled: busy, loading: state.busy === `verify:${connection.id}` })
      : small(nextIntent?.label || "Reconnect", () => reconnect(connection), { variant: "brand", disabled: busy, loading: state.busy === `connect:${connection.catalogId}` });
    const detailLine = managedInternal
      ? (summaryLine && !/^check this sign-in\b/i.test(summaryLine) ? summaryLine : "Managed by Black 4.")
      : (summaryLine
        || (cleanupPending ? "Removal is still finishing. Agents can't use it."
          : status === "off" ? "Disconnected. Agents can't use it."
          : status === "attention" && !policyIssue && !verifyIssue ? `Stopped working${connection.authFailure?.detectedAt ? ` ${reviewsTabFormatAge(connection.authFailure.detectedAt)}` : ""}. ${takesKey ? "Enter a new key" : "Sign in again"} to fix it.` : checked));
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: h(ui.Marked, { tone: detailTone, label: detailLabel }, mark(connection.id, label, connection.connectorName)),
        title: folders === "google-drive" ? label : connection.connectedAccountLabel || label,
        status: h(ui.SignalPill, { tone: detailTone }, detailLabel),
        detail: folders === "google-drive" && status === "active" ? "Files stay in Google Drive. Nothing is copied or changed." : detailLine,
        action: headerAction,
      }),
      handoff
        ? h(HandoffCard, { handoff, copyText, busy, onVerify: permissions.manage && !managedInternal && !cleanupPending ? () => store.verify(businessId, connection) : null })
        : managedInternal && !folders
          ? h(ui.Notice, { title: `Managed by Black 4` }, ui.Line("Platform Control brokers access for this connection automatically — no separate sign-in or reconnect is needed."))
        : status === "attention" ? h(ui.Callout, {
            tone: "attention",
            title: cleanupPending
              ? `${label} removal is still finishing`
              : policyIssue
                ? `${label} access is turned off`
                : verifyIssue
                  ? (standing.standing === "unknown" ? `${label} status hasn't been checked yet` : `${label} check didn't pass`)
                  : `${label} needs to be reconnected`,
            detail: [
              summaryLine || (cleanupPending
                ? `Black 4 is finishing removing ${label}. Check removal again in a moment before reconnecting.`
                : policyIssue
                  ? `Adjust what agents can do in ${label} below.`
                  : verifyIssue
                    ? `Run a check to confirm ${label} is working before reconnecting.`
                    : `Agents and scheduled jobs can't reach ${label} until someone ${takesKey ? "enters a new key" : "signs in again"}.`),
              connection.authFailure?.detail && !String(summaryLine ?? "").includes(connection.authFailure.detail)
                ? `Provider error: ${connection.authFailure.detail}`
                : null,
            ].filter(Boolean).join(" "),
          }) : null,
      scopeInfo?.missingScopes?.length ? h(ui.Callout, {
        tone: "attention",
        eyebrow: "Permissions",
        title: `${toolsPlural(scopeInfo.missingScopes.length, "permission is", "permissions are")} missing on ${label}`,
        detail: `Missing: ${scopeInfo.missingScopes.join(", ")}. Reconnect ${label} to grant them.`,
      }) : null,
      adInfo?.allowance ? h(AllowanceCard, { allowance: adInfo.allowance }) : null,
      folders && status !== "off" && !cleanupPending ? h(ui.Group, null, h(ui.Row, {
        title: "Folders",
        description: "Read only. Agents read just the folders chosen here, for the people let into each one.",
        trailing: permissions.manage ? small("Choose folders", () => chooseFolders(openTab, businessId, folders), { variant: "prominent" }) : undefined,
      })) : null,
      // Folders cost nothing to read, and each one says who can use it, so the rest of this screen would only mislead.
      !folders && (view?.usage || fundingExplanation)
        ? h(UsagePanel, { usage: view?.usage ?? null, fundingOwner: view?.fundingOwner ?? null, fundingExplanation })
        : null,
      !folders && (detailCaps?.spendLabel || detailCaps?.spendExplanation)
        ? h(ui.Stack, { gap: 2 },
            detailCaps.spendLabel ? h(ui.Group, null, h(ui.Row, {
              title: "Spend",
              trailing: h(ui.SignalPill, { tone: detailCaps.spendModel === "unknown" ? "off" : "attention" }, detailCaps.spendLabel),
            })) : null,
            h(ExplanationNote, { explanation: detailCaps.spendExplanation, title: "Why spend is shown this way" }))
        : null,
      !folders && status !== "off" && !cleanupPending && !managedInternal && facts ? h(ui.Group, null,
        h(ui.Row, { title: "Connected", description: facts.connected }),
        h(ui.Row, { title: "Verified", description: facts.verified, trailing: h(ui.SignalPill, { tone: facts.isVerified ? "good" : "attention" }, facts.isVerified ? "Verified" : "Unverified") }),
        h(ui.Row, { title: "Permitted", description: facts.permitted })) : null,
      !folders && hasToolCard ? h(ToolCardPanel, { record: connection, catalog: state.catalog, defaultOpen: false }) : null,
      !accessEditable
        ? (disconnectedPause && !cleanupPending && status !== "off"
          ? h(ui.Notice, { title: "Reconnect to turn access back on" }, ui.Line(`This ${label} account was disconnected when access was paused. Reconnect it before changing what agents can do.`))
          : null)
        : h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "What agents can do" }),
        permissions.manage
          ? h(ui.ChoiceCards, { label: `What agents can do in ${label}`, value: access, disabled: busy, options: accessOptions.map(({ id, title, description }) => ({ id, title, description })),
              onChange: (id) => { const next = accessOptions.find((choice) => choice.id === id); if (!next) return; void store.setAccess(businessId, connection, { reads: next.reads, writes: canWrite ? next.writes : false }); } })
          : ui.Paragraph(`${toolsAccessWords(connection.access)}. An admin at your company can change this.`),
        readOnlyNote && !folders ? ui.Caption(readOnlyNote) : null,
        canWrite && draftCap ? h(ui.Group, null,
          h(ui.SwitchRow, {
            label: "Create drafts without review",
            description: access === "edit"
              ? draftCap.whyTooltip
              : "Choose Read and edit above so agents can stage drafts and publish approved Reviews.",
            checked: draftsWithoutReview,
            disabled: !permissions.manage || busy || !canToggleDraftsWithoutReview,
            onCheckedChange: (next) => {
              if (!canToggleDraftsWithoutReview) return;
              void store.setAccess(businessId, connection, {
                reads: connection.access.reads,
                writes: connection.access.writes,
                draftsWithoutReview: next,
              });
            },
          })) : null,
        canWrite ? h(ui.Disclosure, {
          title: draftCap ? "Why drafts skip review & which actions allow it" : "Inspect draft actions",
          summary: draftCap ? draftCap.summary : "See which actions are drafts vs. Review-gated",
          onToggle: (open) => {
            if (open && !draftInspection?.value && !draftInspection?.loading) {
              void store.inspectDrafts(businessId, connection.id);
            }
          },
        }, h(ui.Stack, { gap: 2 },
          draftCap ? ui.Paragraph(draftCap.whyTooltip) : null,
          draftCap ? ui.Caption(`Draft scope: ${draftCap.summary}.`) : null,
          draftCap ? ui.Caption(draftCap.publishNote) : null,
          draftInspection?.loading ? ui.Status("Inspecting connected actions…") : null,
          (draftInspection?.error || draftIdentityError) ? h(ui.Failure, { message: draftInspection?.error || draftIdentityError, retry: () => store.refreshDraftPermissions(businessId, connection.id) }) : null,
          verifiedDraftValue ? h(ui.Stack, { gap: 2 },
            ui.Caption(`${verifiedDraftValue.readOnlyActionsCount} read-only · ${verifiedDraftValue.verifiedDraftActions.length} verified draft · ${verifiedDraftValue.liveWriteActions.length} Review-gated`),
            verifiedDraftValue.verifiedDraftActions.length ? h(ui.Group, null,
              ...verifiedDraftValue.verifiedDraftActions.map((item) => h(ui.Row, {
                key: item.id,
                title: item.label,
                description: [
                  `${item.method ? `${item.method} ` : ""}${item.target} — ${item.constraint}`,
                  item.kind ? `Type: ${item.kind}` : null,
                  item.verifiesReadback ? "Verifies readback" : null,
                ].filter(Boolean).join(" · "),
              }))) : null,
            verifiedDraftValue.liveWriteActions.some((item) => item && item.switchable !== true) ? h(ui.Disclosure, {
              title: "Review-gated live actions",
              summary: toolsPlural(verifiedDraftValue.liveWriteActions.filter((item) => item && item.switchable !== true).length, "action", "actions"),
            }, h(ui.Group, null,
              ...verifiedDraftValue.liveWriteActions
                .filter((item) => item && item.switchable !== true)
                .map((item) => h(ui.Row, {
                  key: item.name ?? item.id ?? item.label,
                  title: item.name ?? item.label ?? item.id,
                  description: item.description || item.reason || "Requires an approved Review before running live.",
                  trailing: h(ui.SignalPill, { tone: "attention" }, "Ask first"),
                })))) : null,
            switchableTools.length ? h(ui.Stack, { gap: 1 },
              ui.Caption(`Runs without a Review (${enabledSwitchableCount} of ${switchableTools.length})`),
              ui.Caption("Turn a tool on to let agents run it directly. Publishing, sending, deleting, ads and billing always need a Review."),
              !directAccessCheck?.ok ? ui.Caption(directAccessCheck?.reason || "Refresh permissions to load current tool permissions before changing them.") : null,
              h(ui.Group, null,
                ...switchableTools.map((item) => h(ui.SwitchRow, {
                  key: item.name,
                  label: item.name,
                  description: item.description || undefined,
                  checked: item.autoAllowed === true,
                  disabled: !permissions.manage || busy || Boolean(draftInspection?.loading) || Boolean(draftInspection?.error) || !directAccessCheck?.ok,
                  onCheckedChange: (next) => void store.setDirectTool(businessId, connection, {
                    toolName: item.name,
                    enabled: next,
                  }),
                }))))
            : verifiedDraftValue.candidateDraftActions.length ? h(ui.Stack, { gap: 1 },
              ui.Caption("Detected draft-capable actions (stay Review-gated until verified):"),
              h(ui.Group, null,
                ...verifiedDraftValue.candidateDraftActions.map((item) => h(ui.Row, {
                  key: item.name,
                  title: item.name,
                  description: item.evidence,
                })))) : null,
            verifiedDraftValue.inspectedSource || verifiedDraftValue.inspectedAt
              ? ui.Caption([
                  verifiedDraftValue.inspectedSource ? `Inspected via ${verifiedDraftValue.inspectedSource}` : null,
                  verifiedDraftValue.inspectedAt ? reviewsTabFormatAge(verifiedDraftValue.inspectedAt) : null,
                ].filter(Boolean).join(" · "))
              : null,
            verifiedDraftValue.liveProbeNote ? ui.Caption(verifiedDraftValue.liveProbeNote) : null,
            h(ui.Actions, null, small("Refresh permissions", () => store.refreshDraftPermissions(businessId, connection.id), { disabled: busy }))) : null)) : null),
      effects && !folders ? h(EffectsPanel, { effects }) : null,
      !folders && adInfo ? h(AdAccessPanel, { businessId, state, adInfo, allowBind: permissions.manage, copyText }) : null,
      !folders && staff ? h(StaffCostsPanel, { cost: staffCost, error: state.toolCostsError, onRetry: () => store.loadToolCosts(businessId, { force: true }) }) : null,
      !folders ? h(ui.Disclosure, {
        title: "Connection details",
        summary: [
          selectedResources.length ? toolsPlural(selectedResources.length, "resource", "resources") : null,
          connection.siteBaseUrl ? toolsResourceName(connection.siteBaseUrl) : null,
          transportLabel,
        ].filter(Boolean).join(" · ") || connection.id,
      }, h(ui.Stack, { gap: 3 },
        h(ui.Group, null,
          connection.siteBaseUrl ? h(ui.Row, { title: "Site address", description: connection.siteBaseUrl }) : null,
          transportLabel ? h(ui.Row, { title: "Connection transport", description: transportLabel }) : null,
          connection.authFailure ? h(ui.Row, {
            title: "Last sign-in error",
            description: [connection.authFailure.detail, connection.authFailure.detectedAt ? reviewsTabFormatAge(connection.authFailure.detectedAt) : null].filter(Boolean).join(" · "),
          }) : null,
          h(ui.Row, { title: "Connector", description: `${connection.connectorName} · ${connection.id}` })),
        selectedResources.length ? h(ui.Stack, { gap: 1 },
          h(ui.SectionTitle, { title: "Verified resources", subtitle: "Agents can only work inside these selected resources." }),
          h(ui.Group, null, ...selectedResources.map((res) => h(ui.Row, {
            key: `${res.kind}:${res.id}`,
            title: res.displayId,
            description: [res.kindLabel, res.evidence, res.verifiedAt ? `Verified ${reviewsTabFormatAge(res.verifiedAt)}` : null].filter(Boolean).join(" · "),
          })))) : null,
        scopeInfo ? h(ui.Stack, { gap: 1 },
          h(ui.SectionTitle, { title: "Granted & required permissions", subtitle: scopeInfo.profileId ? `Profile: ${scopeInfo.profileId}` : undefined }),
          h(ui.Group, null,
            scopeInfo.missingScopes.length ? h(ui.Row, { title: "Missing scopes", description: scopeInfo.missingScopes.join(", "), trailing: h(ui.SignalPill, { tone: "attention" }, `${scopeInfo.missingScopes.length} missing`) }) : null,
            scopeInfo.grantedScopes.length ? h(ui.Row, { title: "Granted scopes", description: scopeInfo.grantedScopes.join(", "), trailing: h(ui.SignalPill, { tone: "good" }, `${scopeInfo.grantedScopes.length} granted`) }) : null,
            scopeInfo.detail ? h(ui.Row, { title: "Verification note", description: scopeInfo.detail }) : null)) : null)) : null,
      folders || status === "off" || cleanupPending || disconnectedPause || !permissions.manage ? null : h(ToolSettings, { businessId, state, connection }),
      folders || status === "off" || cleanupPending || disconnectedPause ? null : h(People, { businessId, state, connection, openTab, canWrite }),
      !permissions.manage || status === "off" || cleanupPending || disconnectedPause || managedInternal ? null : leaving
        ? h(ui.Notice, { title: `Disconnect ${label}?` }, h(ui.Stack, { gap: 2 },
            ui.Line(`Agents and jobs stop using it right away. Nothing in ${label} is deleted. To use it again, someone has to sign in again.`),
            ...(disconnectGuard?.warnings ?? []).map((warning, idx) => h(React.Fragment, { key: idx },
              disconnectGuard.widensInheritedAccess && warning.startsWith("Warning:") ? ui.ErrorLine(warning) : ui.Caption(warning))),
            disconnectGuard?.explanation ? ui.Caption([disconnectGuard.explanation.reason, disconnectGuard.explanation.nextStep ? `Next: ${disconnectGuard.explanation.nextStep}` : null].filter(Boolean).join(" ")) : null,
            h(ui.Actions, null,
              small("Disconnect", () => { setLeaving(false); void store.disconnect(businessId, connection); }, { variant: "destructive", disabled: busy }),
              small("Keep it", () => setLeaving(false)))))
        : h(ui.Actions, null,
            !managedInternal && status === "active" ? small(takesKey ? "Replace the key" : "Sign in again", () => reconnect(connection), { disabled: busy, loading: state.busy === `connect:${connection.catalogId}` }) : null,
            !managedInternal ? small("Disconnect", () => setLeaving(true), { variant: "ghost", disabled: busy }) : null));
  }

  /** One Google tool: whose access reads it, what is chosen in it, and the sign-in that is its own. */
  function GoogleDetail({ businessId, state, card, connectGoogle, open, openExternal, copyText }) {
    const [accountId, setAccountId] = React.useState("");
    const ads = card.tool === "ads", tone = card.status === "active" ? "good" : card.status === "attention" ? "attention" : "off";
    const connection = state.connections?.find((c) => c.id === card.connectionId) ?? null;
    React.useEffect(() => { if (permissions.manage && !state.catalog && !state.catalogError) void store.loadCatalog(businessId); }, [businessId, permissions.manage, state.catalog, state.catalogError]);
    const googleCard = toolsCatalogCard(connection, state.catalog);
    const allowance = ads ? toolsAllowanceSummary(card.allowance ?? toolsGoogleAdsAllowance(state.adAccess, state.google)) : null;
    const liveAdState = ads ? state.adNetworks?.get("google-ads") ?? null : null;
    const checkingAds = Boolean(liveAdState?.loading);
    const serverSteps = Array.isArray(card.steps) && card.steps.length ? card.steps : null;
    const transportLabel = toolsTransportLabel(card.transport);
    // While its sign-in is open, the card above is what to do next.
    const action = state.signIn?.googleTool === card.tool ? undefined : ads
      ? card.status === "active" ? undefined : small("Check again", () => store.load(businessId, { manage: permissions.manage, force: true }), { variant: "brand", disabled: !!state.busy || state.loading, loading: state.loading })
      : small(card.own ? "Sign in again" : card.status === "active" ? "Sign in instead" : "Sign in", () => connectGoogle(card),
          { variant: card.status === "active" ? "outline" : "brand", disabled: !!state.busy, loading: state.busy === `google:${card.tool}` });
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: h(ui.Marked, { tone, label: googleLabel(card) }, mark(card.provider, card.label, card.provider)),
        title: card.label,
        status: h(ui.SignalPill, { tone }, googleLabel(card)),
        detail: card.summaryText || card.who,
        action,
      }),
      card.detail ? ui.ErrorLine(card.detail) : null,
      allowance ? h(AllowanceCard, { allowance }) : null,
      card.agencyAccount ? h(ui.Group, null, h(ui.Row, {
        title: "Black 4 Google account",
        description: card.agencyAccount,
        trailing: h(CopyNoteButton, { text: card.agencyAccount, label: "Copy email", copyText, variant: "outline" }),
      })) : null,
      ads && card.identity?.value ? h(ui.Group, null, h(ui.Row, {
        title: card.identity.label,
        description: card.identity.value,
        trailing: h(CopyNoteButton, { text: card.identity.value, label: "Copy ID", copyText, variant: "outline" }),
      })) : null,
      card.chosen.length ? h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "What agents use", subtitle: card.what }),
        h(ui.Group, null, ...card.chosen.map((item) => h(ui.Row, {
          key: item.id,
          title: item.name,
          description: [item.id !== item.name ? item.id : null, item.route ? `Route: ${item.route}` : null].filter(Boolean).join(" · ") || undefined,
          trailing: item.reachable === true
            ? h(ui.SignalPill, { tone: "good" }, "Reachable")
            : item.reachable === false
              ? h(ui.SignalPill, { tone: "attention" }, "Not reachable")
              : undefined,
        })))) : ui.Paragraph(card.what),
      ads && card.lookup ? h(ui.Callout, {
        tone: card.lookup.found || card.lookup.binding === "bound_now" || card.lookup.binding === "already_selected" ? "good" : "attention",
        title: card.lookup.name ? `${card.lookup.name} (${card.lookup.id})` : card.lookup.id,
        detail: [
          card.lookup.message,
          card.lookup.linkRequest ? `Link request: ${card.lookup.linkRequest.status}${card.lookup.linkRequest.detail ? ` — ${card.lookup.linkRequest.detail}` : ""}` : null,
          Array.isArray(card.lookup.causes) && card.lookup.causes.length ? `Possible causes: ${card.lookup.causes.join("; ")}` : null,
        ].filter(Boolean).join(" "),
      }) : null,
      ads && card.status !== "active" ? h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "How to link Google Ads" }),
        ...(serverSteps
          ? serverSteps.map((step, i) => h(React.Fragment, { key: i }, ui.Paragraph(`${i + 1}. ${step}`)))
          : [
              ui.Paragraph("1. Find your 10-digit Google Ads Customer ID (top right in Google Ads) and share it with Black 4 so we can send a manager link request."),
              ui.Paragraph("2. In Google Ads, open Admin → Access and security → Managers and accept Black 4's link request."),
              ui.Paragraph("3. Return here and press Check again."),
            ])) : serverSteps && card.status !== "active" ? h(ui.Stack, { gap: 2 },
              h(ui.SectionTitle, { title: `How to connect ${card.label}` }),
              ...serverSteps.map((step, i) => h(React.Fragment, { key: i }, ui.Paragraph(`${i + 1}. ${step}`)))) : null,
      ads && permissions.manage ? h(ui.FormSheet, {
        title: "Link or check a Google Ads account",
        subtitle: "Enter your 10-digit Google Ads Customer ID to check access or send Black 4's manager link request.",
        error: liveAdState?.error || undefined,
        onSubmit: () => {
          if (!accountId.trim() || checkingAds) return;
          void store.loadAdNetwork(businessId, "google-ads", { check: true, accountId: accountId.trim() });
        },
        actions: h(ui.Button, { type: "submit", size: "sm", variant: "brand", disabled: !accountId.trim() || checkingAds || !!state.busy, loading: checkingAds }, "Check & link"),
      }, h(ui.TextField, { label: card.accountLabel || "Google Ads Customer ID", rows: 1, placeholder: "123-456-7890", value: accountId, disabled: checkingAds, onChange: setAccountId })) : null,
      (transportLabel || card.checkedAt) ? ui.Caption([
        transportLabel ? `Transport: ${transportLabel}` : null,
        card.checkedAt ? `Checked ${reviewsTabFormatAge(card.checkedAt)}` : null,
      ].filter(Boolean).join(" · ")) : null,
      googleCard ? h(ToolCardPanel, { record: connection, catalog: state.catalog }) : null,
      connection ? h(ui.Group, null, h(ui.Row, {
        title: "What agents can do",
        description: `${toolsAccessWords(connection.access)}, in all of this business's Google.`,
        trailing: small("Change", () => open({ tool: connection.id })),
      })) : null);
  }

  function ToolsView({ businessId, params = {}, compact = false, openExternal, openTab, copyText, registerCommands, embeddedHeader = null }) {
    useStore();
    const state = store.stateOf(businessId);
    const p = /** @type {any} */ (params);
    const start = () => p.tool ? { tool: p.tool, ...(p.key ? { key: true } : {}) } : p.google ? { google: p.google } : p.view === "add" && permissions.manage ? { view: "add" } : {};
    const [place, setPlace] = React.useState(start);
    const seenBusinessRef = React.useRef(businessId);
    React.useEffect(() => {
      if (seenBusinessRef.current === businessId) return;
      seenBusinessRef.current = businessId;
      setPlace(start());
    }, [businessId]);
    // A tool can stop working while this is open, so it keeps looking.
    useWorkRefresh(React, () => (permissions.view ? store.load(businessId, { manage: permissions.manage }) : undefined), [businessId]);
    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({ editing: false, getParams: () => place });
      return () => registerCommands(null);
    }, [registerCommands, place]);
    if (!permissions.view) {
      return h(React.Fragment, null,
        embeddedHeader ? embeddedHeader(undefined) : null,
        h(ui.PanelBody, null, h(ui.EmptyState, {
          glyph: "key",
          title: "Your role doesn't include business tools",
          description: "An admin at your company manages business tools. You can still connect your own Google or Microsoft 365 account in My Account.",
          frame: "none",
          action: openTab ? h(ui.Button, { variant: "prominent", onClick: () => openTab("you", { businessId }) }, "Open your accounts") : undefined,
        })));
    }
    const open = (next) => { store.dismiss(businessId); setPlace(next); };
    const launch = async (starting) => { const result = await starting; if (result.ok) openExternal(result.value); };
    const connect = (tool) => launch(store.connect(businessId, { catalogId: tool.catalogId, connectionId: tool.connectionId, label: tool.label, answer: tool.answer, worksAs: tool.worksAs, setupSpec: tool.setupSpec }));
    const connectGoogle = (card) => launch(store.connectGoogle(businessId, { tool: card.tool, label: card.label }));
    // A tool that takes a key gets a new one, also where a sign-in would do; everything else signs in again.
    const reconnect = async (c) => {
      const label = toolsName(c.displayName), folders = toolsFolderProduct(c);
      if (folders) return chooseFolders(openTab, businessId, folders);
      if (!state.catalog) await store.loadCatalog(businessId);
      const entry = state.catalog?.find((item) => item.catalogId === c.catalogId);
      if (store.canTakeKeys && toolsTakesKey(entry)) return open({ tool: c.id, key: true });
      if (!entry || entry.credentialEntry || (toolsConnectWay(entry) === "web" && !toolsIsMultiAccount(entry ?? c))) return openExternal(toolsWebUrl(businessId, c.catalogId, c.id));
      return connect({ catalogId: c.catalogId, connectionId: c.id, label, setupSpec: entry?.setupSpec ?? c.connectionView?.setupSpec ?? null });
    };
    const googleCards = permissions.manage ? toolsGoogleCards(state.google) : [];
    const groups = state.connections ? toolsGroups(state.connections, { google: state.google }) : null;
    const defaultPick = !compact && !place.tool && !place.google && !place.view && groups
      ? toolsDefaultSelection(groups, googleCards)
      : null;
    const activeToolId = place.tool ?? defaultPick?.tool ?? null;
    const activeGoogleProvider = place.google ?? defaultPick?.google ?? null;
    const connection = activeToolId ? state.connections?.find((c) => c.id === activeToolId) : null;
    const card = activeGoogleProvider ? googleCards.find((g) => g.provider === activeGoogleProvider) : null;
    const title = connection ? toolsName(connection.displayName) : card ? card.label : place.view === "add" ? "Add a tool" : "Tools";
    const inside = !!(place.tool || place.google || place.view);
    const shared = { businessId, state, open, show: setPlace, reconnect, signIn: (c, label) => connect({ catalogId: c.catalogId, connectionId: c.id, label }), connect, connectGoogle, openExternal, openTab, copyText };
    const loading = !state.connections && !state.error;
    const personalAction = openTab ? small("Your accounts", () => openTab("you", { businessId }), { variant: "ghost" }) : null;
    const addButton = permissions.manage && state.connections ? small("Add a tool", () => open({ view: "add" })) : null;
    const headerActions = (personalAction || addButton)
      ? h(ui.Actions, null, personalAction, addButton)
      : undefined;

    // With nothing connected there is nothing to choose between: one column, one way in.
    const none = Boolean(state.connections) && !state.connections.length && !googleCards.some((g) => g.status !== "none");
    if (!compact && state.connections && !none && place.view !== "add") {
      return h(React.Fragment, null,
        embeddedHeader ? embeddedHeader(headerActions) : h(ui.PanelHeader, { title: "Tools", glyph: "key", actions: headerActions }),
        h(ui.PanelFrame, null,
          h(ui.Split, {
            label: "Connected tools",
            showing: Boolean(place.tool || place.google),
            list: h(ui.Stack, { gap: 4 },
              h(Messages, { businessId, state, openExternal, onOpen: (id) => open({ tool: id }) }),
              state.error ? h(ui.Failure, { message: state.error, retry: () => store.load(businessId, { manage: permissions.manage, force: true }) }) : null,
              h(ToolList, { ...shared, selectedTool: activeToolId, selectedGoogle: activeGoogleProvider })),
            detail: (narrow) => {
              const detailBody = (activeGoogleProvider && !state.google && !state.googleError)
                ? h(ui.Skeleton, { layout: "list" })
                : connection ? h(ToolDetail, { key: connection.id, ...shared, connection, entering: place.key === true })
                : card && state.google ? h(GoogleDetail, { key: card.provider, ...shared, card })
                : h(ui.EmptyState, { glyph: "key", title: "Choose a tool", description: "See what agents can do with it, or sign in again.", frame: "none" });
              return h(ui.Subview, {
                header: (connection || card)
                  ? h(ui.PanelHeader, { title, navigation: narrow ? back("Tools", () => open({})) : undefined })
                  : undefined,
              }, h(ui.PanelBody, { narrow: true },
                narrow
                  ? h(ui.Stack, { gap: 4 },
                      h(Messages, { businessId, state, openExternal, onOpen: (id) => open({ tool: id }) }),
                      detailBody)
                  : detailBody));
            },
          })));
    }

    return h(React.Fragment, null,
      inside ? h(ui.PanelHeader, { title, navigation: back("Tools", () => open({})) })
        : embeddedHeader ? embeddedHeader(none ? (personalAction || undefined) : headerActions)
        : h(ui.PanelHeader, { title, glyph: "key", actions: none ? (personalAction || undefined) : headerActions }),
      h(ui.PanelBody, { narrow: true },
        h(Messages, { businessId, state, openExternal, onOpen: (id) => open({ tool: id }) }),
        state.error ? h(ui.Failure, { message: state.error, retry: () => store.load(businessId, { manage: permissions.manage, force: true }) }) : null,
        loading || (place.google && !state.google && !state.googleError) ? h(ui.Skeleton, { layout: "list" })
          : !state.connections ? null
          : place.view === "add" ? h(AddTool, shared)
          : connection ? h(ToolDetail, { key: connection.id, ...shared, connection, entering: place.key === true })
          : card && state.google ? h(GoogleDetail, { key: card.provider, ...shared, card })
          : inside ? h(ui.EmptyState, { title: "This tool isn't here any more", frame: "none", action: small("All tools", () => open({})) })
          : h(ToolList, shared)));
  }
  return { ToolsView };
}
