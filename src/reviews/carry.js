// Who carries out approved work, and handing it to another agent. The approval stays as it was given: only whose list
// the work is on changes. Black 4 decides who may hand it on and to whom.

/** Whether an approval still has work to do: the only time who does it matters. */
const reviewStillRuns = (decision) => decision?.verdict === "approved" && !decision.withdrawn && ["pending", "in_progress", "blocked"].includes(decision.executionStatus ?? "pending");

/** How the agent that has it stands, in words a person would use. */
function reviewCarrierState(data, now = Date.now()) {
  const agent = data.executor ?? {}, job = data.standingJob ?? null;
  const seen = Date.parse(agent.lastCheckAt ?? "");
  const minutes = Math.max(0, Math.floor((now - seen) / 60_000));
  const ago = (count, word) => `${count} ${word}${count === 1 ? "" : "s"} ago`;
  const when = minutes < 1 ? "just now" : minutes < 60 ? ago(minutes, "minute") : minutes < 1440 ? ago(Math.floor(minutes / 60), "hour") : ago(Math.floor(minutes / 1440), "day");
  const last = Number.isFinite(seen) ? `Last checked Black 4 ${when}` : "";
  if (agent.state === "checking") return { tone: "good", label: "Picking up work", detail: last };
  if (agent.state === "unavailable") return { tone: "bad", label: "Not available", detail: last };
  if (job?.scheduled) return { tone: "moving", label: "Runs on a schedule", detail: `${job.jobName}${job.scheduleSummary ? `, ${job.scheduleSummary}` : ""}` };
  return { tone: "attention", label: "Hasn't checked lately", detail: last || "Black 4 has no record of it checking for work" };
}

