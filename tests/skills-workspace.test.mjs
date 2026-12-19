import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workspaceCall } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/home-model.js",
    "src/workspace/home-data.js",
    "src/workspace/skills-model.js",
    "src/workspace/skills-data.js",
    "src/workspace/skills-ui.js",
  ]
    .map((path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat(
      "return { workStore, skillsDetailStore, skillsSwitchChoice, skillsReasonNote, skillsStateChip, skillsSlugify, skillsSearchMatch, skillsJobsUsing, skillsValidateDraft, skillsParseNeeds, skillsScreens };",
    )
    .join("\n"),
)();

const {
  workStore,
  skillsDetailStore,
  skillsSwitchChoice,
  skillsReasonNote,
  skillsStateChip,
  skillsSlugify,
  skillsSearchMatch,
  skillsJobsUsing,
  skillsValidateDraft,
  skillsParseNeeds,
  skillsScreens,
} = mod;

const business = { businessId: "alpine", name: "Alpine Bakery" };

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (typeof node === "object") {
    const parts = [];
    for (const k of ["title", "description", "subtitle", "label", "message", "value"]) {
      if (typeof node.props?.[k] === "string") parts.push(node.props[k]);
    }
    if (Array.isArray(node.props?.chips)) {
      for (const chip of node.props.chips) if (chip?.label) parts.push(chip.label);
    }
    for (const k of ["header", "trailing", "actions", "children"]) {
      if (node.props?.[k] != null) parts.push(textOf(node.props[k]));
    }
    if (Array.isArray(node.children)) parts.push(node.children.map(textOf).join(" "));
    return parts.filter(Boolean).join(" ");
  }
  return "";
}

function renderTree(element) {
  if (element == null || typeof element !== "object") return element;
  if (Array.isArray(element)) return element.map(renderTree);
  if (typeof element.type === "function") {
    return renderTree(element.type({ ...(element.props ?? {}), children: element.children }));
  }
  return {
    ...element,
    props: element.props
      ? Object.fromEntries(
          Object.entries(element.props).map(([k, v]) => [k, v && typeof v === "object" && ("type" in v || Array.isArray(v)) ? renderTree(v) : v]),
        )
      : {},
    children: Array.isArray(element.children) ? element.children.map(renderTree) : [],
  };
}

function makeReact() {
  const states = [];
  let idx = 0;
  return {
    reset() { idx = 0; },
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: ({ children }) => children,
    useId: () => `id-${idx++}`,
    useRef: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = { current: init };
      return states[i];
    },
    useState: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
    },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useSyncExternalStore: (_, snap) => snap(),
  };
}

test("skills model helpers handle switches, slugs, validation, needs and job lookup", () => {
  assert.deepEqual(skillsSwitchChoice({ reason: "folder" }, false), { on: true, mode: "remove" });
  assert.equal(skillsSwitchChoice({ reason: "folder" }, true), null);
  assert.deepEqual(skillsSwitchChoice({ reason: "removed", exceptionBy: "customer" }, false), { on: false, mode: "none" });
  assert.equal(skillsSwitchChoice({ reason: "removed", exceptionBy: "staff" }, false), null);
  assert.deepEqual(skillsSwitchChoice({ reason: "folder_off" }, false), { on: false, mode: "add" });

  assert.equal(skillsReasonNote({ reason: "folder" }, true), "Part of how Black 4 works: always on");
  assert.equal(skillsReasonNote({ reason: "added", exceptionBy: "customer" }, false), "Turned on by your team");
  assert.equal(skillsReasonNote({ reason: "removed", exceptionBy: "staff" }, false), "Turned off by Black 4");

  assert.deepEqual(skillsStateChip({ state: "on" }), { label: "On", tone: "green" });
  assert.deepEqual(skillsStateChip({ state: "waiting", missing: ["shopify"] }), { label: "Needs shopify", tone: "amber" });

  assert.equal(skillsSlugify("Weekly Sales Report!"), "weekly-sales-report");
  assert.equal(skillsSlugify("Dispensary Ops", "northstar"), "northstar-dispensary-ops");
  assert.equal(skillsSlugify("northstar-ops", "northstar"), "northstar-ops");

  assert.ok(skillsSearchMatch({ name: "copychief", folder: "Creative", needs: ["meta-ads"] }, "meta"));
  assert.ok(!skillsSearchMatch({ name: "copychief", folder: "Creative" }, "shopify"));

  assert.equal(skillsJobsUsing([{ id: "j1", name: "Ads check", skills: [{ name: "copychief" }] }], "copychief").length, 1);
  assert.deepEqual(skillsParseNeeds("shopify, hubspot, shopify"), ["shopify", "hubspot"]);

  assert.match(skillsValidateDraft({ name: "", description: "x", body: "y" }), /short name/);
  assert.equal(skillsValidateDraft({ name: "weekly-recap", description: "Recap sales", body: "# Steps" }), "");
});

