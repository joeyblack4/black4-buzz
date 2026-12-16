// ---- Black 4 Data, Numbers: what is this number, and can I rely on it? ---------
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function numbersScreens(React, store, { permissions = { view: false, answer: false, dispute: false } } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const valueOf = (state, metric) => state.values.get(state.window)?.get(metric.key);
  const shown = (held, metric) => (!held || held.reading ? "…" : held.problem ? "Couldn't read" : numbersText(held.value, metric));
  const Windows = ({ businessId, state }) => h(ui.Tabs, { label: "Period", variant: "segmented", value: state.window, items: NUMBERS_WINDOWS.map(([value, label]) => ({ value, label })), onChange: (window) => void store.setWindow(businessId, window) });

  function List({ businessId, state, open, openTab }) {
    const [query, setQuery] = React.useState("");
    const { ready, waiting } = numbersSplit(state.model.metrics), questions = state.questions ?? [];
    const asked = questions.filter((q) => q.state === "open"), answered = questions.filter((q) => q.state !== "open"), found = ready.filter((metric) => numbersMatch(metric, query));
    const thing = (key) => state.model.objects.find((object) => object.key === key)?.plural?.toLowerCase() ?? String(key).replace(/_/g, " ");
    const missing = [...new Set(waiting.flatMap((metric) => metric.unbound_objects ?? []))].map(thing);
    const questionRow = (q) => h(ui.SelectRow, { key: numbersQuestionId(q), title: q.question,
      subtitle: q.state === "open" ? (q.affects?.length ? `Changes ${numbersList(q.affects)}` : q.objectLabel) : q.state === "waiting" ? "Answered. Black 4 hasn't applied it yet." : "Answered and applied", onOpen: () => open({ question: numbersQuestionId(q) }) });
    return h(ui.Stack, { gap: 4 },
      state.questionsError ? h(ui.Failure, { message: state.questionsError, retry: () => store.load(businessId, { force: true }) }) : null,
      asked.length && !query ? h(ui.ListGroup, { label: "Only you can answer", count: asked.length, tone: "attention" }, ...asked.map(questionRow)) : null,
      ready.length ? h(ui.Stack, { gap: 2 }, h(Windows, { businessId, state }),
        ready.length > 8 ? h(ui.SearchField, { label: "Find a number", placeholder: "Find a number", value: query, onChange: setQuery }) : null) : null,
      found.length ? h(ui.ListGroup, { label: "Your numbers", count: found.length }, ...found.map((metric) => {
        const standing = numbersStanding(metric);
        return h(ui.SelectRow, { key: metric.key, title: numbersName(metric), meta: shown(valueOf(state, metric), metric), subtitle: metric.description,
          chips: standing.tone === "unknown" ? undefined : [{ label: standing.label }], onOpen: () => open({ number: metric.key }) });
      })) : ready.length ? ui.Caption(`No number matches “${query.trim()}”.`)
        : h(ui.EmptyState, { glyph: "database", title: "No numbers yet", frame: "none", description: "Black 4 starts counting once a connected tool's data has loaded.",
            action: openTab ? h(ui.Button, { variant: "prominent", onClick: () => openTab("tools", { businessId, params: {} }) }, "Open Tools") : undefined }),
      waiting.length && !query ? h(ui.Disclosure, { title: `Waiting for data (${waiting.length})` }, h(ui.Stack, { gap: 2 },
        missing.length ? ui.Paragraph(`These need data that isn't loaded yet: ${numbersList(missing, 8)}.`) : null,
        h(ui.ListGroup, null, ...waiting.map((metric) => h(ui.SelectRow, { key: metric.key, quiet: true, title: numbersName(metric), subtitle: metric.description, onOpen: () => open({ number: metric.key }) }))))) : null,
      answered.length && !query ? h(ui.Disclosure, { title: `Your answers (${answered.length})` }, h(ui.ListGroup, null, ...answered.map(questionRow))) : null);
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

  function NumberDetail({ businessId, state, metric, onDraft }) {
    const [note, setNote] = React.useState(null), [comparing, setComparing] = React.useState(false), proof = numbersProof(metric), held = valueOf(state, metric), standing = numbersStanding(metric), busy = state.busy === `status:${metric.key}`;
    const ready = numbersSplit([metric]).ready.length > 0, range = numbersRange(held?.from, held?.to);
    React.useEffect(() => { onDraft(!!note?.trim()); return () => onDraft(false); }, [!!note?.trim()]);
    const uses = (metric.objects ?? []).map((key) => state.model.objects.find((object) => object.key === key)?.plural).filter(Boolean);
    const facts = [
      ["What it counts", metric.description], ["How your business counts it", metric.counting_note], ["Counted from", numbersList(uses, 6)],
      ["Also called", numbersList(metric.synonyms ?? [], 6)], ["Why it's disputed", metric.verified_status === "disputed" ? metric.dispute_note : ""],
    ].filter(([, text]) => text);
    return h(ui.Stack, { gap: 4 },
      ready ? h(ui.Stack, { gap: 2 }, h(Windows, { businessId, state }), ui.Question(shown(held, metric)),
        held && !held.reading ? ui.Line(held.problem ? held.problem : [held.value === null ? "Black 4 has no answer for this period, which isn't the same as zero." : "", range ? `${range}.` : "", held.asOf ? `Data updated ${reviewsTabFormatAge(held.asOf)}.` : "Black 4 doesn't know how fresh this data is."].filter(Boolean).join(" ")) : null)
        : ui.Paragraph("This can't be counted yet. It needs data that isn't loaded."),
      h(ui.Group, null, ...facts.map(([title, text]) => h(ui.Row, { key: title, title, description: text }))),
      h(ui.Group, null, h(ui.Row, { title: standing.label, description: standing.tone === "good" ? "Someone said this is how your business counts it." : standing.tone === "bad" ? "Agents that look it up see this, with the reason." : "Nobody has said yet whether this is how your business counts it.",
        trailing: permissions.dispute && standing.tone === "bad" ? small("It's fine now", () => store.settle(businessId, metric), { disabled: !!state.busy, loading: busy }) : undefined }),
        proof ? h(ui.Row, { title: proof.title, description: proof.text }) : null),
      note !== null || comparing || standing.tone === "bad" ? null : h(ui.Actions, null,
        permissions.dispute && (standing.tone !== "good" || (proof?.checkId && !metric.certification?.certified)) ? small("Yes, we count it this way", () => store.confirm(businessId, metric, proof?.checkId), { variant: "prominent", disabled: !!state.busy, loading: busy }) : null,
        permissions.answer && ready ? small("Compare with our report", () => setComparing(true), { disabled: !!state.busy }) : null,
        permissions.dispute ? small("This looks wrong", () => setNote(""), { variant: "ghost", disabled: !!state.busy }) : null),
      comparing ? h(Compare, { businessId, state, metric, onDraft, onDone: () => setComparing(false) }) : null,
      note === null || standing.tone === "bad" ? null : h(ui.Stack, { gap: 2 },
        h(ui.TextField, { label: "What looks wrong?", rows: 3, maxLength: 4000, value: note, onChange: setNote, disabled: busy, placeholder: "It should leave out refunded orders" }),
        h(ui.Actions, null, small("Mark as disputed", async () => { if ((await store.dispute(businessId, metric, note)).ok) setNote(null); }, { variant: "prominent", disabled: !note.trim() || !!state.busy, loading: busy }),
          small("Cancel", () => setNote(null), { variant: "ghost", disabled: busy }))));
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
  const titleOf = (businessId, place) => { const state = store.stateOf(businessId), metric = numberAt(state, place); return metric ? numbersName(metric) : place.question ? questionAt(state, place)?.objectLabel ?? "Question" : "Number"; };

  function NumbersSection(props) {
    const { businessId, place, open } = props, state = store.stateOf(businessId);
    React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
    React.useEffect(() => { void store.load(businessId).then(() => store.loadValues(businessId)); }, [businessId]);
    const notice = state.notice, inside = !!(place.number || place.question), metric = numberAt(state, place), question = questionAt(state, place);
    return h(ui.Stack, { gap: 4 },
      !notice ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" }) : ui.Line(notice.text, { role: "status" }),
      state.error ? h(ui.Failure, { message: state.error, retry: () => store.load(businessId, { force: true }).then(() => store.loadValues(businessId)) }) : null,
      state.empty ? h(ui.EmptyState, { glyph: "database", title: "No numbers yet", description: "Black 4 starts counting once a connected tool's data has loaded.", frame: "none" })
        : !state.model ? (state.error ? null : h(ui.Skeleton, { layout: "list" }))
        : metric ? h(NumberDetail, { key: metric.key, ...props, state, metric })
        : question ? h(QuestionDetail, { key: place.question, ...props, state, question })
        : inside ? h(ui.EmptyState, { title: "This isn't here any more", frame: "none", action: small("All numbers", () => open({ section: "numbers" })) })
        : h(List, { ...props, state }));
  }
  return { NumbersSection, titleOf };
}
