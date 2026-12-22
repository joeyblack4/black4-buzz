// ---- Black 4 Work: the panel that stays open beside the thread it opened ----

const MY_WORK_MODES = { check_in: "Daily check-in", next_step: "Auto next step" };
const myWorkHostName = (origin) => { const host = workspaceHost(origin).split(".")[0] ?? ""; return host ? host.charAt(0).toUpperCase() + host.slice(1) : "another community"; };

function myWorkScreens(React, store, { goalsStore, useFeed = () => {}, refreshReviews = () => {}, origin, originOf = () => origin, session = () => undefined, openThread, openReview, openJob, openExternal, viewer = () => null, feedsHere = () => true, me = () => null,
  active = () => null, subscribeActive = () => () => {} } = {}) {
  const h = React.createElement, ui = buzzUi(React);

  /** What feeds the list, how pinned work is followed, and when a row clears itself. Only what already does something is here. */
  function MyWorkSettings({ businessId, state, pinned, goals, titleOf, close }) {
    const [query, setQuery] = React.useState("");
    const act = store.actions(businessId), settings = store.settingsOf(state), muted = settings.buzz?.mutedChannels ?? [];
    let known = []; try { known = session()?.channels?.list?.()?.channels ?? []; } catch {}
    const channels = myWorkChannels(known, muted), off = channels.filter((channel) => !channel.on).length;
    const wanted = query.trim().toLowerCase(), shown = channels.filter((channel) => !wanted || channel.name.toLowerCase().includes(wanted));
    // Channels this Buzz can't show, in another community or left since, keep their choice.
    const flip = (id, on) => act.settings({ buzz: { ...settings.buzz, mutedChannels: on ? muted.filter((other) => other !== id) : [...new Set([...muted, id])] } });
    const paths = goals.map((goal) => goal.path);
    // Goals this list doesn't have now keep their place after the ones it does.
    const moveGoal = (path, by) => { const next = myWorkMove(paths, path, by); if (next) void act.settings({ goalOrder: [...next, ...settings.goalOrder.filter((other) => !paths.includes(other))].slice(0, 100) }); };
    const mode = settings.pinned?.mode ?? "check_in";
    return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Work settings", navigation: h(ui.BackButton, { label: "Work", onClick: close }) }) },
      h(ui.PanelBody, { narrow: true },
        ui.Caption("Changes save as you make them, and follow you to your other computers."),
        state.notice ? h(ui.Notice, { title: "That didn't save" }, state.notice, h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        h(ui.Section, { title: "What feeds Work" },
          h(ui.Group, null,
            h(ui.Row, { title: "Buzz mentions and direct messages", description: "Always on. They stay here after you read them, until you reply or mark them done." }),
            h(ui.Row, { title: "Reviews and job alerts", description: "Always on. Reviews waiting for your decision, and your jobs that have stopped moving." })),
          !feedsHere() ? ui.Note("Mentions in this Buzz community don't go to this business's Work. To choose its channels, open the business's own community.")
            : !channels.length ? ui.Note("Buzz hasn't loaded your channels yet.")
            : h(ui.Disclosure, { title: "Channels", summary: off ? `${off} of ${channels.length} off` : `All ${channels.length} on` }, h(ui.Stack, { gap: 2 },
              ui.Note("Turning one off stops new mentions from there. What's already in Work stays."),
              channels.length > 8 ? h(ui.SearchField, { label: "Find a channel", placeholder: "Find a channel", value: query, onChange: setQuery }) : null,
              shown.length ? h(ui.Group, null, ...shown.map((channel) => h(ui.SwitchRow, { key: channel.id, label: channel.name, checked: channel.on, onCheckedChange: (on) => flip(channel.id, on) })))
                : ui.Note("No channel by that name.")))),
        h(ui.Section, { title: "Pinned threads and jobs" },
          h(ui.ChoiceCards, { label: "What happens to pinned items", value: mode, onChange: (next) => act.settings({ pinned: { ...settings.pinned, mode: next } }),
            options: [{ id: "check_in", title: MY_WORK_MODES.check_in, description: "An agent asks where it stands in the thread." }, { id: "next_step", title: MY_WORK_MODES.next_step, description: "An agent does the next piece of work each day." }] }),
          ui.Note("The daily run isn't built yet, so no agent acts on this today. Your choice shows on each pinned item."),
          pinned.length ? h(ui.Group, null, ...pinned.map((item) => h(ui.Row, { key: item.id, title: titleOf(item), description: item.job ? "Job" : "Thread",
            trailing: h(ui.Popup, { label: `Daily choice for ${titleOf(item)}`, value: item.row.pinnedMode ?? "default", onChange: (next) => act.mode(item.row, next),
              options: [{ id: "default", label: `Same as above` }, ...Object.entries(MY_WORK_MODES).map(([id, label]) => ({ id, label }))] }) }))) : null),
        // Shown once Black 4 can keep the order.
        settings.goalOrder && goals.length > 1 ? h(ui.Section, { title: "Goal order" },
          ui.Note("Most important first. Sorting Work by goal impact follows this order."),
          h(ui.Group, null, ...goals.map((goal, at) => h(ui.Row, { key: goal.path, title: goal.title, trailing: h(React.Fragment, null,
            h(ui.IconButton, { label: `Move ${goal.title} up`, glyph: "up", disabled: at === 0, onClick: () => moveGoal(goal.path, -1) }),
            h(ui.IconButton, { label: `Move ${goal.title} down`, glyph: "down", disabled: at === goals.length - 1, onClick: () => moveGoal(goal.path, 1) })) })))) : null,
        h(ui.Section, { title: "Clearing" },
          h(ui.Group, null, h(ui.SwitchRow, { label: "Clear items by themselves", description: "When you've replied or the Review is decided. Pinned items stay.", checked: settings.done?.autoClear !== false,
            onCheckedChange: (autoClear) => act.settings({ done: { ...settings.done, autoClear } }) })))));
  }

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
    let { filter } = state.view; const setFilter = (next) => { state.view = { filter: next, place: { top: 0 } }; tick(); };
    if (!state.list) return h(ui.PanelBody, null, state.error
      ? h(ui.Failure, { message: state.error, retry: () => store.refresh(businessId) }) : h(ui.Skeleton, { layout: "list" }));

    const data = goalsStore.goals(businessId)?.data, groups = myWorkGroups({ rows: state.list.rows, data, originOf, me: me() });
    const wordsOf = (item) => item.thread ? state.words.get(myWorkKey(item.thread)) : null, atOf = (item) => myWorkAt(item, wordsOf(item)?.live, state.since);
    const goals = myWorkGoalOrder(data, store.settingsOf(state)?.goalOrder), sorted = () => myWorkSort(groups, filter.sort, atOf, goals);
    let shown = myWorkFilter(sorted(), filter);
    const gone = (part) => filter[part] && !shown[`${part}s`].some((choice) => choice.id === filter[part]);
    // A goal or job with nothing left in Work would hide everything else, so its filter goes with it.
    if (data && (gone("goal") || gone("job"))) {
      state.view.filter = filter = { ...filter, goal: gone("goal") ? "" : filter.goal, job: gone("job") ? "" : filter.job };
      shown = myWorkFilter(sorted(), filter);
    }
    const picks = (part) => [{ id: "", label: `All ${part}s` }, ...shown[`${part}s`], ...(gone(part) ? [{ id: filter[part], label: `Chosen ${part}` }] : [])];
    const pinnedIds = groups.pinned.map((item) => item.id);
    const channelName = (id) => { let channel; try { channel = session()?.channels?.get?.(id); } catch {} return channel?.channelType === "dm" ? null : channel?.name ? `#${String(channel.name).replace(/^#/, "")}` : null; };
    /** Who a direct conversation is with. */
    const peopleIn = (id) => { try { const known = session()?.profiles?.snapshot?.(); return (session()?.channels?.get?.(id)?.participants ?? []).filter((key) => key !== viewer()).map((key) => known?.get?.(key)?.name).filter(Boolean).join(", "); } catch { return ""; } };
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
    if (state.view.settings && store.settingsOf(state)) return h(MyWorkSettings, { businessId, state, pinned: groups.pinned, goals, titleOf, close: () => { state.view.settings = false; state.notice = null; tick(); } });
    const isOpen = (item) => here && item.thread ? myWorkKey(item.thread) === `${here.channelId}:${here.rootId ?? here.channelId}` : picked === item.id;

    const card = (item) => {
      const { row } = item, title = titleOf(item), pinned = row?.pin != null, at = pinnedIds.indexOf(item.id);
      const mode = row?.pinnedMode === "default" || !row ? store.settingsOf(state)?.pinned?.mode : row.pinnedMode;
      const ago = atOf(item) ? workAgo(new Date(atOf(item)).toISOString()) : null;
      const chips = [ago ? { label: ago, title: "Last activity" } : null, row && myWorkCounts(row) ? { label: myWorkCounts(row), tone: "amber" } : null, pinned ? { label: MY_WORK_MODES[mode] ?? MY_WORK_MODES.check_in } : null,
        row?.proactive ? { label: "Proactive", tone: "purple" } : null, item.goal ? { label: item.goal.title } : null, item.job ? { label: "Job", title: (item.asks ?? item.job).name } : null,
        ...(row ? myWorkTools(row).map((label) => ({ label })) : []), row && !item.thread ? { label: "No thread yet" } : null,
        away(item) ? { label: `↗ Opens in ${myWorkHostName(item.thread.communityOrigin)}`, title: "Opening this leaves this community and closes Work" } : null].filter(Boolean);
      const menu = [{ label: item.thread ? "Open thread" : "Open", onSelect: () => open(item) },
        ...(item.job ? [{ label: "Open job", onSelect: () => openJob((item.asks ?? item.job).id) }] : []),
        ...(row ? [pinned ? { label: "Unpin", onSelect: () => act.unpin(row) } : { label: "Pin", onSelect: () => act.pin(row) }]
          : [{ label: "Pin", onSelect: () => act.pinJob(item.job, item.thread, item.goal?.path ?? null) }]),
        ...(pinned ? [{ label: mode === "next_step" ? "Switch to daily check-in" : "Switch to auto next step", onSelect: () => act.mode(row, mode === "next_step" ? "check_in" : "next_step") },
          { label: "Move up (⌥↑)", disabled: at === 0, onSelect: () => move(item, -1) }, { label: "Move down (⌥↓)", disabled: at === pinnedIds.length - 1, onSelect: () => move(item, 1) }] : []),
        ...(row ? [{ label: "Mark done", onSelect: () => act.done(row, title) }] : [])];
      const line = myWorkLine(row, { live: wordsOf(item)?.live, job: item.asks ?? item.job });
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
      h(ui.Toolbar, { flush: true, trailing: h(React.Fragment, null, h(ui.IconButton, { label: "Refresh Work", glyph: "refresh", onClick: () => { setProblem(null); void Promise.resolve(refreshReviews()).catch(() => {}); void goalsStore.loadGoals(businessId, { force: true }).catch(() => {}); void store.refresh(businessId); } }),
        h(ui.IconButton, { label: "Work settings", glyph: "settings", onClick: () => { state.view.settings = true; tick(); } })) },
        ui.Caption(state.error ? `Couldn't update. ${state.error}` : state.unheard ? "Couldn't read some threads in Buzz. Trying again soon." : `Buzz and Reviews, updated ${workAgo(new Date(state.readAt).toISOString()) ?? "just now"}`)),
      h(ui.Toolbar, null,
        h(ui.FilterPills, { label: "Show", value: filter.status, onChange: (status) => set({ status }),
          items: [pill("all", "All"), pill("waiting", "Waiting"), pill("moving", "Moving"), ...(counts.proactive || filter.status === "proactive" ? [pill("proactive", "Proactive")] : [])] }),
        h(ui.Pill, { label: "Goal", value: filter.goal, options: picks("goal"), onChange: (goal) => set({ goal }) }),
        h(ui.Pill, { label: "Job", value: filter.job, options: picks("job"), onChange: (job) => set({ job }) }),
        h(ui.Pill, { label: "Sort", value: filter.sort, options: [{ id: "newest", label: "Newest first" }, { id: "oldest", label: "Oldest first" }, { id: "impact", label: "Goal impact" }], onChange: (sort) => set({ sort }) })),
      h(ui.PanelBody, { place: state.view.place }, h(ui.Stack, { gap: 4 },
        state.notice ? h(ui.Notice, { title: "That didn't save" }, state.notice, h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        state.undo ? h(ui.ContextBox, { label: "Done" }, ui.Note(`“${state.undo.title}” is done. It comes back only if something new happens.`),
          h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => act.undo() }, "Undo"), h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        list("Pinned", shown.pinned), list("Waiting on you", shown.waiting, "attention"), list("Should be moving", shown.moving),
        any ? null : h(ui.EmptyState, { title: counts.any ? "Nothing here with these filters" : "Nothing is waiting on you", frame: "none",
          description: counts.any ? undefined : "Mentions, Reviews and stuck jobs show up here on their own.",
          action: filter.status !== "all" || filter.goal || filter.job ? h(ui.Button, { variant: "outline", size: "sm", onClick: () => set({ status: "all", goal: "", job: "" }) }, "Clear filters") : undefined }),
        state.list.more ? ui.Note("Only the newest 200 are shown.") : null)));
  }
  return { MyWorkView };
}
