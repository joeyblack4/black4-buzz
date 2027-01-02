// ---- Black 4 Work: the panel that stays open beside the thread it opened ----

const MY_WORK_MODES = { check_in: "Daily check-in", next_step: "Auto next step" };
const MY_WORK_CHECKS = { slack: "Direct messages and mentions you haven't answered.", gmail: "Emails that ask you something and that you haven't answered." };
const MY_WORK_CADENCES = [{ id: "morning", label: "Every morning" }, { id: "twice_daily", label: "Twice a day" }, { id: "every_2h", label: "Every 2 hours" }];
const MY_WORK_PULSE_MINUTES = [
  { id: "15", label: "Every 15 minutes" },
  { id: "30", label: "Every 30 minutes" },
  { id: "60", label: "Every hour" },
  { id: "120", label: "Every 2 hours" },
  { id: "240", label: "Every 4 hours" },
  { id: "1440", label: "Once a day" },
];
const MY_WORK_HOURS = Array.from({ length: 24 }, (_, hour) => ({
  id: String(hour),
  label: hour === 0 ? "12:00 AM" : hour < 12 ? `${hour}:00 AM` : hour === 12 ? "12:00 PM" : `${hour - 12}:00 PM`,
}));
const MY_WORK_TIMEZONES = ["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "UTC", "Europe/London", "Europe/Berlin", "Asia/Tokyo"];
const MY_WORK_MODE_TAGS = { check_in: "Daily", next_step: "Auto" };
/** One line per item or the whole card: kept on this computer. */
const MY_WORK_DENSITY = "ai.black4.work-density";
const myWorkHostName = (origin) => { const host = workspaceHost(origin).split(".")[0] ?? ""; return host ? host.charAt(0).toUpperCase() + host.slice(1) : "another community"; };

function myWorkScreens(React, store, { goalsStore, useFeed = () => {}, refreshReviews = () => {}, origin, originOf = () => origin, session = () => undefined, openThread, openReview, openJob, openExternal, viewer = () => null, here: buzzNow = () => ({ session: session(), origin }), agents: buzzAgents = () => null, inBuzz = true, feedsHere = () => true, me = () => null,
  active = () => null, subscribeActive = () => () => {}, staff = true, access = null } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const canSave = !access || access.run !== false;

  /** What feeds the list, how pinned work is followed, and when a row clears itself. Only what already does something is here. */
  function MyWorkSettings({ businessId, state, pinned, goals, checkJob, titleOf, close }) {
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
    const mode = settings.pinned?.mode ?? "check_in", stopped = ["paused", "done"].includes(checkJob?.status) ? checkJob.id : null;
    const reread = (saving) => void saving.then(() => goalsStore.loadGoals(businessId, { force: true })).catch(() => {});
    return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Work settings", navigation: h(ui.BackButton, { label: "Work", onClick: close }) }) },
      h(ui.PanelBody, { narrow: true },
        ui.Caption("Changes save as you make them, and follow you to your other computers."),
        state.notice ? h(ui.Notice, { title: "That didn't save" }, state.notice, h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        h(ui.Section, { title: "What feeds Work" },
          h(ui.Group, null,
            h(ui.Row, { title: "Buzz mentions and direct messages", description: "Always on. They stay here after you read them, until you reply or mark them done." }),
            h(ui.Row, { title: "Reviews and job alerts", description: "Always on. Reviews waiting for your decision, and your jobs that have stopped moving." })),
          !inBuzz ? ui.Note("You choose its channels in Buzz, on this same screen.")
            : !feedsHere() ? ui.Note("Mentions in this Buzz community don't go to this business's Work. To choose its channels, open the business's own community.")
            : !channels.length ? ui.Note("Buzz hasn't loaded your channels yet.")
            : h(ui.Disclosure, { title: "Channels", summary: off ? `${off} of ${channels.length} off` : `All ${channels.length} on` }, h(ui.Stack, { gap: 2 },
              ui.Note("Turning one off stops new mentions from there. What's already in Work stays."),
              channels.length > 8 ? h(ui.SearchField, { label: "Find a channel", placeholder: "Find a channel", value: query, onChange: setQuery }) : null,
              shown.length ? h(ui.Group, null, ...shown.map((channel) => h(ui.SwitchRow, { key: channel.id, label: channel.name, checked: channel.on, onCheckedChange: (on) => flip(channel.id, on) })))
                : ui.Note("No channel by that name.")))),
        canSave && settings.pulse && settings.runner ? h(ui.Section, { title: "Your own tools" },
          h(ui.Group, null,
            ...[...new Set([...MY_WORK_CHECKED, ...(Array.isArray(settings.pulse.tools) ? settings.pulse.tools : [])])].map((kind) => h(ui.SwitchRow, {
              key: kind,
              label: MY_WORK_TOOL_WORDS[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1).replace(/[_-]+/g, " "),
              description: MY_WORK_CHECKS[kind] ?? "Connected personal tool checked for open items.",
              checked: settings.pulse.tools.includes(kind),
              disabled: state.toolBusy === true,
              onCheckedChange: (on) => reread(act.tool(kind, on, stopped)),
            })),
            Number.isFinite(settings.pulse.everyMinutes)
              ? h(ui.Row, {
                  title: "Check interval",
                  description: "Interval between personal tool checks.",
                  trailing: h(ui.Popup, {
                    label: "Tool check interval",
                    value: String(settings.pulse.everyMinutes),
                    options: MY_WORK_PULSE_MINUTES.some((opt) => opt.id === String(settings.pulse.everyMinutes))
                      ? MY_WORK_PULSE_MINUTES
                      : [{ id: String(settings.pulse.everyMinutes), label: `Every ${settings.pulse.everyMinutes} min` }, ...MY_WORK_PULSE_MINUTES],
                    onChange: (val) => void act.settings({ pulse: { ...settings.pulse, everyMinutes: Number(val) } }),
                  }),
                })
              : null,
            settings.runner.jobId && openJob
              ? h(ui.Row, {
                  title: "Personal check job",
                  description: myWorkChecked(checkJob),
                  trailing: h(ui.Button, { size: "sm", variant: "outline", onClick: () => openJob(settings.runner.jobId) }, "Open job"),
                })
              : null),
          ui.Note("Your own Claude reads these with your own sign-ins, and never sends anything. Black 4 keeps a short note and a link for each item, and only you see them in Work."),
          settings.pulse.tools.length && !(settings.runner.jobId && openJob) ? ui.Note(myWorkChecked(checkJob)) : null) : null,
        staff ? h(ui.Section, { title: "Pinned threads and jobs" },
          h(ui.Group, null,
            h(ui.SwitchRow, {
              label: "Run daily pinned check-ins",
              description: "Let your agent follow up on pinned threads and jobs once a day.",
              checked: settings.pinned?.on === true,
              onCheckedChange: (on) => act.settings({ pinned: { ...settings.pinned, on } }),
            }),
            Number.isFinite(settings.pinned?.hour)
              ? h(ui.Row, {
                  title: "Daily run hour",
                  trailing: h(ui.Popup, {
                    label: "Daily run hour",
                    value: String(settings.pinned.hour),
                    options: MY_WORK_HOURS,
                    onChange: (hour) => act.settings({ pinned: { ...settings.pinned, hour: Number(hour) } }),
                  }),
                })
              : null,
            settings.pinned?.timezone
              ? h(ui.Row, {
                  title: "Time zone",
                  trailing: h(ui.Popup, {
                    label: "Pinned check-in time zone",
                    value: settings.pinned.timezone,
                    options: [...new Set([settings.pinned.timezone, ...MY_WORK_TIMEZONES])].map((tz) => ({ id: tz, label: tz })),
                    onChange: (timezone) => act.settings({ pinned: { ...settings.pinned, timezone } }),
                  }),
                })
              : null),
          h(ui.ChoiceCards, { label: "What happens to pinned items", value: mode, onChange: (next) => act.settings({ pinned: { ...settings.pinned, mode: next } }),
            options: [{ id: "check_in", title: MY_WORK_MODES.check_in, description: "An agent asks where it stands in the thread." }, { id: "next_step", title: MY_WORK_MODES.next_step, description: "An agent does the next piece of work each day." }] }),
          ui.Note("The daily run isn't built yet, so no agent acts on this today. Your choice shows on each pinned item."),
          pinned.length ? h(ui.Group, null, ...pinned.map((item) => h(ui.Row, { key: item.id, title: titleOf(item), description: item.job ? "Job" : "Thread",
            trailing: h(ui.Popup, { label: `Daily choice for ${titleOf(item)}`, value: item.row.pinnedMode ?? "default", onChange: (next) => act.mode(item.row, next),
              options: [{ id: "default", label: `Same as above` }, ...Object.entries(MY_WORK_MODES).map(([id, label]) => ({ id, label }))] }) }))) : null) : null,
        canSave && settings.prioritize && settings.runner && goals.length ? h(ui.Section, { title: "Priorities" },
          h(ui.Group, null, h(ui.SwitchRow, { label: "Prioritize Work automatically", description: "Your own Claude judges what matters most for your goals, in their order. It never moves pins, marks anything done or replies.",
            checked: settings.prioritize.on, disabled: state.toolBusy === true, onCheckedChange: (on) => reread(act.prioritize(on, stopped, paths)) }),
            settings.prioritize.on ? h(ui.Row, { title: "How often", trailing: h(ui.Popup, { label: "How often to prioritize", value: settings.prioritize.cadence, options: MY_WORK_CADENCES,
              onChange: (cadence) => void act.settings({ prioritize: { ...settings.prioritize, cadence } }) }) }) : null),
          settings.prioritize.on ? ui.Note(`Sort by Goal impact to see it. ${myWorkChecked(checkJob)}`) : null) : null,
        // Shown once Black 4 can keep the order.
        settings.goalOrder && goals.length > 1 ? h(ui.Section, { title: "Goal order" },
          ui.Note("Most important first. Sorting Work by goal impact follows this order."),
          h(ui.Group, null, ...goals.map((goal, at) => h(ui.Row, { key: goal.path, title: goal.title, trailing: h(React.Fragment, null,
            h(ui.IconButton, { label: `Move ${goal.title} up`, glyph: "up", disabled: at === 0, onClick: () => moveGoal(goal.path, -1) }),
            h(ui.IconButton, { label: `Move ${goal.title} down`, glyph: "down", disabled: at === goals.length - 1, onClick: () => moveGoal(goal.path, 1) })) })))) : null,
        Array.isArray(settings.routes) && goals.length && (channels.length || settings.routes.length) ? h(ui.Section, { title: "Goal channels" },
          ui.Note("Where a new Buzz thread for each goal goes. Existing threads are always reused."),
          h(ui.Group, null, ...goals.map((goal) => {
            const current = settings.routes.find((route) => route.goalPath === goal.path) ?? null;
            const channelOpts = [
              { id: "", label: "No default channel" },
              ...(current && !channels.some((c) => c.id === current.channelId) ? [{ id: current.channelId, label: `#${current.channelId}` }] : []),
              ...channels.map((channel) => ({ id: channel.id, label: channel.name })),
            ];
            const setRoute = (channelId) => {
              const rest = settings.routes.filter((route) => route.goalPath !== goal.path);
              const communityOrigin = origin || current?.communityOrigin || "";
              const next = channelId && communityOrigin ? [...rest, { goalPath: goal.path, communityOrigin, channelId }] : rest;
              void act.settings({ routes: next.slice(0, 100) });
            };
            return h(ui.Row, {
              key: goal.path,
              title: goal.title,
              trailing: h(ui.Popup, { label: `Default channel for ${goal.title}`, value: current?.channelId ?? "", options: channelOpts, onChange: setRoute }),
            });
          }))) : null,
        settings.sharing ? h(ui.Section, { title: "Sharing" },
          h(ui.Group, null, h(ui.SwitchRow, {
            label: "Share Pinned and Active with teammates",
            description: "Teammates can view your Pinned and Active items read-only. Private tool items stay visible only to you.",
            checked: settings.sharing.teammates === true,
            onCheckedChange: (teammates) => act.settings({ sharing: { teammates } }),
          }))) : null,
        h(ui.Section, { title: "Clearing" },
          h(ui.Group, null,
            h(ui.SwitchRow, { label: "Clear items by themselves", description: "When you've replied or the Review is decided. Pinned items stay.", checked: settings.done?.autoClear !== false,
              onCheckedChange: (autoClear) => act.settings({ done: { ...settings.done, autoClear } }) }),
            settings.done && typeof settings.done.offerNote === "boolean"
              ? h(ui.SwitchRow, { label: "Offer a wrap-up note on done", description: "Prompt for a quick note when clearing an item.", checked: settings.done.offerNote === true,
                  onCheckedChange: (offerNote) => act.settings({ done: { ...settings.done, offerNote } }) })
              : null))));
  }

  /** Answers a thread, or asks an agent there to carry on, without opening it. What is typed is kept outside the panel. */
  function MyWorkReply({ businessId, state, item, title, agents, agent, people, redraw }) {
    const { drafts } = state.view, words = drafts.get(item.id) ?? "", text = words.trim(), sent = state.posts.get(item.id)?.state;
    // One that failed is tried again or dropped first, so a thread never gets it twice.
    const busy = sent === "sending" || sent === "failed";
    const asking = agents.length && state.view.ask?.id === item.id ? state.view.ask : null, chosen = agents.find((one) => one.pubkey === asking?.agent) ?? agent ?? agents[0];
    const send = async (message) => {
      state.view.ask = null;
      await store.post(businessId, [item.id], { ...message, thread: item.thread, draft: words }, buzzNow);
    };
    const reply = () => { if (text && !busy) void send({ kind: "reply", text, people: myWorkNamed(text, people) }); };
    return h(React.Fragment, null,
      h(ui.Input, { "aria-label": `Reply to ${title}`, placeholder: "Quick reply to thread...", value: words, maxLength: 4000, disabled: sent === "sending",
        onChange: (event) => { drafts.set(item.id, event.target.value); redraw(); },
        onKeyDown: (event) => { if (event.key !== "Enter" || event.nativeEvent?.isComposing) return; event.preventDefault(); if (!asking) reply(); } }),
      asking ? h(ui.Actions, null,
        h(ui.Popup, { label: "Agent to ask", value: chosen.pubkey, options: agents.map((one) => ({ id: one.pubkey, label: one.name })), onChange: (id) => { state.view.ask = { id: item.id, agent: id }; redraw(); } }),
        h(ui.Button, { size: "sm", variant: "subtle", onClick: () => { state.view.ask = null; redraw(); } }, "Cancel"),
        h(ui.Button, { size: "sm", disabled: busy, onClick: () => send({ kind: "ask", text: `@${chosen.name} ${text || MY_WORK_NUDGE}`, people: [...new Set([chosen.pubkey, ...myWorkNamed(text, people)])] }) }, `Ask ${chosen.name}`))
        : h(ui.Actions, null, h(ui.Button, { size: "sm", disabled: busy || !text, onClick: reply }, sent === "sending" ? "Sending" : "Send"),
          agents.length ? h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => { state.view.ask = { id: item.id, agent: (agent ?? agents[0]).pubkey }; redraw(); } }, "Ask agent") : null),
      asking ? ui.Note(text ? "Sends what you wrote to this agent, in the thread." : `Asks: “${MY_WORK_NUDGE}”`) : null);
  }

  function MyWorkView({ businessId }) {
    useFeed();
    const version = () => store.version();
    React.useSyncExternalStore(store.subscribe, version, version);
    const [draws, tick] = React.useReducer ? React.useReducer((n) => n + 1, 0) : [0, () => {}];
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
    let { filter } = state.view; const setFilter = (next) => { Object.assign(state.view, { filter: next, place: { top: 0 }, confirm: false, linkTo: null }); tick(); };
    // Every hook runs before the first return: what the last draw found to look up is read here.
    const lookup = React.useRef([]);
    React.useEffect(() => { if (lookup.current.length) void store.look(businessId, lookup.current, buzzNow); }, [businessId, version(), draws]);
    if (!state.list) return h(ui.PanelBody, null, state.error
      ? h(ui.Failure, { message: state.error, retry: () => store.refresh(businessId) }) : h(ui.Skeleton, { layout: "list" }));

    const data = goalsStore.goals(businessId)?.data, runner = store.settingsOf(state)?.runner?.jobId ?? null, groups = myWorkGroups({ rows: store.rowsOf(state), data, originOf, me: me(), runner });
    const wordsOf = (item) => item.thread ? state.words.get(myWorkKey(item.thread)) : null, atOf = (item) => myWorkAt(item, wordsOf(item)?.live, state.since);
    const channelName = (id) => { let channel; try { channel = session()?.channels?.get?.(id); } catch {} return channel?.channelType === "dm" ? null : channel?.name ? `#${String(channel.name).replace(/^#/, "")}` : null; };
    /** Who a direct conversation is with. */
    const peopleIn = (id) => { try { const known = session()?.profiles?.snapshot?.(); return (session()?.channels?.get?.(id)?.participants ?? []).filter((key) => key !== viewer()).map((key) => known?.get?.(key)?.name).filter(Boolean).join(", "); } catch { return ""; } };
    const titleOf = (item) => item.title || wordsOf(item)?.title || (item.thread && myWorkWhole(item.thread) ? [`Direct message`, peopleIn(item.thread.channelId) || wordsOf(item)?.live?.name].filter(Boolean).join(" with ")
      : item.thread && channelName(item.thread.channelId) ? `Thread in ${channelName(item.thread.channelId)}` : "Buzz thread");
    const away = (item) => !!item.thread?.communityOrigin && workspaceHost(item.thread.communityOrigin) !== workspaceHost(origin);
    /** Where an item came from: its Buzz channel or direct conversation, its Review, and the tools it was found in, each with its link when it has one. */
    function sourcesOf(item) {
      const out = [], tools = item.row?.sources.filter((source) => !MY_WORK_OWN.has(source.kind)) ?? [];
      if (item.thread) out.push(myWorkWhole(item.thread) ? { id: "dm", label: "Direct message" } : { id: `channel:${item.thread.channelId}`, label: channelName(item.thread.channelId) ?? "Buzz thread" });
      if (item.row?.sources.some((source) => source.kind === "review")) out.push({ id: "review", label: "Review" });
      for (const kind of [...new Set(tools.map((source) => source.kind))]) {
        const label = MY_WORK_TOOL_WORDS[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1).replace(/[_-]+/g, " ");
        out.push({ id: kind, label, url: tools.find((source) => source.kind === kind && /^https:\/\//.test(source.url ?? ""))?.url ?? null });
      }
      return out;
    }

    const now = Date.now(), goals = myWorkGoalOrder(data, store.settingsOf(state)?.goalOrder);
    // What can't wait comes first in Waiting on you, whatever the sort.
    const sorted = () => { const all = myWorkSort(groups, filter.sort, atOf, goals), urgent = all.waiting.filter((item) => myWorkUrgent(item, now)); return { ...all, waiting: [...urgent, ...all.waiting.filter((item) => !urgent.includes(item))] }; };
    let known = null; try { known = session()?.profiles?.snapshot?.(); } catch {}
    const isAgent = (pubkey) => known?.get?.(pubkey)?.isAgent === true;
    /** Who an item is from and where it came from, for the From filter: the last other person or agent to write there, and its source. */
    const fromOf = (item) => {
      const live = wordsOf(item)?.live, out = [];
      if (live?.pubkey && live.pubkey !== viewer() && live.name) out.push({ id: `${isAgent(live.pubkey) ? "agent" : "person"}:${live.pubkey}`, label: isAgent(live.pubkey) ? `${live.name} (agent)` : live.name, order: isAgent(live.pubkey) ? 1 : 0 });
      for (const source of sourcesOf(item)) out.push({ id: `source:${source.id}`, label: source.label, order: 2 });
      return out;
    };
    const stuckOf = (item) => myWorkStuck(item, atOf(item), now);
    let shown = myWorkFilter(sorted(), filter, fromOf, stuckOf);
    const gone = (part) => filter[part] && !shown[`${part}s`].some((choice) => choice.id === filter[part]);
    // A goal or job with nothing left in Work would hide everything else, so its filter goes with it. Who it's from stays: it may still be loading.
    if (data && (gone("goal") || gone("job"))) {
      state.view.filter = filter = { ...filter, goal: gone("goal") ? "" : filter.goal, job: gone("job") ? "" : filter.job };
      shown = myWorkFilter(sorted(), filter, fromOf, stuckOf);
    }
    // What isn't waiting on the person: either can be pushed along.
    const running = [...shown.stuck, ...shown.moving];
    const picks = (part, all = `All ${part}s`) => [{ id: "", label: all }, ...shown[`${part}s`], ...(gone(part) ? [{ id: filter[part], label: `Chosen ${part}` }] : [])];
    const pinnedIds = groups.pinned.map((item) => item.id);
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
    const toggle = (id) => { if (!state.view.more.delete(id)) state.view.more.add(id); tick(); };
    const move = (item, to) => { const ids = myWorkMove(pinnedIds, item.id, to); if (ids) void act.order(ids); };
    const here = active();
    if (canSave && state.view.settings && store.settingsOf(state)) return h(MyWorkSettings, { businessId, state, pinned: groups.pinned, goals, checkJob: workAllJobs(data).find((job) => job.id === runner), titleOf, close: () => { state.view.settings = false; state.notice = null; tick(); } });
    const isOpen = (item) => here && item.thread ? myWorkKey(item.thread) === `${here.channelId}:${here.rootId ?? here.channelId}` : picked === item.id;

    // ---- Moving threads along ----
    const live = session(), canPost = myWorkCanPost(live), rosters = new Map(), compact = (contextReadStorage(MY_WORK_DENSITY) ?? state.view.density) === "compact";
    const setCompact = (on) => { state.view.density = on ? "compact" : "detailed"; contextWriteStorage(MY_WORK_DENSITY, state.view.density); tick(); };
    /** Who is in an item's channel, and which of them are agents that can answer. None where this Buzz can't post. */
    const rosterOf = (item) => {
      const id = item.thread?.channelId;
      if (!id || !canPost || away(item)) return null;
      if (!rosters.has(id)) {
        let channel, profiles; try { channel = live.channels?.get?.(id); profiles = live.profiles?.snapshot?.(); } catch {}
        rosters.set(id, !channel || channel.readOnly || channel.archived ? null : { agents: myWorkAgentsIn(channel, profiles, buzzAgents() ?? {}),
          people: myWorkMembers(channel).map((pubkey) => ({ pubkey, profile: profiles?.get?.(pubkey) })).filter(({ profile }) => profile?.name && !profile.nameIsFallback).map(({ pubkey, profile }) => ({ pubkey, name: profile.name })) });
      }
      return rosters.get(id);
    };
    const agentOf = (item) => { const roster = rosterOf(item); return roster?.agents.length ? myWorkAgentFor(item, roster.agents, state.talk.get(myWorkKey(item.thread))) : null; };
    /** What was last posted from here on an item, until someone answers it. */
    const postOf = (item) => {
      const post = state.posts.get(item.id), last = item.thread ? wordsOf(item)?.live : null;
      return post?.state === "sent" && (now - post.at > MY_WORK_NUDGED_MS || (last && last.pubkey !== viewer() && last.at >= post.at)) ? null : post ?? null;
    };
    /** The person wrote there last, a moment ago: from here before a restart, or in the thread itself. */
    const justAsked = (item) => { const last = wordsOf(item)?.live; return !!last && last.pubkey === viewer() && now - last.at < MY_WORK_NUDGED_MS; };
    const pushable = new Map(running.filter((item) => myWorkPushable(item) && !postOf(item) && !justAsked(item)).map((item) => [item.id, { item, agent: agentOf(item) }]).filter(([, { agent }]) => agent));
    lookup.current = canPost ? [...running.filter(myWorkPushable), ...[...groups.pinned, ...groups.waiting, ...groups.moving].filter((item) => isOpen(item) || state.view.more.has(item.id))].map((item) => item.thread).filter(Boolean) : [];
    // Only what is on screen and can still be pushed counts, so nothing hidden is ever sent.
    const { picked: ticked, more } = state.view, linkJobs = canSave ? myWorkLinkJobs(data, runner, { businessId, access }) : [];
    // Only a thread in a channel everyone can open is offered: the link shows on a job the whole team sees. Another says it has no job.
    const untied = (item) => myWorkLinkable(item) && !away(item) && !!channelName(item.thread.channelId);
    const linkable = new Map(linkJobs.length ? [...shown.pinned, ...shown.waiting, ...running].filter((item) => untied(item) && workspacePublicThread(session(), item.thread)).map((item) => [item.id, item]) : []);
    const chosen = [...new Set([...pushable.keys(), ...linkable.keys()])].filter((id) => ticked.has(id)).slice(0, MY_WORK_PUSH);
    const toPush = chosen.map((id) => pushable.get(id)).filter(Boolean), toLink = chosen.map((id) => linkable.get(id)).filter(Boolean);
    const tickOne = (id, on) => { if (on) ticked.add(id); else ticked.delete(id); state.view.confirm = false; if (!ticked.size) state.view.linkTo = null; tick(); };
    // `linkTo`: null until they ask to link, then the job picked ("" for none yet).
    const linkOne = (id) => { ticked.clear(); ticked.add(id); Object.assign(state.view, { confirm: false, linkTo: "", linkAlone: true }); tick(); };
    // Asked for from one item's menu, nothing had been picked, so nothing stays picked.
    const linkCancel = () => { if (state.view.linkAlone) ticked.clear(); Object.assign(state.view, { linkTo: null, linkAlone: false }); tick(); };
    const link = async (job) => {
      const linked = await act.linkJob(toLink, job);
      for (const id of linked) ticked.delete(id);
      if (linked.length === toLink.length) state.view.linkTo = null;
      void goalsStore.loadGoals(businessId, { force: true }).catch(() => {});
      tick();
    };
    // Two jobs in one thread get one message, to the agent of the first.
    const nudges = new Map();
    for (const { item, agent } of toPush) { const key = myWorkKey(item.thread), nudge = nudges.get(key); if (nudge) nudge.ids.push(item.id); else nudges.set(key, { agent, thread: item.thread, ids: [item.id] }); }
    const push = () => {
      state.view.confirm = false; ticked.clear();
      for (const { agent, thread, ids } of nudges.values()) void store.post(businessId, ids, { kind: "push", thread, text: `@${agent.name} ${MY_WORK_NUDGE}`, people: [agent.pubkey] }, buzzNow);
      tick();
    };

    const activeThread = here?.channelId && origin ? { communityOrigin: origin, channelId: here.channelId, rootId: here.rootId ?? here.channelId } : null;
    const activeAlreadyPinned = activeThread && groups.pinned.some((item) => item.thread && myWorkKey(item.thread) === myWorkKey(activeThread));

    const card = (item) => {
      const { row } = item, title = titleOf(item), pinned = row?.pin != null, at = pinnedIds.indexOf(item.id);
      const mode = row?.pinnedMode === "default" || !row ? store.settingsOf(state)?.pinned?.mode : row.pinnedMode;
      const ago = atOf(item) ? workAgo(new Date(atOf(item)).toISOString()) : null;
      const hasPrivate = row?.sources?.some((source) => source.private === true) === true;
      const chips = [myWorkUrgent(item, now) ? { label: "Urgent", tone: "amber", title: "A Review to decide, or a job that is stuck, late or due soon" } : null, ago ? { label: ago, title: "Last activity" } : null, row && myWorkCounts(row) ? { label: myWorkCounts(row), tone: "amber" } : null, pinned && staff ? { label: MY_WORK_MODES[mode] ?? MY_WORK_MODES.check_in } : null,
        row?.impact === "high" ? { label: "High impact", tone: "blue", title: row.impactReason ?? "Judged by your own Claude" } : null,
        row?.impact === "low" ? { label: "Low impact", title: row.impactReason ?? "Judged by your own Claude" } : null,
        row?.proactive ? { label: "Proactive", tone: "purple" } : null,
        hasPrivate ? { label: "Private", title: "Came from your own connected tool — only you see this" } : null,
        item.goal ? { label: item.goal.title } : null,
        ...sourcesOf(item).map((source) => ({ label: source.label, title: "Where this came from" })), row && !item.thread && !myWorkTools(row).length ? { label: "No thread yet" } : null,
        away(item) ? { label: `↗ Opens in ${myWorkHostName(item.thread.communityOrigin)}`, title: "Opening this leaves this community and closes Work" } : null].filter(Boolean);
      const menu = [{ label: item.thread ? "Open thread" : "Open", onSelect: () => open(item) },
        // A thread opens first, so where it was found elsewhere is one more step away.
        ...sourcesOf(item).filter((source) => source.url).map((source) => ({ label: `Open in ${source.label}`, onSelect: () => openExternal(source.url) })),
        ...(!compact && rosterOf(item) && !isOpen(item) ? [{ label: more.has(item.id) ? "Hide reply" : "Reply from here", onSelect: () => toggle(item.id) }] : []),
        ...(row && !item.thread && canSave && activeThread ? [{ label: "Attach current Buzz thread", onSelect: () => act.attachThread(row, activeThread) }] : []),
        ...(linkable.has(item.id) ? [{ label: "Link to a job", onSelect: () => linkOne(item.id) }] : []),
        ...(item.job ? [{ label: "Open job", onSelect: () => openJob((item.asks ?? item.job).id) }] : []),
        ...(canSave ? (row ? [pinned ? { label: "Unpin", onSelect: () => act.unpin(row) } : { label: "Pin", onSelect: () => act.pin(row) }]
          : [{ label: "Pin", onSelect: () => act.pinJob(item.job, item.thread, item.goal?.path ?? null) }]) : []),
        ...(pinned && canSave ? [
          ...(staff ? [{ label: mode === "next_step" ? "Switch to daily check-in" : "Switch to auto next step", onSelect: () => act.mode(row, mode === "next_step" ? "check_in" : "next_step") }] : []),
          { label: "Move up (⌥↑)", disabled: at === 0, onSelect: () => move(item, -1) }, { label: "Move down (⌥↓)", disabled: at === pinnedIds.length - 1, onSelect: () => move(item, 1) }] : []),
        ...(row && canSave ? [{ label: "Mark done", onSelect: () => act.done(row, title) }] : [])];
      const post = postOf(item), said = post && { sending: { label: "Sending" }, sent: { label: post.kind === "reply" ? "Reply sent" : "Agent asked" } }[post.state], wide = more.has(item.id), roster = rosterOf(item);
      if (said) chips.unshift(said);
      const line = myWorkLine(row, { live: wordsOf(item)?.live, job: item.asks ?? item.job });
      const reviews = row?.sources.filter((source) => source.open && source.kind === "review").length ?? 0, replying = roster && (wide || (!compact && isOpen(item)));
      const detail = chips.map((chip, index) => h(ui.Chip, { key: `${index}:${chip.label}`, ...chip }));
      const quiet = said ? said.label : reviews ? h(ui.Chip, { label: [`${reviews} ${reviews === 1 ? "review" : "reviews"}`, atOf(item) ? myWorkShortAgo(atOf(item), now) : null].filter(Boolean).join(" · "), tone: "amber" }) : atOf(item) ? myWorkShortAgo(atOf(item), now) : null;
      const reasonNote = row?.impactReason ? `Why: ${row.impactReason}` : null;
      const summary = problem?.id === item.id
        ? h(React.Fragment, null, line, " ", ui.Alert(problem.text))
        : reasonNote ? h(React.Fragment, null, line, " · ", ui.Caption(reasonNote)) : line;
      const below = [compact && wide ? h(React.Fragment, { key: "detail" }, ui.Note(reasonNote ? `${line} · ${reasonNote}` : line), h(ui.Actions, null, ...detail)) : null,
        compact && problem?.id === item.id ? h(React.Fragment, { key: "problem" }, ui.Alert(problem.text)) : null,
        post?.state === "failed" ? h(React.Fragment, { key: "failed" }, ui.Alert(`Not sent. ${post.error}`), h(ui.Actions, null,
          h(ui.Button, { size: "sm", variant: "outline", onClick: () => store.retryPost(businessId, item.id, buzzNow) }, "Retry"), h(ui.Button, { size: "sm", variant: "subtle", onClick: () => store.dropPost(businessId, item.id, buzzNow) }, "Dismiss"))) : null,
        replying ? h(MyWorkReply, { key: "reply", businessId, state, item, title, agents: roster.agents, agent: agentOf(item), people: roster.people, redraw: tick }) : null].filter(Boolean);
      const one = pushable.has(item.id) || linkable.has(item.id), on = chosen.includes(item.id);
      // A job with no thread is titled by its own name. One Black 4 names but this person can't open says nothing.
      const jobLine = item.row && item.job ? `Job: ${(item.asks ?? item.job).name}` : data && untied(item) ? "No job yet" : null;
      return h(ui.BoardCard, { key: item.id, title, eyebrow: jobLine ? ui.Caption(jobLine) : undefined, whole: true, compact, selected: !!isOpen(item), onOpen: () => open(item),
        lead: one ? h(ui.Checkbox, { size: "sm", checked: on, disabled: !on && chosen.length >= MY_WORK_PUSH, label: `Pick ${title}`, onCheckedChange: (next) => tickOne(item.id, next) }) : undefined,
        summary: compact ? undefined : summary, below: below.length ? below : undefined,
        meta: compact ? [pinned && staff ? h(React.Fragment, { key: "mode" }, ui.Caption(MY_WORK_MODE_TAGS[mode] ?? MY_WORK_MODE_TAGS.check_in)) : null, quiet ? h(React.Fragment, { key: "quiet" }, quiet) : null] : detail,
        trailing: [...(compact ? [h(ui.IconButton, { key: "more", label: `${wide ? "Hide" : "Show"} details for ${title}`, glyph: wide ? "down" : "right", "aria-expanded": wide, onClick: () => toggle(item.id) })] : []),
          ...(row && canSave ? [h(ui.IconButton, { key: "done", label: `Mark ${title} done`, glyph: "check", onClick: () => act.done(row, title) })] : []),
          h(ui.Menu, { key: "menu", label: `More for ${title}`, items: menu, variant: "ghost" })],
        ...(pinned && canSave ? {
          onKeyDown: (event) => { if (event.target?.tagName === "INPUT" || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return; event.preventDefault(); move(item, event.key === "ArrowUp" ? -1 : 1); },
          // While a reply is open, dragging would take the place of selecting its words.
          draggable: !replying, dropBefore: drag?.over === item.id && drag.id !== item.id,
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
    /** The last word is a person's question to them. Until a check can tell an ask from a remark, a question mark stands in. */
    const asked = (item) => { const last = wordsOf(item)?.live; return !!last?.pubkey && last.pubkey !== viewer() && !isAgent(last.pubkey) && /\?/.test(last.text ?? ""); };
    const older = shown.waiting.filter((item) => myWorkOlder(item, atOf(item), { now, asked: asked(item) })), recent = shown.waiting.filter((item) => !older.includes(item));
    const { counts } = shown, set = (part) => setFilter({ ...filter, ...part });
    const any = shown.pinned.length + shown.waiting.length + running.length;
    const pill = (value, label) => ({ value, label: `${label} ${counts[value]}` });

    return h(React.Fragment, null,
      h(ui.Toolbar, { flush: true, trailing: h(React.Fragment, null,
        canSave && activeThread && !activeAlreadyPinned ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => void act.pinThread(activeThread) }, "Pin thread") : null,
        h(ui.IconButton, { label: "Refresh Work", glyph: "refresh", onClick: () => { setProblem(null); void Promise.resolve(refreshReviews()).catch(() => {}); void goalsStore.loadGoals(businessId, { force: true }).catch(() => {}); void store.refresh(businessId); } }),
        h(ui.IconButton, { label: compact ? "Detailed view" : "Compact view", glyph: compact ? "expand" : "list", onClick: () => setCompact(!compact) }),
        canSave ? h(ui.IconButton, { label: "Work settings", glyph: "settings", onClick: () => { state.view.settings = true; tick(); } }) : null) },
        ui.Caption(state.error ? `Couldn't update. ${state.error}` : state.unheard ? "Couldn't read some threads in Buzz. Trying again soon." : `What's waiting on you and what's moving. Updated ${workAgo(new Date(state.readAt).toISOString()) ?? "just now"}`)),
      h(ui.Toolbar, null,
        h(ui.FilterPills, { label: "Show", value: filter.status, onChange: (status) => set({ status }),
          items: [pill("all", "All"), pill("waiting", "Waiting"), pill("stuck", "Stuck"), pill("moving", "Moving"), ...(counts.proactive || filter.status === "proactive" ? [pill("proactive", "Proactive")] : [])] }),
        h(ui.Pill, { label: "Goal", value: filter.goal, options: picks("goal"), onChange: (goal) => set({ goal }) }),
        h(ui.Pill, { label: "Job", value: filter.job, options: picks("job"), onChange: (job) => set({ job }) }),
        h(ui.Pill, { label: "From", value: filter.from ?? "", options: picks("from", "Anyone, anywhere"), onChange: (from) => set({ from }) }),
        h(ui.Pill, { label: "Sort", value: filter.sort, options: [{ id: "newest", label: "Newest first" }, { id: "oldest", label: "Oldest first" }, { id: "impact", label: "Goal impact" }], onChange: (sort) => set({ sort }) })),
      h(ui.PanelBody, { place: state.view.place }, h(ui.Stack, { gap: 4 },
        state.notice ? h(ui.Notice, { title: "That didn't save" }, state.notice, h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        state.undo ? h(ui.ContextBox, { label: "Done" }, ui.Note(`“${state.undo.title}” is done. It comes back only if something new happens.`),
          h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => act.undo() }, "Undo"), h(ui.Button, { size: "sm", variant: "subtle", onClick: () => act.dismiss() }, "Dismiss"))) : null,
        list("Pinned", shown.pinned), list("Waiting on you", recent, "attention"),
        older.length ? h(ui.Disclosure, { key: "older", title: `Older (${older.length})`, summary: "Quiet for over a week, and nothing on them is urgent" }, h(ui.Stack, { gap: 2 }, ...older.map(card))) : null,
        list("Stuck: nothing new for 3 days, or it can't run", shown.stuck), list("Moving", shown.moving),
        any ? null : h(ui.EmptyState, { title: counts.any ? "Nothing here with these filters" : "Nothing is waiting on you", frame: "none",
          description: counts.any ? undefined : "Mentions, Reviews and stuck jobs show up here on their own.",
          action: filter.status !== "all" || filter.goal || filter.job || filter.from ? h(ui.Button, { variant: "outline", size: "sm", onClick: () => set({ status: "all", goal: "", job: "", from: "" }) }, "Clear filters") : undefined }),
        state.list.more ? ui.Note("Only the newest 200 are shown.") : null)),
      !chosen.length ? null
        : state.view.confirm && nudges.size
          ? h(ui.DecisionBar, { status: myWorkAsk([...nudges.values()].map(({ agent }) => agent)) }, h(ui.Button, { size: "sm", variant: "subtle", onClick: () => { state.view.confirm = false; tick(); } }, "Cancel"), h(ui.Button, { size: "sm", variant: "brand", onClick: push }, "Send"))
        : state.view.linkTo !== null && toLink.length
          ? h(ui.DecisionBar, { stacked: true, status: `Link ${toLink.length} ${toLink.length === 1 ? "item" : "items"} to a job. Your team and agents will see the link on the job.` },
            h(ui.Popup, { label: "Job to link", value: state.view.linkTo, placeholder: "Choose a job", disabled: state.linking, options: linkJobs.map((job) => ({ id: job.id, label: job.name })), onChange: (id) => { state.view.linkTo = id; tick(); } }),
            h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "subtle", disabled: state.linking, onClick: linkCancel }, "Cancel"),
              h(ui.Button, { size: "sm", variant: "brand", disabled: state.linking || !linkJobs.some((job) => job.id === state.view.linkTo), onClick: () => link(linkJobs.find((job) => job.id === state.view.linkTo)) }, state.linking ? "Linking" : "Link")))
          : h(ui.DecisionBar, { status: h(React.Fragment, null, `${chosen.length} selected`, chosen.length >= MY_WORK_PUSH ? h(React.Fragment, null, " ", ui.Caption(`Up to ${MY_WORK_PUSH} at a time`)) : null) },
            h(ui.Button, { size: "sm", variant: "subtle", onClick: () => { ticked.clear(); tick(); } }, "Clear"),
            toLink.length ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => { Object.assign(state.view, { linkTo: "", linkAlone: false }); tick(); } }, toLink.length === chosen.length ? "Link to job" : `Link ${toLink.length} to job`) : null,
            toPush.length ? h(ui.Button, { size: "sm", variant: "brand", onClick: () => { state.view.confirm = true; tick(); } }, toPush.length === chosen.length ? "Push forward →" : `Push ${toPush.length} forward →`) : null));
  }
  return { MyWorkView };
}
