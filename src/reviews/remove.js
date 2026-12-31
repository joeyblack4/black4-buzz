// Taking approved work off Not finished when nobody wants it any more. The approval and what an agent reported stay on
// record under Decided; only the work left to do ends, for good. Black 4 decides who may, and refuses one being run now.

/** Only work Black 4 says was never sent (`attempt` null). A change that ran, or may have run, still owes a report on what
 * is live; an answer that doesn't say counts as that. Black 4 checks again when it is removed. */
const reviewRemovable = (entry) => entry.attempt === null;

/** `store.withdraw` takes them off; `refresh` then reads what comes next in the list. */
function reviewRemoval(React, store, { ui, refresh }) {
  const h = React.createElement;
  /** `entries`: what Not finished shows. Gives the boxes to draw and the bar for what is ticked. */
  return function useRemoval(entries, { onRemoved } = {}) {
    const [picked, setPicked] = React.useState(() => new Map()); // id -> the version that was on screen when it was ticked
    const [step, setStep] = React.useState(null); // null, "confirm" or "sending"
    const [failed, setFailed] = React.useState(null); // { left, why }
    const chosen = entries.filter((entry) => reviewRemovable(entry) && picked.has(entry.id) && picked.get(entry.id) === entry.version);
    const busy = step === "sending";
    const clear = () => { if (!busy) { setPicked(new Map()); setStep(null); setFailed(null); } };
    const pick = (entry, on) => { if (busy) return; setStep(null); setFailed(null); setPicked((now) => { const next = new Map(now); if (on) next.set(entry.id, entry.version); else next.delete(entry.id); return next; }); };
    const pickAll = (some) => { if (busy) return; setStep(null); setFailed(null); setPicked((now) => new Map([...now, ...some.filter(reviewRemovable).map((entry) => [entry.id, entry.version])])); };
    const send = async () => {
      if (busy || !chosen.length) return;
      setStep("sending"); setFailed(null);
      const done = await store.withdraw(chosen);
      if (!done) return; // signed out, or another account
      const { gone, left } = done;
      if (gone.length) { onRemoved?.(gone); refresh(); }
      // What couldn't go stays ticked, so trying again is one press.
      setPicked(new Map(left.map(({ entry }) => [entry.id, entry.version])));
      setFailed(left.length ? { left: left.length, why: left[0].why } : null);
      setStep(null);
    };
    const count = chosen.length;
    // Started is an agent's word: Black 4 has no record of what it did, so the person hears that before removing.
    const started = chosen.filter((entry) => entry.status === "in_progress").length;
    const startedSays = !started ? "" : count === 1 ? " An agent had started it, so some of it may already be live." : ` An agent had started ${started} of them, so some of that may already be live.`;
    const bar = !count ? null
      : step ? h(ui.DecisionBar, { stacked: true, status: ui.Line(busy ? `Removing ${count}…` : `Remove ${count === 1 ? `“${chosen[0].title}”` : `these ${count}`}? No agent will do ${count === 1 ? "it" : "them"}, and you can't undo this.${startedSays} The approval stays on record under Decided.`) },
        h(ui.Actions, null,
          h(ui.Button, { key: "remove", variant: "destructive", loading: busy, onClick: () => void send() }, `Remove ${count}`),
          h(ui.Button, { key: "cancel", variant: "outline", disabled: busy, onClick: () => setStep(null) }, "Cancel")))
      : h(ui.DecisionBar, { status: ui.Strong(count === 1 ? `Selected · ${chosen[0].title}` : `${count} selected`), notice: failed ? ui.Alert(`${failed.left} couldn't be removed. ${failed.why}`) : null },
        h(ui.Actions, null,
          h(ui.Button, { key: "ask", variant: "outline", shape: "capsule", onClick: () => { setFailed(null); setStep("confirm"); } }, `Remove ${count}`),
          h(ui.Button, { key: "clear", variant: "ghost", shape: "capsule", onClick: clear }, "Clear")));
    return { can: reviewRemovable, ticked: new Set(chosen.map((entry) => entry.id)), pick, pickAll, clear, bar };
  };
}
