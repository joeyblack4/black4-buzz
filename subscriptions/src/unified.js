// One place to install a local provider or connect its subscription.
export function apply(ctx) {
  bindBuzzUi(ctx);
  const React = ctx.react;
  const h = React.createElement;
  const windows = /^Win/i.test(globalThis.navigator?.userAgentData?.platform ?? globalThis.navigator?.platform ?? "");
  const usage = subscriptionUsageStore();
  const active = providers.filter((spec) => !windows || spec.windowsInstall).map((spec) => registerSubscription(ctx, spec, usage));
  ctx.provide?.("black4SubscriptionUsage", Object.freeze({
    snapshot: usage.snapshot,
    quotas: () => active.map((entry) => entry.quota()).filter(Boolean),
    async refreshQuotas(providers) {
      return (await Promise.all(active.filter((entry) => providers.includes(entry.provider === "gemini" ? "antigravity" : entry.provider))
        .map((entry) => entry.refreshQuota()))).filter(Boolean);
    },
  }));
  const ui = buzzUi(React);

  function SubscriptionsSettings() {
    return h(ui.Stack, { gap: "section" },
      h(ui.Header, { title: "Black 4 Local Subscriptions", subtitle: "Connect a subscription to run agents on this computer." }),
      ...active.map(({ providerName, SignInRow }) => h(ui.Stack, { key: providerName, gap: 2 },
        h(ui.SectionTitle, { title: providerName === "Codex" ? "ChatGPT (Codex)" : providerName === "Claude" ? "Claude · Default" : providerName }),
        h(ui.Group, null, h(SignInRow, { disabled: false })))));
  }
  ctx.settingsCards?.register({ id: "subscriptions", title: "Black 4 Local Subscriptions", component: SubscriptionsSettings });
}
