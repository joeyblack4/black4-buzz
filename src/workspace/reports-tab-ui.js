// ---- Black 4 Reports: one row per report and the selected work ----

function reportsScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { BrowserView, openExternal, workStore = null, openChannel = null, askAgent = null, toast = null, canMark = true } = helpers;
  const say = (message) => { try { toast?.({ message }); } catch {} };
  function useStoreTick() {
    const [, setTick] = React.useState(0);
    // A read can land between the draw and the subscription: draw once more, so its answer shows.
    React.useEffect(() => { const off = store.subscribe(() => setTick((n) => n + 1)); setTick((n) => n + 1); return off; }, []);
  }

  function ReportDetail({
    compact, group, report, businessId, route, warning, undoNotice = null, markFailure = null,
    position = 0, total = 0, onStep = null, onMark = null, userSaving = false,
    session = null, onBack, openTab, copyText,
  }) {
    const [navError, setNavError] = React.useState(false);
    const saving = Boolean(userSaving);
    const markReport = (as) => { onMark?.(report, as); };
    const fresh = reportsIsNew(report);
    const done = reportsIsDone(report);
    const agent = reportsAgentOf(report);
    const byline = reviewsTabProducerLine(report.producer);
    const work = workStore && group.jobId ? workStore.goals(businessId)?.data : null;
    const linkedJob = work ? workFindJob(work, group.jobId) : null;
    const channel = linkedJob ? workResolveChannel(linkedJob, session) : null;
    const url = report.reviewUrl || `${BLACK4_PANEL_ORIGIN}/r/${encodeURIComponent(report.id)}`;
    const [attempt, setAttempt] = React.useState(0);
    const [workState, setWorkState] = React.useState(null);
    React.useEffect(() => {
      let live = true;
      setWorkState(null);
      store.readReport(businessId, report).then(
        (value) => { if (live) setWorkState(value); },
        () => { if (live) setWorkState({ error: "Couldn't load this report. Try again or open it on the web." }); },
      );
      return () => { live = false; };
    }, [businessId, report.id, report.latestVersion, attempt]);
    const preview = BrowserView && workState?.url;
    const takeaway = reportsTakeaway(report) || workState?.takeaway || null;
    const [details, setDetails] = React.useState(false);

    const positionLabel = total > 1 && position > 0 ? `${position} of ${total}` : null;
    const versionBadge = Number.isFinite(report.latestVersion) && report.latestVersion > 1 ? `v${report.latestVersion}` : null;
    const metaText = [group.name, reviewsTabFormatAge(report.updatedAt), versionBadge, positionLabel].filter(Boolean).join(" · ");
    const menuItems = [
      { label: details ? "Show report" : "Details", onSelect: () => setDetails(!details) },
      canMark && !fresh && !done ? { label: "Mark unread", onSelect: () => markReport("new") } : null,
      openExternal ? { label: "Open on web", onSelect: () => openExternal(url) } : null,
      copyText ? { label: "Copy report link", onSelect: () => copyText(url, "Report link copied") } : null,
    ].filter(Boolean);
    const backNav = onBack
      ? (ui.BackButton
        ? h(ui.BackButton, { label: "All reports", onClick: onBack })
        : h(ui.Button, { size: "sm", variant: "ghost", onClick: onBack }, h(ui.Glyph, { name: "back", size: 16 }), "All reports"))
      : undefined;
    // Single bar: Back on the left, overflow menu ("…") on the right; PanelFrame appends the full-page button.
    // The report title sits in the body as the heading so it never clips in narrow side panels.
    const header = h(ui.PanelHeader, {
      title: null,
      navigation: backNav,
      actions: [
        ...(total > 1 && position > 0 && onStep ? [
          h(ui.IconButton, { key: "previous", label: "Previous report", glyph: "up", disabled: position <= 1, onClick: () => onStep(-1) }),
          h(ui.IconButton, { key: "next", label: "Next report", glyph: "down", disabled: position >= total, onClick: () => onStep(1) }),
        ] : []),
        menuItems.length ? h(ui.Menu, { key: "more", label: "More report actions", variant: "ghost", items: menuItems }) : null,
      ],
    });
    // Who can see a private report, beside its title; yours alone can be opened to everyone, after one clear question.
    const [sharing, setSharing] = React.useState(null);
    const shareReport = () => {
      setSharing("saving");
      store.share(businessId, report.id).then(
        () => { setSharing(null); say("Everyone at the company can see this report now."); },
        // The answer may have been lost after it worked: ask what is true, never guess, and never share again from a Retry.
        () => setSharing("unsure"));
    };
    const checkSharing = () => { setSharing("checking"); store.refresh(businessId).then(() => setSharing(null), () => setSharing("unsure")); };
    const keptTo = reportsKeptTo(report);
    const privacy = !keptTo ? null
      : sharing === "checking" ? h(ui.QuietLine, { glyph: "lock" }, "Checking who can see this report…")
      : sharing === "unsure" ? h(ui.Failure, { message: "We couldn't confirm who can see this report.", retryLabel: "Check again", retry: checkSharing })
      : sharing ? h(ui.Stack, { gap: 2 },
          h(ui.QuietLine, { glyph: "people" }, "Everyone at the company will be able to open it."),
          h(ui.Actions, null,
            h(ui.Button, { size: "sm", variant: "brand", loading: sharing === "saving", onClick: shareReport }, "Share"),
            h(ui.Button, { size: "sm", variant: "ghost", disabled: sharing === "saving", onClick: () => setSharing(null) }, "Keep private")))
      : h(ui.Stack, { gap: 1 },
          h(ui.QuietLine, { glyph: "lock" }, keptTo),
          canMark && report.private === "you" ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", disabled: !workState || Boolean(workState.error), onClick: () => setSharing("asking") }, "Share with everyone")) : null);
    const titleBlock = h(ui.TitleBlock, {
      title: report.title || "Report",
      subtitle: metaText || undefined,
    });
    const headingBlock = privacy ? h(ui.Stack, { gap: 2 }, titleBlock, privacy) : titleBlock;

    // Change this job: the job's own thread opens with its agent mentioned and a start in your composer; you finish and
    // send it, so the agent answers there and the thread keeps the history.
    const visit = async () => {
      setNavError(false);
      try {
        const result = await openChannel?.(channel, { businessId, params: route });
        if (!result?.superseded && result !== true && !result?.ok) setNavError(true);
      } catch { setNavError(true); }
    };
    const changeJob = channel && (askAgent || openChannel)
      ? () => {
          if (askAgent && agent) {
            void Promise.resolve(askAgent({ agent, channelId: channel.channelId, threadRootId: channel.messageId, text: `Change "${group.name}": ` }))
              .catch(visit);
          } else void visit();
        }
      : null;

    // Opening a report marks it read automatically, so Done is the one clear button here.
    // Only show a status caption when saving or already moved to Done.
    const statusNode = saving ? ui.Caption("Saving…")
      : done ? ui.Caption("Moved to Done")
      : null;
    const buttonSize = compact ? "sm" : "md";
    const footer = canMark
      ? h(ui.Stack, { gap: 1 },
          warning,
          undoNotice,
          markFailure,
          navError ? h(ui.Failure, { message: "Couldn't open the job's thread.", retry: visit }) : null,
          h(ui.DecisionBar, { stacked: false, status: statusNode },
            h(ui.Button, {
              key: "done",
              size: buttonSize,
              variant: done ? "outline" : "brand",
              disabled: saving,
              title: done ? "Put this report back in your inbox" : "Move this report out of your inbox to Done",
              onClick: () => markReport(done ? "new" : "done"),
            }, done ? "Restore to inbox" : "Done")))
      : (warning || navError
        ? h(ui.Stack, { gap: 1 },
            warning,
            navError ? h(ui.Failure, { message: "Couldn't open the job's thread.", retry: visit }) : null)
        : undefined);

    const showTakeaway = Boolean(takeaway && !reportsBodyStartsWithTakeaway(workState?.text, takeaway));
    const renderPlainBody = (raw) => {
      const blocks = String(raw).trim().split(/\r?\n[ \t]*\r?\n+/).map((b) => b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)).filter((lines) => lines.length);
      if (!blocks.length) return null;
      return h(ui.Stack, { gap: 3 },
        ...blocks.map((lines, i) => (lines.length === 1
          ? h(React.Fragment, { key: i }, ui.Paragraph(lines[0]))
          : h(ui.Stack, { key: i, gap: 1 }, ...lines.map((line, j) => h(React.Fragment, { key: j }, ui.Paragraph(line)))))));
    };

    if (!details) {
      return h(ui.Subview, { header, footer },
        !workState ? h(ui.PanelBody, null, h(ui.Stack, { gap: 3 }, headingBlock, h(ui.Skeleton, { layout: "item" })))
          : preview ? h(React.Fragment, null,
              h(ui.Toolbar, null, headingBlock),
              h(ui.Fill, null, h(ui.LivePage, { key: preview, View: BrowserView, url: preview, label: report.title || "Report", type: workState.type })))
          : h(ui.PanelBody, null,
              h(ui.Stack, { gap: 3 },
                headingBlock,
                showTakeaway ? h(ui.TakeawayBox, { eyebrow: "Takeaway" }, takeaway) : null,
                workState.error ? h(ui.Failure, { message: workState.error, retry: () => setAttempt((n) => n + 1) })
                  : workState.text ? renderPlainBody(workState.text)
                  : h(ui.EmptyState, {
                      title: "Preview unavailable",
                      description: "Open the full report on the web.",
                      action: openExternal ? h(ui.Button, { variant: "outline", onClick: () => openExternal(url) }, "Open on web") : undefined,
                      frame: "none",
                    }))));
    }
    const producer = report.producer ?? null;
    const checks = report.checks ?? null;
    const recordFacts = [
      Number.isFinite(report.latestVersion) ? { label: "Version", value: `v${report.latestVersion}` } : null,
      report.publishedAt ? { label: "Published", value: reviewsTabFormatAge(report.publishedAt) || report.publishedAt } : null,
      report.updatedAt ? { label: "Updated", value: reviewsTabFormatAge(report.updatedAt) || report.updatedAt } : null,
      producer?.agent ? { label: "Agent", value: producer.agent } : null,
      producer?.model ? { label: "Model", value: producer.model } : null,
      producer?.effort ? { label: "Thinking", value: producer.effort } : null,
      producer?.harness ? { label: "App", value: producer.harness } : null,
      checks?.score != null ? { label: "Quality check", value: `${checks.score}/100${checks.warnings?.length ? ` · ${checks.warnings.length} warnings` : ""}` } : null,
      report.voided ? { label: "Status", value: "Voided as test" } : null,
      report.id ? { label: "Report ID", value: report.id } : null,
    ].filter(Boolean);
    return h(ui.Subview, { header, footer },
      h(ui.PanelBody, null,
        h(ui.Stack, { gap: 4 },
          headingBlock,
          takeaway
            ? h(ui.TakeawayBox, { eyebrow: "Takeaway" }, takeaway)
            : null,
          changeJob ? h(ui.Actions, null, h(ui.Button, { variant: "outline", onClick: changeJob }, "Change this job")) : null,
          group.jobId && openTab
            ? h(ui.ListGroup, { label: "From job" },
                h(ui.SelectRow, { key: group.jobId, title: group.name, meta: "Open job", onOpen: () => openTab("jobs", { businessId, params: { job: group.jobId } }) }),
                channel && openChannel
                  ? h(ui.SelectRow, { key: "thread", title: channel.label, subtitle: channel.messageId ? "The job's thread" : "The job's channel", onOpen: visit })
                  : null)
            : null,
          Array.isArray(report.goals) && report.goals.length
            ? h(ui.ListGroup, { label: "For goals", count: report.goals.length },
                ...report.goals.map((goal) => h(ui.SelectRow, {
                  key: goal.path,
                  title: goal.title || goal.path,
                  onOpen: () => openTab?.("home", { businessId, params: { goal: goal.path } }),
                })))
            : null,
          report.latestNote
            ? h(ui.Disclosure, { title: "What the agent noted about this version" }, ui.Paragraph(report.latestNote))
            : null,
          recordFacts.length
            ? h(ui.Disclosure, { title: "Report record", glyph: "settings" },
                h(ui.Stack, { gap: 2 },
                  h(ui.FactList, { items: recordFacts }),
                  Array.isArray(checks?.warnings) && checks.warnings.length ? ui.Note(`Warnings: ${checks.warnings.join(" · ")}`) : null,
                  Array.isArray(checks?.notes) && checks.notes.length ? ui.Note(checks.notes.join(" · ")) : null))
            : null,
          byline ? h(ui.QuietLine, { glyph: "robot" }, byline) : null)));
  }

  function ReportsView({ businessId, params = {}, session = null, compact = true, listCollapsed = false, registerCommands, openTab, copyText }) {
    useStoreTick();
    const [jobId, setJobId] = React.useState(params?.job ?? null);
    const [reportId, setReportId] = React.useState(params?.reportId ?? null);
    const [search, setSearch] = React.useState("");
    // Yours by default: reports whose job sends to you, or names nobody. All you can see, on request.
    const [who, setWho] = React.useState(params.who === "all" ? "all" : "me");
    const [showDone, setShowDone] = React.useState(false);
    const [goalFilter, setGoalFilter] = React.useState("");
    const [agentFilter, setAgentFilter] = React.useState("");
    const [groupByJob, setGroupByJob] = React.useState(false);
    const [undoItem, setUndoItem] = React.useState(null);
    const [markError, setMarkError] = React.useState(null);
    const [pinnedOrder, setPinnedOrder] = React.useState([]);

    React.useEffect(() => {
      setWho(params.who === "all" ? "all" : "me");
      setJobId(params?.job ?? null);
      setReportId(params?.reportId ?? null);
      setShowDone(false);
      setSearch("");
      setGoalFilter("");
      setAgentFilter("");
      setGroupByJob(false);
      setUndoItem(null);
      setMarkError(null);
      setPinnedOrder([]);
      if (businessId) void workStore?.loadGoals?.(businessId).catch(() => {});
    }, [businessId, params?.job, params?.reportId, params.who]);

    const audience = jobId ? "all" : who;
    const load = (force = false, quiet = false) => store.load(businessId, { who: audience, job: jobId, force, quiet }).catch(() => {});
    // Reads at once, then again when a report arrives while this is open.
    const opened = React.useRef(null);
    useWorkRefresh(React, () => {
      if (!businessId) return undefined;
      const list = JSON.stringify([businessId, audience, jobId]), again = opened.current === list;
      opened.current = list;
      return load(true, again);
    }, [businessId, audience, jobId], () => store.changed?.(businessId));

    const [, setWorkRevision] = React.useState(0);
    React.useEffect(() => { const off = workStore?.subscribe?.(() => setWorkRevision((n) => n + 1)); setWorkRevision((n) => n + 1); return off; }, []);

    const state = businessId ? store.stateOf(businessId, audience, jobId) : null;
    const all = (state?.reports ?? []).filter((r) => !r.voided);
    const agentNameOf = (r) => String(r?.producer?.agent || reportsAgentOf(r)?.name || "").trim();
    const goalOptions = [...new Map(all.flatMap((r) => Array.isArray(r.goals) ? r.goals : []).filter((g) => g?.path).map((g) => [g.path, { id: g.path, label: g.title || g.path }])).values()].sort((a, b) => a.label.localeCompare(b.label));
    const agentOptions = [...new Set(all.map(agentNameOf).filter(Boolean))].sort().map((name) => ({ id: name, label: name }));
    const scoped = all.filter((r) => (!goalFilter || (Array.isArray(r.goals) && r.goals.some((g) => g.path === goalFilter))) && (!agentFilter || agentNameOf(r) === agentFilter));
    const doneCount = canMark ? scoped.filter(reportsIsDone).length : 0;
    const filtered = reportsFilter(scoped, { showDone: !canMark || showDone, query: search });
    const shown = canMark && pinnedOrder.length ? reportsApplyPinnedOrder(filtered, pinnedOrder) : filtered;
    const shownKey = shown.map((r) => r.id).join("\u0000");
    const sections = groupByJob && typeof reportsByJob === "function"
      ? reportsByJob(shown).map((g) => ({ id: `job:${g.jobId || g.name}`, label: g.name, items: g.reports }))
      : canMark
        ? reportsSections(shown, { preserveOrder: pinnedOrder.length > 0 })
        : (shown.length ? [{ id: "all", label: null, items: shown }] : []);
    const searching = Boolean(search.trim());
    const picked = all.find((r) => r.id === reportId);
    const visiblePicked = searching ? (shown.find((r) => r.id === reportId) ?? null) : picked;
    // A missing deep link must never silently open a different report; while actively searching,
    // preview the first matching report in wide view (or empty state when nothing matches).
    const report = visiblePicked ?? ((!reportId || searching) && !compact ? shown[0] ?? null : null);
    const hiddenDoneMatches = canMark && searching && !shown.length && !showDone && doneCount > 0
      ? reportsFilter(all, { showDone: true, query: search }).filter(reportsIsDone).length
      : 0;
    // Wide view opens the first report before a row is clicked. Keep that
    // report when returning to chat, and preserve unresolved deep links.
    const routeId = report?.id ?? reportId;
    const route = { ...(jobId ? { job: jobId } : who === "all" ? { who } : {}), ...(routeId ? { reportId: routeId } : {}) };
    React.useEffect(() => {
      if (!registerCommands) return;
      registerCommands({ getParams: () => route });
      return () => registerCommands(null);
    }, [registerCommands, jobId, who, routeId]);
    const currentIndex = report ? shown.findIndex((r) => r.id === report.id) : -1;
    const [userSavingId, setUserSavingId] = React.useState(null);
    const autoReadMarkedRef = React.useRef(new Set());
    const autoReadInflightRef = React.useRef(new Map());
    const markReadOnOpen = (target) => {
      if (!canMark || !businessId || !target || !reportsIsNew(target) || store.saving?.(businessId, target.id)) return;
      const versionKey = `${businessId}:${target.id}:${target.latestVersion ?? 0}`;
      if (autoReadMarkedRef.current.has(versionKey)) return;
      autoReadMarkedRef.current.add(versionKey);
      if (!pinnedOrder.length) {
        setPinnedOrder(shown.filter((r) => !reportsIsDone(r)).map((r) => r.id));
      }
      const p = Promise.resolve(store.mark(businessId, target.id, "read", target.latestVersion))
        .catch(() => { autoReadMarkedRef.current.delete(versionKey); })
        .finally(() => {
          if (autoReadInflightRef.current.get(target.id) === p) autoReadInflightRef.current.delete(target.id);
        });
      autoReadInflightRef.current.set(target.id, p);
    };
    const openReport = (nextId) => {
      setReportId(nextId);
      setUndoItem(null);
      if (markError && markError.reportId !== nextId) setMarkError(null);
      if (nextId) {
        const target = all.find((r) => r.id === nextId);
        if (target) markReadOnOpen(target);
      }
    };
    React.useEffect(() => {
      if (params?.reportId && picked && reportsIsNew(picked)) markReadOnOpen(picked);
    }, [businessId, params?.reportId, picked?.id, picked?.latestVersion]);
    const stepReport = (delta) => {
      if (!shown.length) return;
      const base = currentIndex >= 0 ? currentIndex : 0;
      const next = shown[base + delta];
      if (next) openReport(next.id);
    };

    const clearToAllReports = () => {
      setJobId(null);
      setReportId(null);
      setPinnedOrder([]);
      setMarkError(null);
    };

    const handleMarked = (as, snapshot, nextIdAfterDone) => {
      if (as === "done" && !showDone) {
        if (jobId) {
          const allAfter = reportsFilter(
            (store.stateOf(businessId, who, null)?.reports ?? []).filter((r) => !r.voided && r.id !== snapshot.id),
            { showDone: false, query: search },
          );
          const nextContextId = compact ? null : (allAfter[0]?.id ?? null);
          setUndoItem({ ...snapshot, contextReportId: nextContextId, fromJob: true });
          setJobId(null);
          setPinnedOrder([]);
          setReportId(null);
        } else {
          setUndoItem({ ...snapshot, contextReportId: nextIdAfterDone });
          setReportId((cur) => (cur === snapshot.id || cur == null ? nextIdAfterDone : cur));
        }
      } else {
        // Any non-Done action (such as keeping a report as read or restoring one) clears any
        // prior Undo bar so a notice for a different report never lingers over the current one.
        setUndoItem(null);
      }
    };

    // `fromList`: cleared from its row, so the list stays and the report doesn't open.
    const performMark = (target, as, { fromList = false } = {}) => {
      if (!canMark || !businessId || !target || userSavingId === target.id) return;
      const inflightAuto = autoReadInflightRef.current.get(target.id);
      if (!inflightAuto && store.saving?.(businessId, target.id)) return;
      setMarkError(null);
      if (as !== "done") setUndoItem(null);
      const snapshot = {
        id: target.id,
        title: target.title || "Report",
        version: target.latestVersion,
        wasRead: target.read === true || Boolean(inflightAuto),
        fromList,
      };
      // Pin the visible inbox order when marking Read so an older report stays right where
      // the reader found it (preserving list position and `N of M`) instead of jumping away.
      if (as === "read" && !pinnedOrder.length) {
        setPinnedOrder(shown.filter((r) => !reportsIsDone(r)).map((r) => r.id));
      }
      const nextIdAfterDone = compact ? null : reportsNextIdAfterDone(shown, snapshot.id);
      // Lock selection to the report being saved while in flight so wide view doesn't
      // unmount ReportDetail before a refusal can surface, and rollback keeps context.
      if (!fromList && reportId !== snapshot.id) setReportId(snapshot.id);
      setUserSavingId(snapshot.id);
      const run = () => store.mark(businessId, snapshot.id, as, snapshot.version);
      const work = inflightAuto ? inflightAuto.then(run) : run();
      void work.then(
        () => {
          handleMarked(as, snapshot, nextIdAfterDone);
        },
        (err) => {
          if (err?.partialState === "new") {
            if (undoItem?.id === snapshot.id) setUndoItem(null);
            setReportId(snapshot.id);
            const message = `Restored "${snapshot.title}" from Done, but couldn't mark it read.`;
            setMarkError({
              reportId: snapshot.id,
              message,
              retryLabel: "Keep as read",
              retry: () => performMark({ ...target, read: false, done: false }, "read"),
            });
            say(message);
            return;
          }
          const message = "Couldn't save. Your previous status is restored.";
          setMarkError({
            reportId: snapshot.id,
            message,
            retryLabel: "Retry",
            retry: () => performMark(target, as, { fromList }),
          });
          say("Couldn't save the report change.");
        },
      ).finally(() => {
        setUserSavingId((cur) => (cur === snapshot.id ? null : cur));
      });
    };

    const undoDone = (target = undoItem) => {
      if (!canMark || !target || !businessId || store.saving?.(businessId, target.id)) return;
      setMarkError(null);
      setUndoItem(null);
      const restoreAs = target.wasRead ? "read" : "new";
      void store.mark(businessId, target.id, restoreAs, target.version).then(
        () => {
          if (!jobId && who === "me") {
            const inMe = (store.stateOf(businessId, "me", null)?.reports ?? []).some((r) => r.id === target.id);
            if (!inMe) setWho("all");
          }
          // Cleared from its row: Undo puts the row back. Cleared while reading: it reopens.
          if (!target.fromList) setReportId(target.id);
        },
        (err) => {
          if (err?.partialState === "new") {
            // Step 1 ("new") succeeded on the server while step 2 ("read") failed.
            // Local state now matches the server (New / not Done); retry only marks Read.
            setReportId(target.id);
            const message = `Restored "${target.title}" from Done, but couldn't restore its Read status.`;
            setMarkError({
              reportId: target.id,
              message,
              retryLabel: "Keep as read",
              retry: () => performMark({ id: target.id, title: target.title, latestVersion: target.version, read: false, done: false }, "read"),
            });
            say(message);
            return;
          }
          setUndoItem(target);
          const message = `Couldn't undo "${target.title}". It's still marked done.`;
          setMarkError({
            reportId: target.id,
            message,
            retryLabel: "Retry undo",
            retry: () => undoDone(target),
          });
          say("Couldn't undo. Try Show done to restore this report.");
        },
      );
    };

    const focusedRef = React.useRef(false);
    const surfaceNodeRef = React.useRef(null);
    const onSurfaceFocus = (event) => {
      if (event?.currentTarget) surfaceNodeRef.current = event.currentTarget;
      focusedRef.current = true;
    };
    const onSurfaceBlur = (event) => {
      const root = event?.currentTarget ?? surfaceNodeRef.current;
      const next = event?.relatedTarget;
      if (!root || !next || (typeof root.contains === "function" && !root.contains(next))) {
        focusedRef.current = false;
      }
    };

    // Keyboard cadence matching Reviews (J/K step, D done, R mark read, Escape back to list) strictly when the
    // Reports reader surface itself owns focus—never while chat, an input, or a modal owns focus,
    // and never on held/repeated keys.
    React.useEffect(() => {
      if (!businessId || typeof globalThis.addEventListener !== "function") return undefined;
      const isEditable = (node) => {
        if (!node) return false;
        const tag = node.tagName?.toUpperCase?.();
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || node.isContentEditable) return true;
        const role = node.getAttribute?.("role")?.toLowerCase?.();
        if (role === "textbox" || role === "combobox" || role === "searchbox") return true;
        return Boolean(node.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable=''], [role='textbox'], [role='combobox'], [role='searchbox']"));
      };
      const hasOpenModal = (doc, node) => {
        if (node?.closest?.("[role='dialog'], [aria-modal='true'], dialog[open]")) return true;
        return Boolean(doc?.querySelector?.("[role='dialog'], [aria-modal='true'], dialog[open]"));
      };
      const onKey = (event) => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        const doc = globalThis.document;
        const active = doc?.activeElement ?? null;
        if (hasOpenModal(doc, event.target) || hasOpenModal(doc, active)) return;
        if (isEditable(event.target) || isEditable(active)) return;
        const key = String(event.key || "").toLowerCase();
        if (key === "escape" && (compact || listCollapsed) && reportId) {
          event.preventDefault();
          clearToAllReports();
          return;
        }
        if (compact) return;
        if (!focusedRef.current) return;
        const root = surfaceNodeRef.current;
        if (!root || (typeof root.contains === "function" && (!active || !root.contains(active)))) {
          focusedRef.current = false;
          return;
        }
        if (key === "j") {
          event.preventDefault();
          stepReport(1);
        } else if (key === "k") {
          event.preventDefault();
          stepReport(-1);
        } else if (canMark && key === "d" && !event.repeat && report && !store.saving?.(businessId, report.id)) {
          event.preventDefault();
          performMark(report, reportsIsDone(report) ? "new" : "done");
        } else if (canMark && key === "r" && !event.repeat && report && reportsIsNew(report) && !store.saving?.(businessId, report.id)) {
          event.preventDefault();
          performMark(report, "read");
        }
      };
      globalThis.addEventListener("keydown", onKey);
      return () => globalThis.removeEventListener("keydown", onKey);
    }, [compact, listCollapsed, businessId, reportId, report?.id, report?.latestVersion, report?.read, report?.done, shownKey, currentIndex, showDone]);

    if (!businessId) {
      return h(ui.PanelBody, null,
        h(ui.EmptyState, { glyph: "inbox", title: "Choose a business", description: "Pick a business above to see its reports.", frame: "none" }));
    }

    const job = reportsJobOf(report);
    const group = { jobId: job?.jobId, name: job?.jobName || "Asked for in chat" };

    const warning = state?.error ? h(ui.Failure, {
      message: state.loaded ? "Couldn't refresh reports. Showing the last saved list." : state.error,
      retry: () => void load(true),
    }) : null;
    // Quiet single-line Undo bar (never a large yellow Notice), strictly scoped to the
    // immediate post-Done state so it never lingers over a different report.
    const activeUndo = undoItem && (compact ? !picked : (!report || undoItem.contextReportId === report.id || (undoItem.fromJob && !reportId)))
      ? undoItem
      : null;
    const undoBar = activeUndo ? h(ui.Toolbar, {
      trailing: h(ui.Actions, null,
        h(ui.Button, { size: "sm", variant: "link", onClick: () => undoDone(activeUndo) }, "Undo"),
        h(ui.IconButton, { label: "Dismiss undo", glyph: "x", onClick: () => setUndoItem(null) })),
    }, h(ui.QuietLine, { glyph: "circleCheck" }, `Moved "${activeUndo.title}" to Done`)) : null;
    const markFailure = markError ? h(ui.Failure, {
      message: markError.message,
      retry: markError.retry,
      retryLabel: markError.retryLabel || "Retry",
    }) : null;
    const showMarkFailureInList = Boolean(markFailure) && !listCollapsed && (!report || markError.reportId !== report.id);

    let listNode;
    if (state?.loading && !state.loaded) {
      listNode = h(ui.Skeleton, { layout: "list" });
    } else if (warning && !shown.length) {
      listNode = null;
    } else if (!shown.length) {
      if (searching) {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "No matching reports",
          description: hiddenDoneMatches
            ? `Nothing in your inbox matched "${search.trim()}". ${hiddenDoneMatches} ${hiddenDoneMatches === 1 ? "match is" : "matches are"} in Done.`
            : `Nothing matched "${search.trim()}".`,
          action: h(ui.Actions, null,
            hiddenDoneMatches
              ? h(ui.Button, { size: "sm", variant: "prominent", onClick: () => { setShowDone(true); setUndoItem(null); setPinnedOrder([]); } }, `Show done (${hiddenDoneMatches})`)
              : null,
            h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setSearch(""); setUndoItem(null); setPinnedOrder([]); } }, "Clear search")),
          frame: "none",
        });
      } else if (doneCount > 0) {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "All caught up",
          description: jobId
            ? "You've cleared all reports from this job."
            : `You've cleared all ${doneCount} ${doneCount === 1 ? "report" : "reports"}. New ones show up here.`,
          action: jobId
            ? h(ui.Actions, null,
                h(ui.Button, { size: "sm", variant: "prominent", onClick: () => { setJobId(null); setReportId(null); setSearch(""); setUndoItem(null); setMarkError(null); setPinnedOrder([]); } }, "See all reports"),
                h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setShowDone(true); setUndoItem(null); setPinnedOrder([]); } }, `Show done (${doneCount})`))
            : h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setShowDone(true); setUndoItem(null); setPinnedOrder([]); } }, `Show done (${doneCount})`),
          frame: "none",
        });
      } else if (!jobId && who === "me") {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "No reports for you yet",
          description: "When a job sends you a report, it shows up here.",
          action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setWho("all"); setReportId(null); setUndoItem(null); setPinnedOrder([]); } }, "View everyone's reports"),
          frame: "none",
        });
      } else {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: jobId ? "No reports from this job yet" : "No reports yet",
          description: "When a job sends a report, it shows up here.",
          action: jobId ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setJobId(null); setReportId(null); setSearch(""); setUndoItem(null); setMarkError(null); setPinnedOrder([]); } }, "See all reports") : undefined,
          frame: "none",
        });
      }
    } else {
      const renderRow = (r) => h(ui.SelectRow, {
        key: r.id,
        title: r.title || "Report",
        subtitle: reportsRowSubtitle(r),
        meta: reviewsTabFormatAge(r.updatedAt),
        selected: !compact && report?.id === r.id,
        quiet: canMark ? !reportsIsNew(r) : false,
        onOpen: () => openReport(r.id),
        trailing: canMark && compact && !reportsIsDone(r)
          ? h(ui.IconButton, { label: `Mark "${r.title || "Report"}" done`, title: "Done", glyph: "check", disabled: userSavingId === r.id, onClick: () => performMark(r, "done", { fromList: true }) })
          : undefined,
      });
      const showSectionHeadings = canMark && (sections.length > 1 || sections[0]?.id === "new" || sections[0]?.id === "done" || sections[0]?.id === "inbox");
      listNode = h(ui.Stack, { gap: 3 },
        ...sections.map((section) => h(ui.ListGroup, {
          key: section.id,
          label: showSectionHeadings ? section.label : undefined,
          count: showSectionHeadings ? section.items.length : undefined,
        }, ...section.items.map(renderRow))));
    }

    const listHeader = h(ui.Stack, { gap: 2 },
      warning,
      !listCollapsed && !compact ? undoBar : null,
      showMarkFailureInList && !compact ? markFailure : null,
      state?.truncated ? ui.Caption(`Showing the ${all.length} most recent reports.`) : null,
      jobId ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setJobId(null); setReportId(null); setSearch(""); setUndoItem(null); setMarkError(null); setPinnedOrder([]); } }, "All reports"))
        : h(ui.Tabs, {
            label: "Whose reports",
            value: who,
            variant: compact ? "segmented" : "panel",
            items: [{ value: "me", label: "For me" }, { value: "all", label: "All" }],
            onChange: (value) => { setWho(value); setReportId(null); setSearch(""); setUndoItem(null); setMarkError(null); setPinnedOrder([]); },
          }),
      all.length > 0 || search ? h(ui.SearchField, { width: "100%", label: "Search reports", value: search, onChange: (val) => { setSearch(val); setUndoItem(null); setPinnedOrder([]); }, placeholder: "Search reports" }) : null,
      goalOptions.length > 0 || agentOptions.length > 1 || (all.length > 2 && !jobId)
        ? h(ui.Actions, null,
            goalOptions.length > 0 ? h(ui.Pill, { label: "Goal", value: goalFilter, options: [{ id: "", label: "All goals" }, ...goalOptions], onChange: (val) => { setGoalFilter(val); setUndoItem(null); setPinnedOrder([]); } }) : null,
            agentOptions.length > 1 ? h(ui.Pill, { label: "Agent", value: agentFilter, options: [{ id: "", label: "All agents" }, ...agentOptions], onChange: (val) => { setAgentFilter(val); setUndoItem(null); setPinnedOrder([]); } }) : null,
            all.length > 2 && !jobId ? h(ui.Button, { variant: groupByJob ? "outline" : "ghost", size: "sm", onClick: () => setGroupByJob((v) => !v) }, groupByJob ? "Sort by date" : "Group by job") : null)
        : null,
      searching && shown.length > 0 ? ui.Caption(`${shown.length} matching ${shown.length === 1 ? "report" : "reports"}`) : null,
      doneCount
        ? h(ui.Actions, null, h(ui.Button, { variant: "ghost", size: "sm", onClick: () => { setShowDone((on) => !on); setUndoItem(null); setPinnedOrder([]); } }, showDone ? "Hide done" : `Show done (${doneCount})`))
        : null);

    if (reportId && !searching && state?.loaded && !state.loading && !warning && !picked) {
      return h(ui.PanelBody, null, h(ui.EmptyState, {
        title: "Report unavailable", description: "This report isn't in the current list.",
        action: h(ui.Button, { onClick: clearToAllReports }, "Back to reports"),
      }));
    }
    if (compact) {
      if (picked && report) {
        return h(ReportDetail, {
          compact, group, report, businessId, session, openTab, copyText, warning,
          undoNotice: null,
          markFailure,
          position: currentIndex + 1,
          total: shown.length,
          onStep: stepReport,
          onMark: performMark,
          userSaving: userSavingId === report.id,
          route,
          onBack: clearToAllReports,
          key: `${businessId}/${report.id}/${report.latestVersion}/${state.version}`,
        });
      }
      // What Done did, or why it didn't, stays in view however far down the list it was pressed.
      return h(ui.Subview, { footer: showMarkFailureInList ? markFailure : undoBar },
        h(ui.PanelBody, null,
          h(ui.Stack, { gap: 4 },
            listHeader,
            listNode)));
    }

    const detail = (narrow) => report
      ? h(ReportDetail, {
          compact: narrow, group, report, businessId, session, openTab, copyText, warning,
          undoNotice: listCollapsed || narrow ? undoBar : null,
          markFailure: (narrow || listCollapsed || markError?.reportId === report.id) ? markFailure : null,
          position: currentIndex + 1,
          total: shown.length,
          onStep: stepReport,
          onMark: performMark,
          userSaving: userSavingId === report.id,
          route,
          onBack: (narrow || listCollapsed) ? clearToAllReports : undefined,
          key: `${businessId}/${report.id}/${report.latestVersion}/${state.version}`,
        })
      : h(ui.PanelBody, null,
          h(ui.Stack, { gap: 3 },
            warning,
            listCollapsed ? undoBar : null,
            listCollapsed ? markFailure : null,
            state?.loading ? h(ui.Skeleton, { layout: "item" })
              : searching && !shown.length
                ? h(ui.EmptyState, {
                    glyph: "inbox",
                    title: "No matching reports",
                    description: `Nothing matched "${search.trim()}".`,
                    action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setSearch(""); setUndoItem(null); setPinnedOrder([]); } }, "Clear search"),
                    frame: "none",
                  })
                : h(ui.EmptyState, {
                    glyph: "inbox",
                    title: doneCount && !shown.length ? "All caught up" : all.length ? "Pick a report" : "No reports yet",
                    description: "Reports are what jobs tell you. There's nothing to approve here.",
                    frame: "none",
                  })));

    return h(ui.Surface, { label: "Black 4 reports", onFocus: onSurfaceFocus, onBlur: onSurfaceBlur },
      h(ui.Split, {
        label: "Black 4 reports",
        listHeader,
        list: listNode,
        listFooter: shown.length ? ui.keyHint(canMark ? "J / K step · D done" : "J / K step") : undefined,
        detail,
        showing: Boolean(picked),
        collapsed: listCollapsed,
      }));
  }

  return { ReportsView };
}
