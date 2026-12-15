// ---- Black 4 Reports: one row per report and the selected work ----

function reportsScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { BrowserView, openExternal, workStore = null, openChannel = null, askAgent = null, toast = null } = helpers;
  const say = (message) => { try { toast?.({ message }); } catch {} };
  function useStoreTick() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => store.subscribe(() => setTick((n) => n + 1)), []);
  }

  function ReportDetail({
    compact, group, report, businessId, route, warning, undoNotice = null, markFailure = null,
    position = 0, total = 0, onStep = null, onMark = null,
    session = null, onBack, openTab, copyText,
  }) {
    const [navError, setNavError] = React.useState(false);
    const saving = store.saving?.(businessId, report.id);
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
    const header = h(ui.PanelHeader, {
      title: report.title || "Report",
      navigation: onBack ? h(ui.IconButton, { label: "Back to reports", glyph: "back", onClick: onBack }) : undefined,
      meta: ui.Caption([group.name, reviewsTabFormatAge(report.updatedAt), positionLabel].filter(Boolean).join(" · ")),
      actions: h(ui.Actions, null,
        total > 1 && onStep
          ? h(ui.IconButton, { label: "Previous report", glyph: "up", disabled: position <= 1, onClick: () => onStep(-1) })
          : null,
        total > 1 && onStep
          ? h(ui.IconButton, { label: "Next report", glyph: "down", disabled: position >= total, onClick: () => onStep(1) })
          : null,
        h(ui.Button, { size: "sm", variant: "subtle", onClick: () => setDetails(!details) }, details ? "Report" : "Details"),
        copyText
          ? h(ui.IconButton, { label: "Copy report link", glyph: "copy", onClick: () => copyText(url, "Report link copied") })
          : null),
    });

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

    // A navigation request or browser mount does not prove the report was read.
    const statusLabel = saving ? "Saving…"
      : done ? "Done · cleared from your list"
      : fresh ? "New · nothing to approve"
      : "Read · nothing to approve";
    const footer = h(ui.Stack, { gap: 1 },
      warning,
      undoNotice,
      markFailure,
      navError ? h(ui.Failure, { message: "Couldn't open the job's thread.", retry: visit }) : null,
      h(ui.DecisionBar, { stacked: !!compact, status: ui.Caption(statusLabel) },
        h(ui.Button, { key: "web", variant: "outline", onClick: () => openExternal?.(url) }, "Open on web"),
        fresh ? h(ui.Button, { key: "read", variant: "outline", disabled: saving, onClick: () => markReport("read") }, "Mark read") : null,
        h(ui.Button, { key: "done", variant: done ? "outline" : "prominent", disabled: saving, onClick: () => markReport(done ? "new" : "done") }, done ? "Restore" : "Done")));

    if (!details) {
      return h(ui.Subview, { header, footer },
        !workState ? h(ui.PanelBody, null, h(ui.Skeleton, { layout: "item" }))
          : preview ? h(ui.Fill, null, h(BrowserView, { key: preview, url: preview, storage: "black4-review-work", label: report.title || "Report" }))
          : h(ui.PanelBody, null,
              h(ui.Stack, { gap: 3 },
                takeaway ? h(ui.ContextBox, { label: "Takeaway" }, ui.Paragraph(takeaway)) : null,
                workState.error ? h(ui.Failure, { message: workState.error, retry: () => setAttempt((n) => n + 1) })
                  : workState.text ? ui.Paragraph(workState.text)
                  : h(ui.EmptyState, {
                      title: "Preview unavailable",
                      description: "Open the full report on the web.",
                      action: openExternal ? h(ui.Button, { variant: "outline", onClick: () => openExternal(url) }, "Open on web") : undefined,
                      frame: "none",
                    }))));
    }
    return h(ui.Subview, { header, footer },
      h(ui.PanelBody, null,
        h(ui.Stack, { gap: 4 },
          takeaway
            ? h(ui.ContextBox, { label: "Takeaway" }, ui.Paragraph(takeaway))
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
            ? h(ui.ContextBox, { label: "Version note" }, ui.Paragraph(report.latestNote))
            : null,
          byline ? h(ui.QuietLine, { glyph: "robot" }, byline) : null)));
  }

  function ReportsView({ businessId, params = {}, session = null, compact = true, listCollapsed = false, registerCommands, openTab, copyText }) {
    useStoreTick();
    const [jobId, setJobId] = React.useState(params?.job ?? null);
    const [reportId, setReportId] = React.useState(params?.reportId ?? null);
    const [search, setSearch] = React.useState("");
    // Yours by default: reports whose job sends to you, or names nobody. Everyone's on request.
    const [who, setWho] = React.useState(params.who === "all" ? "all" : "me");
    const [showDone, setShowDone] = React.useState(false);
    const [undoItem, setUndoItem] = React.useState(null);
    const [markError, setMarkError] = React.useState(null);

    React.useEffect(() => {
      setWho(params.who === "all" ? "all" : "me");
      setJobId(params?.job ?? null);
      setReportId(params?.reportId ?? null);
      setUndoItem(null);
      setMarkError(null);
      if (businessId) void workStore?.loadGoals?.(businessId).catch(() => {});
    }, [businessId, params?.job, params?.reportId, params.who]);

    const audience = jobId ? "all" : who;
    const load = (force = false) => store.load(businessId, { who: audience, job: jobId, force }).catch(() => {});
    React.useEffect(() => {
      if (businessId) void load(true);
    }, [businessId, audience, jobId]);

    React.useEffect(() => workStore?.subscribe?.(() => setWorkRevision((n) => n + 1)), []);
    const [, setWorkRevision] = React.useState(0);

    const state = businessId ? store.stateOf(businessId, audience, jobId) : null;
    const all = (state?.reports ?? []).filter((r) => !r.voided);
    const doneCount = all.filter(reportsIsDone).length;
    const shown = reportsFilter(all, { showDone, query: search });
    const shownKey = shown.map((r) => r.id).join("\u0000");
    const sections = reportsSections(shown);
    const picked = all.find((r) => r.id === reportId);
    // A missing deep link must never silently open a different report.
    const report = picked ?? (!reportId && !compact ? shown[0] : null);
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
    const stepReport = (delta) => {
      if (!shown.length) return;
      const base = currentIndex >= 0 ? currentIndex : 0;
      const next = shown[base + delta];
      if (next) setReportId(next.id);
    };

    const handleMarked = (as, snapshot, nextIdAfterDone) => {
      if (as === "done" && !showDone) {
        setUndoItem(snapshot);
        setReportId((cur) => (cur === snapshot.id || cur == null ? nextIdAfterDone : cur));
      } else if (undoItem?.id === snapshot.id) {
        setUndoItem(null);
      }
    };

    const performMark = (target, as) => {
      if (!businessId || !target || store.saving?.(businessId, target.id)) return;
      setMarkError(null);
      const snapshot = {
        id: target.id,
        title: target.title || "Report",
        version: target.latestVersion,
        wasRead: target.read === true,
      };
      const nextIdAfterDone = compact ? null : reportsNextIdAfterDone(shown, snapshot.id);
      // Lock selection to the report being saved while in flight so wide view doesn't
      // unmount ReportDetail before a refusal can surface, and rollback keeps context.
      if (reportId !== snapshot.id) setReportId(snapshot.id);
      void store.mark(businessId, snapshot.id, as, snapshot.version).then(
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
              retryLabel: "Mark read",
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
            retry: () => performMark(target, as),
          });
          say("Couldn't save the report change.");
        },
      );
    };

    const undoDone = (target = undoItem) => {
      if (!target || !businessId || store.saving?.(businessId, target.id)) return;
      setMarkError(null);
      setUndoItem(null);
      const restoreAs = target.wasRead ? "read" : "new";
      void store.mark(businessId, target.id, restoreAs, target.version).then(
        () => { setReportId(target.id); },
        (err) => {
          if (err?.partialState === "new") {
            // Step 1 ("new") succeeded on the server while step 2 ("read") failed.
            // Local state now matches the server (New / not Done); retry only marks Read.
            setReportId(target.id);
            const message = `Restored "${target.title}" from Done, but couldn't restore its Read status.`;
            setMarkError({
              reportId: target.id,
              message,
              retryLabel: "Mark read",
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

    // Keyboard cadence matching Reviews (J/K step, D done, R mark read) strictly when the
    // Reports reader surface itself owns focus—never while chat, an input, or a modal owns focus,
    // and never on held/repeated keys.
    React.useEffect(() => {
      if (compact || !businessId || typeof globalThis.addEventListener !== "function") return undefined;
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
        if (!focusedRef.current) return;
        const doc = globalThis.document;
        const active = doc?.activeElement ?? null;
        const root = surfaceNodeRef.current;
        if (!root || (typeof root.contains === "function" && (!active || !root.contains(active)))) {
          focusedRef.current = false;
          return;
        }
        if (hasOpenModal(doc, event.target) || hasOpenModal(doc, active)) return;
        if (isEditable(event.target) || isEditable(active)) return;
        const key = String(event.key || "").toLowerCase();
        if (key === "j") {
          event.preventDefault();
          stepReport(1);
        } else if (key === "k") {
          event.preventDefault();
          stepReport(-1);
        } else if (key === "d" && !event.repeat && report && !store.saving?.(businessId, report.id)) {
          event.preventDefault();
          performMark(report, reportsIsDone(report) ? "new" : "done");
        } else if (key === "r" && !event.repeat && report && reportsIsNew(report) && !store.saving?.(businessId, report.id)) {
          event.preventDefault();
          performMark(report, "read");
        }
      };
      globalThis.addEventListener("keydown", onKey);
      return () => globalThis.removeEventListener("keydown", onKey);
    }, [compact, businessId, report?.id, report?.latestVersion, report?.read, report?.done, shownKey, currentIndex, showDone]);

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
    const undoNotice = undoItem ? h(ui.Notice, { title: "Marked done" },
      ui.Caption(undoItem.title),
      h(ui.Actions, null,
        h(ui.Button, { size: "sm", variant: "outline", onClick: () => undoDone() }, "Undo"),
        h(ui.Button, { size: "sm", variant: "ghost", onClick: () => setUndoItem(null) }, "Dismiss"))) : null;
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
      if (search.trim()) {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "No matching reports",
          description: `Nothing matched "${search.trim()}".`,
          action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => setSearch("") }, "Clear search"),
          frame: "none",
        });
      } else if (doneCount > 0) {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "All caught up",
          description: `You've cleared all ${doneCount} ${doneCount === 1 ? "report" : "reports"}. New ones show up here.`,
          action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => setShowDone(true) }, `Show done (${doneCount})`),
          frame: "none",
        });
      } else if (!jobId && who === "me") {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "No reports for you yet",
          description: "When a job sends you a report, it shows up here.",
          action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setWho("all"); setReportId(null); } }, "View everyone's reports"),
          frame: "none",
        });
      } else {
        listNode = h(ui.EmptyState, {
          glyph: "inbox",
          title: "No reports yet",
          description: "When a job sends a report, it shows up here.",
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
        quiet: !reportsIsNew(r),
        chips: reportsRowChips(r),
        onOpen: () => setReportId(r.id),
      });
      const showSectionHeadings = sections.length > 1 || sections[0]?.id === "new" || sections[0]?.id === "done";
      listNode = h(ui.Stack, { gap: 3 },
        ...sections.map((section) => h(ui.ListGroup, {
          key: section.id,
          label: showSectionHeadings ? section.label : undefined,
          count: showSectionHeadings ? section.items.length : undefined,
        }, ...section.items.map(renderRow))));
    }

    const listHeader = h(ui.Stack, { gap: 2 },
      warning,
      !listCollapsed ? undoNotice : null,
      showMarkFailureInList ? markFailure : null,
      state?.truncated ? ui.Caption(`Showing the ${all.length} most recent reports.`) : null,
      jobId ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setJobId(null); setReportId(null); setSearch(""); setUndoItem(null); setMarkError(null); } }, "All jobs"))
        : h(ui.Tabs, {
            label: "Whose reports",
            value: who,
            variant: compact ? "segmented" : "panel",
            items: [{ value: "me", label: "For me" }, { value: "all", label: "Everyone" }],
            onChange: (value) => { setWho(value); setReportId(null); setSearch(""); setUndoItem(null); setMarkError(null); },
          }),
      all.length > 4 || search ? h(ui.SearchField, { width: "100%", label: "Search reports", value: search, onChange: setSearch, placeholder: "Search reports" }) : null,
      doneCount
        ? h(ui.Actions, null, h(ui.Button, { variant: "ghost", size: "sm", onClick: () => setShowDone((on) => !on) }, showDone ? "Hide done" : `Show done (${doneCount})`))
        : null);

    if (reportId && state?.loaded && !state.loading && !warning && !picked) {
      return h(ui.PanelBody, null, h(ui.EmptyState, {
        title: "Report unavailable", description: "This report isn't in the current list.",
        action: h(ui.Button, { onClick: () => setReportId(null) }, "Back to reports"),
      }));
    }
    if (compact) {
      if (picked && report) {
        return h(ReportDetail, {
          compact, group, report, businessId, session, openTab, copyText, warning,
          undoNotice,
          markFailure,
          position: currentIndex + 1,
          total: shown.length,
          onStep: stepReport,
          onMark: performMark,
          route,
          onBack: () => setReportId(null),
          key: `${businessId}/${report.id}/${report.latestVersion}/${state.version}`,
        });
      }
      return h(ui.PanelBody, null,
        h(ui.Stack, { gap: 4 },
          listHeader,
          listNode));
    }

    const detail = (narrow) => report
      ? h(ReportDetail, {
          compact: narrow, group, report, businessId, session, openTab, copyText, warning,
          undoNotice: listCollapsed || narrow ? undoNotice : null,
          markFailure: (narrow || listCollapsed || markError?.reportId === report.id) ? markFailure : null,
          position: currentIndex + 1,
          total: shown.length,
          onStep: stepReport,
          onMark: performMark,
          route,
          onBack: narrow ? () => setReportId(null) : undefined,
          key: `${businessId}/${report.id}/${report.latestVersion}/${state.version}`,
        })
      : h(ui.PanelBody, null,
          h(ui.Stack, { gap: 3 },
            warning,
            listCollapsed ? undoNotice : null,
            listCollapsed ? markFailure : null,
            state?.loading ? h(ui.Skeleton, { layout: "item" }) : h(ui.EmptyState, {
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
        listFooter: shown.length ? ui.Caption("J / K step · D done · R mark read") : undefined,
        detail,
        showing: Boolean(picked),
        collapsed: listCollapsed,
      }));
  }

  return { ReportsView };
}
