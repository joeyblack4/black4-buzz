# Managed Black 4 plugin releases

**Staging** tests an exact plugin commit in the Black 4 community. **Production** serves customers. A managed Buzz desktop installer
chooses the channel for that installation, across every profile and community
it opens. Use a test computer or VM for the staging installer so it can own
the `buzz://` protocol on that machine. Both channels use upstream Buzz.

The managed policy installs and updates **Black 4** (Core) over HTTPS. The first
install needs no Git or terminal. **Black 4 Local Subscriptions** is recommended in
**Settings → Plugins** and receives automatic updates once installed. The old
per-provider plugins are gone; the policy carries only these two. **Black 4 Operations** (`ai.black4.staff`, formerly *Black 4 Staff*, staff-only forever) is installed from Black 4 Settings by staff and
uses its own private release feed. It has its own machine-origin permission.

Cloud users receive only Core on first install. Once someone removes a plugin,
Buzz remembers that choice. Updates apply automatically when the publisher and
host permissions are unchanged. Existing Core installs may get a one-time
review because the Commerce Mac network permission moves to Staff. Core keeps
its install ID and saved sign-in. The policy refreshes at startup and every six
hours while Buzz is running. **Manage plugins** shows what reached the device.

## Provision the two desktop channels

1. In this repository, configure the `managed-staging` and
   `managed-production` GitHub environments. Put the channel's dedicated
   policy signing key in `BUZZ_MANAGED_PLUGINS_SIGNING_KEY` and its matching
   64-character hex public key in `BUZZ_MANAGED_PLUGINS_SIGNER`. Use
   independently held keys for the two channels, with release-owner access
   for production. These sign plugin policies. Desktop installer signing and
   app updater signing have their own credentials.
2. Publish the first signed staging policy from the current production commit.
   Use **Managed Buzz desktop candidate** to build test installers for Windows
   x64 and Intel or Apple Silicon Macs. The workflow verifies the policy with Buzz
   before compiling and produces unsigned artifacts for isolated tests.
3. Verify a fresh install, an upgrade from stock Buzz with the Git-installed
   plugin, and an automatic update from a second staging policy. Confirm the
   revision in **Manage plugins**, open the Black 4 community, sign in, and
   make a read-only Black 4 tool call. Close and reopen Buzz to verify it
   retains the working install. Confirm an update with different host
   permissions still opens Buzz's review.
4. Publish the matching production policy and build the production candidate.
   Production retains the upstream application ID and deep-link scheme to
   support migration. Verify an in-place upgrade and invite join on Windows
   and macOS, including preserved profiles and existing Black 4 sign-in.
   Sign the Windows installer, sign and notarize the Mac package, and publish
   both to the Black 4 download location before pointing onboarding at them.

The desktop build workflow packages a pinned upstream Buzz release. It emits
internal candidates. Before customer distribution, arrange a signed desktop
updater feed so future Buzz app releases retain the embedded policy. This is
separate from the plugin policy feed.

## Stock Buzz downloads

The [Core staging and production workflow](../.github/workflows/promote-stable.yml)
packs `black4-core.json` and `black4-local-subscriptions.json` once on staging.
The annotated staging tag records both SHA-256 digests. Production downloads
the staged files and checks them against the tag before publishing. A commit
that changes only `browser/site` gets a release too, because the browser and the
Review card in AI apps are served from the production release. It carries
production's two downloads unchanged, so nobody in Buzz is offered an update
(`scripts/what-to-publish.sh`). Stock
and managed Buzz have distinct update mechanisms within the same two channels.

On stock Buzz 1.0.14 and later, a browser link in the form
`buzz://plugin-install?id=…&url=…&sha256=…` opens the normal install review.
Use the versioned release asset URL and its exact digest. Existing URL
installs can use a new pinned link to open the update review. The stock Core
download also checks for stable releases and offers that review from Buzz.
A Core whose SHA-256 is a staging build in the staging feed
(`/api/v1/agent-hosts/buzz/plugins/staging`), and not the production build,
is offered the newest staging build instead, with the pull requests merged
since its own build listed in Black 4 Settings. Production installs never
match, so customers see only the production prompt.
For copies installed before the reminder shipped, open the install page once
to update Core. Managed policy handles automatic updates on builds configured
to trust its signer.

## Release a plugin change

1. **Staging.** Merge to `main`. When both CI jobs pass and the bundled
   plugins changed, the run summary gives the commit, checksums and Buzz
   link. Send that link to the testers in the originating thread. A staging
   prerelease is public and excluded from the production feed. For a retry
   or a machine-only promotion, run **Core staging and production** on
   `main`, select **staging** and supply the full green commit if needed.
   When both plugins match production, the existing downloads stay in place.
2. **Verify and agent-review.** Open the staging link in Buzz, review the
   update and confirm `plugin_status` shows active `ai.black4` at the printed
   Core SHA-256. Exercise the original action. No human PR review is required;
   obtain **1 independent agent review** of that tested staging commit before
   promoting to production. If staging advances, review the new commit. A
   missing download or digest mismatch stops release.