test("workspaceCall strictly scopes save_skill and archive_skill to this business and its manageable teams", async () => {
  const calls = [];
  const sampleSkills = {
    businessId: "alpine",
    canChange: true,
    teams: [
      { slug: "bakery-group", name: "Bakery Group", canChange: true },
      { slug: "readonly-group", name: "Readonly Group", canChange: false },
    ],
    folders: [{ name: "Marketing", on: true, customerRequired: false, skills: 1, waitingOn: [] }],
    skills: [{ name: "copychief", folder: "Marketing", version: 2, description: "Write ads", needs: [], reason: "folder", state: "on", missing: [] }],
    teamSkills: [{ name: "bakery-group-playbook", team: "bakery-group", version: 1, description: "Team rules", needs: [], maintainedBy: "team", reason: "added", state: "on", missing: [] }],
    ownSkills: [{ name: "alpine-daily-bread", version: 1, description: "Daily check", needs: [], maintainedBy: "team", state: "on", missing: [] }],
    counts: { on: 3, waiting: 0, off: 0 },
  };

  const call = workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "get_business_skills") return sampleSkills;
      if (name === "get_skill") return { businessId: "alpine", name: args.name, version: 2, body: "# Skill body", files: [{ path: "checklist.md", sizeBytes: 512 }] };
      if (name === "get_skill_file") return { businessId: "alpine", name: args.name, path: args.path, encoding: "utf8", content: "- Item 1" };
      if (name === "save_skill_note") return { businessId: "alpine", skill: args.skill, version: 1, outcome: "created" };
      if (name === "save_skill") return { name: args.name, version: 1, outcome: "created", ownedBy: args.ownedBy, team: args.team };
      if (name === "archive_skill") return { name: args.name, archived: args.archived, outcome: "archived" };
      return {};
    },
  );

  const work = workStore(call);
  const detail = skillsDetailStore(call, work);
  await work.loadSkills("alpine");

  // Shared library skill cannot be edited or archived from a business workspace.
  await assert.rejects(() => call("save_skill", { name: "copychief", folder: "Marketing", description: "x", body: "y" }), /Business changed/);
  await assert.rejects(() => call("save_skill", { name: "foreign-skill", ownedBy: "other-biz", description: "x", body: "y" }), /Business changed/);
  await assert.rejects(() => call("save_skill", { name: "readonly-group-s", team: "readonly-group", description: "x", body: "y" }), /Business changed/);
  await assert.rejects(() => call("archive_skill", { name: "copychief", archived: true }), /Business changed/);

  // Reading a skill strips requestedBy (matches contract: agent + model only).
  const loaded = await detail.loadSkill("alpine", "copychief");
  assert.equal(loaded.body, "# Skill body");
  const getSkillCall = calls.find((c) => c.name === "get_skill");
  assert.equal(getSkillCall.args.agent, "Black 4 in Buzz");
  assert.equal("requestedBy" in getSkillCall.args, false);

  const file = await detail.loadSkillFile("alpine", "copychief", "checklist.md");
  assert.equal(file.content, "- Item 1");

  // Business note & business-owned skill create/archive succeed with attribution.
  await detail.saveNote("alpine", { skill: "copychief", text: "Never discount sourdough.", expectedVersion: 0 });
  const noteCall = calls.find((c) => c.name === "save_skill_note");
  assert.equal(noteCall.args.requestedBy, "Pat");

  await detail.saveSkill("alpine", { name: "alpine-morning-prep", description: "Morning prep", body: "# Prep" });
  const saveCall = calls.find((c) => c.name === "save_skill");
  assert.equal(saveCall.args.ownedBy, "alpine");
  assert.equal(saveCall.args.requestedBy, "Pat");

  await detail.archiveSkill("alpine", { name: "alpine-morning-prep", archived: true });
  const archiveCall = calls.find((c) => c.name === "archive_skill" && c.args.archived === true);
  assert.equal(archiveCall.args.name, "alpine-morning-prep");
  assert.equal(archiveCall.args.requestedBy, "Pat");

  // Restoring an archived custom skill (Undo) remains allowed within this workspace visit.
  await detail.archiveSkill("alpine", { name: "alpine-morning-prep", archived: false });
  const restoreCall = calls.find((c) => c.name === "archive_skill" && c.args.archived === false);
  assert.equal(restoreCall.args.name, "alpine-morning-prep");
});

