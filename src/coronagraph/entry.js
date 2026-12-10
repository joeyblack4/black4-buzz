export const inject = ["react", "communityReader"];

const CORONA_TITLE = "Coronagraph";

export function apply(ctx) {
  const React = ctx.react;
  const ui = buzzUi(React);
  const { Page, clear } = coronaScreen(React, ui, ctx.communityReader);

  // Reuse Core's server-derived staff identity without attaching the machine
  // bridge or reading credentials. The page only exists while staff is active.
  ctx.effect(mountCoronagraphStyles);

  ctx.effect(() => {
    let authority;
    let stop = () => {};
    let scope;
    let closing = Promise.resolve();
    let pending = false;
    let stopped = false;
    const allowed = () => !stopped && authority?.snapshot()?.staff === true;
    const withdraw = () => {
      clear();
      if (!scope) return;
      const old = scope;
      scope = undefined;
      closing = Promise.resolve(old.dispose());
    };
    const update = () => {
      if (!allowed()) {
        withdraw();
        return;
      }
      if (scope || pending) return;
      pending = true;
      void closing.then(() => {
        pending = false;
        if (!allowed()) return;
        const source = authority;
        scope = ctx.plugin({
          name: "black4-coronagraph-page",
          inject: ["pages"],
          apply(child) {
            child.pages.register({
              id: "coronagraph",
              title: CORONA_TITLE,
              primary: true,
              placement: "dock",
              layout: "workspace",
              icon: ui.glyphImage("radar"),
              component: () => React.createElement(Page, { authority: source }),
            });
          },
        });
      }).catch((error) => console.warn("[Black 4 Coronagraph] Could not register the page", error));
    };
    const bind = () => {
      const next = ctx.reflect.get("black4Roadmap");
      if (next !== authority) {
        stop();
        withdraw();
        authority = next;
        stop = authority?.subscribe(update) ?? (() => {});
      }
      update();
    };
    const off = ctx.on("internal/service", (name) => {
      if (name === "black4Roadmap") bind();
    });
    bind();
    return () => {
      stopped = true;
      off();
      stop();
      withdraw();
    };
  });
}
