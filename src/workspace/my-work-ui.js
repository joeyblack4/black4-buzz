// ---- Black 4 Work: the panel that stays open beside the thread it opened ----

const MY_WORK_MODES = { check_in: "Daily check-in", next_step: "Auto next step" };
const myWorkHostName = (origin) => { const host = workspaceHost(origin).split(".")[0] ?? ""; return host ? host.charAt(0).toUpperCase() + host.slice(1) : "another community"; };

function myWorkScreens(React, store, { goalsStore, useFeed = () => {}, refreshReviews = () => {}, origin, originOf = () => origin, session = () => undefined, openThread, openReview, openJob, openExternal, viewer = () => null,
  active = () => null, subscribeActive = () => () => {} } = {}) {
  const h = React.createElement, ui = buzzUi(React);

  function MyWorkView({ businessId }) {
    useFeed();
    const version = () => store.version();
    React.useSyncExternalStore(store.subscribe, version, version);
    const [, tick] = React.useReducer ? React.useReducer((n) => n + 1, 0) : [0, () => {}];
    const [picked, setPicked] = React.useState(null);
    const [problem, setProblem] = React.useState(null);
    const [drag, setDrag] = React.useState(null);
    React.useEffect(() => {
      void goalsStore.loadGoals(businessId).catch(() => {});
      const offs = [goalsStore.subscribe(tick), subscribeActive(tick)];
      return () => offs.forEach((off) => off?.());
    }, [businessId]);
    useWorkRefresh(React, () => {
      void goalsStore.loadGoals(businessId).catch(() => {});
      return Date.now() - store.stateOf(businessId).readAt < MY_WORK_EVERY_MS ? Promise.resolve() : store.refresh(businessId);
    }, [businessId]);

    const state = store.stateOf(businessId), act = store.actions(businessId);
    // Opening a thread draws this panel again, so the filters and the place in the list are kept outside it.
    const { filter } = state.view, setFilter = (next) => { state.view = { filter: next, place: { top: 0 } }; tick(); };
    if (!state.list) return h(ui.PanelBody, null, state.error
      ? h(ui.Failure, { message: state.error, retry: () => store.refresh(businessId) }) : h(ui.Skeleton, { layout: "list" }));

    const groups = myWorkGroups({ rows: state.list.rows, data: goalsStore.goals(businessId)?.data, originOf });
    const shown = myWorkFilter(groups, filter), pinnedIds = groups.pinned.map((item) => item.id);
    const channelName = (id) => { let channel; try { channel = session()?.channels?.get?.(id); } catch {} return channel?.channelType === "dm" ? null : channel?.name ? `#${String(channel.name).replace(/^#/, "")}` : null; };
    /** Who a direct conversation is with. */
    const peopleIn = (id) => { try { const known = session()?.profiles?.snapshot?.(); return (session()?.channels?.get?.(id)?.participants ?? []).filter((key) => key !== viewer()).map((key) => known?.get?.(key)?.name).filter(Boolean).join(", "); } catch { return ""; } };
    const wordsOf = (item) => item.thread ? state.words.get(myWorkKey(item.thread)) : null;
    const titleOf = (item) => item.title || wordsOf(item)?.title || (item.thread && myWorkWhole(item.thread) ? [`Direct message`, peopleIn(item.thread.channelId) || wordsOf(item)?.live?.name].filter(Boolean).join(" with ")
      : item.thread && channelName(item.thread.channelId) ? `Thread in ${channelName(item.thread.channelId)}` : "Buzz thread");
    const away = (item) => !!item.thread?.communityOrigin && workspaceHost(item.thread.communityOrigin) !== workspaceHost(origin);

    const open = async (item) => {
      setPicked(item.id); setProblem(null);
      if (item.thread) {
        const result = await openThread(item.thread);
        if (result?.ok === false) setProblem({ id: item.id, text: "Buzz couldn't open this thread. You may not be in its channel." });
        return;
      }
      const review = item.row?.sources.find((source) => source.open && source.kind === "review"), link = item.row?.sources.find((source) => source.url)?.url;
      if (review) openReview(review.ref); else if (link) openExternal(link); else if (item.job) openJob(item.job.id);
      else setProblem({ id: item.id, text: "This has no thread yet." });
    };
    const move = (item, to) => { const ids = myWorkMove(pinnedIds, item.id, to); if (ids) void act.order(ids); };
    const here = active();
    const isOpen = (item) => here && item.thread ? myWorkKey(item.thread) === `${here.channelId}:${here.rootId ?? here.channelId}` : picked === item.id;

    const card = (item) => {
      const { row } = item, title = titleOf(item), pinned = row?.pin != null, at = pinnedIds.indexOf(item.id);
      const mode = row?.pinnedMode === "default" || !row ? state.list.settings?.pinned?.mode : row.pinnedMode;
      const chips = [row && myWorkCounts(row) ? { label: myWorkCounts(row), tone: "amber" } : null, pinned ? { label: MY_WORK_MODES[mode] ?? MY_WORK_MODES.check_in } : null,
        row?.proactive ? { label: "Proactive", tone: "purple" } : null, item.goal ? { label: item.goal.title } : null, item.job ? { label: "Job", title: item.job.name } : null,
        ...(row ? myWorkTools(row).map((label) => ({ label })) : []), row && !item.thread ? { label: "No thread yet" } : null,
        away(item) ? { label: `↗ Opens in ${myWorkHostName(item.thread.communityOrigin)}`, title: "Opening this leaves this community and closes Work" } : null].filter(Boolean);
      const menu = [{ label: item.thread ? "Open thread" : "Open", onSelect: () => open(item) },
        ...(item.job ? [{ label: "Open job", onSelect: () => openJob(item.job.id) }] : []),
        ...(row ? [pinned ? { label: "Unpin", onSelect: () => act.unpin(row) } : { label: "Pin", onSelect: () => act.pin(row) }]
          : [{ label: "Pin", onSelect: () => act.pinJob(item.job, item.thread, item.goal?.path ?? null) }]),
        ...(pinned ? [{ label: mode === "next_step" ? "Switch to daily check-in" : "Switch to auto next step", onSelect: () => act.mode(row, mode === "next_step" ? "check_in" : "next_step") },
          { label: "Move up (⌥↑)", disabled: at === 0, onSelect: () => move(item, -1) }, { label: "Move down (⌥↓)", disabled: at === pinnedIds.length - 1, onSelect: () => move(item, 1) }] : []),
        ...(row ? [{ label: "Mark done", onSelect: () => act.done(row, title) }] : [])];
      const line = myWorkLine(row, { live: wordsOf(item)?.live, job: item.job });
      return h(ui.BoardCard, { key: item.id, title, whole: true, selected: !!isOpen(item), onOpen: () => open(item),
        summary: problem?.id === item.id ? h(React.Fragment, null, line, " ", ui.Alert(problem.text)) : line,
        meta: chips.map((chip, index) => h(ui.Chip, { key: `${index}:${chip.label}`, ...chip })),
        trailing: [...(row ? [h(ui.IconButton, { key: "done", label: `Mark ${title} done`, glyph: "check", onClick: () => act.done(row, title) })] : []),
          h(ui.Menu, { key: "menu", label: `More for ${title}`, items: menu, variant: "ghost" })],
        ...(pinned ? {
          onKeyDown: (event) => { if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return; event.preventDefault(); move(item, event.key === "ArrowUp" ? -1 : 1); },
          draggable: true, dropBefore: drag?.over === item.id && drag.id !== item.id,
          onDragStart: (event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-black4-work", item.id); setDrag({ id: item.id, over: null }); },
          onDragOver: (event) => { if (!drag) return; event.preventDefault(); if (drag.over !== item.id) setDrag({ ...drag, over: item.id }); },
          onDrop: (event) => {
            if (!drag) return;
            event.preventDefault();
            const from = pinnedIds.indexOf(drag.id);
            // Dropped on a row below, it takes that row's place; the line above a row means just before it.
            if (drag.id !== item.id) move({ id: drag.id }, from < at ? pinnedIds[at + 1] ?? null : item.id);
            setDrag(null);
          },
          onDragEnd: () => setDrag(null) } : {}) });
    };
    const list = (label, items, tone) => items.length ? h(ui.ListGroup, { key: label, label, count: items.length, spaced: true, tone }, ...items.map(card)) : null;
    const { counts } = shown, set = (part) => setFilter({ ...filter, ...part });
    const any = shown.pinned.length + shown.waiting.length + shown.moving.length;
    const pill = (value, label) => ({ value, label: `${label} ${counts[value]}` });

    return h(React.Fragment, null,
      h(ui.Toolbar, { flush: true, trailing: h(ui.IconButton, { label: "Refresh Work", glyph: "refresh", onClick: () => { setProblem(null); void Promise.resolve(refreshReviews()).catch(() => {}); void goalsStore.loadGoals(businessId, { force: true }).catch(() => {}); void store.refresh(businessId); } }) },
        ui.Caption(state.error ? `Couldn't update. ${state.error}` : state.unheard ? "Couldn't read some threads in Buzz. Trying again soon." : `Buzz and Reviews, updated ${workAgo(new Date(state.readAt).toISOString()) ?? "just now"}`)),
      h(ui.Toolbar, null,
        h(ui.FilterPills, { label: "Show", value: filter.status, onChange: (status) => set({ status }),
          items: [pill("all", "All"), pill("waiting", "Waiting"), pill("moving", "Moving"), ...(counts.proactive || filter.status === "proactive" ? [pill("proactive", "Proactive")] : [])] }),
        h(ui.Pill, { label: "Goal", value: filter.goal, options: [{ id: "", label: "All goals" }, ...shown.goals], onChange: (goal) => set({ goal }) }),
        h(ui.Pill, { label: "Job", value: filter.job, options: [{ id: "", label: "All jobs" }, ...shown.jobs], onChange: (job) => set({ job }) })),
      h(ui.PanelBody, { place: state.view.place }, h(ui.Stack, { gap: 4 },
        state.notice ? h(ui.Notice, { title: "That didn't save" }, state.notice) : null,
        state.undo ? h(ui.ContextBox, { label: "Done" }, ui.Note(`“${state.undo.title}” is done. It comes back only if something new happens.`),
          h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => act.undo() }, "Undo"), h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        list("Pinned", shown.pinned), list("Waiting on you", shown.waiting, "attention"), list("Should be moving", shown.moving),
        any ? null : h(ui.EmptyState, { title: counts.all ? "Nothing here with these filters" : "Nothing is waiting on you", frame: "none",
          description: counts.all ? undefined : "Mentions, Reviews and stuck jobs show up here on their own.",
          action: filter.status !== "all" || filter.goal || filter.job ? h(ui.Button, { variant: "outline", size: "sm", onClick: () => setFilter({ status: "all", goal: "", job: "" }) }, "Clear filters") : undefined }),
        state.list.more ? ui.Note("Only the newest 200 are shown.") : null)));
  }
  return { MyWorkView };
}
