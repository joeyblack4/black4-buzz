// ---- Black 4 Data, Numbers: what each number means, in a person's words --------
// Zero React, zero network. Platform Control defines and counts every number; this
// groups the reads and says each answer plainly. Unknown is never shown as zero.

const NUMBERS_WINDOWS = Object.freeze([["last_7_days", "Last 7 days"], ["last_30_days", "Last 30 days"], ["last_90_days", "Last 90 days"], ["month_to_date", "This month so far"], ["previous_month", "Last month"], ["quarter_to_date", "This quarter so far"], ["year_to_date", "This year so far"]]);
/** Two days a person picked, as Black 4 reads them, or what's wrong with them. Today isn't counted yet, and a year is
 * the longest that can be drawn beside the year before it. */
export function numbersDates(from, to, today = new Date().toLocaleDateString("en-CA")) {
  const day = (value) => /^\d{4}-\d\d-\d\d$/.test(value ?? "") && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
  if (!day(from) || !day(to)) return { window: null, problem: "" };
  const problem = from > to ? "The first day comes after the last." : to >= today ? "Pick days that are over. Today is still being counted." : numbersDays(from, to) > 366 ? "Pick a year or less." : "";
  return { window: problem ? null : `${from}..${to}`, problem };
}
const NUMBERS_PER_READ = 20;

/** Anyone who reads the data sees its numbers. Answering asks for work; disputing changes what a number is trusted for.
 * Single orders and customers are for the people who run the business, as in the web app. */
export function numbersPermissions(account, businessId) {
  const has = (permission) => workspaceCan(account, businessId, permission);
  return { view: has("data:view"), answer: has("data:view") && has("work:request"), dispute: has("data:view") && has("connections:manage"), records: has("data:view") && has("business:manage") };
}

