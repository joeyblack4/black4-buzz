// Black 4 Plugin QA: lets allowlisted agents test Buzz plugins and chats
// inside hard limits. Staff only: everything lives in a child scope that
// exists only while Core's server-derived sign-in says staff.
export const inject = ["react", "navigation"];

export const QA_SETTINGS_CARD = "plugin-qa";

export function apply(ctx, { policy = createQaPolicy() } = {}) {
  bindBuzzUi(ctx);
  const React = ctx.react;
  const ui = buzzUi(React);
  const Settings = qaSettingsCard(React, ui, policy);

  // Every session end (Stop, timeout, sign-out) puts the person back where they were.
  ctx.effect(() => policy.onSessionEnd((summary) => {
    if (!summary.priorRoute || summary.restoreRoute === false) return;
    try { void Promise.resolve(ctx.navigation?.open?.(summary.priorRoute)).catch(() => {}); } catch { /* Nowhere to go back to. */ }
  }));

  ctx.effect(() => {
    let authority;
    let stop = () => {};
    let scope;
    let closing = Promise.resolve();
    let pending = false;
    let stopped = false;
    const allowed = () => !stopped && (
      typeof authority?.isStaff === "function"
        ? authority.isStaff() === true
        : authority?.snapshot?.()?.staff === true
    );
    const withdraw = () => {
      policy.setStaff(false);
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
      policy.setStaff(true);
      if (scope || pending) return;
      pending = true;
      void closing.then(() => {
        pending = false;
        if (!allowed()) return;
        scope = ctx.plugin({
          name: "black4-plugin-qa",
          inject: ["settingsCards", "agents", "pages", "panels", "relay"],
          apply(child) {
            child.settingsCards.register({ id: QA_SETTINGS_CARD, title: "Black 4 Plugin QA", component: Settings });
            const lookup = (name) => { try { return ctx.reflect.get(name); } catch { return undefined; } };
            const qa = createQaTools(policy, {
              navigation: ctx.navigation, relay: child.relay, pages: child.pages, panels: child.panels, agents: child.agents,
              sidebarSections: lookup("sidebarSections"), pluginStatus: lookup("pluginStatus"), settingsCards: child.settingsCards,
            });
            for (const tool of qa.tools) child.agents.addTool(tool);
            child.pages.register({
              id: QA_PAGE, title: "Plugin QA", primary: false, placement: "dock", layout: "workspace", icon: ui.glyphImage("radar"),
              component: qaDashboardPage(React, ui, policy, { coverage: qa.lastCoverage, usability: qa.lastUsability, jobResult: qa.lastJob }),
            });
            // The sidebar card is optional: older Buzz builds have no sidebar sections.
            child.plugin({
              name: "black4-plugin-qa-sidebar",
              inject: ["sidebarSections"],
              apply(bar) { bar.sidebarSections.register(qaSidebarCard(ui, policy, QA_SELF_ID)); },
            });
            child.effect(() => () => qa.dispose());
          },
        });
      }).catch((error) => console.warn("[Black 4 Plugin QA] Could not start", error));
    };
    const bind = () => {
      const staffService = ctx.reflect.get("black4Staff");
      const next = typeof staffService?.isStaff === "function" && typeof staffService?.subscribeStatus === "function"
        ? staffService
        : ctx.reflect.get("black4Roadmap");
      if (next !== authority) {
        stop();
        withdraw();
        authority = next;
        stop = (typeof authority?.subscribeStatus === "function"
          ? authority.subscribeStatus(update)
          : authority?.subscribe?.(update)) ?? (() => {});
      }
      update();
    };
    const off = ctx.on("internal/service", (name) => {
      if (name === "black4Staff" || name === "black4Roadmap") bind();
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
