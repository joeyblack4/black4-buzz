const CORONA_SLOTS = 96;
const CORONA_PAGE_SIZE = 500;
const CORONA_MAX_PAGES = 48;

function coronaDay(date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

function coronaCounts() {
  return { human: Array(CORONA_SLOTS).fill(0), agent: Array(CORONA_SLOTS).fill(0) };
}

function coronaTotal(bands) {
  return bands.reduce((total, count) => total + count, 0);
}

function coronaMerge(rows) {
  const counts = coronaCounts();
  for (const { human, agent } of rows) {
    for (let slot = 0; slot < CORONA_SLOTS; slot++) {
      counts.human[slot] += human[slot];
      counts.agent[slot] += agent[slot];
    }
  }
  return counts;
}

async function coronaRead(session, since, until, signal, authorTag) {
  const counts = coronaCounts();
  const seen = new Set();
  const humans = new Set();
  const agents = new Set();
  const result = (status) => ({ ...counts, status, humans, agents });
  let cursor = until;
  let partial = false;
  for (let page = 0; cursor >= since && page < CORONA_MAX_PAGES; page++) {
    const active = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    const events = await session.snapshotRead([{ kinds: [9], since, until: cursor, limit: CORONA_PAGE_SIZE }], {
      signal: active,
      priority: "background",
    });
    active.throwIfAborted();

    let oldest = cursor;
    for (const event of events) {
      if (event.kind !== 9 || event.created_at < since || event.created_at > cursor) continue;
      oldest = Math.min(oldest, event.created_at);
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      const local = new Date(event.created_at * 1000);
      const slot = local.getHours() * 4 + Math.floor(local.getMinutes() / 15);
      const agent = event.tags.some(([name]) => name === "auth");
      const authors = agent ? agents : humans;
      if (event.pubkey && authorTag) authors.add(authorTag(event.pubkey));
      (agent ? counts.agent : counts.human)[slot]++;
    }
    if (events.length < CORONA_PAGE_SIZE) return result(partial ? "partial" : "ready");

    // Keep the boundary second on the next page. A full page in just one
    // second cannot be paged further using Nostr's second-resolution cursor.
    if (oldest === cursor) {
      partial = true;
      cursor--;
    } else {
      cursor = oldest;
    }
  }
  return result("partial");
}

async function coronaReadDay(reader, viewer, memberships, day, signal, receive, now = Date.now(), authorTag) {
  const since = day.getTime() / 1000;
  const until = Math.min(Math.floor(now / 1000), coronaDay(day, 1).getTime() / 1000 - 1);
  const queue = memberships.values();
  await Promise.all(Array.from({ length: Math.min(3, memberships.length) }, async () => {
    for (const { id } of queue) {
      signal.throwIfAborted();
      let row;
      try {
        const snapshot = reader.retained({ viewer, communityOrigin: id });
        row = snapshot?.status === "ready" && snapshot.session?.snapshotRead
          ? await coronaRead(snapshot.session, since, until, signal, authorTag)
          : { status: "unavailable" };
      } catch {
        row = { status: "failed" };
      }
      signal.throwIfAborted();
      receive(id, row);
    }
  }));
}

export { coronaDay, coronaMerge, coronaReadDay };

// Buzz Vizz shows the past 179 completed local days, newest first as history
// loads. Hold only aggregates for this viewer and membership set in memory.
const CORONA_HISTORY_DAYS = 179;
function createCoronaHistory(reader, viewer, memberships) {
  const complete = new Map();
  const authors = new Map();
  const listeners = new Set();
  const authorTag = (pubkey) => {
    if (!authors.has(pubkey)) authors.set(pubkey, authors.size);
    return authors.get(pubkey);
  };
  const emit = () => listeners.forEach((listener) => listener());
  let active;
  let loading;
  const history = {
    days: new Map(),
    first: null,
    progress: { phase: "idle", daysDone: 0, daysWanted: CORONA_HISTORY_DAYS },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          active?.abort();
          active = undefined;
          loading = undefined;
        }
      };
    },
    ensure() {
      if (loading) return loading;
      const controller = new AbortController();
      active = controller;
      loading = run(controller.signal).catch(() => {
        if (controller.signal.aborted) return;
        history.progress.phase = "failed";
        history.progress.error = "Community history could not be loaded.";
        emit();
      }).finally(() => {
        if (active === controller) {
          active = undefined;
          loading = undefined;
        }
      });
      return loading;
    },
  };

  async function run(signal) {
    const today = coronaDay(new Date());
    const progress = { phase: "loading", daysDone: 0, daysWanted: CORONA_HISTORY_DAYS };
    history.progress = progress;
    emit();
    let consecutiveFailed = 0;
    let consecutiveEmpty = 0;
    const misses = new Map();
    for (let i = 1; i <= CORONA_HISTORY_DAYS; i++) {
      if (signal.aborted) return;
      const day = coronaDay(today, -i);
      const start = day.getTime() / 1000;
      let row = complete.get(start);
      if (!row) {
        const results = [];
        // A relay that was unavailable for the newest days shouldn't be
        // retried 179 times. Connected relays keep loading independently.
        const wanted = memberships.filter(({ id }) => (misses.get(id) ?? 0) < 3 || i % 14 === 0);
        await coronaReadDay(reader, viewer, wanted, day, signal, (id, sample) => {
          if (sample.status === "ready" || sample.status === "partial") {
            misses.delete(id);
            results.push(sample);
          } else {
            misses.set(id, (misses.get(id) ?? 0) + 1);
          }
        }, Date.now(), authorTag);
        if (results.length) {
          const buckets = coronaMerge(results);
          const read = results.filter((sample) => sample.status === "ready").length;
          row = {
            ...buckets, start, total: coronaTotal(buckets.human) + coronaTotal(buckets.agent),
            humans: [...new Set(results.flatMap((sample) => [...sample.humans]))],
            agents: [...new Set(results.flatMap((sample) => [...sample.agents]))],
            coverage: `${read} of ${memberships.length} communities fully read`,
          };
          if (read === memberships.length && i > 1) complete.set(start, row);
        }
      } else {
        for (const { id } of memberships) misses.delete(id);
      }
      if (signal.aborted) return;
      if (!row) {
        if (++consecutiveFailed === 3) break;
        continue;
      }
      consecutiveFailed = 0;
      history.days.set(start, row);
      progress.daysDone++;
      consecutiveEmpty = row.total === 0 ? consecutiveEmpty + 1 : 0;
      emit();
      if (consecutiveEmpty === 7 && misses.size === 0 && complete.has(start)) break;
    }
    if (signal.aborted) return;
    progress.phase = history.days.size ? "done" : "failed";
    if (progress.phase === "failed") progress.error = "No community history was available. Open a community and return to retry.";
    emit();
  }

  return history;
}

export { createCoronaHistory };
