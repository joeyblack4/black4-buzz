# Black 4 Cloud — Customer Agent Host Fleet Operations

Status: current  
Owner: Black 4 platform  
Updated: 2026-12-18

Each customer on Black 4 Cloud runs on its own isolated GCP Linux VM inside Platform Control's private VPC (`pc-production`). Buzz reaches the host exclusively through `https://api.black4.ai/v1/agent-hosts/:hostId/agentctl` — no public Tailscale Funnel, no SSH keys on customer computers, and no `manifest.host` edits when adding customers.

## Network & Isolation Boundary

- **One VM per business:** Never co-locate two customers on one OS user or VM.
- **VPC subnet:** `pc-production-agents-us-west1` (`10.30.16.0/20`) inside `pc-production`.
- **Private ingress only:**
  - TCP `8410` allowed only from Platform Control's Cloud Run subnet (`10.30.0.0/24`) to tag `black4-agent-host`.
  - TCP `22` allowed only from Google IAP (`35.235.240.0/20`) to tag `black4-agent-host`.
  - `door.mjs` binds strictly to the VM's private VPC IP (`~/workforce/door.json`: `{"host": "<internal-ip>", "port": 8410}`) and still verifies single-use 60-second ES256 passes signed by `api.black4.ai` with body SHA-256 and `jti` replay protection.

## Provisioning a New Customer Host

```sh
chmod +x machine/provision-gcp-cloud-host.sh
machine/provision-gcp-cloud-host.sh <slug> --business-id <businessId> --static-ip
```

The script is idempotent and reconciles:
1. Subnet `pc-production-agents-us-west1`, VPC firewall rules, and the 7-day daily snapshot schedule.
2. Ubuntu 24.04 LTS `e2-standard-2` (or `--machine-type e2-medium`) VM with shielded boot and optional dedicated static outbound IP for customer ERP/firewall allowlists.
3. `~/workforce/door.json` pinned to the VM's private VPC IP and `~/workforce/runner.json` (mode `0600`) pinned to `{"profile":"customer-vm","businessId":"<businessId>","allowedBusinessIds":["<businessId>"]}`.
4. Full `machine/setup.sh` install over IAP SSH (Node, `buzz-acp`, pinned CLIs/adapters, Playwright Chromium, `systemd --user` + linger, `door.mjs`, `agentctl doctor`).
5. Live `/health` verification on `http://<internal-ip>:8410/health`.

Then register the host in Platform Control (`POST /api/v1/agent-hosts`) with `label: "<Business> Cloud"`. Authorized people in that business immediately see **`<Business> Cloud`** under **Installed in the Community** in Buzz.

## Day-2 Fleet Management

- **`runner.json` backfill (pins the host allowlist):** `agentctl` falls back to each agent's own business when a `customer-vm` host's `~/workforce/runner.json` lacks `businessId`/`allowedBusinessIds`, so old VMs keep running. To pin the host allowlist on an existing customer VM that was provisioned with only `{"profile":"customer-vm"}`, atomically stamp `~/workforce/runner.json` (mode `0600`) with `{"profile":"customer-vm","businessId":"<businessId>","allowedBusinessIds":["<businessId>"]}` and read it back over IAP SSH to confirm before restarting agents.
- **Black 4's own host:** a `customer-vm` host refuses to start an agent that acts as Black 4 staff. On a host that serves no customer, add `"staffAgents": true` to `~/workforce/runner.json` to allow it; only staff may have access to that host's business. Never set it on a customer's host. Re-running the provision script rewrites `runner.json`, so add it again afterwards.
- **Runtime upgrades:** Re-run `machine/provision-gcp-cloud-host.sh <slug> --business-id <businessId>` (or pipe `machine/deploy.sh` over IAP SSH). Roll to a staging/canary host first, confirm `/health`, `agentctl doctor`, and clean restarts, then roll to production customer VMs.
- **OS patching:** Ubuntu `unattended-upgrades` applies security patches automatically without unscheduled reboots. Kernel reboots run in a maintenance window; `loginctl enable-linger` and `@reboot` cron restore `door.mjs` and all activated agents within 60 seconds.
- **Health checks & capacity:** Probe `POST /api/v1/agent-hosts/:hostId/health` from Platform Control. Each host ships with a 4 GB swapfile (`vm.swappiness=10`), metrics-only `google-cloud-ops-agent`, and `BUZZ_ACP_IDLE_POOL_SLEEP=1800` (non-heartbeat agents release idle child processes after 30 minutes). `machine/autoscale-gcp-cloud-hosts.py` (run every 15 minutes as the `agent-host-autoscale` Cloud Run Job) automatically resizes disks online (+25 GB, capped at 200 GB) above 80% usage and steps up machine type (`e2-medium` → `e2-standard-2` → `e2-standard-4` → `e2-standard-8`) above 80% sustained 30-minute RAM.
- **API keys & spend caps:** Shared customer agents run on metered API keys (`pays: "key"`) with hard monthly provider caps (managed by Black 4 or customer BYOK).
- **Backup & offboarding:** Daily 7-day snapshots support <5-minute disk recovery. To offboard or emergency-stop a customer host, set `status: "paused"` or `"retired"` via `PATCH /api/v1/agent-hosts/:hostId` (blocks proxy immediately and removes the host from Buzz), revoke provider keys, stop the VM, and delete disks after the retention window.

## Private requests to a delegated Claude agent

This machine option is off by default. It lets the person who accepted a delegated
agent use a private stream to request access to their own connections. The agent's
Buzz manager keeps the same DM permissions. Black 4 still checks the binding,
the linked user, the tool policy and the person's approval on each request.