const numbersTracked = (metric) => !metric?.unbound_objects?.length;
const numbersGap = (metric) => metric?.unmapped_fields?.[0] ?? null;
/** ready: the business's data can answer it. waiting: it needs data that isn't loaded yet. */
export function numbersSplit(metrics) {
  const split = { ready: [], waiting: [] };
  for (const metric of Array.isArray(metrics) ? metrics : []) if (metric?.key) split[numbersTracked(metric) && !numbersGap(metric) ? "ready" : "waiting"].push(metric);
  for (const list of Object.values(split)) list.sort((a, b) => numbersName(a).localeCompare(numbersName(b)));
  return split;
}
export const numbersName = (metric) => String(metric?.label || metric?.key || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Numbers counted from one thing are read together. One made of a fixed query can only be read alone. */
export function numbersReads(metrics) {
  const together = new Map(), alone = [];
  for (const metric of numbersSplit(metrics).ready) {
    const thing = metric.object ?? metric.objects?.[0];
    if (!thing || ["sql", "external"].includes(metric.type)) alone.push([metric.key]);
    else together.set(thing, [...(together.get(thing) ?? []), metric.key]);
  }
  return [...[...together.values()].flatMap((keys) => Array.from({ length: Math.ceil(keys.length / NUMBERS_PER_READ) }, (_, i) => keys.slice(i * NUMBERS_PER_READ, (i + 1) * NUMBERS_PER_READ))), ...alone];
}

/** Black 4 has too much to do at once; the same question works a moment later. */
export const numbersBusy = (error) => error?.status === 429 || ["rate_limited", "too_many_requests"].includes(error?.serverCode ?? error?.code);
/** Nothing is wrong with the number itself: Black 4 was busy, out of reach or took too long. */
export const numbersAway = (error) => numbersBusy(error) || ["offline", "timeout", "retry"].includes(error?.code) || error?.status >= 500 || error?.serverCode === "warehouse_not_connected";
/** The data was reached and wouldn't count it: the definition or what's behind it has to change, so asking again doesn't help. */
const numbersRefused = (error) => (error?.serverCode ?? error?.code) === "warehouse_request_refused";
/** Why a number has no figure, in a person's words. `said`: what the data itself answered, for whoever fixes it. */
export function numbersProblem(error, metric) {
  if (!numbersRefused(error)) return { problem: numbersBusy(error) ? "Black 4 is busy right now." : numbersAway(error) ? "Black 4 didn't answer." : dataProblem(error) };
  const said = String(error?.message ?? "").replace(/^MDW request failed \(\d+\):\s*/, "").replace(/^validation:\s*/, "").replace(/^Warehouse query failed:\s*/, "").trim().slice(0, 1200);
  return { problem: metric?.type === "external" ? "The connected warehouse this number comes from didn't let Black 4 read it." : "Black 4 can't count this number until its definition or its data is fixed.", ...(said ? { said } : {}) };
}
/** Whether an answer is for the number's own days instead of a period someone picked. */
export const numbersOwnDays = (answer) => answer?.result?.metric?.queryable === false && !answer.result.window;
/** Some numbers always cover their own days, whatever period is picked. Says which, in the definition's own words when they aren't known. */
export function numbersOwnPeriod(window) {
  const said = String(window ?? "").trim(), days = /^(?:trailing|last)[ _](\d+)[ _]days$/i.exec(said)?.[1], final = /^(\d+) final days/i.exec(said)?.[1];
  if (days) return `Always the last ${days} days`;
  if (final) return `Always the last ${final} days that are complete`;
  return /^(current|now|latest\b.*)$/i.test(said) ? "Always the latest count" : "Always its own period";
}

/** Whether this is Black 4's last answer, with a newer one being counted. */
export const numbersAgain = (answer) => answer?.stored?.refreshing === true;
/** One answer's value for each number it was asked for. Data is only as fresh as its stalest part. */
export function numbersFrom(keys, answer) {
  const result = answer?.result ?? {}, row = result.values?.[0] ?? {}, sets = result.datasets ?? [];
  const fresh = sets.map((set) => set.freshness_as_of).filter(Boolean).sort();
  const base = { from: result.window?.start ?? null, to: result.window?.end ?? null, zone: result.window?.timezone ?? null, asOf: sets.length && fresh.length === sets.length ? fresh[0] : null,
    engines: [...new Set(sets.map((set) => set.engine).filter(Boolean))], again: numbersAgain(answer), ...(numbersOwnDays(answer) ? { own: numbersOwnPeriod(result.metric.window) } : {}) };
  return keys.map((key, i) => [key, { ...base, value: numbersFinite(key in row ? row[key] : i === 0 ? result.value : null) }]);
}
/** What a number can be split by: only what every part of it can answer, since a business's data may not hold them all.
 * An id gives way to its name, and a sort order to what it orders. */
export function numbersSplits(metric, objects = []) {
  const parts = (metric?.objects ?? []).map((key) => objects.find((object) => object.key === key)?.binding?.fields);
  if (!parts.length || parts.some((fields) => !fields)) return [];
  const asked = (metric.dimensions ?? []).filter((name) => /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) && parts.every((fields) => name in fields));
  return asked.filter((name) => !(name.endsWith("_id") && asked.includes(`${name.slice(0, -3)}_name`)) && !(name.endsWith("_order") && asked.includes(name.slice(0, -6))))
    .map((name) => ({ id: name, label: numbersName({ label: name.replace(/_(name|id)$/, "") }) }));
}
/** A split's rows, biggest first. One the data didn't name says so; one without a value is last and never zero. */
export function numbersParts(name, answer, metric) {
  const rows = answer?.result?.values;
  if (!Array.isArray(rows)) return null;
  return rows.map((row, at) => { const value = numbersFinite(row.value ?? row[metric?.key]), said = row[name] === true ? "Yes" : row[name] === false ? "No" : String(row[name] ?? "").trim();
    return { id: `${at}`, label: said || "Not set", quiet: !said, value, text: numbersText(value, metric) }; })
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.label.localeCompare(b.label));
}
const numbersFinite = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

const numbersDay = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 864e5).toISOString().slice(0, 10);
const numbersDays = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1;
/** The same number of days, right before these. Null when the period isn't known. */
export function numbersBefore(from, to) {
  const days = numbersDays(from, to);
  return days > 0 ? { from: numbersDay(from, -days), to: numbersDay(from, -1), days } : null;
}
/** Every day of the period with its value, for each number. A day the data says nothing about is null, never zero.
 * `since`: the first day anything was counted, so a period from before the data began isn't compared with. */
