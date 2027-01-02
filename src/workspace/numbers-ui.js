// ---- Black 4 Data, Numbers: what is this number, and can I rely on it? ---------
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function numbersScreens(React, store, { permissions = { view: false, answer: false, dispute: false, records: false } } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const valueOf = (state, metric) => state.values.get(state.window)?.get(metric.key);
  const shown = (held, metric) => (!held || held.reading ? "…" : held.problem ? "Couldn't read" : numbersText(held.value, metric));
  const DATES = "dates", rows = recordsScreens(React, store);
  /** The period every number here covers: the ones people ask for most, or any two days that are over. */
  function Windows({ businessId, state }) {
    const own = state.window.includes("..") ? state.window.split("..") : null, [dates, setDates] = React.useState(null);
    const picking = dates ?? (own ? { from: own[0], to: own[1] } : null), problem = picking ? numbersDates(picking.from, picking.to).problem : "";
    const pick = (value) => { if (value === DATES) { const known = [...(state.values.get(state.window)?.values() ?? [])].find((held) => held.from); setDates({ from: known?.from ?? "", to: known?.to ?? "" }); } else { setDates(null); void store.setWindow(businessId, value); } };
    const set = (patch) => { const next = { ...picking, ...patch }, { window } = numbersDates(next.from, next.to); setDates(next); if (window) void store.setWindow(businessId, window); };
    const day = (key, label, limits) => h(ui.Input, { type: "date", controlSize: "sm", width: "9.5rem", value: picking[key], "aria-label": label, ...limits, onChange: (event) => set({ [key]: event.target.value }) });
    return h(ui.Stack, { gap: 2 }, h(ui.Actions, null,
      h(ui.Pill, { label: "Period", value: picking ? DATES : state.window, options: [...NUMBERS_WINDOWS.map(([id, label]) => ({ id, label })), { id: DATES, label: "Pick the days" }], onChange: pick }),
      picking ? day("from", "First day", { max: picking.to || undefined }) : null, picking ? ui.Caption("to") : null, picking ? day("to", "Last day", { min: picking.from || undefined }) : null),
      problem ? ui.Line(problem, { danger: true, role: "alert" }) : null);
  }

  /** Why a figure couldn't be read. What the data itself said waits behind a click, for whoever fixes it. */
  const Unread = ({ held, retry }) => h(ui.Stack, { gap: 2 }, h(ui.Failure, { message: held.problem, retry }),
    held.said ? h(ui.Disclosure, { title: "What the data said" }, ui.Caption(held.said)) : null);

  /** What the number is made of, by whichever of its parts the person picks. */
  function Parts({ businessId, state, metric }) {
    const choices = numbersSplits(metric, state.model.objects), [by, setBy] = React.useState(choices[0]?.id ?? null);
    React.useEffect(() => { if (by) void store.split(businessId, metric, by); }, [by, metric.key, state.window, state.splits.size]);
    if (!by) return null;
    const held = store.splitOf(businessId, metric, by), name = choices.find((choice) => choice.id === by)?.label ?? "";
    return h(ui.Stack, { gap: 3 },
      h(ui.Actions, null, ui.Strong("Split by"), choices.length > 1 ? h(ui.Pill, { label: "Split by", value: by, options: choices, onChange: setBy }) : ui.Strong(name.toLowerCase())),
      !held || held.reading ? h(ui.Skeleton, { layout: "list" })
        : held.problem ? h(Unread, { held, retry: () => void store.split(businessId, metric, by, { force: true }) })
        : !held.rows.length ? ui.Caption("Nothing was counted in this period.")
        : h(ui.BarList, { key: `${by} ${state.window}`, label: `${numbersName(metric)} by ${name.toLowerCase()}`, items: held.rows }),
      held?.cut ? ui.Caption("There are more than Black 4 can list here, so some are missing.") : null);
  }

  /** The value's card. Its words are the number's own name and what changed: what it counts is inside. */
  const tile = (state, metric, open) => {
    const held = valueOf(state, metric), standing = numbersStanding(metric), read = held && !held.reading && typeof held.value === "number";
    return h(ui.StatTile, { key: metric.key, label: numbersName(metric), value: read ? numbersShort(held.value, metric) : shown(held, metric), quiet: !read, trend: held?.points,
      note: held?.own, change: numbersChange(held, metric), status: standing.tone === "unknown" ? undefined : { tone: standing.tone, label: standing.label }, onOpen: () => open({ number: metric.key }) });
  };

  function List({ businessId, state, open, openTab }) {
    const [query, setQuery] = React.useState(""), [askingAll, setAskingAll] = React.useState(null);
    const { ready, waiting } = numbersSplit(state.model.metrics), questions = state.questions ?? [];
    const unconfirmed = permissions.dispute ? numbersUnconfirmed(state.model) : { things: [], numbers: [] };
    const confirmLabel = numbersUnconfirmedLabel(unconfirmed), confirmingAll = state.busy === "confirm-all";
    const asked = questions.filter((q) => q.state === "open"), answered = questions.filter((q) => q.state !== "open"), found = ready.filter((metric) => numbersMatch(metric, query));
    const unread = ready.filter((metric) => valueOf(state, metric)?.problem).length;
    // The numbers this business stands behind come first; the rest keep their order.
    found.sort((a, b) => (numbersStanding(b).tone === "good") - (numbersStanding(a).tone === "good"));
    const thing = (key) => state.model.objects.find((object) => object.key === key)?.plural?.toLowerCase() ?? String(key).replace(/_/g, " ");
    const missing = [...new Set(waiting.flatMap((metric) => metric.unbound_objects ?? []))].map(thing);
    const answeredRow = (q) => h(ui.SelectRow, { key: numbersQuestionId(q), title: q.question, subtitle: q.state === "waiting" ? "Answered. Black 4 hasn't applied it yet." : "Answered and applied", onOpen: () => open({ question: numbersQuestionId(q) }) });
    return h(ui.Stack, { gap: 4 },
      state.questionsError ? h(ui.Failure, { message: state.questionsError, retry: () => store.load(businessId, { force: true }) }) : null,
      ...(query ? [] : asked).map((q) => h(ui.Callout, { key: numbersQuestionId(q), eyebrow: "Only you can answer", title: q.question, detail: q.affects?.length ? `Changes ${numbersList(q.affects)}` : q.objectLabel, onOpen: () => open({ question: numbersQuestionId(q) }) })),
      ready.length ? h(ui.Stack, { gap: 2 }, h(Windows, { businessId, state }),
        ready.length > 8 ? h(ui.SearchField, { label: "Find a number", placeholder: "Find a number", value: query, onChange: setQuery }) : null) : null,
      unread ? h(ui.Failure, { message: unread === ready.length ? "Black 4 couldn't read these numbers." : `Black 4 couldn't read ${unread === 1 ? "one of these numbers" : `${unread} of these numbers`}.`, retry: () => void store.loadValues(businessId, { failed: "all" }) }) : null,
      found.length ? h(ui.CardGrid, { label: "Your numbers" }, ...found.map((metric) => tile(state, metric, open))) : ready.length ? ui.Caption(`No number matches “${query.trim()}”.`)
        : h(ui.EmptyState, { glyph: "database", title: "No numbers yet", frame: "none", description: "Black 4 starts counting once a connected tool's data has loaded.",
            action: openTab ? h(ui.Button, { variant: "prominent", onClick: () => openTab("tools", { businessId, params: {} }) }, "Open Tools") : undefined }),
      !query && confirmLabel ? (askingAll === state.model
        ? h(ui.Notice, { title: `Confirm ${confirmLabel} as right for this business?` },
            unconfirmed.things.length ? ui.Line(`Things: ${numbersList(unconfirmed.things.map((item) => item.plural || item.key), Infinity)}.`) : null,
            unconfirmed.numbers.length ? ui.Line(`Numbers: ${numbersList(unconfirmed.numbers.map(numbersName), Infinity)}.`) : null,
            ui.Line("Only numbers with a current match to your report are included. Review other numbers individually. Disputed definitions stay as they are."),
            h(ui.Actions, null,
              small(`Confirm ${confirmLabel}`, () => { setAskingAll(null); return store.confirmAll(businessId, askingAll); }, { variant: "prominent", disabled: !!state.busy, loading: confirmingAll }),
              small("Cancel", () => setAskingAll(null), { variant: "ghost", disabled: confirmingAll })))
        : h(ui.Actions, null, small(`Confirm all eligible · ${confirmLabel}`, () => setAskingAll(state.model), { disabled: !!state.busy, loading: confirmingAll }))) : null,
      waiting.length && !query ? h(ui.Disclosure, { title: `Waiting for data (${waiting.length})` }, h(ui.Stack, { gap: 2 },
        missing.length ? ui.Paragraph(`These need data that isn't loaded yet: ${numbersList(missing, 8)}.`) : null,
        h(ui.ListGroup, null, ...waiting.map((metric) => h(ui.SelectRow, { key: metric.key, quiet: true, title: numbersName(metric), subtitle: metric.description, onOpen: () => open({ number: metric.key }) }))))) : null,
      answered.length && !query ? h(ui.Disclosure, { title: `Your answers (${answered.length})` }, h(ui.ListGroup, null, ...answered.map(answeredRow))) : null);
  }

  /** One figure from the business's own report, for a month that's over, against Black 4's count of the same month. */
  function Compare({ businessId, state, metric, onDone, onDraft }) {
    const months = numbersMonths(), [report, setReport] = React.useState(""), [period, setPeriod] = React.useState(months[0].id), [figure, setFigure] = React.useState("");
    const busy = state.busy === `compare:${metric.key}`, theirs = numbersTyped(figure, metric), draft = !!report.trim() || !!figure.trim();
    React.useEffect(() => { onDraft(draft); return () => onDraft(false); }, [draft]);
    return h(ui.Stack, { gap: 2 },
      h(ui.TextField, { label: "Which report?", rows: 1, maxLength: 200, value: report, onChange: setReport, disabled: busy, placeholder: "Monthly finance report" }),
      h(ui.Group, null, h(ui.Row, { title: "Month", description: "A month that's already over.", trailing: h(ui.Pill, { label: "Month", value: period, options: months, onChange: setPeriod, disabled: busy }) })),
      h(ui.TextField, { label: "What does it say?", rows: 1, maxLength: 40, value: figure, onChange: setFigure, disabled: busy, placeholder: metric.format === "percent" ? "12.5%" : metric.format === "currency" ? "$81,250" : "412",
        error: figure.trim() && theirs === null ? "Type just the number." : undefined }),
      h(ui.Actions, null, small("Compare", async () => { if ((await store.compare(businessId, metric, { report, period, theirs })).ok) onDone(); }, { variant: "prominent", disabled: !report.trim() || theirs === null || !!state.busy, loading: busy }),
        small("Cancel", onDone, { variant: "ghost", disabled: busy })));
  }

  function NumberDetail({ businessId, state, metric, open, onDraft }) {
    const [note, setNote] = React.useState(null), [comparing, setComparing] = React.useState(false), proof = numbersProof(metric), held = valueOf(state, metric), standing = numbersStanding(metric), busy = state.busy === `status:${metric.key}`;
    const ready = numbersSplit([metric]).ready.length > 0, range = numbersRange(held?.from, held?.to);
    React.useEffect(() => { onDraft(!!note?.trim()); return () => onDraft(false); }, [!!note?.trim()]);
    const uses = (metric.objects ?? []).map((key) => state.model.objects.find((object) => object.key === key)?.plural).filter(Boolean);
    const facts = [
      ["What it counts", metric.description], ["How your business counts it", metric.counting_note], ["Counted from", permissions.records && numbersThings(metric, state.model.objects).length ? "" : numbersList(uses, 6)],
      ["Also called", numbersList(metric.synonyms ?? [], 6)],
    ].filter(([, text]) => text);
    const read = held && !held.reading, known = read && typeof held.value === "number", change = numbersChange(held, metric);
    const quiet = [range ? `${range}.` : held?.own ? `${held.own}, whatever period you pick.` : "", !read || held.problem ? "" : held.asOf ? `Data updated ${reviewsTabFormatAge(held.asOf)}.` : "Black 4 doesn't know how fresh this data is.",
      read && held.again ? "Checking for a newer count." : "",
      known && held.shaped && !change && !held.own ? numbersNoChange(held) : ""].filter(Boolean).join(" ");
    const say = standing.tone === "good" ? "Someone at your business said this is how you count it." : standing.tone === "bad" ? metric.dispute_note || "Agents that look it up see this." : "Is this how your business counts it?";
    return h(ui.Stack, { gap: 4 },
      ready ? h(ui.Stack, { gap: 4 }, h(Windows, { businessId, state }),
        h(ui.Figure, { value: shown(held, metric), unknown: !known, change: change ? { ...change, than: `${change.than} (${numbersText(change.before, metric)})` } : null,
          caption: !read || held.problem ? null : [held.value === null ? "Black 4 has no answer for this period, which isn't the same as zero." : "", quiet].filter(Boolean).join(" ") }),
        held?.problem ? h(Unread, { held, retry: () => void store.loadValues(businessId, { failed: "all" }) }) : null,
        known && !held.own ? h(ui.TrendChart, { label: `${numbersName(metric)} by day`, points: held.points ?? [], text: (value) => numbersText(value, metric), axis: (value) => numbersShort(value, metric, 1e4), table: "See every day", valueLabel: numbersName(metric) }) : null,
        known ? h(Parts, { businessId, state, metric }) : null,
        permissions.records ? h(rows.Things, { state, metric, open }) : null)
        : h(ui.Callout, { tone: "off", title: "This can't be counted yet", detail: "It needs data that isn't loaded." }),
      h(ui.Callout, { tone: standing.tone === "good" ? "good" : standing.tone === "bad" ? "bad" : "attention", title: standing.label, detail: say,
        action: permissions.dispute && standing.tone === "bad" ? small("It's fine now", () => store.settle(businessId, metric), { disabled: !!state.busy, loading: busy }) : undefined }),
      proof ? h(ui.Callout, { tone: proof.tone === "unknown" ? "off" : proof.tone, title: proof.title, detail: proof.text }) : null,
      note !== null || comparing || standing.tone === "bad" ? null : h(ui.Actions, null,
        permissions.dispute && (standing.tone !== "good" || (proof?.checkId && !metric.certification?.certified)) ? small("Yes, we count it this way", () => store.confirm(businessId, metric, proof?.checkId), { variant: "prominent", disabled: !!state.busy, loading: busy }) : null,
        permissions.answer && ready && !held?.own ? small("Compare with our report", () => setComparing(true), { disabled: !!state.busy }) : null,
        permissions.dispute ? small("This looks wrong", () => setNote(""), { variant: "ghost", disabled: !!state.busy }) : null),
      comparing ? h(Compare, { businessId, state, metric, onDraft, onDone: () => setComparing(false) }) : null,
      note === null || standing.tone === "bad" ? null : h(ui.Stack, { gap: 2 },
        h(ui.TextField, { label: "What looks wrong?", rows: 3, maxLength: 4000, value: note, onChange: setNote, disabled: busy, placeholder: "It should leave out refunded orders" }),
        h(ui.Actions, null, small("Mark as disputed", async () => { if ((await store.dispute(businessId, metric, note)).ok) setNote(null); }, { variant: "prominent", disabled: !note.trim() || !!state.busy, loading: busy }),
          small("Cancel", () => setNote(null), { variant: "ghost", disabled: busy }))),
      facts.length ? h(ui.Group, null, ...facts.map(([title, text]) => h(ui.Row, { key: title, title, description: text }))) : null);
  }

  function QuestionDetail({ businessId, state, question, open, onDraft }) {
    const [text, setText] = React.useState(""), busy = state.busy === `answer:${numbersQuestionId(question)}`;
    React.useEffect(() => { onDraft(!!text.trim()); return () => onDraft(false); }, [!!text.trim()]);
    const isOpen = question.state === "open", by = numbersWho(question.answeredBy);
    const facts = [[isOpen ? "Until you answer" : "Before your answer", question.assumed], ["Numbers this changes", numbersList(question.affects ?? [], 6)],
      ["Your answer", question.answer], ["Answered by", by && question.answeredAt ? `${by}, ${reviewsTabFormatAge(question.answeredAt)}` : by],
      ["What Black 4 did", question.state === "followed" ? question.followedNote || "Changed how it counts to match." : question.state === "waiting" ? "Not applied yet. An agent picks this up." : ""]].filter(([, value]) => value);
    const save = async () => { if ((await store.answer(businessId, question, text)).ok) { onDraft(false); open({ section: "numbers" }, { keep: true }); } };
    return h(ui.Stack, { gap: 4 }, ui.Question(question.question),
      h(ui.Group, null, ...facts.map(([title, value]) => h(ui.Row, { key: title, title, description: value }))),
      !isOpen ? null : permissions.answer ? h(ui.Stack, { gap: 2 },
        h(ui.TextField, { label: "Your answer", rows: 4, maxLength: 4000, value: text, onChange: setText, disabled: busy, placeholder: "In your own words" }),
        h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: !text.trim() || !!state.busy, loading: busy, onClick: save }, "Save answer")))
        : ui.Line("Your role can't answer this. Ask an admin at your company."));
  }

  const numberAt = (state, place) => (place.number ? state.model?.metrics.find((metric) => metric.key === place.number) : null);
  const questionAt = (state, place) => (place.question ? state.questions?.find((q) => numbersQuestionId(q) === place.question) : null);
  const titleOf = (businessId, place) => { const state = store.stateOf(businessId), metric = numberAt(state, place); return metric ? (place.records && permissions.records && rows.titleOf(businessId, state, place)) || numbersName(metric) : place.question ? questionAt(state, place)?.objectLabel ?? "Question" : "Number"; };

  function NumbersSection(props) {
    const { businessId, place, open } = props, state = store.stateOf(businessId);
    React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
    useWorkRefresh(React, () => store.open(businessId), [businessId]);
    const notice = state.notice, inside = !!(place.number || place.question), metric = numberAt(state, place), question = questionAt(state, place);
    return h(ui.Stack, { gap: 4 },
      !notice ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" }) : ui.Line(notice.text, { role: "status" }),
      state.error ? h(ui.Failure, { message: state.error, retry: () => store.load(businessId, { force: true }).then(() => store.loadValues(businessId)) }) : null,
      state.empty ? h(ui.EmptyState, { glyph: "database", title: "No numbers yet", description: "Black 4 starts counting once a connected tool's data has loaded.", frame: "none" })
        : !state.model ? (state.error ? null : h(ui.Skeleton, { layout: "list" }))
        : metric && place.records && permissions.records ? h(rows.RecordsView, { businessId, state, metric, place, open })
        : metric ? h(NumberDetail, { key: metric.key, ...props, state, metric })
        : question ? h(QuestionDetail, { key: place.question, ...props, state, question })
        : inside ? h(ui.EmptyState, { title: "This isn't here any more", frame: "none", action: small("All numbers", () => open({ section: "numbers" })) })
        : h(List, { ...props, state }));
  }
  /** One step back: a record to what it was opened from, a list to its number, a number to all of them. */
  function backOf(businessId, place) {
    const state = store.stateOf(businessId), metric = numberAt(state, place);
    if (!metric || !place.records || !permissions.records) return { label: "Numbers", to: { section: "numbers" } };
    if (!place.record) return { label: numbersName(metric), to: { number: place.number } };
    const via = place.via ?? [], to = via.length ? { number: place.number, ...via.at(-1), via: via.slice(0, -1) } : { number: place.number, records: place.records };
    return { label: rows.titleOf(businessId, state, to) ?? "Back", to };
  }
  /** The header above these screens names what they've read, so it has to follow them. */
  const useNumbers = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  return { NumbersSection, titleOf, backOf, useNumbers };
}
