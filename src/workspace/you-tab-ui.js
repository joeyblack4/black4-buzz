// ---- Black 4 You: who you are here, the agents that act for you, and your own accounts ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

/** `openSettings` is null outside Buzz, where there is no key to link. */
function youTabScreens(React, store, { viewer = () => null, nameOf = () => null, openSettings = () => {} } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const person = (name) => h(ui.Avatar, { name });
  const bot = (name) => h(ui.Avatar, { name, shape: "squircle" });
  const used = (at) => at ? `Last used ${reviewsTabFormatAge(at)}` : "Not used yet";

  /** A change that takes access away says what happens, then asks once more. */
  function Confirm({ title, line, action, keep = "Keep it", trigger, onConfirm }) {
    const [asking, setAsking] = React.useState(false), busy = !!store.state.busy;
    if (!asking) return h(ui.Actions, null, small(trigger, () => setAsking(true), { variant: "ghost", disabled: busy }));
    return h(ui.Notice, { title }, h(ui.Stack, { gap: 2 }, ui.Line(line),
      h(ui.Actions, null, small(action, () => { setAsking(false); onConfirm(); }, { variant: "destructive", disabled: busy }), small(keep, () => setAsking(false)))));
  }
  function Messages() {
    const { notice } = store.state;
    return !notice ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: store.dismiss, retryLabel: "Dismiss" }) : ui.Line(notice.text, { role: "status" });
  }
  const part = (value, error, draw) => error ? h(ui.Failure, { message: error, retry: () => store.load({ force: true }) }) : !value ? h(ui.Skeleton, { layout: "list" }) : draw();

  const logo = (a) => { const found = bindingToolLogo(a.provider, a.label, a.provider); return found?.src ? h(ui.LogoTile, { src: found.src, size: 32, title: a.label }) : h(ui.GlyphTile, { glyph: "key", label: a.label }); };
  const appFace = (app) => app.agent ? bot(app.name) : h(ui.GlyphTile, { glyph: "key", label: app.name });

  /** Google's question, whole: the words, the question, and one press for an answer. */
  function GoogleQuestion({ eyebrow, ask, job, onAnswer, foot = null }) {
    const { busy } = store.state;
    const press = (choice, variant) => small(choice.label, () => { void onAnswer(choice.value); }, { key: choice.value, variant, disabled: !!busy, loading: busy === `${job}:${choice.value}` });
    const modeLabel = ask.change === true ? "Makes a change" : ask.change === false ? "Read only" : null;
    const expiry = ask.expiresAt && typeof youAskExpiryLabel === "function" ? youAskExpiryLabel(ask.expiresAt) : null;
    const fullEyebrow = [eyebrow, modeLabel, expiry].filter(Boolean).join(" · ");
    const metaLine = [ask.service, ask.tool].filter(Boolean).join(" / ");
    return h(ui.Callout, { tone: "attention", eyebrow: fullEyebrow, title: ask.title,
      detail: h(ui.Stack, { gap: 2 },
        metaLine ? ui.Caption(metaLine) : null,
        ...ask.lines.map((line, at) => h(React.Fragment, { key: at }, ui.Line(line))),
        ui.Paragraph(ask.question)),
      action: h(ui.Stack, { gap: 2 }, h(ui.Actions, null, press(ask.lead, "brand"), ...ask.beside.map((choice) => press(choice, "outline")), press(ask.no, ask.reads ? "ghost" : "outline")),
        ask.more.length ? h(ui.Actions, null, ui.Caption(ask.reads ? "Or only:" : "Or stop asking:"), ...ask.more.map((choice) => press(choice, "ghost"))) : null, foot) });
  }
  const Ask = ({ ask }) => h(GoogleQuestion, { ask, eyebrow: "Waiting for your yes", job: `ask:${ask.id}`, onAnswer: (choice) => store.answerAsk(ask.id, choice) });

  /** The same question under the message that links to it. Only the person it is for has it on their profile: anyone else sees the link alone. */
  function AskInChat({ id }) {
    useStore();
    React.useEffect(() => { void store.lookFor(id); }, [id]);
    const ask = youAsks(store.state.profile).find((one) => one.id === id), said = store.state.answers[id];
    if (!ask && !said) return null;
    return h(ui.Stack, { gap: 2 }, ask ? h(Ask, { ask }) : null,
      said ? said.tone === "problem" ? h(ui.Failure, { message: said.text }) : h("div", { role: "status" }, h(ui.Callout, { tone: "good", title: said.text })) : null);
  }

  /** A company's Google asks before an AI app reads what came from outside it. Nobody comes back here for that later, so
   * it is answered now, right after the sign-in, once for each kind of reading. */
  function LastStep({ step, copyText }) {
    const [later, setLater] = React.useState(false), [copied, setCopied] = React.useState(false), { busy, reading } = store.state;
    if (later && !reading) return null;
    const forAdmin = step.forAdmin && copyText ? h(ui.Disclosure, { title: `Stop Google asking everyone at ${step.domain}` }, h(ui.Stack, { gap: 2 },
      ui.Line("Whoever manages Google at your company can turn these questions off. Send them this:"), ui.Pre(step.forAdmin),
      h(ui.Actions, null, small(copied ? "Copied" : "Copy message", () => { void Promise.resolve(copyText(step.forAdmin)).then(() => setCopied(true)).catch(() => {}); })))) : null;
    return h(ui.Stack, { gap: 2 }, reading
      ? h(GoogleQuestion, { ask: reading, eyebrow: reading.progress ? `Last step · ${reading.progress}` : "Last step", job: "reading", onAnswer: store.askReading, foot: ui.Caption("“Always” lasts 90 days. Google asks one question for each kind of reading.") })
      : h(ui.Callout, { tone: "attention", eyebrow: "Last step", title: `Let your agents read what comes from outside ${step.domain}`,
        detail: "Google asks you before an AI app reads mail or files from other companies. Answer now, four questions at most, and your agents won’t stop for these later.",
        action: h(ui.Actions, null, small("Answer Google now", () => { void store.askReading(); }, { variant: "brand", disabled: !!busy, loading: busy === "reading:start" }),
          small("Not now", () => setLater(true), { variant: "ghost", disabled: !!busy })) }), forAdmin);
  }

  function Accounts({ accounts, apps, open }) {
    const { profile, profileError, signIn } = store.state;
    const says = (a) => signIn?.provider === a.provider || a.unfinished ? "Finish signing in"
      : a.leftover ? "Old sign-in waiting to be removed."
      : a.status === "partial" ? (a.reasonMessage || `${a.email ?? a.label} has partial access. Reconnect to add other services.`)
      : a.status === "attention" ? (a.reasonMessage || `${a.email ?? a.label} stopped working. Sign in again to fix it.`)
      : a.earlier ? "Sign in again by January 31 to keep it working."
      : a.lastStep ? "One last step: answer Google’s question once."
      : a.status === "active" ? (a.email || a.what) : a.what;
    const asking = apps.filter((app) => app.state === "pending"), asked = apps.filter((app) => app.state !== "pending");
    const appPill = (app) => h(ui.SignalPill, { tone: app.state === "allowed" ? "good" : app.state === "pending" ? "attention" : "off" }, app.words);
    const appRow = (app) => h(ui.SelectRow, { key: app.id, avatar: appFace(app), title: app.name, meta: appPill(app), quiet: app.state === "revoked", onOpen: () => open({ app: app.id }) });
    const accountTone = (a) => (signIn?.provider === a.provider || a.unfinished ? "moving" : (a.status === "attention" || a.status === "partial" || a.earlier || a.leftover) ? "attention" : a.status === "active" ? "good" : "off");
    const accountPill = (a) => (signIn?.provider === a.provider || a.unfinished
      ? h(ui.SignalPill, { tone: "moving" }, "Signing in")
      : a.leftover ? h(ui.SignalPill, { tone: "attention" }, "Cleanup needed")
      : a.status === "partial" ? h(ui.SignalPill, { tone: "attention" }, "Partial access")
      : a.status === "attention" ? h(ui.SignalPill, { tone: "attention" }, "Needs reconnect")
      : a.earlier ? h(ui.SignalPill, { tone: "attention" }, "Sign in again")
      : a.status === "active" ? h(ui.SignalPill, { tone: "good" }, a.access)
      : h(ui.SignalPill, { tone: "off" }, "Connect"));
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: "Your own accounts", subtitle: "Your own email, calendar and files. Admins at your company never see them." }),
      part(profile, profileError, () => h(ui.Stack, { gap: 4 },
        h(ui.ListGroup, null, ...accounts.map((a) => h(ui.SelectRow, { key: a.provider,
          avatar: h(ui.Marked, { tone: accountTone(a), label: a.status === "partial" ? "Partial access" : a.status === "attention" ? "Needs reconnect" : a.status === "active" ? "Connected" : "Not connected" }, logo(a)),
          title: a.label, subtitle: says(a), meta: accountPill(a), onOpen: () => open({ account: a.provider }) }))),
        asking.length ? h(ui.ListGroup, { label: "Asking to use them", count: asking.length, tone: "attention" }, ...asking.map(appRow)) : null,
        asked.length ? h(ui.ListGroup, { label: "Who can use them" }, ...asked.map(appRow)) : asking.length ? null : ui.Line("No AI app or agent has used them yet. Each one that does shows here, and you can turn it off."))));
  }

  function Approval({ account, copyText, email }) {
    const [copied, setCopied] = React.useState(null);
    const handoff = account.handoff;
    if (!handoff && (!account.approval || !copyText)) return null;
    const copy = (label, id, text, variant = "outline") => small(copied === id ? "Copied" : label, () => { void Promise.resolve(copyText?.(text)).then(() => setCopied(id)).catch(() => {}); }, { variant });
    const message = handoff?.forwardableMessage || (account.approval ? youMicrosoftHandoffMessage(account.approval, email || account.email) : "");
    return h(ui.Stack, { gap: 2 },
      handoff ? h(ui.Callout, {
        tone: "attention",
        eyebrow: `Who can help: ${handoff.whoCanHelp}`,
        title: handoff.headline,
        detail: handoff.explanation || undefined,
        action: copyText && message ? copy("Copy message for IT", "handoff", message, "brand") : undefined,
      }) : null,
      handoff?.adminSteps?.length ? h(ui.Disclosure, { title: "Steps for IT" }, h(ui.Stack, { gap: 2 },
        ...handoff.adminSteps.map((step, idx) => h(React.Fragment, { key: idx }, ui.Paragraph(`${idx + 1}. ${step}`))))) : null,
      account.approval && copyText ? h(ui.Disclosure, { title: "Microsoft says you need admin approval?" }, h(ui.Stack, { gap: 2 },
        ui.Paragraph("Send a short note to whoever runs Microsoft 365 at your company, or share one of the direct approval links below. Once they approve, come back and connect your account."),
        h(ui.Actions, null,
          message ? copy("Copy message for IT", "note", message, "brand") : null,
          copy("Copy link: read only", "read", account.approval.readOnlyUrl),
          copy("Copy link: read and edit", "write", account.approval.readWriteUrl)))) : null);
  }

  /** Which Google tools to ask for. The last one stays on: a sign-in to nothing isn't one. */
  function GooglePicker({ picked, onChange }) {
    return h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Which tools?", subtitle: "Google asks only for the ones you turn on." }),
      h(ui.Group, null, ...YOU_GOOGLE_TOOLS.map((tool) => h(ui.SwitchRow, { key: tool.id, label: tool.label, description: tool.what, checked: picked.includes(tool.id),
        disabled: !!store.state.busy || (picked.length === 1 && picked[0] === tool.id),
        onCheckedChange: (on) => onChange(YOU_GOOGLE_TOOLS.map((one) => one.id).filter((id) => id === tool.id ? on : picked.includes(id))) }))));
  }
  /** What the person meets on Google's side, and what Black 4 does with it. */
  function GoogleSignInHelp({ openExternal }) {
    return h(ui.Stack, { gap: 2 },
      h(ui.Stack, { gap: 1 },
        ui.Line("1. Google opens in your browser. Pick the same account."),
        ui.Line("2. If Google says it hasn't verified this app, press Advanced, then Go to Black 4."),
        ui.Line("3. Tick every box, then press Continue.")),
      ui.Line("Black 4 uses this only for what you ask your agents to do. We never sell it or use it to train general AI models."),
      h(ui.Actions, null, small("Privacy policy", () => openExternal("https://black4.ai/privacy/"), { variant: "ghost" })));
  }
  function AccountDetail({ account, openExternal, copyText, onDraft }) {
    const { me, signIn, busy } = store.state, waiting = signIn?.provider === account.provider ? signIn : null;
    const [address, setAddress] = React.useState(() => account.email ?? me?.email ?? ""), typed = address.trim().toLowerCase() !== String(account.email ?? me?.email ?? "").toLowerCase();
    React.useEffect(() => { onDraft(!waiting && account.status !== "active" && typed); return () => onDraft(false); }, [waiting, account.status, typed]);
    const google = account.provider === "google", held = account.tools?.filter((tool) => tool.picked).map((tool) => tool.id);
    const [picked, setPicked] = React.useState(() => held?.length ? held : YOU_GOOGLE_TOOLS.map((tool) => tool.id)), [choosing, setChoosing] = React.useState(false);
    const connect = async (to, options) => { const link = await store.connect(account, to, options); if (link) openExternal(link); };
    const starting = busy === `connect:${account.provider}`;
    if (waiting || account.unfinished) {
      const asked = waiting ?? account.unfinished;
      return h(ui.Notice, { title: `Finish signing in to ${account.label}` }, h(ui.Stack, { gap: 2 },
        ui.Line(waiting ? `Sign in as ${asked.email} in your browser. This screen notices when you're done.` : `You started signing in as ${asked.email} and didn't finish.`),
        h(ui.Actions, null, waiting ? small("Open sign-in again", () => openExternal(waiting.link)) : small("Start again", () => connect(asked.email, { requestWrites: asked.requestWrites, googleTools: asked.googleTools }), { loading: starting, disabled: !!busy }),
          waiting ? small("Check now", () => { void store.check(waiting); }, { loading: waiting.checking }) : small("I finished it", () => { void store.finish(account); }, { loading: busy === `finish:${account.provider}`, disabled: !!busy }),
          small("Cancel", () => { void store.cancelSignIn(account); }, { variant: "ghost", disabled: !!busy }))));
    }
    const leftover = account.leftover ? h(ui.Notice, { title: "One step left to remove your old sign-in" }, h(ui.Stack, { gap: 2 }, ui.Line("Nothing can use it any more. Black 4 still has to delete the saved sign-in."),
      h(ui.Actions, null, small("Finish removing it", () => { void store.cleanUp(account); }, { loading: busy === `cleanup:${account.provider}`, disabled: !!busy })))) : null;
    if (account.status === "none") return h(ui.Stack, { gap: 4 }, leftover,
      ui.Paragraph(`Connect ${account.label} so your approved AI apps and agents can read your ${google ? "email, calendar or files" : account.what}. They can't change anything until you say so.`),
      google ? h(GooglePicker, { picked, onChange: setPicked }) : account.providerPermission ? ui.Line(account.providerPermission) : null,
      h(ui.TextField, { label: `Your ${account.label} email`, rows: 1, maxLength: 254, value: address, disabled: !!busy, placeholder: "name@company.com", onChange: setAddress, description: "Sign in with this same address on the next page." }),
      h(ui.Actions, null, h(ui.Button, { variant: "brand", disabled: !!busy || !youEmailOk(address), loading: starting, onClick: () => { void connect(address, google ? { googleTools: picked } : undefined); } }, google ? "Sign in with Google" : `Continue to ${account.label}`)),
      google ? h(React.Fragment, null, h(GoogleSignInHelp, { openExternal }), ui.Line(account.providerPermission)) : null,
      h(Approval, { account, copyText, email: address }));
    const setWrites = (id) => { const writes = id === "edit"; if (writes && !account.canWrite) void connect(account.email, { requestWrites: true, ...(google && held?.length ? { googleTools: held } : {}) }); else void store.setWrites(account, writes); };
    const acctTone = (account.status === "attention" || account.status === "partial" || account.earlier) ? "attention" : "good";
    const statusLabel = account.status === "partial" ? "Partial access" : account.status === "attention" ? "Needs reconnect" : account.earlier ? "Sign in again" : account.access;
    const headerDetail = account.status === "partial"
      ? (account.reasonMessage || "Some tools were not granted during sign-in. Reconnect to add them.")
      : account.status === "attention"
        ? (account.reasonMessage || "Stopped working. Sign in again to fix it.")
        : account.earlier && account.reasonMessage ? account.reasonMessage
        : account.tools ? account.tools.filter((tool) => tool.on).map((tool) => tool.label).join(", ") : account.what;
    const actionLabel = account.earlier ? "Sign in again" : google && account.status !== "attention" ? "Change tools" : "Reconnect";
    const grantedServices = Array.isArray(account.serviceAccess)
      ? account.serviceAccess.filter((s) => s.granted)
      : null;
    const partialServices = Boolean(account.partialConsent || account.serviceAccess?.some((s) => !s.granted));
    const hasGmail = grantedServices ? grantedServices.some((s) => s.name === "gmail") : true;
    const editDescription = partialServices
      ? (grantedServices?.length
        ? `Approved apps and agents can make changes through the tools that are on (${grantedServices.map((s) => s.label).join(", ")})${hasGmail ? ", including sending mail" : ""}. Adding tools resets access to read-only.`
        : "Google didn't allow any tool yet. Press Change tools above.")
      : (account.canWrite
        ? "Approved apps and agents can draft, send mail, and edit files directly."
        : `Approved apps and agents can draft, send mail, and edit files directly. ${account.label} asks you to approve write permissions.`);
    return h(ui.Stack, { gap: 4 }, leftover,
      h(ui.StatusHeader, {
        mark: h(ui.Marked, { tone: acctTone, label: account.status === "partial" ? "Partial access" : account.status === "attention" ? "Needs reconnect" : "Connected" }, logo(account)),
        title: account.email,
        detail: headerDetail,
        status: h(ui.SignalPill, { tone: acctTone }, statusLabel),
        action: choosing ? null : small(actionLabel, () => { if (google && account.status !== "attention") setChoosing(true); else void connect(account.email, google ? { googleTools: held?.length ? held : null } : { requestWrites: account.canWrite }); }, { variant: account.status === "attention" || account.status === "partial" || account.earlier ? "brand" : "outline", loading: starting, disabled: !!busy }),
      }),
      account.lastStep && !choosing ? h(LastStep, { step: account.lastStep, copyText }) : null,
      choosing ? h(ui.Stack, { gap: 3 }, h(GooglePicker, { picked, onChange: setPicked }),
        h(ui.Actions, null, h(ui.Button, { variant: "brand", disabled: !!busy, loading: starting, onClick: () => { void connect(account.email, { googleTools: picked }); } }, "Sign in with Google"),
          small("Cancel", () => { setPicked(held?.length ? held : YOU_GOOGLE_TOOLS.map((tool) => tool.id)); setChoosing(false); }, { variant: "ghost", disabled: !!busy })),
        account.writes ? ui.Line("This sets Google back to read only. You can turn changes on again after.") : null,
        h(GoogleSignInHelp, { openExternal }))
        : account.tools ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Your Google tools" }),
          h(ui.Group, null, ...account.tools.map((tool) => h(ui.Row, { key: tool.id, title: tool.label,
            description: tool.on && tool.missing.length ? `Google didn't allow ${tool.missing.join(", ")}.` : tool.what,
            trailing: h(ui.SignalPill, { tone: !tool.picked ? "off" : tool.missing.length ? "attention" : "good" }, !tool.picked ? "Not chosen" : !tool.on ? "Not allowed" : tool.missing.length ? "Partly on" : "On") }))),
          account.partialConsent ? ui.Line("To fix it, press Change tools and tick every box on Google's page.") : null) : null,
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "What your AI apps and agents can do" }),
        h(ui.ChoiceCards, { label: "What they can do", value: account.writes ? "edit" : "read", disabled: !!busy, onChange: setWrites, options: [
          { id: "read", title: "Read only", description: "Black 4 blocks changes. Approved apps and agents can look things up only." },
          { id: "edit", title: "Read and edit", description: editDescription }] }),
        account.providerPermission ? ui.Line(account.providerPermission) : null),
      h(Approval, { account, copyText, email: account.email }),
      h(ui.Disclosure, { title: "Account details & tools" }, (() => {
        const personalEntry = Array.isArray(store.state.personalTools)
          ? store.state.personalTools.find((c) => c?.provider === account.provider) ?? null
          : null;
        return h(ui.Stack, { gap: 3 },
          h(ui.Group, null,
            account.verifiedAt ? h(ui.Row, { title: "Last verified", trailing: ui.Value(reviewsTabFormatAge(account.verifiedAt) || account.verifiedAt) }) : null,
            h(ui.Row, { title: "Write permissions granted", trailing: ui.Value(account.canWrite ? "Yes" : "No") }),
            account.standingReason ? h(ui.Row, { title: "Status reason", trailing: ui.Value(account.standingReason) }) : null,
            account.googleReadingAnsweredAt ? h(ui.Row, { title: "External reading approved", trailing: ui.Value(reviewsTabFormatAge(account.googleReadingAnsweredAt) || account.googleReadingAnsweredAt) }) : null),
          personalEntry?.services?.length
            ? h(ui.Group, null, ...personalEntry.services.map((svc) => h(ui.Row, {
                key: svc.name,
                title: svc.name,
                description: [
                  Array.isArray(svc.reads) && svc.reads.length ? `Reads: ${svc.reads.join(", ")}` : null,
                  Array.isArray(svc.changes) && svc.changes.length ? `Changes: ${svc.changes.join(", ")}` : null,
                  svc.prefix ? `Prefix: ${svc.prefix}` : null,
                ].filter(Boolean).join(" · ") || "Connected service",
              })))
            : store.state.personalToolsError
              ? h(ui.Failure, { message: store.state.personalToolsError, retry: () => void store.loadPersonalTools({ force: true }) })
              : store.loadPersonalTools
                ? h(ui.Actions, null, small(store.state.personalToolsLoading ? "Loading…" : "Load available tools", () => void store.loadPersonalTools({ force: true }), { loading: store.state.personalToolsLoading, disabled: store.state.personalToolsLoading }))
                : null);
      })()),
      h(Confirm, { trigger: `Disconnect ${account.label}`, title: `Disconnect ${account.email}?`, action: "Disconnect", line: "Every AI app and agent loses it right away. You can connect it again.", onConfirm: () => { void store.disconnect(account); } }));
  }

  /** Checks whether an external AI app recently read this business's context (`get_agent_connection_status`). */
  function ConnectionCheck({ businessId, businessName, inSetup = false }) {
    if (!businessId) return null;
    const entry = store.state.connectionCheck?.businessId === businessId ? store.state.connectionCheck : null;
    const loading = Boolean(entry?.loading);
    const result = entry?.result ?? null;
    const error = entry?.error ?? null;
    const label = businessName || "this business";
    const run = () => { void store.checkConnection(businessId); };
    if (error) {
      return h(ui.Failure, { message: error, retry: run, retryLabel: "Check again" });
    }
    if (result?.connected) {
      const readWhen = result.contextReadAt ? reviewsTabFormatAge(result.contextReadAt) : null;
      const detail = readWhen
        ? `Business context read ${readWhen}${result.harness ? ` from ${result.harness}` : ""}.`
        : result.harness ? `Connected from ${result.harness}.` : "Business context read recently.";
      return h(ui.Callout, {
        tone: "good",
        title: `Connected${result.email ? ` as ${result.email}` : ""}${businessName ? ` · ${businessName}` : ""}`,
        detail,
        action: small(loading ? "Checking…" : "Check again", run, { loading, disabled: loading }),
      });
    }
    if (result && !result.connected) {
      return h(ui.Callout, {
        tone: "attention",
        title: `Waiting for your AI app to read ${label}`,
        detail: inSetup
          ? `Send the message above from your AI app with the same Black 4 sign-in, then check again.`
          : `Open one of the apps above, send its starter message with the same Black 4 sign-in, then check again.`,
        action: small(loading ? "Checking…" : "Check again", run, { loading, disabled: loading }),
      });
    }
    return h(ui.Actions, null, small(loading ? "Checking…" : "Check my connection", run, { loading, disabled: loading }));
  }

  const setupFace = (app) => h(ui.InitialTile, { label: app.name, size: 32 });
  function Setups({ setups, open, businessId, businessName }) {
    if (!setups) return null;
    const row = (app) => h(ui.SelectRow, { key: app.id, avatar: setupFace(app), title: app.name, onOpen: () => open({ setup: app.id }) });
    const coding = setups.apps.filter((app) => app.developer);
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: "Use Black 4 in other AI apps", subtitle: "Ask about your work there too. It signs in as you." }),
      h(ui.ListGroup, null, ...setups.apps.filter((app) => !app.developer).map(row)),
      coding.length ? h(ui.Disclosure, { title: "For developers" }, h(ui.ListGroup, null, ...coding.map(row))) : null,
      h(ConnectionCheck, { businessId, businessName }));
  }

  function SetupDetail({ app, setups, openExternal, copyText, businessId, businessName }) {
    const [copied, setCopied] = React.useState(null);
    const take = (text, id) => Promise.resolve(copyText?.(text)).then(() => setCopied(id)).catch(() => {});
    const copyable = (text, id, label, shown = ui.Pre(text)) => h(ui.Stack, { gap: 2 }, shown, copyText ? h(ui.Actions, null, small(copied === id ? "Copied" : label, () => { void take(text, id); })) : null);
    const steps = h(ui.Stack, { gap: 4 }, ...app.steps.map((step, at) => h(ui.Stack, { key: at, gap: 2 }, ui.Line(`${at + 1}. ${step.text}`),
      step.command ? copyable(step.command, at, step.command === setups.address ? "Copy address" : "Copy") : null)));
    // A link that fills Black 4 in does the steps itself; any other only opens the page, with the address ready to paste.
    const filled = !!app.open?.note;
    return h(ui.Stack, { gap: "section" },
      app.open ? h(ui.Stack, { gap: 3 },
        h(ui.Actions, null, h(ui.Button, { variant: "brand", onClick: () => { void (filled ? Promise.resolve() : take(setups.address, "address")).then(() => openExternal(app.open.href)); } }, filled || !copyText ? app.open.label : `Copy address and ${app.open.label.replace(/^O/, "o")}`)),
        filled ? ui.Line(app.open.note) : null) : null,
      filled ? h(ui.Disclosure, { title: "Do it by hand" }, steps) : steps,
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Then ask it this" }), copyable(setups.firstMessage, "first", "Copy", ui.Paragraph(setups.firstMessage)),
        h(ConnectionCheck, { businessId, businessName, inSetup: true })),
      app.notes.length ? h(ui.Disclosure, { title: "If something doesn't work" }, h(ui.Stack, { gap: 2 }, ...app.notes.map((note, at) => h(React.Fragment, { key: at }, ui.Line(note))))) : null);
  }

  function AppDetail({ app }) {
    const busy = !!store.state.busy, loading = store.state.busy === `app:${app.id}`;
    const tone = app.state === "allowed" ? "good" : app.state === "pending" ? "attention" : "off";
    const summaryText = app.state === "allowed" ? "It can use the accounts you connected, the way you set each one." : app.state === "pending" ? "Someone else set this agent up for you. It can't reach your email, calendar or files until you allow it." : "It can't reach your email, calendar or files.";
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: appFace(app),
        detail: app.askedAt ? `First asked ${reviewsTabFormatAge(app.askedAt)}` : undefined,
        status: h(ui.SignalPill, { tone }, app.words),
      }),
      app.state === "pending"
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: "Waiting for you",
            title: "Allow access to your own accounts?",
            detail: summaryText,
            action: h(ui.Actions, null,
              h(ui.Button, { variant: "brand", disabled: busy, loading, onClick: () => { void store.setApp(app, true); } }, "Allow"),
              small("Don't allow", () => { void store.setApp(app, false); }, { variant: "ghost", disabled: busy })),
          })
        : h(React.Fragment, null,
            ui.Paragraph(summaryText),
            app.scheduled === null ? null : h(ui.Stack, { gap: 2 },
              h(ui.SectionTitle, { title: "In your scheduled jobs" }),
              ui.Paragraph(app.scheduled ? "It can read your email, calendar and files in your own private jobs, even when you haven't asked. It can't send or change anything in them."
                : "It can't open your accounts in a scheduled job yet. Allow it to read your email, calendar and files in jobs you make private to you. Someone else runs this agent, so allow it only if you trust them with that."),
              h(ui.Actions, null, small(app.scheduled ? "Stop in scheduled jobs" : "Allow in scheduled jobs", () => { void store.setAppSchedule(app, !app.scheduled); }, { disabled: busy, loading: store.state.busy === `schedule:${app.id}` }))),
            app.state === "allowed" ? h(ui.Actions, null, small("Turn off", () => { void store.setApp(app, false); }, { variant: "destructive", disabled: busy, loading }))
              : h(ui.Actions, null, h(ui.Button, { variant: "brand", disabled: busy, loading, onClick: () => { void store.setApp(app, true); } }, "Allow"))));
  }

  function Titles({ titles, done, onDraft }) {
    const [draft, setDraft] = React.useState({}), busy = !!store.state.busy;
    const value = (t) => draft[t.businessId ?? ""] ?? t.title, changed = titles.filter((t) => value(t).trim() !== t.title.trim());
    React.useEffect(() => { onDraft(changed.length > 0); return () => onDraft(false); }, [changed.length > 0]);
    const save = async () => { for (const t of changed) if (!await store.setTitle(value(t), t.businessId)) return; done(); };
    return h(ui.Stack, { gap: 4 },
      ui.Paragraph("Your title helps agents pitch their answers. It never changes what you can do."),
      ...titles.map((t) => h(ui.TextField, { key: t.businessId ?? "", label: t.businessId ? t.name : "Job title", optional: true, rows: 1, maxLength: 120, value: value(t), disabled: busy,
        placeholder: t.businessId ? titles[0].title || "Same as above" : "Store manager", onChange: (text) => setDraft((held) => ({ ...held, [t.businessId ?? ""]: text })),
        description: t.businessId ? undefined : titles.length > 1 ? "Used everywhere, unless you give one company its own below." : undefined })),
      h(ui.Actions, null, h(ui.Button, { variant: "brand", disabled: busy || !changed.length, loading: store.state.busy === "title", onClick: () => { void save(); } }, "Save"), small("Cancel", done, { variant: "ghost", disabled: busy })));
  }

  function Overview({ businessId, businessName, agents, keys, accounts, apps, asks, setups, open }) {
    const { me, meError, keysError, agentsError, profile } = store.state;
    const places = youBusinesses(me, businessId), name = me?.name?.trim() || me?.email;
    const titleOverrides = (Array.isArray(profile?.businessJobTitles) ? profile.businessJobTitles : []).filter((t) => t?.override && t.jobTitle);
    const brokenAccounts = accounts.filter((a) => a.status === "attention");
    const unfinishedAccounts = accounts.filter((a) => a.unfinished);
    const leftoverAccounts = accounts.filter((a) => a.leftover);
    const pendingApps = apps.filter((app) => app.state === "pending"), earlier = accounts.filter((a) => a.earlier);
    const attentionParts = [
      agents.asking.length ? toolsPlural(agents.asking.length, "agent waiting to be accepted", "agents waiting to be accepted") : null,
      brokenAccounts.length ? toolsPlural(brokenAccounts.length, "account needs reconnecting", "accounts need reconnecting") : null,
      unfinishedAccounts.length ? toolsPlural(unfinishedAccounts.length, "unfinished sign-in", "unfinished sign-ins") : null,
      leftoverAccounts.length ? toolsPlural(leftoverAccounts.length, "old sign-in needs cleanup", "old sign-ins need cleanup") : null,
      pendingApps.length ? toolsPlural(pendingApps.length, "app asking for your accounts", "apps asking for your accounts") : null,
      earlier.length ? "Google needs you to sign in again by January 31" : null,
    ].filter(Boolean);
    const singleJump = attentionParts.length === 1
      ? (agents.asking.length === 1 ? () => open({ agent: agents.asking[0].key })
        : brokenAccounts.length === 1 ? () => open({ account: brokenAccounts[0].provider })
        : unfinishedAccounts.length === 1 ? () => open({ account: unfinishedAccounts[0].provider })
        : leftoverAccounts.length === 1 ? () => open({ account: leftoverAccounts[0].provider })
        : pendingApps.length === 1 ? () => open({ app: pendingApps[0].id })
        : earlier.length ? () => open({ account: earlier[0].provider }) : undefined)
      : undefined;
    const agentRow = (agent) => h(ui.SelectRow, { key: agent.key, avatar: bot(agent.name), title: agent.name, quiet: agent.stopped,
      subtitle: agent.asking ? `${agent.setUp}. It's waiting for you to accept.` : agent.where || agent.canUse,
      meta: h(ui.SignalPill, { tone: agent.asking ? "attention" : agent.stopped ? "off" : "good" }, agent.asking ? "Waiting" : agent.stopped ? "Stopped" : agent.state),
      onOpen: () => open({ agent: agent.key }) });
    return h(ui.Stack, { gap: "section" },
      part(me, meError, () => h(ui.StatusHeader, {
        mark: person(name),
        title: name,
        detail: [me.name ? me.email : null, me.jobTitle].filter(Boolean).join(" · ") || undefined,
        status: me.kind === "staff"
          ? h(ui.SignalPill, { tone: "ready" }, "Black 4 staff")
          : places.length === 1 ? h(ui.SignalPill, { tone: "good" }, places[0].role)
          : places.length > 1 ? h(ui.SignalPill, { tone: "moving" }, toolsPlural(places.length, "company", "companies"))
          : undefined,
        action: small(me.jobTitle ? "Edit job title" : "Add your job title", () => open({ title: true }), { disabled: !store.state.profile }),
      })),
      asks.length ? h(ui.Stack, { gap: 3 }, ...asks.map((ask) => h(Ask, { key: ask.id, ask }))) : null,
      attentionParts.length
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: "Needs your attention",
            title: attentionParts[0].replace(/^./, (c) => c.toUpperCase()),
            detail: attentionParts.length > 1 ? attentionParts.slice(1).join(" · ") : undefined,
            onOpen: singleJump,
          })
        : null,
      places.length > 1 ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Where you work" }),
        h(ui.Group, null, ...places.map((b) => {
          const override = titleOverrides.find((t) => t.businessId === b.id);
          return h(ui.Row, { key: b.id, title: b.name, description: [b.here ? "Open now" : null, override ? `Title override: ${override.jobTitle}` : b.jobTitle].filter(Boolean).join(" · ") || undefined, trailing: h(ui.SignalPill, { tone: b.here ? "good" : "off" }, b.role) });
        }))) : titleOverrides.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Company job titles" }),
        h(ui.Group, null, ...titleOverrides.map((t) => h(ui.Row, { key: t.businessId, title: t.businessName || t.businessId, description: "Company-specific title override", trailing: ui.Value(t.jobTitle) })))) : null,
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Agents that work for you", subtitle: "An agent never gets more access than you have." }),
        part(store.state.agents, agentsError, () => h(ui.Stack, { gap: 4 },
          agents.asking.length ? h(ui.ListGroup, { label: "Waiting for you", count: agents.asking.length, tone: "attention" }, ...agents.asking.map(agentRow)) : null,
          agents.working.length ? h(ui.ListGroup, null, ...agents.working.map(agentRow)) : null,
          !agents.asking.length && !agents.working.length ? ui.Line("None yet. An agent you set up in Buzz, or one an admin sets up for you, shows here.") : null,
          agents.stopped.length ? h(ui.Disclosure, { title: `Stopped (${agents.stopped.length})` }, h(ui.ListGroup, null, ...agents.stopped.map(agentRow))) : null))),
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Your Buzz keys", subtitle: "Your agents on a linked key act as you in Black 4." }),
        part(store.state.keys, keysError, () => h(React.Fragment, null,
          keys.length ? h(ui.ListGroup, null, ...keys.map((key) => h(ui.SelectRow, { key: key.id,
            avatar: h(ui.Marked, { tone: key.here ? "good" : "off", label: key.here ? "Current Buzz" : "Linked key" }, h(ui.GlyphTile, { glyph: "key", label: key.name })),
            title: key.name,
            subtitle: [key.here ? "The one you're using now" : null, key.agents.length ? toolsPlural(key.agents.length, "agent", "agents") : "No agents", used(key.lastUsedAt)].filter(Boolean).join(" · "),
            meta: key.here ? h(ui.SignalPill, { tone: "good" }, "This Buzz") : undefined,
            onOpen: () => open({ key: key.id }) })))
            : ui.Line("No Buzz key is linked to you, so your agents can't use Black 4 yet."),
          keys.some((key) => key.here) ? null : openSettings ? h(ui.Actions, null, small("Link my agents", openSettings)) : ui.Line("You link your agents in Buzz, on this same screen.")))),
      h(Accounts, { accounts, apps, open }),
      h(Setups, { setups, open, businessId, businessName }));
  }

  function AgentDetail({ agent, app, open }) {
    const busy = !!store.state.busy, accounts = { allowed: "It can use them.", pending: "Waiting for you to allow it.", revoked: "You turned this off.", }[agent.personal];
    const tone = agent.asking ? "attention" : agent.stopped ? "off" : "good";
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: bot(agent.name),
        detail: agent.statusLine ?? used(agent.binding.lastUsedAt),
        status: h(ui.SignalPill, { tone }, agent.state),
      }),
      agent.asking ? h(ui.Callout, {
        tone: "attention",
        eyebrow: "Waiting for you",
        title: "Accept to let this agent work for you",
        detail: "If you accept, it can use the company tools above as soon as it's next asked something. Your own email, calendar and files stay closed to it until you allow them here too.",
        action: h(ui.Button, { variant: "brand", disabled: busy, loading: store.state.busy === `accept:${agent.key}`, onClick: () => store.accept(agent) }, "Accept"),
      }) : null,
      h(ui.Group, null,
        agent.where ? h(ui.Row, { title: "Where it works", description: agent.where }) : null,
        h(ui.Row, { title: "What it can use", description: agent.canUse }),
        h(ui.Row, { title: agent.setUp, description: reviewsTabFormatAge(agent.binding.createdAt) || undefined }),
        accounts ? h(ui.Row, { title: "Your own accounts", description: accounts, trailing: app ? small("Change", () => open({ app: app.id })) : undefined }) : null),
      agent.stopped ? null : h(Confirm, { trigger: agent.asking ? "Decline" : "Stop this agent", title: agent.asking ? `Decline ${agent.name}?` : `Stop ${agent.name}?`, action: agent.asking ? "Decline" : "Stop it",
        keep: agent.asking ? "Not now" : "Keep it", line: "Black 4 refuses it everywhere from its next request. Only Black 4 can turn it back on.", onConfirm: () => store.stop(agent) }));
  }

  function KeyDetail({ item, back }) {
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { title: youShortKey(item.key),
        description: [item.here ? "The one you're using now" : null, used(item.lastUsedAt)].filter(Boolean).join(" · ") })),
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Agents that have used it", subtitle: "They act as you, unless they work for someone else." }),
        item.agents.length ? h(ui.Stack, { gap: 4 }, ...item.agents.map((agent) => h(ui.Stack, { key: agent.key, gap: 2 },
          h(ui.Group, null, h(ui.Row, { icon: bot(agent.name), title: agent.name, description: agent.blocked ? "Blocked. Black 4 refuses it." : used(agent.lastUsedAt) })),
          agent.blocked ? null : h(Confirm, { trigger: `Block ${agent.name}`, title: `Block ${agent.name}?`, action: "Block it",
            line: "Black 4 refuses it everywhere from its next request. This can't be undone: to use Black 4 again it needs a new key.", onConfirm: () => store.blockAgent(agent) })))) : ui.Line("No agent has used this key yet.")),
      h(Confirm, { trigger: "Remove this key", title: `Remove ${item.name}?`, action: "Remove it",
        line: `${item.here ? "This is the key you're using now. " : ""}Every agent on it loses Black 4 from its next request. You can link it again in Settings, under Black 4.`, onConfirm: () => void store.removeKey(item).then((removed) => { if (removed) back(); }) }));
  }

  function YouView({ businessId, business, params = {}, openExternal, copyText, registerCommands }) {
    useStore();
    const { state } = store;
    const [place, setPlace] = React.useState(() => Object.fromEntries(["agent", "key", "account", "app", "setup"].filter((k) => params[k]).slice(0, 1).map((k) => [k, params[k]])));
    const [draft, setDraft] = React.useState(false);
    React.useEffect(() => { void store.load(); }, []);
    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({ editing: draft, getParams: () => place.title ? {} : place });
      return () => registerCommands(null);
    }, [registerCommands, place, draft]);
    const open = (next) => { store.dismiss(); setPlace(next); };
    const named = (key) => nameOf(key)?.name || null;
    const businesses = Array.isArray(state.me?.businesses) ? state.me.businesses : business ? [business] : [];
    const agents = youAgents(state.agents, { email: state.me?.email, businesses, nameOf: named });
    const keys = youKeys(state.keys, { viewer: viewer(), nameOf: named });
    const agent = place.agent ? Object.values(agents).flat().find((a) => a.key === place.agent) : null;
    const item = place.key ? keys.find((k) => k.id === place.key) : null;
    const accounts = youAccounts(state.profile), apps = youApps(state.profile, named);
    const account = place.account ? accounts.find((a) => a.provider === place.account) : null, app = place.app ? apps.find((a) => a.id === place.app) : null;
    const setups = youSetups(state.profile), setup = place.setup ? setups?.apps.find((a) => a.id === place.setup) : null;
    const ofProfile = !!(place.account || place.app || place.setup || place.title), inside = !!(place.agent || place.key || ofProfile);
    const waiting = ofProfile ? !state.profile && !state.profileError : inside && !agent && !item && (!(place.agent ? state.agents && state.me : state.keys) && !(place.agent ? state.agentsError || state.meError : state.keysError));
    const businessName = business?.name || businesses.find((b) => (b.businessId ?? b.id) === businessId)?.name || null;
    return h(React.Fragment, null,
      h(ui.PanelHeader, inside ? { title: agent?.name ?? item?.name ?? account?.label ?? app?.name ?? setup?.name ?? (place.title ? "Job title" : "My Account"), hideTrailing: draft, navigation: h(ui.BackButton, { label: "My Account", onClick: () => open({}) }) } : { title: "My Account", glyph: "user" }),
      h(ui.PanelBody, { narrow: true }, h(Messages),
        waiting ? h(ui.Skeleton, { layout: "list" })
          : ofProfile && !state.profile ? h(ui.Failure, { message: state.profileError, retry: () => store.load({ force: true }) })
          : place.title ? h(Titles, { titles: youTitles(state.profile), done: () => setPlace({}), onDraft: setDraft })
          : account ? h(AccountDetail, { key: account.provider, account, openExternal, copyText, onDraft: setDraft })
          : setup ? h(SetupDetail, { key: setup.id, app: setup, setups, openExternal, copyText, businessId, businessName })
          : app ? h(AppDetail, { key: app.id, app })
          : agent ? h(AgentDetail, { key: agent.key, agent, app: apps.find((a) => a.id === youAppOfAgent(agent.key)), open })
          : item ? h(KeyDetail, { key: item.id, item, back: () => setPlace({}) })
          : inside ? h(ui.EmptyState, { title: place.agent ? "This agent isn't here any more" : ofProfile ? "This isn't on your profile any more" : "This key isn't linked to you any more", frame: "none", action: small("Back to My Account", () => setPlace({})) })
          : h(Overview, { businessId, businessName, agents, keys, accounts, apps, asks: youAsks(state.profile), setups, open })));
  }
  return { YouView, AskInChat };
}
