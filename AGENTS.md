# Working in black4-buzz

Status: current  
Owner: Black 4 platform  
Updated: 2026-12-21

Read [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md) first. They
cover what each plugin does, how builds and releases work, and the rules this
repository keeps.

## Naming & terminology

- **Black 4 Core** (`ai.black4`, `plugins/black4/`): the customer-and-staff plugin
  that everyone installs. Some views and actions inside Core are gated to
  **staff only** based on the signed-in account's role.
- **Black 4 Operations** (`ai.black4.staff`, formerly *Black 4 Staff*, live source
  in private `joeyblack4/black4-buzz-staff`): Black 4's separate internal
  operations plugin — **staff-only forever**, never for customers. Always call
  this plugin **Black 4 Operations**, never "Black 4 Staff" or "the staff-only
  plugin", so humans and agents never confuse it with staff-only permissions
  inside Black 4 Core. Unlike Core, Black 4 Operations has a single release
  track (always production, no staging/review gate): any green merge to `main`
  in `black4-buzz-staff` publishes directly to production.

## Editing & building plugins

- **Never hand-edit generated subscription bundles.** For `claude-subscription`,
  `codex-subscription`, `gemini-subscription`, and `grok-subscription`, edit `subscriptions/src/*` and
  run `npm run build --prefix subscriptions` so `plugins/<provider>-subscription/`
  stays in sync.
- **Rebuild Black 4 plugin parts when changing `src/` or `kit/`.** Run
  `npm run build` so `plugins/black4/plugin.js` matches its sources.
- **Plugin screens:** read the [Buzz plugin UI guide](https://github.com/block/buzz-app/blob/main/docs/plugin-authoring-guide.md#ui),
  the [Buzz design system](https://github.com/block/buzz-app/blob/main/src/shared/design-system/DESIGN.md),
  and [kit/README.md](kit/README.md) (Direction B — Black 4 Studio, side-panel-first ~400px, 2027 brand kit `black4-brand-kit-2027-01-02`).
  Use public Buzz controls through the kit; keep their size, shape and behavior.
  Use Black 4 brand blue (`#2E6FD0` light / `#78A6EE` dark) with quiet edge-light for brand moments, active selection, progress tracks, run dots and primary charts. Bricks, ring logos and decorative green accents are retired. Reserve the 2027 script wordmark and Dot 4 for discovery, sign-in and welcome only. Expose 100% of each object's data model with clear side-panel UX priority. Write no `className`, `style` or raw control in plugin code (`npm test` refuses homemade UI). Check every changed screen at ~400px side-panel width and full-page width in light and dark.

## Security & compatibility rules

- **Opt-in by default for broader access.** Any change that widens CLI flags,
  MCP server visibility, allowed tools, or host capabilities must be opt-in and
  off by default so existing users' unattended turns stay safe.
- **Avoid changing `manifest.host` unless strictly required.** Changes to
  `manifest.host` force every user to manually re-approve permissions in Buzz and
  cannot be hot-reloaded with `plugin_reload`.
- **Buzz API contract:** when a plugin starts using a new Buzz API, update
  `canary/contract.json` in the same commit.
- **Customer names:** never put customer names, emails, or private details in
  this repository, which is public. Use fictional businesses and people in tests.
- **Cloud and local agent parity:** headless cloud/machine agents (`buzz-acp`
  via `machine/agentctl`) do not load desktop Buzz plugins and never receive
  `ctx.agents.addInstructions(...)`. Never put shared Black 4 agent behavior
  (reporting style, saved-URL posting, jobs workflow or MCP rules) only in a
  desktop plugin. Put shared behaviors in Black 4 MCP (`black4-retail-edge`,
  ADR-023) and return canonical `url` fields from MCP operations; reserve
  `ctx.agents.addInstructions` strictly for desktop-plugin-local tools or
  UI-only affordances (enforced by `tests/agent-parity.test.mjs`).

## Verification and delivery

1. Run the full local verification suite:
   ```sh
   npm run setup   # once per checkout
   npm run check
   npm run test:subscriptions
   ```
2. Fill out [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).
   For Core, record the live check to run on staging after merge. For other
   plugins, report the live Buzz checks performed before opening the PR.
   Write its **What you'll notice** line for the people using Buzz, not
   developers: one sentence on what looks or works differently after the
   update, with no file names or code terms. Write "Nothing you'll notice"
   when nothing visible changes. These lines become the "what's new" summary
   in the staging plugin update prompt, which links each line to its PR.
   Write the rest of the PR so a teammate who isn't a developer can open it
   and quickly see what changed, why, and how to try it. If a screen changed,
   add a screenshot when you check staging.
3. Core has two destinations, **staging** and **production**. Use only the
   [release workflow](docs/managed-plugin-releases.md#release-a-plugin-change)
   (or the [rapid hotfix / machine-stable lanes](docs/managed-plugin-releases.md#rapid-production-unblocks-without-shipping-staging)
   when unblocking production while staging is held).
   Keep code and tests in the checkout. Never install it as a separate Core.
4. **No human PR review is required to merge to `main` (staging).** Merge once
   required CI checks pass, then share the staging link in the originating
   thread. Confirm `plugin_status` shows active `ai.black4` with the staged
   SHA-256 and reproduce the original action in Buzz.
5. **1 independent agent review is required before promoting to production**
   (pass the review reference in the workflow's `reviewer` input). Production
   hotfixes (`hotfix-stable.yml` and off-main `machine-stable` hotfixes) are
   exempt so urgent customer unblocks ship immediately. Confirm production
   availability separately from installation.