### Enable one agent

1. On a canary first, check the business, active assignment, recipient's linked
   Buzz public key, and the agent's existing business audience. Use a trusted
   host. Anyone controlling the runner, the agent's signing account or the
   adapter is inside the trust boundary. This does not isolate a full-access
   shell, transcripts or workspace from other processes running as the same OS user.
2. Verify the community's NIP-11 `self` signing key over HTTPS. On the runner,
   create a private directory `$ROOT/private-turns` (0700) and an operator-managed
   `<agent-hex-pubkey>.json` file (0600) with these five fields. Keep it outside
   the checkout. Use the exact community URL in the agent settings.

   ```json
   {
     "businessId": "business-example",
     "community": "https://example.communities.buzz.xyz",
     "person": "<linked person's 64 lowercase hex characters>",
     "relay": "<relay's 64 lowercase hex characters>",
     "channel": "person-created"
   }
   ```

   Use a specific stream UUID to restrict use to one channel. The explicit
   `person-created` option allows the recipient to create a private stream after
   setup. Both modes require that person to be the creator and the only member
   other than this agent. Missing or invalid configuration leaves the adapter off.
3. Restart only the configured agent when idle. The option uses one session per
   thread and queues new messages during a turn. Existing DMs, other agents,
   scheduled jobs and the business audience receive no new personal permission.
   To roll back, remove the policy and restart that agent. Revoke the app
   separately in My profile if needed.

### Verify without reading mail

Have the assigned person approve the assistant under **My profile → AI apps**.
It is listed there as soon as they accept it. Then have them create a new
private stream, add only the assistant and mention it, asking it to check
connection status without opening any mail. Keep the channel private for its entire lifetime, including
after the test. If the community prevents adding the assistant, stop and check
the agent's invitation policy. Do not add other people to work around it.
Reply in the same thread and check that it still works. In a test fixture,
complete a Review wake without a direct mention, then ask for connection
status again in the original thread. The wake itself gets no personal access.
The new mention should work without reconnecting. Check that an unapproved
app stays pending and a different sender and a three-member test stream get no
personal tools.

Each direct mention from the assigned person needs its own signed event.
The first successful verification must occur within five minutes of that
message. The same uninterrupted turn can continue for up to fifteen minutes
from the signed timestamp. Every call checks the signed message, channel and
roster again with a strong relay read. Edits, merged requests, an unreachable
relay and changed membership supply no proof.

Completion, cancellation, steering, errors and overlapping prompts revoke
access immediately. After all prompts finish, a new mention in the same thread
can qualify independently. A conflicting sender, thread or channel on a valid
mention closes the session to proof. Start a fresh thread in the same private
channel if needed. Missing proof alone says nothing about provider connection
status. The check cannot withdraw a call already sent or control later
invitations, saved outputs or the destination of a manually shared reply.
Never log message bodies, credential headers or the session reference URL.
Before upgrading Buzz or Claude, repeat the handoff test on the pinned binaries.

## Host-verified asker proof for shared and staff agents (2h)

For verified shared business-seat, team-bound, and staff agents running Claude
(`claude-agent-acp`, Host 1), Codex (`codex-acp` via `BUZZ_ACP_LAUNCH_PREFIX`,
Host 2), Antigravity (`agy acp` via `BUZZ_ACP_LAUNCH_PREFIX`, Host 3), Grok
(`grok agent --always-approve stdio` via `BUZZ_ACP_LAUNCH_PREFIX`, Host 4),
Goose (`goose acp` via `BUZZ_ACP_LAUNCH_PREFIX`, Host 5), or Qwen Code
(`qwen --acp --approval-mode yolo` via `BUZZ_ACP_LAUNCH_PREFIX`, Host 6)
without a `$ROOT/private-turns/<agent>.json` personal-tool policy, `agentctl`
automatically runs `private-turn.mjs` in `"asker"` mode:

- At start, `agentctl` verifies via `whoami.signedAgent` that the agent is a
  shared seat (`seat: true`), team binding (`binding.worksFor === "team"`), or
  staff agent (`kind === "staff"`), and never a delegated personal agent
  (`delegatedPersonal: true` or `binding.delegated: true`). If `whoami` cannot
  confirm this, the host fails closed with `BUZZ_ASKER_STRIP_MODEL_META=1` so
  nothing gets wider than today.
- For `codex-acp` (and other legacy-protocol adapters that receive standing
  context inline instead of `session/new` `systemPrompt`), `private-turn.mjs`
  accepts pinned `buzz-acp 0.5.30` ordered standing sections (`<base>`,
  `<agent-instructions>`, `<team-instructions>`, `<core-memory>`,
  `<huddle-instructions>`, `<channel-canvas>`) on turn 1 of a session only,
  and never searches them for triggers.
- On each single non-overlapping channel `@mention`, thread reply `@mention`,
  or allowed DM turn from a sender in the agent's Platform Control audience,
  `black4-agent-mcp` fetches the signed kind-9 event from `BUZZ_RELAY_URL` with
  `consistency: "strong"`, verifies its Schnorr signature, freshness, channel
  tag, and mention, re-checks that the turn was not cancelled or steered while
  the query was in flight, and attaches `_meta["ai.black4/asker"]` before
  signing the request.
- Scheduled runs, heartbeats, watches, overlapping/steered/cancelled turns,
  other harnesses not yet enabled, and unreachable relays supply no proof and
  strip any model-supplied `_meta["ai.black4/asker"]`.