export function numbersDaily(keys, answer, from, to) {
  const rows = Array.isArray(answer?.result?.values) ? answer.result.values : [], days = numbersDays(from, to);
  return keys.map((key, i) => {
    const held = new Map(rows.map((row) => [String(row.period ?? "").slice(0, 10), numbersFinite(key in row ? row[key] : i === 0 ? row.value : null)]).filter(([, value]) => value !== null));
    return [key, { since: [...held.keys()].sort()[0] ?? null, points: days > 0 ? Array.from({ length: days }, (_, n) => { const day = numbersDay(from, n); return { day, label: numbersDayLabel(day), value: held.get(day) ?? null }; }) : [] }];
  });
}
const numbersDayLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Whether the data reaches past the period's last day, on the business's own calendar. Unknown freshness is not a yes. */
export function numbersComplete(held) {
  if (!held?.asOf || !held.to || Number.isNaN(Date.parse(held.asOf))) return false;
  let day; try { day = new Date(held.asOf).toLocaleDateString("en-CA", { timeZone: held.zone || "UTC" }); } catch { day = held.asOf.slice(0, 10); }
  return day > held.to;
}
/** How the period moved against the one before, or why that can't be said fairly: part of either period may be missing. */
export function numbersChange(held, metric) {
  if (!held || held.reading || typeof held.value !== "number" || typeof held.before !== "number") return null;
  const before = numbersBefore(held.from, held.to);
  if (!before || !numbersComplete(held)) return null;
  // Data that begins part way through the earlier period would make growth out of nothing.
  if (!held.since || numbersDays(before.from, held.since) > Math.max(2, before.days * 0.2)) return null;
  const by = held.value - held.before, share = metric?.format === "percent";
  if (!share && !held.before) return null;
  const size = share ? by * 100 : (by / Math.abs(held.before)) * 100, shown = Math.abs(size) < 10 ? Math.round(size * 10) / 10 : Math.round(size);
  const direction = shown > 0 ? "up" : shown < 0 ? "down" : "flat", good = metric?.direction === "up" ? "up" : metric?.direction === "down" ? "down" : null;
  const figure = Math.abs(shown).toLocaleString("en-US");
  return { direction, tone: direction === "flat" || !good ? "even" : direction === good ? "good" : "bad", text: direction === "flat" ? "No change" : `${figure}${share ? " pts" : "%"}`, than: `vs the ${before.days} days before`, before: held.before };
}
/** Why a known value has no change beside it, in a person's words. */
export const numbersNoChange = (held) => (numbersComplete(held) ? "There isn't enough data before this to compare with." : held?.asOf ? "The last days may still be arriving, so it isn't compared yet." : "");
/** A figure short enough for a card or an axis: "$1.2M". Below a million it is printed in full. */
export function numbersShort(value, metric, from = 1e6) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) < from || metric?.format === "percent") return numbersText(value, metric);
  const money = metric?.format === "currency" || /^(currency|usd)$/i.test(metric?.unit ?? "");
  return `${value < 0 ? "-" : ""}${money ? "$" : ""}${Math.abs(value).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`;
}