test("SkillsWorkspaceView and SkillDetail render folders, library skills, notes, custom skills and instructions", async () => {
  const sampleSkills = {
    businessId: "alpine",
    canChange: true,
    teams: [{ slug: "bakery-group", name: "Bakery Group", canChange: true }],
    folders: [{ name: "Marketing", on: true, customerRequired: false, skills: 1, waitingOn: [] }],
    skills: [{
      name: "copychief",
      folder: "Marketing",
      version: 3,
      description: "Critique ad drafts",
      needs: ["meta-ads"],
      reason: "folder",
      state: "on",
      missing: [],
      note: { version: 1, text: "Keep headlines short.", baseVersion: 2, stale: true, updatedAt: "2026-12-10T00:00:00Z" },
    }],
    teamSkills: [{
      name: "bakery-group-playbook",
      team: "bakery-group",
      version: 1,
      description: "Group launch rules",
      needs: [],
      maintainedBy: "team",
      reason: "added",
      state: "on",
      missing: [],
    }],
    ownSkills: [{
      name: "alpine-daily-bread",
      version: 1,
      description: "Daily bake summary",
      needs: [],
      maintainedBy: "team",
      state: "on",
      missing: [],
    }],
    counts: { on: 3, waiting: 0, off: 0 },
  };

  const call = async (name) => {
    if (name === "get_business_skills") return sampleSkills;
    if (name === "get_skill") return { businessId: "alpine", name: "copychief", version: 3, body: "# Copychief steps", files: [{ path: "rubric.md", sizeBytes: 1024 }] };
    return {};
  };

  const work = workStore(call);
  const detail = skillsDetailStore(call, work);
  await work.loadSkills("alpine");
  await detail.loadSkill("alpine", "copychief");

  const react = makeReact();
  const { SkillsWorkspaceView, SkillDetail } = skillsScreens(react, work, detail);
  react.reset();
  const listText = textOf(renderTree(SkillsWorkspaceView({ businessId: "alpine", businessName: "Alpine Bakery", jobs: [] })));
  assert.match(listText, /3\s+On/);
  assert.match(listText, /New skill/);
  assert.match(listText, /Marketing/);
  assert.match(listText, /alpine-daily-bread/);
  assert.match(listText, /bakery-group-playbook/);
  assert.match(listText, /copychief/);
  assert.match(listText, /Note needs review/);

  const detailReact = makeReact();
  const Detail = skillsScreens(detailReact, work, detail).SkillDetail;
  detailReact.reset();
  const detailText = textOf(renderTree(Detail({
    businessId: "alpine",
    businessName: "Alpine Bakery",
    skillsData: sampleSkills,
    item: sampleSkills.skills[0],
    kind: "shared",
    jobs: [{ id: "j1", name: "Weekly ad review", skills: [{ name: "copychief" }] }],
    onBack: () => {},
  })));
  assert.match(detailText, /Skill updated since your note/);
  assert.match(detailText, /Keep headlines short/);
  assert.match(detailText, /Weekly ad review/);
  assert.match(detailText, /# Copychief steps/);
  assert.match(detailText, /rubric\.md/);
});

test("workspaceCall.noteWorkspaceSync populates teams, owned skills and jobs from Client Sync /workspace", async () => {
  const calls = [];
  const call = workspaceCall(
    { valid: () => true },
    { current: { businessId: "alpine", name: "Alpine Bakery" }, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      return { ok: true, name: args.name };
    },
  );
  call.noteWorkspaceSync({
    goalsAndJobs: { goals: [], unlinkedJobs: [{ id: "sw_1" }] },
    skills: {
      teams: [{ slug: "northstar", name: "Northstar", canChange: true }],
      ownSkills: [{ name: "alpine-custom" }],
      teamSkills: [{ name: "northstar-seo", team: "northstar" }],
    },
  });
  await call("save_skill", { team: "northstar", name: "northstar-new", description: "Desc", body: "# Body" });
  await call("archive_skill", { name: "alpine-custom", archived: true });
  await call("update_standing_work", { standingWorkId: "sw_1", expectedVersion: 1, status: "paused" });
  assert.deepEqual(calls.map((c) => c.name), ["save_skill", "archive_skill", "update_standing_work"]);
});