3. **Production.** Run **Core staging and production** on `main`, select
   **production**, paste the full reviewed staging commit, and fill in
   `reviewer` with the agent review sign-off. Verify the
   [customer download](https://app.black4.ai/api/v1/agent-hosts/buzz/plugins/core)
   resolves to the staged checksum after the feed refreshes. Share the
   pinned production link from the run summary. Customers accept the update.
4. **Managed desktops.** At each step run **Publish managed plugin policy**
   with the matching destination and commit. Verify on a staging desktop
   before production. Production also checks the managed bundles byte for
   byte against the signed staging policy's bundles.

## Release one workspace change while staging moves

Use [Core independent releases and hotfixes](../.github/workflows/hotfix-stable.yml)
for a self-contained Core view such as Reports. It uses the same Core
installation, sign-in and production download. A feature preview is a pinned
prerelease. It never moves the shared staging branch or puts customers on a new
update feed. This path covers stock Buzz and Git installs. Managed desktop
policies still follow the signed policy process above.

1. Start a `core-release/<name>` branch at the current `origin/stable` in a
   new worktree. Bring over just this change, run `npm run build` there, and
   push one commit. Only `src/workspace/`, `src/build.mjs`, the Core bundle
   and tests can change. Leave new host permissions and shared dependencies
   for the normal release. Hide actions that require newer Core components.
2. Run the workflow on `main` with `action: feature-preview` and the full
   commit in `ref`. It runs Linux and Windows checks on that exact commit,
   packs Core, and keeps the published Local Subscriptions download intact.
3. Open the pinned link from the run summary on a test device. Verify active
   `ai.black4` and its SHA-256 with `plugin_status`. Exercise the change with
   and without its permission, including switching businesses. Record the
   result and obtain an independent agent review of that commit.
4. With release approval, run `feature-production` on `main` with the same
   `ref`, the active SHA-256 in `tested_core`, and the agent name and review
   link in `reviewer`. The workflow rechecks the candidate, downloads the
   preview, and verifies both files against the annotated Git tag. A newer
   staging build is fine. If production advanced, start again from its new tip.
5. Verify the customer download against the tested checksum. Merge the
   back-merge into `main` using a merge commit so the next shared release
   includes this change. Resolve any conflicts before the next shared release.
   To revert independently, preview and promote a revert off current stable.

## Rapid production unblocks (without shipping staging)

Staging can stay open for larger desktop iterations while urgent fixes reach
production cleanly through two dedicated lanes:

- **Cloud hosts and MCP bridge (`machine/` and `bridge/black4-agent-mcp/`):**
  Cloud hosts follow the dedicated `machine-stable` branch (and `machine-staging`
  for `~/workforce-dev` canaries), independent of desktop plugin `staging`/`stable`.
  Run **Machine staging and production** (`.github/workflows/promote-machine.yml`)
  with `channel: production` and any green commit on `main` (with 1 agent review
  in `reviewer`) or on a `hotfix/*` branch off `machine-stable` (exempt from
  pre-promotion review). Hosts pick it up via `agentctl self-update` within ~10
  minutes without touching desktop plugins.
- **Urgent desktop plugin hotfix (`hotfix/* -> stable`, exempt from pre-promotion review):**
  1. Branch directly off `origin/stable`: `git checkout -b hotfix/<name> origin/stable`.
  2. Apply the fix, rebuild `plugins/black4/plugin.js` if `src/` or `kit/` changed,
     push `hotfix/<name>` (CI runs automatically on `hotfix/**` and PRs).
  3. Run **Core independent releases and hotfixes** (`.github/workflows/hotfix-stable.yml`) on
     `main` with `ref: <40-char-sha>` and `action: preview` (optional 1-click
     Buzz install link) or `action: production` (publishes
     `stable-YYYY-MM-DD-<shortsha>` as `latest`, fast-forwards `stable`, and
     prepares a `backmerge/stable-<shortsha>` branch into `main`).
  4. Merge the `backmerge/stable-<shortsha>` PR into `main` using a **merge
     commit** (`--merge`, never squash) so `stable` remains an ancestor of
     `main` and future `staging -> stable` promotions fast-forward cleanly.

`main` holds source. The existing `stable` branch and release tag prefix are
production addresses for deployed desktop clients; `machine-stable` is the
production address for cloud/machine runners. The workflows keep those
addresses compatible.

The existing Git-installed clients still get Buzz's normal update prompt
when `stable` advances. The production policy can take over an existing
Git-installed plugin during desktop migration. If a plugin release regresses,
revert it on `main` and send the revert through the same channels. This puts
both Git-installed and managed copies back on the previous behavior with a
traceable, forward-moving release.

[Buzz managed plugin policy](https://github.com/block/buzz-app/blob/v1.0.11/docs/managed-plugins.md)