export function numbersText(value, metric) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Unknown";
  const show = (maximumFractionDigits, of = value) => of.toLocaleString("en-US", { maximumFractionDigits });
  if (metric?.format === "currency" || /^(currency|usd)$/i.test(metric?.unit ?? "")) {
    const cents = Math.abs(value) < 100 && !Number.isInteger(value);
    return `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", cents ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;
  }
  if (metric?.format === "percent") return `${show(1, value * 100)}%`;
  if (metric?.format === "ratio" || metric?.unit === "ratio") return show(2);
  return show(Math.abs(value) < 10 ? 1 : 0);
}

/** How far a number can be trusted: the business's word on it, or that nobody has given one. */
export function numbersStanding(metric) {
  if (metric?.verified_status === "disputed") return { tone: "bad", label: "Disputed" };
  if (metric?.certification?.certified) return { tone: "good", label: "Checked against your report" };
  if (["business_confirmed", "verified"].includes(metric?.verified_status)) return { tone: "good", label: "Confirmed" };
  return { tone: "unknown", label: "Not confirmed yet" };
}

/** A person can vouch for a single number without a report. In a batch, each
 * number needs its own current match. Bindings do not accept comparison IDs. */
export function numbersUnconfirmed(model) {
  const things = (Array.isArray(model?.objects) ? model.objects : [])
    .filter((object) => object?.key && object.binding && numbersStanding(object.binding).tone === "unknown");
  const numbers = numbersSplit(model?.metrics).ready
    .filter((metric) => numbersStanding(metric).tone === "unknown")
    .flatMap((metric) => {
      const checkId = numbersCheckId(metric);
      return checkId ? [{ ...metric, checkId }] : [];
    });
  return { things, numbers };
}

/** Plain count for Confirm all: "2 things and 5 numbers", "1 thing", "3 numbers". */
export function numbersUnconfirmedLabel({ things = [], numbers = [] } = {}) {
  const count = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : "");
  return [count(things.length, "thing", "things"), count(numbers.length, "number", "numbers")].filter(Boolean).join(" and ");
}

function numbersCheckId(metric) {
  const check = metric?.certification?.latestCheck;
  if (check?.current !== true || check.matched !== true) return null;
  if (check.metricKey != null && check.metricKey !== metric.key) return null;
  return typeof check.id === "string" && check.id.trim() ? check.id : null;
}

/** The latest comparison with the business's own report, as it's said: both figures, and whether it still proves anything. */
export function numbersProof(metric) {
  const check = metric?.certification?.latestCheck;
  if (!check) return null;
  const when = numbersPeriod(check.period), both = `${check.report || "Your report"} says ${numbersText(check.theirs, metric)}. Black 4 counts ${numbersText(check.ours, metric)}${when ? ` for ${when}` : ""}.`;
  if (!check.current) return { tone: "unknown", title: "Compared before this changed", text: `${both} How it's counted has changed since, so compare it again.`, checkId: null };
  return check.matched ? { tone: "good", title: "It matches your report", text: both, checkId: numbersCheckId(metric) } : { tone: "bad", title: "It doesn't match your report", text: both, checkId: null };
}
/** "2026-10-01..2026-10-31" as "October 2026", other spans as their days. */
export function numbersPeriod(period) {
  const [from, to] = String(period ?? "").split(".."), month = /^(\d{4})-(\d\d)/.exec(from ?? "");
  if (!month) return "";
  const last = new Date(Date.UTC(+month[1], +month[2], 0)).toISOString().slice(0, 10);
  return !to || (from.endsWith("-01") && to === last) ? new Date(`${month[0]}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : numbersRange(from, to);
}
/** The months that are over, newest first: a report figure only compares with a closed period. */
export function numbersMonths(now = new Date(), count = 12) {
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1 - i, 1)).toISOString().slice(0, 7)).map((id) => ({ id, label: numbersPeriod(id) }));
}
/** A figure typed the way a report prints it: "$81,250.40", "12.5%", "(300)". A percentage is kept as its fraction, as Black 4 counts it. Null when it isn't a number. */
export function numbersTyped(text, metric) {
  const raw = String(text ?? "").trim(), body = raw.replace(/^\((.*)\)$/, "-$1").replace(/[$,\s]/g, ""), percent = body.endsWith("%"), figure = percent ? body.slice(0, -1) : body;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(figure)) return null;
  const value = Number(figure);
  return percent || metric?.format === "percent" ? Number((value / 100).toPrecision(12)) : value;
}

export const numbersMatch = (metric, query) => { const wanted = String(query ?? "").trim().toLowerCase();
  return !wanted || [metric.label, metric.key, metric.description, ...(metric.synonyms ?? [])].some((word) => String(word ?? "").toLowerCase().includes(wanted)); };

/** "a", "a and b", "a, b and 3 more". */
export function numbersList(words, max = 3) {
  if (words.length <= 1) return words[0] ?? "";
  return words.length > max ? `${words.slice(0, max - 1).join(", ")} and ${words.length - max + 1} more` : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}
export const numbersQuestionId = (question) => `${question.object}:${question.questionId}`;
/** A sign-in such as "black4-mcp:pat@larkfield.example|client_01|Codex" reads as "pat@larkfield.example with Codex". */
export function numbersWho(raw) {
  const parts = String(raw ?? "").split("|").map((part) => part.replace(/^black4-mcp:/, "").trim()).filter((part) => part && !/^(client_|nostr:|service_key)/.test(part));
  return parts.length > 1 ? `${parts[0]} with ${parts.at(-1)}` : parts[0] ?? "";
}
/** "2026-11-15" to "2026-12-14" as "Nov 15 to Dec 14". Calendar days, so no time zone moves them. */
export function numbersRange(from, to) {
  const day = (value) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return /^\d{4}-\d\d-\d\d$/.test(from ?? "") && /^\d{4}-\d\d-\d\d$/.test(to ?? "") ? `${day(from)} to ${day(to)}` : "";
}
