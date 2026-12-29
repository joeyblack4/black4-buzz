// ---- Google's question, in the chat where the agent met it ----------------------------
// Google asks the person before an agent reads or changes some things. The agent posts a
// link to the question, and nobody goes to a website for that, so the question is drawn
// under that message with Google's own choices, for the one person it is for. An answer
// wakes the agent that posted it, the way a review decision does. The wake is only a nudge:
// the agent makes its call again, and Black 4 says what the person answered.

const GOOGLE_ASK_LINK = /https:\/\/app\.black4\.ai\/profile\?ask=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})#google-asks/g;
const GOOGLE_ASK_PLACES = 200;
/** The questions a message links to, at most five, or none. */
export function googleAsksIn(text) {
  if (typeof text !== "string" || !text.includes("https://app.black4.ai/profile?ask=")) return [];
  return [...new Set([...text.matchAll(GOOGLE_ASK_LINK)].map(([, id]) => id))].slice(0, 5);
}
/** The question a link names, or null: exactly the link Black 4 gives agents, and nothing else. */
export function googleAskOf(url) {
  const [id] = googleAsksIn(url);
  return id && url === `https://app.black4.ai/profile?ask=${id}#google-asks` ? id : null;
}

const GOOGLE_ASK_TOLD = Object.freeze({
  done: (who) => `${who} allowed it, and it has run. Make the same call_personal_provider call again now, with the same writeKey if it had one: it gives you the answer without running twice. Then finish what you were asked and reply here.`,
  denied: (who) => `${who} said no. Nothing happened. Don't do it and don't try another way round. Carry on without it and say here what that leaves out.`,
  refused: (who) => `${who} allowed it, but Google refused it. Make the same call_personal_provider call again to read why, then tell them here.`,
});
const GOOGLE_ASK_MENTION = Object.freeze({
  done: "I allowed it. Make the same call again and carry on here.",
  denied: "I said no to that one. Please carry on without it.",
  refused: "Google refused that one. Make the same call again to see why.",
});

/** Tells the agent that posted a question what came of it, in the same thread: one of the person's own agents running
 * here is woken, and one on a Black 4 machine gets a short reply. Anyone else's agent hears nothing. */
export function googleAskWaker({ agents, relay, hosted, who = () => "", report } = {}) {
  const places = new Map();
  const here = () => { const view = relay?.()?.snapshot?.(); return { viewer: view?.viewer ?? null, origin: view?.origin ?? "", session: view?.session }; };
  return {
    note(id, message) {
      const place = reviewWakePlace(message), { viewer, origin, session } = here();
      if (!place || !viewer || !session) return;
      places.delete(id);
      places.set(id, { ...place, viewer, origin, session });
      while (places.size > GOOGLE_ASK_PLACES) places.delete(places.keys().next().value);
    },
    async answered(id, outcome) {
      const place = places.get(id), now = here();
      if (!place || !GOOGLE_ASK_TOLD[outcome] || place.session !== now.session || place.viewer !== now.viewer || place.origin !== now.origin) return;
      try {
        const service = agents?.(), key = reviewWakeAgent(service?.snapshot?.()?.running, place.agent, now.viewer, now.origin);
        if (key) {
          const text = `Google asked before letting you go on, and you linked the question in this thread: https://app.black4.ai/profile?ask=${id}#google-asks\n${GOOGLE_ASK_TOLD[outcome](plain(who(), 80) || "The person")}`;
          return void await service.wake?.(key, { channel: place.channel, root: place.root, text });
        }
        const host = hosted?.hostOf?.(place.agent) ?? await hosted?.ensureHostOf?.(place.agent);
        if (!reviewHostedMachine(host)) return;
        const active = () => here().session === place.session, name = plain(host.name, 80);
        if (active()) mentionHostedAgent(place.session, place, { content: `${name ? `@${name} ` : ""}${GOOGLE_ASK_MENTION[outcome]}`, recovery: { key: `black4-google-ask:${id}`, value: outcome }, active, why: "after Google's question", report });
      } catch (error) { report?.(Object.assign(new Error(`Could not tell the agent about Google's question: ${plain(error?.message ?? error, 160)}`), { code: "wake" })); }
    },
  };
}

/** Draws each question under the message that links to it. `storeFor` gives the signed-in person's own records, or null. */
function installGoogleAsks(ctx, { useScope, storeFor, waker }) {
  const React = ctx.react, h = React.createElement, ui = buzzUi(React), cards = new WeakMap();
  const cardOf = (store) => { if (!cards.has(store)) cards.set(store, youTabScreens(React, store).AskInChat); return cards.get(store); };
  function Questions({ ids, message }) {
    const s = useScope(), store = storeFor(s), key = ids.join();
    React.useEffect(() => { for (const id of ids) waker.note(id, message); }, [key, message?.id]);
    return store ? h(ui.Stack, { gap: 2 }, ...ids.map((id) => h(cardOf(store), { key: id, id }))) : null;
  }
  function GoogleQuestionCard({ message }) {
    const ids = googleAsksIn(message?.content);
    return ids.length ? h(Questions, { ids, message }) : null;
  }
  const reference = { id: "google-question", title: "Google's question", matches: (url) => !!googleAskOf(url) };
  ctx.conversation?.registerLink?.({ ...reference, order: -10, component: () => h(ui.LinkChip, { label: "Google’s question" }) });
  // The question is drawn under the message, so the link needs no web card of its own.
  ctx.conversation?.registerLinkPreview?.({ ...reference, order: -10, status: () => "checking", subscribe: () => () => {}, settings: "connection", component: () => null });
  ctx.conversation?.registerAccessory?.({ id: "google-question", title: "Google's question", order: -5, placement: "message", component: GoogleQuestionCard });
}
