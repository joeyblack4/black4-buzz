# Contributing to Black 4 in Buzz

Thank you for helping improve Black 4's Buzz plugins. Pull requests from users,
teams, and their coding agents are welcome under the [Apache License 2.0](LICENSE).

## What lives here

Buzz never runs a build step when installing a plugin — it loads each folder under
`plugins/` directly. Edit the source, rebuild, test, and commit both the source
and the rebuilt plugin file.

| Plugin | Installed folder | Edit here | Rebuild command |
| --- | --- | --- | --- |
| **Black 4 Core** (`ai.black4`) | `plugins/black4/` | `src/`, `kit/`, `plugins/black4/plugin.js` | `npm run build` |
| **Black 4 Operations** (`ai.black4.staff`, formerly *Black 4 Staff*, live private source in `joeyblack4/black4-buzz-staff`) | `plugins/staff/` | `src/staff/`, `src/fleet/`, and the Roadmap source | `npm run build` |
| **Black 4 Plugin QA** (`ai.black4.plugin-qa`) | `plugins/plugin-qa/` | `src/plugin-qa/` | `npm run build` |
| **Local AI Subscriptions** (`ai.black4.subscriptions`) | `plugins/subscriptions/` | `subscriptions/src/` | `npm run build --prefix subscriptions` |

The provider-specific subscription folders are compatibility builds from those
same sources. Roadmap is built into Black 4 Operations (legacy public copy). Existing Roadmap installations keep
their board and take precedence if both plugins are enabled.

## Local setup & verification

Requires Node.js >= 22.12 and Python 3.

```sh
npm run setup                  # once: installs the bridge's pinned dependency
npm run build --prefix subscriptions  # when changing subscriptions/src/*
npm run build                  # when changing src/* or kit/*
npm run check                  # syntax, build parity, UI kit rules, and tests
npm run test:subscriptions     # subscription plugin unit tests
```

`npm run check` fails if any generated `plugins/<name>/plugin.js` or
`manifest.json` is out of sync with its source.

## Testing your change live in Buzz

Keep local builds and tests in the checkout. For Core, put the reproduction
steps in the PR. Test the merged change on **staging** using the pinned
download in the run summary. Confirm the active revision and repeat the
original action in Buzz, and get one independent agent review before promoting
to production (hotfixes are exempt). For other plugins, include your live
verification results with the PR.

## Security & design rules

Buzz plugins are **trusted, unsandboxed JavaScript** running inside every user's
desktop app. Follow these rules when changing them:

- **Keep new capabilities opt-in.** Do not relax tool allowlists, MCP restrictions,
  file/network access, or unattended-turn safety defaults for all users. Put new
  capabilities behind an explicit per-agent or per-machine setting that defaults
  to off.
- **Avoid `manifest.host` changes unless strictly needed.** Any change to
  `manifest.json` host permissions (`networkOrigins`, `processes`, `commands`,
  `mcp`, `files`) forces every existing user to manually re-approve the update in
  Buzz. CI highlights all `manifest.json` diffs for explicit maintainer review.
- **Keep plugin folders clean.** Only `manifest.json`, `plugin.js`, `README.md`,
  and icon files may sit in `plugins/<name>/`.
- **Use Buzz’s published controls through the kit.** Read the [plugin UI guide](https://github.com/block/buzz-app/blob/main/docs/plugin-authoring-guide.md#ui)
  and [design system](https://github.com/block/buzz-app/blob/main/src/shared/design-system/DESIGN.md).
  Preserve Buzz’s control styling and behavior. Use Black 4 blue and ink for
  plugin-owned drawings and progress. Never write raw `className`, `style`, or
  custom HTML controls in plugin UI code; follow [kit/README.md](kit/README.md).
- **Update the Buzz canary when using new host APIs.** If a plugin uses a Buzz
  API not yet listed in `canary/contract.json`, update `canary/contract.json` in
  the same PR.
- **Never include customer names or private data.** This repository is public;
  use fictional businesses and people in tests and examples.
- **Keep cloud and local agents behaving the same.** Headless cloud and machine
  agents (`buzz-acp`) do not load desktop Buzz plugins and never receive
  `ctx.agents.addInstructions(...)`. Never add shared Black 4 agent behaviors
  (reporting rules, link-posting rules, or MCP workflows) only in a desktop
  plugin; put them in Black 4 MCP (`black4-retail-edge`, ADR-023) and keep
  `ctx.agents.addInstructions` limited to desktop-plugin-local tools or UI-only
  affordances (enforced by `tests/agent-parity.test.mjs`).
- **Keep PRs focused.** One clear change per PR with tests covering both the
  default (off) and enabled behavior.

## How merged changes reach users

1. Open a PR against `main` using the PR template.
2. **No human review is required to merge to `main` (staging).** Once required
   checks (`check`, `check-windows`, `manifest-guard`) pass, merge directly to
   `main`. Maintainers only need to approve CI on first-time fork PRs.
3. On `main`, successful Linux and Windows checks automatically stage Core
   changes. Share the staging link in the originating thread and verify it
   in Buzz.
4. **Before promoting staging to production** (`promote-stable.yml` or regular
   `promote-machine.yml`), get **1 independent agent review** and pass that
   sign-off in the workflow's `reviewer` input. **Production hotfixes**
   (`hotfix-stable.yml` and off-main `machine-stable` hotfixes) are exempt so
   urgent customer unblocks ship immediately. Follow the
   [release steps](docs/managed-plugin-releases.md#release-a-plugin-change).

## Credit agent contributions

On an agent-authored PR, fill in the agent's public name and stable handle,
the human owner, and the work area. Use the same agent handle across PRs so
contributors can follow its work over time. Keep private customer context
and internal links out of the PR.

Credit the agent in the commit authorship or with a `Co-authored-by` trailer.
When an agent writes a review on a maintainer's behalf, include separate
`Review-agent: Name (stable-handle)` and `Review-owner: Maintainer name`
lines in the review body. GitHub records the review under the signed-in
GitHub account.

When an agent merges a PR, include `Merge-agent: Name (stable-handle)` on
its own line in the merge commit body. With the GitHub CLI, include that line
in the file passed to `gh pr merge --merge --body-file` and pass
`--match-head-commit` with the reviewed SHA.

For a merged PR with agent attribution, GitHub Actions posts one summary in
the PR timeline. It lists the GitHub author, submitted reviews, merger and
merge commit alongside the declared agent credit. Preview the summary with
`node scripts/pr-attribution.mjs <merged PR number>`. Record release
verification in the PR once it ships.

Members with repository write access can push a topic branch and run
**Open an agent pull request** from Actions on `main`. The Black 4
Developers app opens the PR and the body records the requester alongside the
agent's credit. The job uses a short-lived token limited to PR access in this
repository. The same CI and production promotion rules apply.