/** Reads and changes who carries each review out. Kept for this sign-in only. */
function reviewCarry(call) {
  let held = new Map(); // `${businessId}/${assetId}` -> { data, loading, error, saving, problem, handed }
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const EMPTY = Object.freeze({ data: null, loading: false, error: null, saving: false, problem: "", handed: "" });
  const keyOf = (review) => `${review.businessId}/${review.assetId}`;
  const state = (review) => held.get(keyOf(review)) ?? EMPTY;
  const read = async (review) => {
    const mine = held, key = keyOf(review);
    if (state(review).loading) return;
    const set = (patch) => { if (mine === held) { held.set(key, { ...state(review), ...patch }); emit(); } };
    set({ loading: true, error: null });
    try {
      const answer = readAnswer(await call("get_review_follow_through", { businessId: review.businessId, assetId: review.assetId }));
      const data = answer?.data ?? answer;
      if (data?.assetId !== review.assetId || !data.executor || !Array.isArray(data.targets) || !Number.isInteger(data.revision)) throw new Error("Black 4 sent an answer Reviews can't read.");
      set({ data, loading: false });
    } catch (error) { set({ loading: false, error }); }
  };
  /** `target`: one of the answer's own, or `{ name }` typed by the person. */
  const hand = async (review, target, reason = "") => {
    const mine = held, key = keyOf(review), before = state(review), name = String(target?.name ?? "").trim();
    if (before.saving || !before.data || !name) return false;
    const set = (patch) => { if (mine === held) { held.set(key, { ...state(review), ...patch }); emit(); } };
    set({ saving: true, problem: "", handed: "" });
    try {
      const answer = readAnswer(await call("hand_off_review", { businessId: review.businessId, assetId: review.assetId, executor: name, expectedRevision: before.data.revision,
        ...(target.deploymentId ? { executorDeploymentId: target.deploymentId } : target.actorId ? { executorActorId: target.actorId } : { notChecking: true }),
        reason: reason.trim() || "Handed off by a person in Buzz" }));
      const saved = answer?.data ?? answer;
      if (saved?.assetId !== review.assetId || saved.executor !== name) throw new Error("Black 4 didn't confirm who has this now. Check again before relying on it.");
      set({ saving: false, handed: name });
      await read(review);
      return true;
    } catch (error) {
      set({ saving: false, problem: String(error?.message ?? error).slice(0, 300) });
      // Someone else may have moved it: what is on screen must be what is true.
      await read(review);
      return false;
    }
  };
  return { state, read, hand, reset() { held = new Map(); emit(); }, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
}

/** "Who does this next", under an approval with work still to do. */
function reviewCarryScreens(React, carry, { ui, onHanded }) {
  const h = React.createElement;
  const OTHER = "other";

  function Body({ review }) {
    const [, setTick] = React.useState(0);
    const [changing, setChanging] = React.useState(false);
    const [target, setTarget] = React.useState("");
    const [name, setName] = React.useState("");
    const [why, setWhy] = React.useState("");
    React.useEffect(() => carry.subscribe(() => setTick((n) => n + 1)), []);
    React.useEffect(() => { void carry.read(review); }, [review.businessId, review.assetId]);
    const { data, error, saving, problem, handed } = carry.state(review);
    if (!data) return error ? h(ui.Failure, { message: "Could not load who does this next.", retry: () => void carry.read(review), retryLabel: "Try again" }) : h(ui.Skeleton, { layout: "list" });
    const stands = reviewCarrierState(data);
    const targets = data.targets.filter((one) => !(one.name === data.executor.agent && one.actorId === data.executor.actorId));
    const chosen = targets.find((one) => one.id === target) ?? null;
    const typing = !targets.length || target === OTHER;
    const pick = chosen ?? (typing && name.trim() ? { name } : null);
    const close = () => { setChanging(false); setTarget(""); setName(""); setWhy(""); };
    const send = () => { if (pick && !saving) void carry.hand(review, pick, why).then((ok) => { if (ok) { close(); onHanded?.(); } }); };
    const handoffs = Array.isArray(data.handoffs) ? data.handoffs : [];
    const attempts = Array.isArray(data.attempts) ? data.attempts : [];
    const withdrawals = Array.isArray(data.withdrawals) ? data.withdrawals : [];
    const historyCount = handoffs.length + attempts.length + withdrawals.length;
    const scheduleTiming = data.standingJob
      ? [
          data.standingJob.lastRunAt ? `Last run ${workAgo(data.standingJob.lastRunAt) || data.standingJob.lastRunAt}` : null,
          data.standingJob.nextRunAt ? `Next run ${workAgo(data.standingJob.nextRunAt) || data.standingJob.nextRunAt}` : null,
        ].filter(Boolean).join(" · ")
      : "";
    return h(ui.Stack, { gap: 3 },
      h(ui.Stack, { gap: 1 },
        h(ui.Actions, null, ui.Strong(data.executor.agent || "The agent that prepared it"), h(ui.SignalPill, { tone: stands.tone }, stands.label)),
        stands.detail ? ui.Caption(stands.detail) : null,
        scheduleTiming ? ui.Caption(scheduleTiming) : null,
        data.guidance ? ui.Caption(data.guidance) : null),
      handed && !changing ? h(ui.QuietLine, { glyph: "circleCheck" }, `Handed to ${handed}. It starts the next time it checks Black 4.`) : null,
      data.canClaim && !changing ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => setChanging(true) }, "Hand to another agent")) : null,
      problem ? ui.ErrorLine(problem) : null,
      changing ? h(ui.Stack, { gap: 3 },
        targets.length ? h(ui.Pill, { label: "Agent", placeholder: "Choose an agent", value: target, disabled: saving, onChange: setTarget,
          options: [...targets.map((one) => ({ id: one.id, label: one.name, detail: "Checking for work now" })), { id: OTHER, label: "Another agent…" }] }) : null,
        typing ? h(ui.TextField, { label: "Agent's name", rows: 1, maxLength: 200, value: name, disabled: saving, onChange: setName, description: "Exactly as it signs in to Black 4. It starts the next time it checks." }) : null,
        h(ui.TextField, { label: "Why", optional: true, rows: 2, maxLength: 1000, value: why, disabled: saving, onChange: setWhy }),
        ui.Caption("The approval stays as it is. The agent checks what was already done before it carries on."),
        h(ui.Actions, null,
          h(ui.Button, { key: "send", variant: "brand", disabled: !pick, loading: saving, onClick: send }, pick ? `Hand to ${pick.name.trim()}` : "Hand it over"),
          h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: close }, "Cancel"))) : null,
      historyCount ? h(ui.Disclosure, {
        title: "Follow-through history",
        summary: [
          handoffs.length ? `${handoffs.length} ${handoffs.length === 1 ? "handoff" : "handoffs"}` : null,
          attempts.length ? `${attempts.length} ${attempts.length === 1 ? "attempt" : "attempts"}` : null,
          withdrawals.length ? `${withdrawals.length} ${withdrawals.length === 1 ? "withdrawal" : "withdrawals"}` : null,
        ].filter(Boolean).join(" · "),
      }, h(ui.Stack, { gap: 2 },
        handoffs.length ? h(ui.Group, null, ...handoffs.map((hRow, i) => h(ui.Row, {
          key: `h-${hRow.revision ?? i}`,
          title: `Handed to ${hRow.executor}`,
          description: [hRow.reason, hRow.at ? (workAgo(hRow.at) || hRow.at) : null].filter(Boolean).join(" · "),
        }))) : null,
        attempts.length ? h(ui.Group, null, ...attempts.map((aRow, i) => h(ui.Row, {
          key: `a-${aRow.decision_id ?? i}`,
          title: `Provider attempt: ${aRow.status}`,
          description: [aRow.provider_request_id ? `Request ${aRow.provider_request_id}` : null, aRow.completed_at ? (workAgo(aRow.completed_at) || aRow.completed_at) : null].filter(Boolean).join(" · ") || undefined,
        }))) : null,
        withdrawals.length ? h(ui.Group, null, ...withdrawals.map((wRow, i) => h(ui.Row, {
          key: `w-${wRow.item_key ?? i}-${wRow.version ?? i}`,
          title: `Withdrawn: ${wRow.item_key} (v${wRow.version})`,
          description: [wRow.reason, wRow.withdrawn_at ? (workAgo(wRow.withdrawn_at) || wRow.withdrawn_at) : null].filter(Boolean).join(" · "),
        }))) : null)) : null);
  }

  /** `stuck`: nobody is doing it, so it opens by itself, or says so on its line where opening would take the work's room (`open` false). */
  function Carrier({ review, decision, stuck = false, open = true }) {
    if (!reviewStillRuns(decision)) return null;
    return h(ui.Disclosure, { key: "carrier", title: "Who does this next", glyph: "people", defaultOpen: stuck && open, summary: stuck ? "Not finished yet" : undefined }, h(Body, { key: `${review.businessId}/${review.assetId}`, review }));
  }
  return { Carrier };
}
