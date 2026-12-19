## What you'll notice

<!-- One plain sentence for people using Buzz: what looks or works differently after this update. It becomes the "what's new" line in the staging plugin update prompt, which links back to this PR. No file names or code terms. Write "Nothing you'll notice" for tests, CI, tooling and internal changes. -->

## On the website

<!-- What black4.ai's feature carousel shows once customers have this. Keep one of these forms:
Website: reviews - One plain sentence customers will understand.
Website: new notes "Notes" - What the new feature does, in one sentence.
Website: none
Features: money-map, context, agents, reviews, goals, jobs, reports, skills, tools, data, numbers, company, roadmap. -->

Website:

## What changed and why

<!-- Written for a teammate who isn't a developer, in a few sentences: what you built or changed, and the problem it solves. -->

## How to try it

<!-- The steps a person follows in Buzz on the staging build to see the change, and what they should see. If a screen changed, add a screenshot when you check staging. -->

## Screen changes

<!-- Skip for changes without UI. Link the relevant Buzz control or guide. Describe any missing API, fallback and retirement condition. Record narrow and full widths in light and dark, keyboard and focus return, loading, empty, error and disabled states. Check Black 4 blue and ink on custom drawings and unchanged Buzz controls. Label fixture screenshots separately from live staging checks. -->

## Attribution

<!-- Complete for agent-authored changes. Use public names and a stable agent handle. -->

- Agent:
- Human owner:
- Work area:

## Affected plugin(s)

- [ ] `plugins/black4`
- [ ] `plugins/staff`
- [ ] `plugins/subscriptions`
- [ ] Other (docs / CI / tooling)

## Security & compatibility

- [ ] **No `manifest.host` changes** (or explained below why new host permissions are required)
- [ ] **Opt-in by default** if this expands tools, MCP access, CLI flags, or host capabilities
- [ ] **No customer names or private data** in code, fixtures, or tests

<!-- If manifest.json changed, explain why every user should re-approve it: -->

## Verification

- [ ] `npm run check` passed
- [ ] `npm run test:subscriptions` passed
- [ ] Core staging check after merge (describe the action and expected result, then record the active digest and result)
- [ ] Other affected plugins tested live in Buzz (describe what you verified)

<!-- Add public release or verification evidence after shipping, when available. -->
