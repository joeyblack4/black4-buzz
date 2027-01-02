// ---- Black 4 Jobs: editing a job ----
// Pure: what the form holds, what is wrong with it, and only what changed.

const JOB_DAY_NAMES = Object.freeze(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
const JOB_EVERY = Object.freeze([5, 10, 15, 30, 60, 120, 240, 360, 720, 1440]);
const JOB_ZONES = Object.freeze(["America/Los_Angeles", "America/Denver", "America/Phoenix", "America/Chicago", "America/New_York", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Europe/Paris", "Asia/Tokyo", "Australia/Sydney", "UTC"]);
/** Platform Control's own default, for a schedule that names no time zone. */
const JOB_DEFAULT_ZONE = "America/Los_Angeles";
const JOB_LIMITS = Object.freeze({ name: 160, summary: 2000, why: 1000, instructions: 8000, note: 4000, skills: 20, goals: 20, files: 30 });

const jobOwnZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || JOB_DEFAULT_ZONE; } catch { return JOB_DEFAULT_ZONE; } };
const jobList = (items) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const jobSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const jobSameSet = (a, b) => jobSame([...a].sort(), [...b].sort());

/** "16:30" as "4:30 PM". */
function jobClock(time) {
  const [hour, minute] = String(time).split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/** "8am, 4:30 pm and 17:15" as ["08:00", "16:30", "17:15"]. */
export function jobTimes(text) {
  const times = [];
  for (const part of String(text ?? "").split(/,|;|\n|\band\b/i).map((value) => value.trim()).filter(Boolean)) {
    const match = /^(\d{1,2})(?::([0-5]\d))?\s*([ap])?\.?(?:m\.?)?$/i.exec(part);
    const half = match?.[3]?.toLowerCase(), hour = Number(match?.[1]), minute = match?.[2] ?? "00";
    if (!match || (half ? hour < 1 || hour > 12 : hour > 23)) return { problem: `"${part}" isn't a time. Write it like 9:00 AM or 4:30 PM.` };
    if (!half && !match[2]) return { problem: `Is ${part} in the morning or the evening? Write it like ${part}:00 AM.` };
    times.push(`${String(half ? (hour % 12) + (half === "p" ? 12 : 0) : hour).padStart(2, "0")}:${minute}`);
  }
  const unique = [...new Set(times)].sort();
  if (!unique.length) return { problem: "Add at least one time, like 9:00 AM." };
  return unique.length > 24 ? { problem: "That's more than 24 times a day. Use every so often instead." } : { times: unique };
}

/** A job's schedule as the form holds it. */
function jobScheduleDraft(schedule, endsAt = null, zone = jobOwnZone()) {
  return {
    way: !schedule ? "none" : schedule.everyMinutes ? "every" : "times",
    times: (schedule?.times ?? ["09:00"]).map(jobClock).join(", "),
    days: schedule?.days?.length ? [...schedule.days].sort() : schedule ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5],
    zone: schedule ? schedule.timezone ?? JOB_DEFAULT_ZONE : zone,
    every: schedule?.everyMinutes ?? 60,
    ends: jobEndsDay(endsAt),
  };
}

/** The schedule Platform Control saves, or what is wrong with it. */
export function jobScheduleFrom(draft) {
  if (draft.way === "none") return { schedule: null };
  if (draft.way === "every") return { schedule: { everyMinutes: draft.every } };
  const read = jobTimes(draft.times);
  if (read.problem) return read;
  if (!draft.days.length) return { problem: "Pick at least one day." };
  return { schedule: { times: read.times, ...(draft.days.length < 7 ? { days: [...draft.days].sort() } : {}), timezone: draft.zone } };
}

/** The last day a job runs, in the viewer's own calendar, and back. */
function jobEndsDay(endsAt) {
  const at = endsAt ? new Date(endsAt) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}
const jobEndsAt = (day) => day ? new Date(`${day}T23:59:59`).toISOString() : null;

function jobZoneName(zone) {
  if (zone === "UTC") return "UTC";
  try { return new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value ?? zone; }
  catch { return zone; }
}
function jobEveryWords(minutes) {
  if (minutes === 1440) return "Every 24 hours";
  if (minutes % 60) return `Every ${minutes} minutes`;
  return minutes === 60 ? "Every hour" : `Every ${minutes / 60} hours`;
}

/** A schedule as a person says it: "Weekdays at 9:00 AM". The zone shows when it isn't the viewer's. */
export function jobScheduleSaid(schedule, own = jobOwnZone()) {
  if (!schedule) return "Runs only when you or an agent asks.";
  if (schedule.everyMinutes) return `${jobEveryWords(schedule.everyMinutes)}, day and night.`;
  const days = schedule.days?.length ? schedule.days : [0, 1, 2, 3, 4, 5, 6];
  const when = days.length === 7 ? "Every day" : jobSame(days, [1, 2, 3, 4, 5]) ? "Weekdays" : jobSame(days, [0, 6]) ? "Weekends"
    : days.length === 1 ? `Every ${JOB_DAY_NAMES[days[0]]}` : jobList(days.map((day) => `${JOB_DAY_NAMES[day]}s`));
  const zone = schedule.timezone ?? JOB_DEFAULT_ZONE;
  return `${when} at ${jobList((schedule.times ?? []).map(jobClock))}${zone === own ? "" : `, ${jobZoneName(zone)}`}.`;
}

/** What the signed-in person may do with this business's jobs. `people`: they may read who works there. */
export function jobsAccess(account, businessId) {
  const has = (permission) => workspaceCan(account, businessId, permission);
  return { staff: account?.kind === "staff", manage: has("business:manage"), create: has("business:manage") || has("work:request"), run: has("work:request"), people: has("users:manage"), email: String(account?.email ?? "").trim().toLowerCase() };
}

// A customer's detail may list only their company even when other companies share the job.
function jobAtOneBusiness(job, businessId) {
  const ids = job?.businessIds ?? [businessId];
  return Boolean(job && !job.shared && !job.allActive && ids.length === 1 && ids[0] === businessId);
}

/** Who may open the editor: Platform Control checks every save again. */
export function jobMayEdit(job, businessId, access) {
  if (!job || !access) return false;
  // Someone's own job: only they change what it does.
  if (job.personal) return !!access.email && String(job.owner ?? "").trim().toLowerCase() === access.email;
  if (access.staff) return access.manage !== false;
  return Boolean(access.manage && jobAtOneBusiness(job, businessId));
}

// A schedule changes what a job does. An Admin may pause a teammate's job without being its editor.
function jobMayRepeat(job, businessId, access) {
  return job?.kind === "project" && jobMayEdit(job, businessId, access) && (!job.personal || access.run === true);
}

/** Updates and conversation links both call record_job_activity. */
export function jobMayRecord(job, businessId, access) {
  if (!job || !businessId || !access) return false;
  if (access.staff) return Boolean(access.manage);
  if (!jobAtOneBusiness(job, businessId)) return false;
  if (job.personal) return Boolean(access.run && jobMayEdit(job, businessId, access));
  return Boolean(job.kind === "project" ? access.run : access.manage);
}

/** Who may change who approves a job for this business: matches `assign_owner` on the server.
 * Unlike `jobMayEdit`, a customer Admin can set their own business's approver on a shared job. */
export function jobMaySetApprover(job, businessId, access) {
  if (!job || !businessId || !access) return false;
  if (job.personal) return !!access.email && String(job.owner ?? "").trim().toLowerCase() === access.email;
  if (access.staff) return access.manage !== false;
  return Boolean(access.manage);
}

/** Who approves a job's Reviews at `businessId` (`businessApprovers`).
 * Missing `businessApprovers` means an older server that doesn't know about approvers yet (show nothing);
 * an object without `businessId` means Anyone. */
export function jobApprover(job, businessId) {
  const map = job?.businessApprovers;
  if (!businessId || !map || typeof map !== "object" || Array.isArray(map)) return null;
  const raw = map[businessId];
  if (!raw || typeof raw !== "object" || (raw.kind !== "team" && raw.kind !== "person")) {
    return { kind: "anyone", id: "anyone", name: "Anyone", can: true };
  }
  const id = String(raw.id ?? "").trim();
  const name = String(raw.name ?? "").trim();
  return { kind: raw.kind, id: id || name || "anyone", name, can: raw.can !== false };
}

/** Approvable people from `get_business_access`, deduped by `personId` (`who.person.id`) so a person with two sign-ins appears once. */
function jobApproverPeople(peopleData) {
  const memberships = Array.isArray(peopleData?.memberships) ? peopleData.memberships : [];
  const byPerson = new Map();
  for (const m of memberships) {
    if (m?.status !== "active" || !m.workosUserId || m.roleSlug === "business-viewer") continue;
    if (m.agent || m.kind === "agent" || m.actorKind === "agent" || m.isAgent === true) continue;
    const id = String(m.workosUserId).trim();
    if (!id) continue;
    const personId = typeof m.personId === "string" && m.personId.trim() ? m.personId.trim() : "";
    const key = personId || id;
    const name = String(m.name ?? "").trim();
    const email = String(m.email ?? "").trim();
    const prev = byPerson.get(key);
    if (!prev || (!prev.hasName && name)) {
      byPerson.set(key, {
        id,
        personId,
        hasName: Boolean(name),
        label: name || email || id,
        detail: name && email ? email : undefined,
      });
    }
  }
  return [...byPerson.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The option id in `jobApproverOptions` matching `approver`.
 * The server returns `who.person.id` (`acct_…`) for a named person while `assign_owner` takes a `workosUserId` (`user_…`). */
export function jobApproverSelectedId(approver, peopleData = null) {
  if (!approver) return "";
  if (approver.kind === "person" && approver.id) {
    const match = jobApproverPeople(peopleData).find((person) => person.personId === approver.id || person.id === approver.id);
    if (match) return match.id;
  }
  return approver.id;
}

/** Choices for "Who approves": Anyone, named teams, people who can approve, and a typed fallback. */
export function jobApproverOptions(approver, peopleData = null) {
  const options = [{ id: "anyone", label: "Anyone", detail: "Everyone who can approve" }];
  const seen = new Set(["anyone"]);
  const groups = (Array.isArray(peopleData?.toolAccess?.groups) ? peopleData.toolAccess.groups : [])
    .filter((group) => group?.groupId && String(group.name ?? "").trim())
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  for (const group of groups) {
    const id = String(group.groupId);
    if (seen.has(id)) continue;
    seen.add(id);
    const count = Array.isArray(group.members) ? group.members.length : null;
    options.push({
      id,
      label: String(group.name).trim(),
      detail: count == null ? "Team" : `Team · ${count} ${count === 1 ? "person" : "people"}`,
    });
  }
  const people = jobApproverPeople(peopleData);
  for (const person of people) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    options.push({ id: person.id, label: person.label, detail: person.detail });
  }
  if (approver && approver.kind !== "anyone" && approver.id) {
    const selectedId = jobApproverSelectedId(approver, peopleData);
    const existing = options.find((opt) => opt.id === selectedId);
    if (existing) {
      if (approver.can === false) existing.detail = "Needs an approver";
    } else {
      options.splice(1, 0, {
        id: approver.id,
        label: approver.name || (approver.can === false ? "Needs an approver" : approver.kind === "team" ? "Named team" : "Named person"),
        detail: approver.can === false ? "Needs an approver" : approver.kind === "team" ? "Team" : "Person",
      });
    }
  }
  if (!people.length && !seen.has("me")) options.push({ id: "me", label: "Me" });
  options.push({ id: "?", label: "Someone else…" });
  return options;
}

/** A job as the form holds it, for the business on screen. */
export function jobDraft(job, businessId) {
  return {
    name: job.name ?? "", summary: job.summary ?? "", why: job.why ?? "", instructions: job.instructions ?? "",
    schedule: jobScheduleDraft(job.schedule ?? null, job.endsAt),
    due: jobEndsDay(job.dueAt),
    asks: job.approval !== "auto",
    reviewer: job.businessAssignees?.[businessId]?.userId || job.assigneeUserId || "",
    goals: [...(job.goalPaths ?? [])], skills: (job.skills ?? []).map((skill) => skill?.name ?? skill),
    files: [...(job.contextPaths ?? [])], ownFiles: [...(job.businessContextPaths?.[businessId] ?? [])],
    note: job.businessNotes?.[businessId] ?? "",
  };
}

export function jobDraftProblem(draft, { recurring = true } = {}) {
  const basics = workJobFormError(draft);
  if (basics) return basics;
  if (draft.instructions.length > JOB_LIMITS.instructions) return "Keep the instructions under 8,000 characters. Put the rest in a file the job reads.";
  if (draft.note.length > JOB_LIMITS.note) return "Keep the note under 4,000 characters.";
  return recurring ? jobScheduleFrom(draft.schedule).problem ?? "" : "";
}

/** Only what the person changed, as change_job_settings takes it. A job for several businesses keeps its reviewer,
 * note and added files to the one on screen. */
export function jobChanges(job, draft, businessId) {
  const from = jobDraft(job, businessId), changes = {};
  const several = !!job.allActive || (job.businessIds ?? []).length > 1;
  if (draft.name.trim() !== from.name) changes.name = draft.name.trim();
  // Cleared is null: Platform Control keeps a field that is left out.
  for (const key of ["summary", "why"]) if (draft[key].trim() !== from[key].trim()) changes[key] = draft[key].trim() || null;
  if (draft.instructions.trim() !== from.instructions.trim()) changes.instructions = draft.instructions.trim();
  if (draft.asks !== from.asks) changes.approval = draft.asks ? "review" : "auto";
  if (!jobSameSet(draft.goals, from.goals)) changes.goalPaths = draft.goals;
  if (!jobSameSet(draft.skills, from.skills)) changes.skills = draft.skills;
  if (!jobSameSet(draft.files, from.files)) changes.contextPaths = draft.files;
  if (!jobSameSet(draft.ownFiles, from.ownFiles)) changes.businessContextPaths = { [businessId]: draft.ownFiles };
  if (draft.note.trim() !== from.note.trim()) changes.businessNotes = { [businessId]: draft.note.trim() };
  if (draft.reviewer !== from.reviewer) {
    const own = !!job.businessAssignees?.[businessId]?.userId;
    if (own || several) changes.businessAssignees = { [businessId]: draft.reviewer };
    if (!several && (!own || !draft.reviewer)) changes.assigneeUserId = draft.reviewer || null;
  }
  if (job.kind === "project" && (draft.due ?? "") !== (from.due ?? "")) {
    changes.dueAt = jobEndsAt(draft.due);
  }
  if (job.kind !== "project" && !jobSame(draft.schedule, from.schedule)) {
    const { schedule } = jobScheduleFrom(draft.schedule);
    const { ends, ...shape } = draft.schedule, { ends: hadEnds, ...hadShape } = from.schedule;
    if (schedule !== undefined && !jobSame(shape, hadShape)) changes.schedule = schedule;
    if (ends !== hadEnds) changes.endsAt = jobEndsAt(ends);
  }
  return changes;
}

const JOB_FIELD_WORDS = Object.freeze({ name: "the name", summary: "what it delivers", why: "why it exists", instructions: "the instructions", schedule: "the schedule", endsAt: "the last day", dueAt: "the due date", approval: "whether it asks first", goalPaths: "the goals", skills: "the skills",
  contextPaths: "the files", businessContextPaths: "the files", businessNotes: "the note", assigneeUserId: "the reviewer", businessAssignees: "the reviewer" });

const jobFieldList = (fields) => jobList([...new Set(fields.map((field) => JOB_FIELD_WORDS[field] ?? field))]);

/** What Save will do, in words, so nobody has to scroll back over a long form. */
export const jobChangedSaid = (fields) => fields.length ? `You changed ${jobFieldList(fields)}.` : "Nothing changed yet.";

/** What a job about to be made will do: when it runs, and whether it asks first. */
export function jobSetupSaid(draft, { recurring = true } = {}) {
  if (!recurring) return "You and your agents keep at it until it's done.";
  const read = jobScheduleFrom(draft.schedule);
  return read.problem ? "" : `${jobScheduleSaid(read.schedule)} ${draft.asks ? "It asks before acting." : "It acts by itself."}`;
}

/** Someone saved this job first. Saving again puts these changes over theirs, so name what both changed. */
export function jobConflictWords(base, fresh, changes, businessId) {
  const theirs = fresh ? jobChanges(base, jobDraft(fresh, businessId), businessId) : {};
  const both = Object.keys(changes).filter((field) => field in theirs);
  return both.length ? `Someone else just changed this job, including ${jobFieldList(both)}. Save again to replace theirs with yours.`
    : "Someone else just changed this job. Your changes don't touch theirs, so you can save again.";
}

/** A new job set up like this one. It asks first, whatever the first one does, and a person starts it. */
const jobCopyDraft = (job, businessId) => ({ ...jobDraft(job, businessId), name: `${job.name ?? "Job"} (copy)`.slice(0, JOB_LIMITS.name), asks: true });

/** A draft as createJob takes it. */
function jobNewFields(draft, businessId, { kind = "recurring" } = {}) {
  const recurring = kind !== "project", files = [...new Set([...draft.files, ...draft.ownFiles])];
  return { kind, name: draft.name, summary: draft.summary, why: draft.why, instructions: draft.instructions, goalPaths: draft.goals, approval: draft.asks ? "review" : "auto",
    schedule: recurring ? jobScheduleFrom(draft.schedule).schedule ?? null : null,
    ...(recurring && draft.schedule.ends ? { endsAt: jobEndsAt(draft.schedule.ends) } : {}),
    ...(!recurring && draft.due ? { dueAt: jobEndsAt(draft.due) } : {}),
    ...(draft.skills.length ? { skills: draft.skills } : {}), ...(files.length ? { contextPaths: files } : {}),
    ...(draft.reviewer ? { assigneeUserId: draft.reviewer } : {}),
    ...(draft.note.trim() ? { businessNotes: { [businessId]: draft.note.trim() } } : {}) };
}
