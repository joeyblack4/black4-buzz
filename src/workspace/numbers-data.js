// ---- Black 4 Data, Numbers: definitions, values and the business's answers -----
// Every read and change is Platform Control's, under the signed-in person.

const NUMBERS_AT_ONCE = 4;
// What's on screen is read again once it's this old, or this soon after a failed read.
const NUMBERS_OLD_MS = 30 * 60_000, NUMBERS_RETRY_MS = 60_000;
// Black 4 answers at once with its last answer and may still be counting a newer one: ask again for it, a few times at most.
const NUMBERS_AGAIN_MS = 4_000, NUMBERS_AGAIN = 5;

function numbersStore(call, { now = () => Date.now(), wait = (ms) => new Promise((done) => { const timer = setTimeout(done, ms); timer.unref?.(); }) } = {}) {
  let revision = 0;
  const listeners = new Set(), businesses = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) businesses.set(businessId, { model: null, error: null, empty: false, questions: null, questionsError: null, reading: 0, readAt: -Infinity, window: "last_30_days", values: new Map(), valuesAt: new Map(), splits: new Map(), records: new Map(), busy: null, notice: null });
    return businesses.get(businessId);
  };
  const ask = async (name, args) => panelUnwrap(await call(name, args));

  /** Reads what the numbers mean and the open questions. Only the newest read counts. */
  async function load(businessId, { force = false } = {}) {
    const s = stateOf(businessId);
    if (!force && (s.model || s.loading)) return s.loading;
    const read = ++s.reading;
    s.loading = (async () => {
      const [model, asked] = await Promise.allSettled([ask("inspect_warehouse", { businessId, operation: "semantics" }), ask("get_glossary_questions", { businessId })]);
      if (read !== s.reading) return;
      const result = model.value?.result;
      if (Array.isArray(result?.metrics) && Array.isArray(result.objects)) { s.model = result; s.splits.clear(); s.records.clear(); s.error = null; s.empty = false; }
      else if ((model.reason?.serverCode ?? model.reason?.code) === "warehouse_not_provisioned") { s.empty = true; s.error = null; }
      else s.error = model.reason ? dataProblem(model.reason) : "Black 4 couldn't read what this business's numbers mean. Try again.";
      if (Array.isArray(asked.value?.questions)) { s.questions = asked.value.questions; s.questionsError = null; }
      else if (!s.empty) s.questionsError = "Black 4 couldn't check for questions.";
      s.readAt = now(); s.loading = null; emit();
    })();
    emit();
    return s.loading;
  }

  /** For a screen someone is looking at: reads what isn't known yet, and again what has grown old. Safe to call often. */
  async function open(businessId) {
    const s = stateOf(businessId);
    if (s.loading) await s.loading;
    else if (now() - s.readAt >= (s.error ? NUMBERS_RETRY_MS : NUMBERS_OLD_MS)) await load(businessId, { force: true });
    if (!s.error) await loadValues(businessId);
  }

  /** Values for one period, a few reads at a time so each number shows as soon as it's known.
   * If a group is refused its numbers are read one by one: one broken definition never hides the rest.
   * Read again, a figure stays on screen until its newer one is known. */
  async function loadValues(businessId, { force = false } = {}) {
    const s = stateOf(businessId), window = s.window, had = s.values.get(window);
    if (!s.model || (had && !force && now() - s.valuesAt.get(window) < NUMBERS_OLD_MS)) return;
    const held = new Map(); s.values.set(window, held); s.valuesAt.set(window, now());
    const current = () => s.values.get(window) === held;
    const queue = numbersReads(s.model.metrics), shapes = [], old = new Set();
    for (const key of queue.flat()) { const last = had?.get(key); held.set(key, last && !last.reading && !last.problem ? last : { reading: true }); }
    emit();
    /** A group's total. True when Black 4 is still counting a newer one. */
    const total = async (keys) => {
      const answer = await ask("query_metric", { businessId, name: keys[0], ...(keys.length > 1 ? { also: keys.slice(1) } : {}), window, grain: "total" });
      for (const [key, value] of numbersFrom(keys, answer)) {
        const last = held.get(key), same = last?.shaped && last.from === value.from && last.to === value.to;
        held.set(key, same ? { ...last, ...value } : value);
      }
      return numbersAgain(answer);
    };
    const work = async () => {
      for (let keys = queue.shift(); keys && current(); keys = queue.shift()) {
        try {
          if (await total(keys)) old.add(keys);
          shapes.push(keys);
        } catch (error) {
          if (keys.length > 1) queue.push(...keys.map((key) => [key]));
          else held.set(keys[0], { value: null, problem: dataProblem(error) });
        }
        if (current()) emit();
      }
    };
    // A group refused at the end goes back on the queue, so a worker that found it empty looks again.
    while (queue.length && current()) await Promise.all(Array.from({ length: NUMBERS_AT_ONCE }, work));
    // Every value is on screen before any of them gets its change and its shape.
    const draw = async () => { for (let keys = shapes.shift(); keys && current(); keys = shapes.shift()) { if (await shape(businessId, keys, held)) old.add(keys); if (current()) emit(); } };
    await Promise.all(Array.from({ length: NUMBERS_AT_ONCE }, draw));
    for (let turn = 0; old.size && turn < NUMBERS_AGAIN; turn += 1) {
      await wait(NUMBERS_AGAIN_MS);
      if (!current()) return;
      const groups = [...old]; old.clear();
      const again = async () => { for (let keys = groups.shift(); keys && current(); keys = groups.shift()) {
        // A read that fails now leaves the answer it already has.
        try { const later = await total(keys); if (await shape(businessId, keys, held) || later) old.add(keys); } catch { old.add(keys); }
        if (current()) emit();
      } };
      await Promise.all(Array.from({ length: NUMBERS_AT_ONCE }, again));
    }
    // Still being counted after all that: the figure and its date stand, and the next look asks again.
    if (old.size && current()) { for (const key of [...old].flat()) held.set(key, { ...held.get(key), again: false }); emit(); }
  }

  /** One number for the period on screen, split by one thing. Kept until what the numbers mean is read again. */
  const splitKey = (s, metric, by) => `${s.window} ${metric.key} ${by}`;
  async function split(businessId, metric, by, { force = false } = {}) {
    const s = stateOf(businessId), key = splitKey(s, metric, by), splits = s.splits, window = s.window;
    if (splits.has(key) && !force) return;
    let held = { reading: true };
    splits.set(key, held); emit();
    const current = () => splits.get(key) === held, done = (value) => { if (current()) { splits.set(key, held = value); emit(); } };
    for (let turn = 0; turn <= NUMBERS_AGAIN && current(); turn += 1) {
      let answer;
      try { answer = await ask("query_metric", { businessId, name: metric.key, window, grain: "total", by: [by] }); }
      catch (error) { if (!held.rows) done({ problem: dataProblem(error) }); return; }
      const rows = numbersParts(by, answer, metric);
      done(rows ? { rows, cut: answer.result.truncated === true } : { problem: "Black 4 sent an answer this screen can't read." });
      if (!rows || !numbersAgain(answer)) return;
      await wait(NUMBERS_AGAIN_MS);
    }
  }

  /** Reads once and keeps it until what the numbers mean is read again. */
  async function keep(businessId, key, args, shape, force) {
    const { records } = stateOf(businessId);
    if (records.has(key) && !force) return;
    const held = { reading: true }, done = (value) => { if (records.get(key) === held) { records.set(key, value); emit(); } };
    records.set(key, held); emit();
    try { done(shape((await ask("inspect_warehouse", { businessId, ...args }))?.result) ?? { problem: "Black 4 sent an answer this screen can't read." }); }
    catch (error) { done({ problem: dataProblem(error) }); }
  }
  /** The newest rows of one kind in a period; with a number, only the ones it counts. Full means there may be more. */
  const rowsKey = (object, window, metric) => JSON.stringify([object, window, metric ?? ""]);
  const records = (businessId, object, window, metric, { force = false } = {}) => keep(businessId, rowsKey(object, window, metric), { operation: "object_rows", object, window, limit: NUMBERS_RECORDS_LIMIT, ...(metric ? { definitionKey: metric } : {}) },
    (answer) => Array.isArray(answer?.rows) ? { rows: answer.rows, cut: answer.truncated === true || answer.rows.length >= NUMBERS_RECORDS_LIMIT } : null, force);
  const record = (businessId, object, recordKey, { force = false } = {}) => keep(businessId, `${object} = ${recordKey}`, { operation: "object_record", object, recordKey },
    (answer) => answer && "record" in answer ? { record: answer.record, linked: answer.linked ?? [] } : null, force);

  /** The period before, and each day of both, for numbers already read. Extra to the value: if it's refused the value stands alone.
   * True when Black 4 is still counting a newer answer to either. */
  async function shape(businessId, keys, held) {
    const { from, to } = held.get(keys[0]), before = numbersBefore(from, to);
    const read = (window, grain) => ask("query_metric", { businessId, name: keys[0], ...(keys.length > 1 ? { also: keys.slice(1) } : {}), window, grain });
    const [earlier, daily] = before ? await Promise.allSettled([read(`${before.from}..${before.to}`, "total"), read(`${before.from}..${to}`, "day")]) : [];
    const was = new Map(earlier?.value ? numbersFrom(keys, earlier.value) : []), days = new Map(daily?.value ? numbersDaily(keys, daily.value, from, to) : []);
    for (const key of keys) held.set(key, { ...held.get(key), before: was.get(key)?.value ?? null, since: days.get(key)?.since ?? null, points: days.get(key)?.points ?? [], shaped: true });
    return numbersAgain(earlier?.value) || numbersAgain(daily?.value);
  }

  /** One change at a time. The list is read again afterwards, so the screen shows what is true. */
  async function change(businessId, key, run) {
    const s = stateOf(businessId);
    if (s.busy) return { ok: false };
    s.busy = key; s.notice = null; emit();
    try { await run(s); await load(businessId, { force: true }); return { ok: true }; }
    catch (error) { s.notice = { tone: "problem", text: dataProblem(error) }; return { ok: false, error }; }
    finally { s.busy = null; emit(); }
  }

  return {
    stateOf, load, loadValues, open, split, records, record,
    recordsOf: (businessId, object, window, metric) => stateOf(businessId).records.get(rowsKey(object, window, metric)) ?? null,
    recordOf: (businessId, object, recordKey) => stateOf(businessId).records.get(`${object} = ${recordKey}`) ?? null,
    splitOf: (businessId, metric, by) => { const s = stateOf(businessId); return s.splits.get(splitKey(s, metric, by)) ?? null; },
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    setWindow(businessId, window) { stateOf(businessId).window = window; emit(); return loadValues(businessId); },
    answer: (businessId, question, text) => change(businessId, `answer:${numbersQuestionId(question)}`, async (s) => {
      await ask("answer_glossary_question", { businessId, object: question.object, questionId: question.questionId, answer: text.trim() });
      s.notice = { tone: "done", text: "Answer saved. Black 4 will change how it counts to match, or say why nothing needs to change." };
    }),
    dispute: (businessId, metric, note) => change(businessId, `status:${metric.key}`, async (s) => {
      await ask("set_warehouse_definition_status", { businessId, kind: "metric", key: metric.key, status: "disputed", note: note.trim() });
      s.notice = { tone: "done", text: `${numbersName(metric)} is marked as disputed. Agents that look it up see that, and why.` };
    }),
    /** The person's own word that this is how their business counts it. `checkId`: the comparison that proves it. */
    confirm: (businessId, metric, checkId = null) => change(businessId, `status:${metric.key}`, async (s) => {
      await ask("confirm_warehouse_definition", { businessId, kind: "metric", key: metric.key, ...(checkId ? { checkId } : {}) });
      s.notice = { tone: "done", text: `${numbersName(metric)} is confirmed. Agents that look it up see that your business counts it this way.` };
    }),
    /** Black 4 counts the same month and compares. Nothing is confirmed by it. */
    compare: (businessId, metric, { report, period, theirs }) => change(businessId, `compare:${metric.key}`, async () => {
      await ask("record_metric_check", { businessId, name: metric.key, period, theirs, report: report.trim() });
    }),
    settle: (businessId, metric) => change(businessId, `status:${metric.key}`, async (s) => {
      await ask("set_warehouse_definition_status", { businessId, kind: "metric", key: metric.key, status: "needs_review" });
      s.notice = { tone: "done", text: `${numbersName(metric)} is no longer disputed.` };
    }),
  };
}
