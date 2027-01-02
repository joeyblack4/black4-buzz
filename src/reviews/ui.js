// ---- Reviews: the screens ------------------------------------------------------
// Drawn only with the Buzz UI kit. The work is the hero: the agent's artifact,
// live, filling a canvas, under one line with who made it and the question.
// A thin strip at the bottom says what approving permits and decides; every
// reason, the evidence and the exact request sit in one closed disclosure.

/** How long an open card in chat waits for what its job knows before it shows without it. */
const INLINE_JOB_WAIT_MS = 1500;

/** The screens over one reviewData store. `bridge`: { use, SignInPrompt,
 * browser, openThread? }. */
function reviewScreens(React, store, bridge) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { Button, IconButton, PanelHeader, Subview, PanelBody, EmptyState, Column, Actions, Stack, SectionTitle, Title, Caption, Strong, Lines, Line, Note, Status,
    Disclosure, Group, Row, Pre, Failure, TextField, CountBadge, Badge, Chip, ChipRow, DiffText, ChangeTable, MediaPair, DecisionBar, DecisionCard, MessageCard, MessageRow, Skeleton, SelectRow, ListGroup, Split, Toolbar,
    Avatar, Byline: BylineLine, Canvas, CanvasImage, ViewSwitch, QuietLine, Question, Tabs, LogoTile, GlyphTile } = ui;

  /** Shared chip props for the underlying tool / Black 4 system object being updated. */
  const destinationChipProps = (destination) => ({
    label: destination.name,
    picture: destination.logos?.length > 1 ? undefined : (destination.logo ?? undefined),
    pictures: destination.logos?.length > 1 ? destination.logos : undefined,
    tone: destination.systemObject ? "blue" : undefined,
    title: destination.state === "known" ? `Approving changes ${destination.system}` : destination.name,
  });
  /** Clear, unmistakable logo tile for rows and collapsed cards when a target tool is known. */
  const destinationTile = (destination, size = 32) => (destination?.state === "known" && destination.logo
    ? h(LogoTile, { src: destination.logo, size, title: destination.name, accent: destination.systemObject })
    : null);

  const CONNECTION_TEXT = {
    starting: "Connecting to Black 4…",
    "signing-in": "Waiting for you to sign in to Black 4.",
    "signed-out": "Not signed in to Black 4.",
    stopped: "Black 4 is stopped.",
    failed: "Black 4 is not connected.",
    "no-access": "Your account has no Black 4 access yet. Open Settings → Black 4 to ask for it.",
  };
  const VERDICT_WORDS = { approved: "Approve", changes_requested: "Ask for changes", rejected: "Reject" };
  const COMPOSE = {
    changes_requested: { label: "What should change?", send: "Ask for changes" },
    rejected: { label: "Why reject it?", send: "Reject" },
  };

  /** "2h" as a person says it: "2 hours". Anything else stays as Black 4 wrote it. */
  const reviewAgeWords = (age) => {
    const [, n, unit] = /^(\d+)([mhd])$/.exec(age ?? "") ?? [];
    return n ? `${n} ${{ m: "min", h: "hour", d: "day" }[unit]}${unit === "m" || n === "1" ? "" : "s"}` : age;
  };
  /** Re-renders when the store changes. */
  const useStore = () => {
    const [, setTick] = React.useState(0);
    const drawn = store.revision;
    React.useEffect(() => {
      const tick = () => setTick((n) => n + 1), off = store.subscribe(tick);
      if (store.revision !== drawn) tick(); // it changed between the draw and this
      return off;
    }, []);
    return drawn;
  };
  const useConnection = () => {
    const raw = bridge.use();
    return typeof raw === "string" ? { status: raw } : raw ?? { status: "failed" };
  };
  /** A clock that ticks while `active` (Undo countdowns). */
  const useTicking = (active) => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      if (!active) return undefined;
      const timer = setInterval(() => setTick((n) => n + 1), 250);
      return () => clearInterval(timer);
    }, [active]);
  };
  /** The Customer menu's value for every business. */
  const REVIEW_ALL_CUSTOMERS = "all";
  const STAKE_GLYPH = { money: "money", customers: "people", risk: "alert", none: null };

  /** Where Black 4 stands, while not connected: Sign in, or a line. */
  function NotConnected({ link, compact = false }) {
    if (bridge.SignInPrompt && ["signed-out", "signing-in", "idle"].includes(link.status)) return h(bridge.SignInPrompt, { compact });
    return h(Column, { gap: 2 },
      Line(CONNECTION_TEXT[link.status] ?? `Black 4: ${link.status}.`, { role: "status" }),
      link.detail ? Line(link.detail) : null,
      link.connect && (link.status === "failed" || link.status === "stopped") ? h(Button, { variant: "prominent", size: compact ? "sm" : "md", onClick: link.connect }, "Connect Black 4") : null);
  }

  // ---- who made it -----------------------------------------------------------------
  const ORIGIN_GLYPH = { job: "clock", request: "message", unknown: null };
  /** The job behind a review and what opens it: `{ id, name, open }`, or null. */
  function useJob(review, item) {
    const told = reviewJobOf(review, item);
    const { businessId, assetId } = review;
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      let live = true;
      if (!told && bridge.jobs) void bridge.jobs.find(businessId, assetId).then((found) => { if (live && found) setTick((n) => n + 1); });
      return () => { live = false; };
    }, [businessId, assetId, !!told]);
    const job = told ?? bridge.jobs?.peek(businessId, assetId) ?? null;
    return job ? { ...job, open: bridge.openJob?.(businessId, job.id) ?? null } : null;
  }
  /** The app that made it and the person it worked for. */
  const madeWith = (maker) => [maker.app, maker.person ? `for ${maker.person}` : null].filter(Boolean).join(" · ");
  /** The maker (a Buzz identity when the review names an agent key) and what
   * set it off. `size`: the avatar's. `inline`: one line, with `children` at its
   * end; the app and the person are in Details. */
  function Byline({ review, item, size = "small", inline = false, originLast = false, where, children }) {
    const { maker, origin } = reviewByline(review, item);
    const profile = maker.pubkey ? bridge.profile?.(maker.pubkey) : null;
    const name = profile?.name || maker.name;
    const job = useJob(review, item);
    const canOpen = origin.threadId && bridge.openThread;
    return h(BylineLine, {
      avatar: h(Avatar, { name, picture: profile?.picture, size, shape: maker.agent ? "squircle" : "circle" }),
      name, badge: maker.signed ? "Signed" : undefined,
      inline, originLast, detail: inline ? where : madeWith(maker) || undefined,
      origin: job ? (inline ? job.name : `From the job: ${job.name}`) : origin.text, originGlyph: ORIGIN_GLYPH[job ? "job" : origin.kind],
      onOrigin: job ? (job.open ?? undefined) : canOpen ? () => bridge.openThread(origin) : undefined,
    }, children);
  }

  // ---- the work itself: a canvas, by kind of work -------------------------------------
  /** An image of the work (or the platform's capture of a page), loaded through the MCP. */
  function usePicture(review, item, which) {
    const read = () => ({ which, src: which ? store.picture(review.businessId, review.assetId, item.key, which) : null });
    const [held, setHeld] = React.useState(read);
    React.useEffect(() => {
      let live = true;
      setHeld(read());
      if (which) store.image(review.businessId, review.assetId, item.key, which).then((src) => { if (live) setHeld({ which, src }); });
      return () => { live = false; };
    }, [review.assetId, item.key, item.version, which]);
    // A picture of one view is never shown under another.
    return (held.which === which ? held.src : null) ?? store.picture(review.businessId, review.assetId, item.key, which ?? "after");
  }
  /** Now / After above the work: two clear choices, each saying what it shows
   * (Joey, 2026-12-10: "much more obvious than they are today"). */
  const nowAfter = (shown, onChange, caption, { before = true, search = false } = {}) => [
    h(ViewSwitch, { key: "switch", label: "Show the work", value: shown, onChange,
      // Three fit one line in the side panel only as single words.
      items: [before ? { value: "before", label: "Now", detail: search ? undefined : "as it is today" } : null, { value: "after", label: "After", detail: search ? undefined : "with this change" },
        search ? { value: "search", label: "In search" } : null].filter(Boolean) }),
    caption && !search ? Caption(caption) : null,
  ];
  /** Canvas renderers, by kind: the artifact page; an image (Now / After); else
   * the plain fallback for reviews that carry no work to show. */
  const CANVAS = {
    /** The agent's artifact, live: the review's own preview of the work (never
     * the review application), with the platform's capture behind it while it loads. */
    page({ review, item, link, onFull }) {
      const at = [review.businessId, review.assetId, item.key], live = !!bridge.browser;
      // Now and Search open live, like After, when the review carries those pages.
      const views = {
        before: { link: live ? store.beforePreview(...at) : null, shot: store.hasBeforeCapture(...at) ? "beforeCapture" : null, label: `The page now: ${item.title}`, alt: `${item.title}: now` },
        after: { link: live ? link : null, shot: store.pictureKind(...at) === "capture" ? "capture" : null, label: `The work: ${item.title}`, alt: item.title },
        search: { link: live ? store.searchPreview(...at) : null, shot: store.hasSearchCapture(...at) ? "searchCapture" : null, label: `In search results: ${item.title}`, alt: `${item.title}: in search results` },
      };
      const has = (name) => !!(views[name].link || views[name].shot);
      const [which, setWhich] = React.useState("after");
      const shown = has(which) ? which : "after";
      const view = views[shown];
      const loaded = usePicture(review, item, view.shot), picture = view.shot ? loaded : null;
      // Only the capture knows how far a live page goes: Buzz draws the page itself out of the plugin's reach.
      const [height, setHeight] = React.useState({ of: null, tall: null });
      const image = picture || (shown !== "after" && !view.link) ? h(CanvasImage, { src: picture, alt: view.alt, onTall: view.link ? (tall) => setHeight({ of: picture, tall }) : undefined }) : null;
      const toolbar = has("before") || has("search") ? nowAfter(shown, setWhich, item.title, { before: has("before"), search: has("search") }) : null;
      // Nothing to show: one line, never a big empty frame.
      if (!view.link && !picture && !toolbar) return Note(item.capture === "pending" ? "Preparing a preview of the page." : "This page can't be shown here.");
      // The live page over its capture: the capture shows until the page paints.
      return h(Canvas, { label: view.label, toolbar, fit: live, onFull, live: !!view.link, tall: picture && height.of === picture ? height.tall : null },
        view.link ? h(ui.Layers, { key: view.link }, image, h(ui.LivePage, { View: bridge.browser, url: view.link, label: view.label, type: store.previewType(...at, shown) }))
          : image ?? Note(item.capture === "pending" ? "Preparing a preview of the page." : "This page can't be shown here."));
    },
    /** An image, large, with Now / After when there is a before. */
    media({ review, item, onFull }) {
      const before = store.hasBefore(review.businessId, review.assetId, item.key);
      const [which, setWhich] = React.useState("after");
      const shown = before ? which : "after";
      const src = usePicture(review, item, shown);
      return h(Canvas, { label: `The work: ${item.title}`, onFull,
        toolbar: before ? nowAfter(shown, setWhich, item.card?.show?.label ?? item.title) : null },
        h(CanvasImage, { src, alt: `${item.title}: ${shown === "before" ? "now" : "after"}` }));
    },
    /** Older reviews with no work to show: plain and quiet. */
    fallback({ item }) {
      const show = item.card?.show;
      const brief = item.brief ?? {};
      let change = null;
      if (show?.type === "fields" && show.rows?.length) {
        change = h(ChangeTable, { rows: show.rows.map((row) => ({ label: row.label, before: row.before ?? "", after: row.after ?? "", changed: (row.before ?? "") !== (row.after ?? "") })) });
      } else if (show?.type === "text") change = h(DiffText, { label: show.label, runs: wordDiff(show.before ?? "", show.after ?? "") });
      else if (show?.type === "list" && show.rows?.length) {
        change = h("div", null, show.label ? h(SectionTitle, { title: show.label }) : null,
          h(Group, null, ...show.rows.map((row, index) => h(Row, { key: `${index}`, title: row.label, description: row.detail }))));
      } else if (brief.before || brief.after) change = h(ChangeTable, { rows: [{ label: "", before: brief.before ?? "", after: brief.after ?? "", changed: brief.before !== brief.after }] });
      return change ?? Note(item.action || "No change was attached.");
    },
  };
  /** Which canvas a review item gets: its artifact page, its image, else the fallback. `onFull` opens it bigger. */
  function Work({ review, item, link, onFull }) {
    if (link) return h(CANVAS.page, { review, item, link, onFull });
    if (store.pictureKind(review.businessId, review.assetId, item.key) || item.card?.show?.type === "media") return h(CANVAS.media, { review, item, onFull });
    return h(CANVAS.fallback, { item });
  }

  /** This decision as `reviewProblems` knows it, and whether its job has an open problem: Approve waits while that is
   * being read, so nobody approves past a warning that was a moment away. */
  const checkOf = (review, item) => ({ businessId: review.businessId, assetId: review.assetId, key: item.key, job: reviewJobOf(review, item) });
  const standingOf = (review, item) => bridge.problems?.standing(checkOf(review, item)) ?? "clear";
  /** `approve`: approves what is on screen, on an answer about its job from the last minute. An older one is read again and
   * waits for the next click. `ready`: reads it early, as the pointer reaches the bar, so that is seldom needed. */
  function useApprove(review, item) {
    const [, redraw] = React.useState(0);
    const ready = () => !bridge.problems || bridge.problems.fresh([checkOf(review, item)], () => redraw((n) => n + 1));
    return { ready, approve: () => { if (ready()) store.propose({ review, item, verdict: "approved" }); } };
  }
  /** What could change the answer, drawn right above Approve on every surface and never inside something that scrolls:
   * an open problem on its job, newer work on that job, another version of the same thing. Null when there is nothing.
   * Also there while the decision waits for Undo, for a problem that was read only after the click. */
  function useCautions(review, item, onItem) {
    const waiting = !!item?.decidable;
    const job = useJob(review, item), jobId = waiting ? job?.id ?? null : null, { businessId } = review;
    const [, setTick] = React.useState(0), standing = waiting ? standingOf(review, item) : null;
    React.useEffect(() => {
      let live = true;
      if (waiting) void bridge.problems?.read([checkOf(review, item)], () => { if (live) setTick((n) => n + 1); });
      return () => { live = false; };
    }, [businessId, review.assetId, item?.key, jobId, waiting, review.version, standing === "checking"]);
    if (!waiting) return null;
    const out = [];
    // Versions of one thing waiting side by side in one review: which this is, and the way to the other.
    const mine = reviewVersionOf(item, review.items.filter((entry) => entry.decidable));
    if (mine) out.push(h(Actions, { key: "version" },
      h(Chip, { glyph: "alert", tone: "amber", label: `Version ${mine.version}. Version ${mine.others[0].version} is waiting too` }),
      onItem ? h(Button, { size: "text", variant: "link", title: `See “${mine.others[0].title}”`, onClick: () => onItem(mine.others[0].key) }, "See it") : null));
    // The job moved on after this was written. The job's own page has its threads, files and Reviews.
    const newer = reviewNewerWork(review, workAgo), seeJob = newer ? bridge.openJob?.(businessId, newer.job.id) : null;
    if (newer) out.push(h(Actions, { key: "newer" },
      h(Chip, { glyph: "alert", tone: "amber", label: newer.short }),
      seeJob ? h(Button, { size: "text", variant: "link", onClick: seeJob }, "See the job") : null));
    // Only blockers recorded on the job. Other conversations can be unrelated to this decision.
    const detail = jobId ? bridge.jobDetails?.peek(businessId, jobId) ?? null : null, problems = reviewJobProblems(detail), [problem] = problems;
    if (problem) {
      const threads = reviewJobTalk(detail, { businessId, jobId, session: bridge.session?.() ?? null, threadId: item.threadId ?? item.origin?.threadId ?? null });
      const where = problem.threadUrl ? threads.find((thread) => thread.url === problem.threadUrl) : null;
      out.push(h(ui.Caution, { key: "problem", text: problem.text,
        eyebrow: [problems.length > 1 ? `${problems.length} open problems on this job` : "Open problem on this job", problem.by, workAgo(problem.at)].filter(Boolean).join(" · "),
        onOpen: (where && bridge.openTalk?.(where, { businessId, assetId: review.assetId, itemKey: item.key })) || job?.open || undefined }));
    }
    return out.length ? out : null;
  }
  /** Why now, the stake, and what each answer does: the same on every Review. `open`: shown without a click.
   * Once decided it is the reason it came up, closed, without the answers nobody gave. */
  function BeforeDeciding({ review, item, open = false }) {
    const newer = item.decidable ? reviewNewerWork(review, workAgo) : null;
    const rows = [...(newer ? [["Since this was written", [newer.text, newer.latest ? `“${newer.latest}”` : ""].filter(Boolean).join(" ")]] : []), ...reviewBeforeDeciding(item)];
    const past = item.decision && !item.decision.withdrawn ? item.decision : null;
    const said = past ? rows.flatMap(([title, text]) => (title === "If you approve" ? (past.verdict === "approved" ? [["What was approved", text]] : []) : title === "What approving allows" ? (past.verdict === "approved" ? [["What approving allowed", text]] : []) : /^If you /.test(title) ? [] : [[title, text]])) : rows;
    return h(Disclosure, { key: past ? "decided" : "deciding", title: past ? "Why this came up" : "Before you decide", glyph: "decisions", defaultOpen: open && !past,
        // Closed, it still says what approving does.
        summary: past || !item.decidable ? undefined : `If you approve: ${rows.find(([title]) => title === "If you approve")[1]}` },
      h(Group, null, ...said.map(([title, description]) => h(Row, { key: title, title, description }))));
  }

  /** Evidence, provenance, pinned request, and secondary review actions: one closed disclosure. */
  function Details({ review, item }) {
    const [shelveNote, setShelveNote] = React.useState("");
    const [voidReason, setVoidReason] = React.useState("");
    const card = item.card ?? {};
    const brief = item.brief ?? {};
    const change = item.change && !item.change.erased ? item.change : null;
    const changeErased = item.change?.erased === true;
    const origin = reviewOrigin(review, item);
    const { maker } = reviewByline(review, item);
    const producer = item.producer ?? review.producer ?? null;
    const producerEffort = typeof producer?.effort === "string" && producer.effort.trim() ? plain(producer.effort, 40) : null;
    const row = (title, text) => (text ? h(Row, { key: title, title, description: text }) : null);
    // The goals it serves: the review's own, else as the queue lists them.
    const own = reviewGoalsOf(item.goals ?? review.goals);
    const goals = own.length ? own : reviewListed(store.queue).find((entry) => entry.assetId === review.assetId && entry.key === item.key)?.goals ?? [];
    const assignee = reviewAssigneeOf(review, item);
    const decision = item.decision ?? null;
    const affectsLabel = typeof card.affects === "string" && card.affects.trim() ? capital(card.affects.trim().replace(/_/g, " ")) : "";
    const madeWithText = [madeWith(maker), producerEffort ? `Effort: ${producerEffort}` : null, maker.personVerified ? "Verified person" : null].filter(Boolean).join(" · ");
    const publishedText = review.publishedAt ? (workAgo(review.publishedAt) || review.publishedAt) : "";
    const decidedText = decision?.decidedAt ? [decision.reviewer || null, workAgo(decision.decidedAt) || decision.decidedAt].filter(Boolean).join(" · ") : "";
    const executedText = decision?.completedAt || decision?.executedBy
      ? [decision.executedBy ? `By ${plain(String(decision.executedBy), 80)}` : null, decision.completedAt ? (workAgo(decision.completedAt) || decision.completedAt) : null].filter(Boolean).join(" · ")
      : "";
    const canShelve = Boolean(store.canShelve?.(review)) && !review.shelved;
    const shelf = store.shelfStatus?.(review) ?? null;
    const canVoid = Boolean(store.canVoid?.(review));
    const voidState = store.voidStatus?.(review) ?? null;
    return h(Disclosure, { title: "Details", glyph: "gear" },
      h(Stack, { gap: 4 },
        h(Group, null,
          row("Affects", affectsLabel),
          row("Area", typeof card.area === "string" ? card.area : (typeof item.area === "string" ? item.area : "")),
          row("Tradeoff", card.tradeoff),
          // Said above as "Why now" and "If you approve" unless the card has shorter words for them.
          row("Why, in full", card.whyNow ? brief.why : ""),
          row("Expected result", card.ifYes ? brief.expectedResult : ""),
          row("Before", brief.before),
          row("After", brief.after),
          row("Success looks like", brief.successMeasure),
          row("Evidence", brief.baselineSource ? `${brief.baselineSource}${brief.baselineObservedAt ? ` · ${brief.baselineObservedAt}` : ""}` : ""),
          // The byline already names the maker when Black 4 sends `producer`.
          row("Made by", item.producer ?? review.producer ? "" : reviewMadeBy(item.madeBy ?? review.madeBy)),
          row("Made with", madeWithText),
          row("Asked by", item.requestedBy),
          row("Published", publishedText),
          row("Assigned to", assignee.assignedToMe ? "You" : assignee.name),
          row("Decided", decidedText),
          row("Executed", executedText),
          row("Job", origin.jobName || origin.jobId),
          row("Goal", goals.map((goal) => goal.title).join(" · ")),
          row("Version", `${item.version}${review.title ? ` of ${review.title}` : ""}${item.testOnly ? " · Test item" : ""}`)),
        change ? h("div", null, h(SectionTitle, { title: "Pinned request" }),
          h(Stack, { gap: 2 },
            Caption(`${change.method} ${change.endpoint} · ${change.connector}${change.connection ? ` (${change.connection})` : ""}${change.connectionId && change.connectionId !== change.connection ? ` · ${change.connectionId}` : ""}${change.records != null ? ` · ${change.records} records` : ""}`),
            Pre(change.lines.map((line) => `${line.label}: ${line.value}`).join("\n") + (change.more ? `\n… ${change.more} more` : ""))))
          : changeErased ? h(ui.Notice, { title: "Pinned request removed" }, Line("The exact provider payload was cleared for retention, while the decision record stays intact.")) : null,
        h(Checks, { review, item }),
        canShelve ? h(ui.FormSheet, {
          title: "Shelve with a note",
          subtitle: "Sets the whole review aside without a verdict so your team remembers why.",
          error: shelf?.state === "failed" ? shelf.message : undefined,
          onSubmit: () => { void store.shelve(review, { unshelve: false, note: shelveNote }); setShelveNote(""); },
          actions: h(Button, { type: "submit", size: "sm", variant: "outline", loading: shelf?.state === "saving" && shelf.action === "shelve" }, "Shelve with note"),
        }, h(TextField, { label: "Note", optional: true, rows: 1, maxLength: 300, placeholder: "e.g. Waiting on Q2 budget", value: shelveNote, onChange: setShelveNote })) : null,
        canVoid ? (review.voided
          ? h(Stack, { gap: 2 },
              h(SectionTitle, { title: "Test work (staff)", subtitle: "Restoring counts this review as real work again. Work already stopped stays stopped." }),
              voidState?.state === "failed" ? Line(voidState.message, { danger: true, role: "alert" }) : null,
              h(Actions, null, h(Button, { size: "sm", variant: "outline", loading: voidState?.state === "saving" && voidState.action === "restore", onClick: () => void store.voidReview(review, { restore: true }) }, "Restore review")))
          : h(ui.FormSheet, {
              title: "Void as test work (staff)",
              subtitle: "Removes this review from the queue and marks its items as test work without recording a verdict.",
              error: voidState?.state === "failed" ? voidState.message : undefined,
              onSubmit: () => { void store.voidReview(review, { restore: false, reason: voidReason }); setVoidReason(""); },
              actions: h(Button, { type: "submit", size: "sm", variant: "destructive", loading: voidState?.state === "saving" && voidState.action === "void" }, "Void as test"),
            }, h(TextField, { label: "Reason", optional: true, rows: 1, maxLength: 500, placeholder: "e.g. QA test run", value: voidReason, onChange: setVoidReason }))) : null));
  }

  /** What Black 4's own checks found in the page. They are for the agent that made it, so they sit in Details. */
  function Checks({ review, item }) {
    const checks = reviewChecks(review, item);
    if (!checks) return null;
    const once = checks.findings.filter((entry, at) => checks.findings.findIndex((other) => other.message === entry.message) === at);
    const meta = [
      typeof checks.score === "number" ? `Score ${checks.score}` : null,
      checks.warnings ? `${checks.warnings} ${checks.warnings === 1 ? "warning" : "warnings"}` : null,
    ].filter(Boolean).join(" · ");
    const checkNotes = Array.isArray(checks.notes) ? checks.notes : [];
    return h("div", null, h(SectionTitle, { title: "Notes for the agent that made it", subtitle: meta || undefined }),
      h(Stack, { gap: 2 },
        once.length ? h(Group, null, ...once.map((entry, at) => h(Row, { key: at, title: entry.message, description: entry.fix || undefined }))) : null,
        checkNotes.length ? h(Group, null, ...checkNotes.map((text, at) => h(Row, { key: `note-${at}`, title: text }))) : null));
  }

  // ---- deciding --------------------------------------------------------------------
  /** This item's Follow-up entry, when it is approved work still open. */
  const followUpOf = (review, item) => {
    for (const queue of [store.scopedQueue?.({ businessId: review.businessId }), store.queue]) {
      const found = [...(queue?.blocked ?? []), ...(queue?.stalled ?? [])]
        .find((entry) => entry.businessId === review.businessId && entry.assetId === review.assetId && entry.key === item.key);
      if (found) return found;
    }
    return null;
  };

  // Words written and not sent, by decision and version: stepping to another decision and back keeps them.
  const drafts = new Map();
  /** `hideTerms`: Before you decide is on screen beside the bar and holds the stake and what approving allows, so the
   * bar is only its buttons and the work gets the room.
   * `onNext`: after a decision saved here with nothing left in its review or job, the way to the next one.
   * The bar at the bottom: Approve, Ask for changes, Reject; then Undo; then the receipt. */
  function Decide({ review, item, onReload, onItem, onNext, onOpenReview, autoFocus, compose, setCompose, onUnsaved, progress = null, hideDecidedStatus = false, hideTerms = false }) {
    useStore();
    const notice = useCautions(review, item, onItem), { approve, ready } = useApprove(review, item);
    const id = reviewItemId(review.businessId, review.assetId, item.key);
    const receipt = store.receipt(id);
    const draftKey = `${id}@${item.version}`;
    const [feedback, setWords] = React.useState("");
    const setFeedback = (words) => { setWords(words); if (words.trim()) drafts.set(draftKey, { verdict: compose, words }); else drafts.delete(draftKey); };
    React.useEffect(() => setCompose(drafts.get(draftKey)?.verdict ?? null), [draftKey]);
    React.useEffect(() => setWords(drafts.get(draftKey)?.words ?? ""), [draftKey, compose]);
    const cancel = () => { drafts.delete(draftKey); setCompose(null); };
    // Words not sent yet: the workspace asks before it moves on.
    const unsaved = !!compose && !!feedback.trim();
    React.useEffect(() => {
      if (!unsaved) return undefined;
      onUnsaved?.(true);
      return () => onUnsaved?.(false);
    }, [onUnsaved, unsaved]);
    const decidedHere = receipt?.state === "saved" ? (item.decision ?? receipt.decision) : (receipt?.decision ?? item.decision);
    const undoAttemptId = !hideDecidedStatus && typeof decidedHere?.undoAttemptId === "string" && decidedHere.undoAttemptId.trim()
      ? decidedHere.undoAttemptId.trim() : null;
    const activeUndoRef = React.useRef(null);
    activeUndoRef.current = { id, undoAttemptId };
    React.useEffect(() => () => { activeUndoRef.current = null; }, []);
    const checkedUndoRef = React.useRef(null);
    React.useEffect(() => {
      if (!undoAttemptId || !review?.businessId) return;
      const targetKey = `${id}/${undoAttemptId}`;
      const reopen = checkedUndoRef.current !== targetKey;
      checkedUndoRef.current = targetKey;
      void store.checkUndo?.(review.businessId, undoAttemptId, { force: reopen });
    }, [review, review?.businessId, id, undoAttemptId]);
    useTicking(receipt?.state === "pending");
    if (receipt?.state === "pending") {
      const left = Math.max(1, Math.ceil((receipt.deadline - Date.now()) / 1000));
      const words = { approved: "Approving", changes_requested: "Asking for changes", rejected: "Rejecting" }[receipt.verdict];
      return h(DecisionBar, { status: Status(`${words} in ${left} s`), notice },
        h(Button, { key: "undo", variant: "outline", shape: "capsule", autoFocus: true, onClick: () => store.undo(id) }, "Undo"));
    }
    if (receipt?.state === "sending") return h(DecisionBar, { status: Status("Saving…") });
    if (receipt?.state === "unknown") {
      return h(DecisionBar, { status: Line(receipt.message || "Couldn't confirm it saved.") },
        h(Button, { key: "check", onClick: () => void store.recheck(id) }, "Check again"));
    }
    if (receipt?.state === "conflict") {
      return h(DecisionBar, { status: Line(receipt.message || "This item changed.") },
        h(Button, { key: "load", variant: "prominent", onClick: () => { store.clear(id); onReload(); } }, "Load the new version"));
    }
    if (receipt?.state === "failed") {
      return h(DecisionBar, { status: Line(`${receipt.message || "It didn't save."}`, { danger: true, role: "alert" }) },
        h(Button, { key: "retry", variant: "prominent", onClick: () => store.retry(id) }, `Try ${VERDICT_WORDS[receipt.verdict].toLowerCase()} again`),
        h(Button, { key: "cancel", variant: "outline", onClick: () => store.clear(id) }, "Cancel"));
    }
    const decision = decidedHere;
    const shelf = store.shelfStatus?.(review) ?? null;
    const canShelve = Boolean(store.canShelve?.(review));
    const shelfLine = review.shelved
      ? h(QuietLine, { glyph: "inbox" }, `Shelved${review.shelved.by ? ` by ${review.shelved.by}` : ""}${review.shelved.note ? ` · ${review.shelved.note}` : ""}`)
      : null;
    const shelfError = shelf?.state === "failed" ? Line(shelf.message, { danger: true, role: "alert" }) : null;
    const shelfButton = canShelve
      ? (review.shelved
        ? h(Button, { key: "unshelve", variant: "outline", shape: "capsule", loading: shelf?.state === "saving" && shelf.action === "unshelve", onClick: () => void store.shelve(review, { unshelve: true }) }, "Unshelve")
        : h(Button, { key: "shelve", variant: "ghost", shape: "capsule", loading: shelf?.state === "saving" && shelf.action === "shelve", onClick: () => void store.shelve(review, { unshelve: false }) }, "Shelve whole review"))
      : null;
    // The yes is somebody else's, and this person may still send it back.
    const onlyBack = !decision && !store.canDecide(review, item) && !!store.canSendBack?.(review, item);
    if (decision || (!item.decidable && !onlyBack)) {
      if (hideDecidedStatus) {
        const extraStatus = [decision?.feedback ? Caption(decision.feedback) : null, shelfLine, shelfError].filter(Boolean);
        const extraAction = review.shelved ? shelfButton : null;
        if (!extraStatus.length && !extraAction) return null;
        return h(DecisionBar, { status: extraStatus.length ? h(Stack, { gap: 2 }, ...extraStatus) : null }, extraAction);
      }
      const follow = decision?.verdict === "approved" ? followUpOf(review, item) : null;
      const after = reviewAfterApproval(decision, follow);
      const alert = decision?.changeState === "unsure" || decision?.changeState === "failed";
      const undoState = undoAttemptId ? store.undoStatus?.(review.businessId, undoAttemptId) : null;
      const undoPreviewText = undoState?.state === "ready"
        ? [undoState.summary || null, undoState.changedFields?.length ? `Restores: ${undoState.changedFields.join(", ")}` : null].filter(Boolean).join(" · ")
        : "";
      const undoPreview = undoPreviewText ? Caption(undoPreviewText) : null;
      const undoReasonText = undoState?.state === "unavailable"
        ? [undoState.reason || null, undoState.changedFields?.length ? `Changed since: ${undoState.changedFields.join(", ")}` : null].filter(Boolean).join(" · ")
        : "";
      const undoReason = undoReasonText ? Caption(undoReasonText) : null;
      const undoError = undoState?.state === "failed" && undoState.message ? Line(undoState.message, { danger: true, role: "alert" }) : null;
      const undoCreatedNote = undoState?.state === "created" ? Caption("Undo review opened — approve it to put the change back.") : null;
      const startUndo = async () => {
        if (!undoAttemptId) return;
        const started = { id, businessId: review.businessId, undoAttemptId };
        const created = await store.createUndo?.(started.businessId, started.undoAttemptId);
        const current = activeUndoRef.current;
        if (created?.ok && created.assetId && current?.id === started.id && current?.undoAttemptId === started.undoAttemptId) {
          onOpenReview?.({ businessId: started.businessId, assetId: created.assetId, itemKey: created.itemKey });
        }
      };
      const undoAction = undoAttemptId && (undoState?.state === "ready" || undoState?.state === "creating")
        ? h(Button, { key: "undo-change", variant: "outline", shape: "capsule", loading: undoState.state === "creating", disabled: undoState.state === "creating", onClick: () => void startUndo() }, "Undo this")
        : undoAttemptId && undoState?.state === "created" && onOpenReview
          ? h(Button, { key: "open-undo", variant: "outline", shape: "capsule", onClick: () => onOpenReview({ businessId: review.businessId, assetId: undoState.assetId, itemKey: undoState.itemKey }) }, "Open undo review")
          : null;
      return h(DecisionBar, { status: h(Stack, { gap: 2 }, Strong(reviewState(item, receipt).text), after ? Line(after, alert ? { danger: true, role: "alert" } : undefined) : null,
          undoPreview, undoReason, undoError, undoCreatedNote,
          // The agent's own report runs long and technical: one click away.
          follow?.note ? h(Disclosure, { key: id, title: "What the agent reported" }, Note(follow.note)) : null, shelfLine, shelfError) },
        decision?.feedback ? Caption(decision.feedback) : null,
        undoAction,
        onNext ? h(Button, { key: "next", variant: "outline", shape: "capsule", onClick: onNext }, "Next decision") : null,
        review.shelved ? shelfButton : null);
    }
    if (!onlyBack && !store.canDecide(review, item)) {
      // This connection got no decision token: say so quietly; never the website.
      const elsewhere = review.decideIn === "reviews" && bridge.outside?.(); // An AI app that can't send decisions: Full view opens it in Black 4.
      return h(DecisionBar, { status: h(Stack, { gap: 2 }, Line(elsewhere ? "This app can't send your decision. Open Full view to decide it." : "Deciding isn't available on this connection yet."), shelfLine, shelfError) },
        elsewhere ? null : h(Button, { key: "retry", variant: "outline", onClick: onReload }, "Retry"),
        shelfButton);
    }
    if (compose) {
      const words = COMPOSE[compose];
      const send = () => { if (store.propose({ review, item, verdict: compose, feedback })) cancel(); };
      return h(DecisionBar, { stacked: true },
        h(TextField, { key: "feedback", label: words.label, value: feedback, onChange: setFeedback, rows: 3, maxLength: 8000, autoFocus: true,
          onKeyDown: (event) => { if (event.key === "Escape") { event.stopPropagation(); cancel(); } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send(); } }),
        h(Actions, { key: "actions" },
          h(Button, { key: "send", variant: compose === "rejected" ? "destructive" : "prominent", disabled: !feedback.trim(), onClick: send }, words.send),
          h(Button, { key: "cancel", variant: "outline", onClick: cancel }, "Cancel")));
    }
    const sendBack = [h(Button, { key: "changes", variant: "outline", shape: "capsule", "aria-keyshortcuts": "C", onClick: () => setCompose("changes_requested") }, "Ask for changes"),
      h(Button, { key: "reject", variant: "ghost", shape: "capsule", onClick: () => setCompose("rejected") }, "Reject")];
    if (onlyBack) {
      return h(DecisionBar, { status: h(Stack, { gap: 2 }, hideDecidedStatus ? null : Strong(reviewState(item, receipt).text), item.approveWhy ? Line(plain(item.approveWhy, 300)) : null, shelfLine, shelfError), roomy: !!item.approveWhy },
        ...sendBack,
        onNext ? h(Button, { key: "next", variant: "outline", shape: "capsule", onClick: onNext }, "Next decision") : null,
        shelfButton);
    }
    const card = item.card ?? {}, standing = standingOf(review, item);
    // A warning takes their room: both are said in full under Before you decide, open right above the bar.
    const terms = !hideTerms && !notice;
    const status = [progress ? h(ChipRow, null, h(Chip, { key: "saved", glyph: "circleCheck", tone: "good", label: progress.saved }), h(Chip, { key: "left", label: progress.left })) : null,
        // No stake and no facts: no line (the header already names the business).
        terms && (card.stake?.text || card.facts?.length) ? h(QuietLine, { glyph: STAKE_GLYPH[card.stake?.kind] ?? null }, card.stake?.text || card.facts.join(" · ")) : null,
        item.action && terms ? ui.Permits(item.action) : null,
        standing === "unknown" ? Caption("Couldn't check its job for open problems.") : null,
        shelfLine,
        shelfError].filter(Boolean);
    return h(DecisionBar, { status: status.length ? h(Stack, { gap: 2 }, ...status) : null, notice, roomy: !!item.action && terms, onReach: ready },
      h(Button, { key: "approve", variant: "brand", shape: "capsule", autoFocus, "aria-keyshortcuts": "A", loading: standing === "checking", title: standing === "checking" ? "Checking its job for open problems" : undefined, onClick: approve }, "Approve"),
      ...sendBack,
      shelfButton);
  }

  // ---- whose it is -----------------------------------------------------------------
  /** Who reviews it: a menu while it waits and this person may change it, else the name alone. */
  function Reviewer({ review, item }) {
    useStore();
    const whose = reviewAssigneeOf(review, item);
    if (!store.canAssign?.(review)) {
      const label = reviewAssigneeLabel({ assignedToMe: whose.assignedToMe, assigneeName: whose.name });
      return label ? h(Chip, { glyph: "people", label, tone: whose.assignedToMe ? "blue" : undefined }) : null;
    }
    const options = store.assignableReviewers(review).map((option) => (whose.assignedToMe && option.id === whose.userId ? { ...option, label: "You", detail: option.label } : option));
    return h(ui.Pill, { label: "Reviewer", title: "Who reviews this", value: whose.userId ?? "", options, disabled: store.assignStatus(review)?.state === "saving", onChange: (next) => void store.assign(review, next || null) });
  }
  /** Why the last change of reviewer didn't save. */
  const reviewerProblem = (review) => {
    const status = store.assignStatus?.(review);
    return status?.state === "failed" ? Line(status.message, { danger: true, role: "alert" }) : null;
  };

  // ---- one item --------------------------------------------------------------------
  const canMarkReport = (account, review) => (typeof bridge.canMarkReport === "function" ? bridge.canMarkReport(account, review?.businessId) : true);
  /** Footer for read-only reports: Mark read / Done (never Approve / Reject). Viewers cannot mark reports. */
  function ReportBar({ review, canMark = true }) {
    useStore();
    if (!canMark) return h(DecisionBar, { status: Caption("A report: nothing to approve") });
    const report = review.report ?? { read: false, done: false };
    const status = store.reportStatus?.(review) ?? null;
    const saving = status?.state === "saving";
    const errLine = status?.state === "failed" ? Line(status.message, { danger: true, role: "alert" }) : null;
    if (report.done) {
      return h(DecisionBar, { status: h(Stack, { gap: 2 }, Caption("Done: off your list until a newer report"), errLine) },
        h(Button, { key: "reopen", variant: "outline", shape: "capsule", loading: saving && status.as === "new", onClick: () => void store.markReport(review, "new") }, "Back on my list"));
    }
    return h(DecisionBar, { status: h(Stack, { gap: 2 }, Caption(report.read ? "Read · A report: nothing to approve" : "A report: nothing to approve"), errLine) },
      !report.read ? h(Button, { key: "read", variant: "outline", shape: "capsule", loading: saving && status.as === "read", onClick: () => void store.markReport(review, "read") }, "Mark read") : null,
      h(Button, { key: "done", variant: "brand", shape: "capsule", loading: saving && status.as === "done", onClick: () => void store.markReport(review, "done") }, "Done"));
  }

  /** One review item, work first, with the decision bar. `entry`: a locator
   * `{ businessId?, assetId, itemKey? }`. `step`: { position, total, next,
   * previous } from the queue; `onBack`: to the queue. `onCommand` receives
   * this item's key commands while it is shown (shortcuts). */
  /** `accountActions`: what the surface adds to the item's header (the side panel: Sign out). */
  /** One-click Copy review link button, matching Operations (`reviews-tab/ui.js`). */
  function CopyLinkButton({ url, large = false }) {
    const [copied, setCopied] = React.useState(false);
    const timerRef = React.useRef(null);
    React.useEffect(() => {
      setCopied(false);
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      return () => { if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; } };
    }, [url]);
    if (!url) return null;
    const onClick = async () => {
      let ok = false;
      if (typeof bridge.copyLink === "function") {
        ok = (await bridge.copyLink(url)) !== false;
      } else {
        try {
          const write = globalThis.navigator?.clipboard?.writeText;
          if (typeof write === "function") {
            await write.call(globalThis.navigator.clipboard, url);
            ok = true;
          }
        } catch { ok = false; }
      }
      if (!ok) return;
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => { timerRef.current = null; setCopied(false); }, 2000);
    };
    return h(IconButton, { label: copied ? "Review link copied" : "Copy review link", glyph: copied ? "check" : "copy", large, onClick });
  }

  function SelectedPreview({ review, item, onItem }) {
    const warnings = useCautions(review, item, onItem);
    return h(DecisionBar, { notice: h(Stack, { gap: 2 }, warnings, Caption("Clear the selection to decide only this one.")) });
  }
  function ReviewItem({ entry, bulkSelection = false, step, embedded = false, onBack, onItem, onOpenReview, onCommand, onSaved, onUnsaved, bar = null, accountActions = [], reading = null, onFull }) {
    const link = useConnection();
    useStore();
    const [state, setState] = React.useState({ review: null, error: null });
    const [revision, setRevision] = React.useState(0);
    const [compose, setCompose] = React.useState(null);
    const key = `${entry?.businessId ?? ""}/${entry?.assetId ?? ""}`;
    // The store forgets a review when a newer version of one of its items is
    // listed: then it is read again, never left showing the old version.
    const held = !!(entry?.businessId && store.cachedReview(entry.businessId, entry.assetId));
    React.useEffect(() => {
      let live = true;
      if (link.status !== "connected" || !entry?.assetId) return () => { live = false; };
      const cached = entry.businessId ? store.cachedReview(entry.businessId, entry.assetId) : null;
      setState({ review: cached, error: null });
      store.open(entry, { fresh: revision > 0 }).then((review) => { if (live) setState({ review, error: null }); }, (error) => { if (live) setState({ review: null, error }); });
      return () => { live = false; };
    }, [key, link.status, revision, held]);
    const shown = state.review && entry?.assetId === state.review.assetId ? state.review : store.peek(entry);
    const review = shown ? (store.cachedReview(shown.businessId, shown.assetId) ?? shown) : null;
    // The next item is read while this one is on screen, so stepping is instant.
    const upcoming = step?.upcoming;
    React.useEffect(() => {
      // Its review, and the picture of its work, so the canvas swaps at once.
      if (link.status === "connected" && upcoming?.assetId && upcoming.assetId !== review?.assetId) {
        store.open(upcoming).then((next) => {
          const key = upcoming.itemKey ?? next.focusItemKey ?? next.items?.[0]?.key;
          const kind = key ? store.pictureKind(next.businessId, next.assetId, key) : null;
          if (kind) store.image(next.businessId, next.assetId, key, kind);
        }, () => {});
      }
    }, [upcoming?.assetId, review?.assetId, link.status]);
    // Never offer a different decision in place of a missing explicit selection.
    const item = entry?.itemKey ? review?.items.find(candidate => candidate.key === entry.itemKey)
      : review?.items.find(candidate => candidate.key === review.focusItemKey) ?? review?.items[0];
    const isReport = Boolean(review && item && reviewIsReport(review, item));
    const canMark = canMarkReport(link.account, review);
    // Opening a report directly in Reviews / Side panel marks it read once, matching the Reports tab.
    React.useEffect(() => {
      if (!bar && isReport && review && canMark && !review.report?.read && !review.report?.done && !store.reportStatus?.(review)) {
        void store.markReport(review, "read");
      }
    }, [bar, isReport, canMark, review?.businessId, review?.assetId, review?.version]);
    const id = review && item ? reviewItemId(review.businessId, review.assetId, item.key) : null;
    const receipt = id ? store.receipt(id) : null;
    // A saved decision moves on by itself, only within its own review and job (`step.after`), and only when
    // this item's own decision saves while it is shown, never on arriving at an
    // item already decided.
    const shownAs = item ? `${id}@${item.version}` : null;
    const savedRef = React.useRef({ shownAs, saved: receipt?.state === "saved" });
    React.useEffect(() => {
      const saved = receipt?.state === "saved";
      const was = savedRef.current;
      savedRef.current = { shownAs, saved };
      if (saved && was.shownAs === shownAs && !was.saved && step?.after?.(review, item)) {
        const timer = setTimeout(() => { onSaved?.(id); step.after(review, item)?.(); }, 900);
        return () => clearTimeout(timer);
      }
      return undefined;
    }, [receipt?.state, shownAs]);
    const { approve } = useApprove(review, item);
    // Key commands for this item (the surface's shortcuts call them).
    React.useEffect(() => {
      if (!onCommand) return undefined;
      return onCommand({
        // While picked items' bar stands in for this one, its keys don't decide this item.
        approve: !bulkSelection && !bar && review && item && !receipt && !compose && store.canDecide(review, item) ? approve : null,
        changes: !bulkSelection && !bar && review && item && !receipt && store.canSendBack(review, item) ? () => setCompose("changes_requested") : null,
        reject: !bulkSelection && !bar && review && item && !receipt && store.canSendBack(review, item) ? () => setCompose("rejected") : null,
        undo: receipt?.state === "pending" ? () => store.undo(id) : null,
      });
    }, [id, receipt?.state, review?.decideIn, compose, store.revision, !!bar, bulkSelection]);

    // What approving writes to, from the pinned request: under the title once known, else top right.
    const destination = item ? reviewDestination(item) : null;
    const copyUrl = review ? reviewLink({ assetId: review.assetId, itemKey: item?.key, version: item?.version }) : null;
    const steps = step?.previous || step?.next; // Nothing else in the list: no arrows, which on a phone take the row's room.
    // Inside a business there is nothing to name. A queue across businesses says whose this is.
    const header = (title) => h(PanelHeader, { title: embedded ? undefined : title,
      navigation: onBack ? h(ui.BackButton, { label: "All reviews", onClick: onBack }) : null,
      actions: [
        item ? h(Reviewer, { key: "reviewer", review, item }) : null,
        destination && destination.state !== "known" ? h(Chip, { key: "writes", ...destinationChipProps(destination) }) : null,
        copyUrl ? h(CopyLinkButton, { key: "copy-link", url: copyUrl, large: true }) : null,
        step && step.position ? h(Badge, { key: "pos", tone: "neutral" }, `${step.position} of ${step.total}`) : null,
        steps ? h(IconButton, { key: "prev", label: "Previous decision (K)", glyph: "up", large: true, disabled: !step.previous, onClick: () => step.previous?.() }) : null,
        steps ? h(IconButton, { key: "next", label: "Next decision (J)", glyph: "down", large: true, disabled: !step.next, onClick: () => step.next?.() }) : null,
        ...accountActions,
      ].filter(Boolean) });
    // Each decision opens at its top, never as far down as the last one was read, so its question is seen before Approve.
    // `reading` keeps how far the open one was read, for coming back to it from its job or a conversation.
    const ownReading = React.useRef({}), kept = reading ?? ownReading.current;
    if (id && kept.id !== id) Object.assign(kept, { id, place: { top: 0 } });
    const wrap = (title, body, bar = null, fit = false) =>
      h(Subview, { header: header(title), footer: bar }, h(PanelBody, { fit, snug: fit, place: id ? kept.place : undefined }, body));

    if (link.status !== "connected") return wrap("Reviews", h(NotConnected, { link }));
    if (state.error) {
      const elsewhere = state.error.code === "elsewhere";
      return wrap("Reviews", elsewhere
        ? Line("This review isn't waiting for you.")
        : h(Failure, { message: plain(state.error.message, 300), retry: () => setRevision((n) => n + 1), retryLabel: "Try again" }));
    }
    // While the next item loads, the strip keeps its place under a placeholder.
    if (!review) return wrap("Reviews", h(Skeleton, { layout: "item" }), h(DecisionBar, { status: Caption("Loading…") }));
    if (!item) return wrap(review.businessName, Line(entry.itemKey ? "This decision is no longer available." : "Nothing in this review is shown to you."));
    const card = item.card ?? {};
    const headline = reviewHeadline({ question: card.question, title: item.title, reviewTitle: review.title });
    // One review can hold several decisions over one page of work: say which one this is.
    const at = review.items.indexOf(item), since = reviewSinceLink(entry, review, item);
    const among = review.items.length > 1 ? Caption(`Decision ${at + 1} of ${review.items.length}${review.title ? ` in ${review.title}` : ""}`) : null;
    // Older cards keep their original renderer when the review marks them as not work-first.
    const older = item.workFirst === false && card.show && card.show.type !== "media";
    const preview = older ? null : store.preview(review.businessId, review.assetId, item.key);
    const fit = !!(preview && bridge.browser);
    const contextChips = [
      destination?.state === "known" ? h(Chip, { key: "target", ...destinationChipProps(destination) }) : null,
    ].filter(Boolean);
    // Keyed by version too: a new version is a new card, with nothing carried over.
    const body = h(ui.Article, { key: `${id}@${item.version}`, label: headline, fit,
      heading: h(Stack, { gap: 2 },
        reviewerProblem(review),
        // Beside live work every line counts: which decision this is shares the byline's, and what it changes comes before its job.
        h(Byline, { review, item, size: "tiny", inline: true, originLast: fit }, ...contextChips, fit ? among : null),
        reviewReplaces(review) ? Caption(reviewReplaces(review)) : null,
        fit ? null : among,
        Question(headline),
        // Voided as test work by staff: clearly marked above the work.
        review.voided ? h(ui.Callout, {
          tone: "attention",
          eyebrow: ["Voided as test work", review.voided.by ? `by ${plain(review.voided.by, 80)}` : null, review.voided.at ? workAgo(review.voided.at) : null].filter(Boolean).join(" · "),
          title: plain(review.voided.reason, 280) || "This review is marked as test work.",
          detail: "Pending items are view-only and decisions count as test items.",
        }) : null,
        // Someone who was sent an earlier version is told that this is not it, before they decide.
        since ? h(ui.Callout, { tone: "attention", title: `Your link is to version ${entry.version}. This is version ${since}, the newest.` }) : null,
        // Its agent withdrew it (often for a newer one): the reason, so nobody wonders why there is nothing to press.
        plain(item.withdrawn?.reason, 280) ? h(ui.Callout, { tone: "attention", eyebrow: ["Taken back by its agent", workAgo(item.withdrawn.at)].filter(Boolean).join(" · "), title: plain(item.withdrawn.reason, 280) }) : null),
      details: h(Stack, { gap: 2 }, !isReport ? h(BeforeDeciding, { review, item, open: !fit }) : null,
        !isReport && bridge.Carrier ? h(bridge.Carrier, { review, decision: receipt?.decision ?? item.decision, stuck: !!followUpOf(review, item), open: !fit }) : null, h(Details, { review, item })) },
      h(Work, { review, item, link: preview, onFull }));
    return wrap(review.businessName, body, bulkSelection ? h(SelectedPreview, { review, item, onItem }) : bar ?? (isReport ? h(ReportBar, { review, canMark }) : h(Decide, { review, item, compose, setCompose, onUnsaved, onItem, onOpenReview, onNext: receipt?.state === "saved" && !step?.after?.(review, item) ? step?.rest : null, hideTerms: fit, onReload: () => setRevision((n) => n + 1) })), fit);
  }

  /** Inline hero preview for a chat DecisionCard. Never mounts a native
   * browser overlay inside a scrolling message list; shows the platform
   * capture or media image with Now/After toggle, or native structured diffs. */
  function InlineWork({ review, item, open }) {
    const kind = store.pictureKind(review.businessId, review.assetId, item.key);
    const hasBefore = kind === "capture"
      ? store.hasBeforeCapture(review.businessId, review.assetId, item.key)
      : store.hasBefore(review.businessId, review.assetId, item.key);
    const [which, setWhich] = React.useState("after");
    const shown = hasBefore ? which : "after";
    // A chat is about as wide as a phone screen or two: the phone-size picture can be read there, the desktop one can't.
    const phone = kind === "capture" ? store.phoneKind?.(review.businessId, review.assetId, item.key, shown) ?? null : null;
    const activeKind = phone ?? (shown === "before" ? (kind === "capture" ? "beforeCapture" : "before") : kind);
    const queued = reviewOrder(store.queue).find((entry) => entry.assetId === review.assetId && entry.key === item.key);
    const fetched = usePicture(review, item, activeKind);
    const src = (shown === "after" && queued && !phone ? store.queuePicture(queued) : null) ?? fetched;
    const show = item.card?.show;
    const brief = item.brief ?? {};
    const hasStructured = Boolean(
      (show?.type === "fields" && show.rows?.length)
      || show?.type === "text"
      || (show?.type === "list" && show.rows?.length)
      || brief.before
      || brief.after,
    );
    const older = item.workFirst === false && show && show.type !== "media";
    if (!older && (kind || show?.type === "media")) {
      const toolbar = hasBefore ? nowAfter(shown, setWhich, null) : null;
      // A whole page shows from its top at full width and scrolls here; a click opens it big.
      return h(Canvas, { label: `The work: ${item.title}`, toolbar, compact: true },
        src
          ? h(CanvasImage, { src, alt: `${item.title}: ${shown === "before" ? "now" : "after"}`, onOpen: open, natural: kind === "capture" })
          : h(Column, { gap: 2 },
              Note(item.capture === "pending" ? "Preparing a preview of the page." : "Preview isn't ready inline yet."),
              open ? h(Button, { size: "sm", variant: "outline", onClick: open }, "Open live preview") : null));
    }
    if (hasStructured) return h(CANVAS.fallback, { item });
    const preview = store.preview(review.businessId, review.assetId, item.key);
    if (preview) {
      return h(Column, { gap: 2 },
        Note(item.capture === "pending" ? "Preparing a preview of the page." : "Open the full view to inspect the live page."),
        open ? h(Button, { size: "sm", variant: "outline", onClick: open }, "Open live preview") : null);
    }
    return h(CANVAS.fallback, { item });
  }

  /** Buzz-native decision card rendered inside a chat message for pending
   * decisions only: already-approved, rejected, changes-requested, shelved, or
   * superseded items render nothing in chat (their inline link chip still opens
   * Reviews on click). Multiple pending decisions share a numbered group.
   * A collapsed card opens beside the chat (`openBeside`); Full view goes
   * straight to the page (Joey, 2026-12-15). */
  /** `grouped`: it is one of a message's decisions, under their card. `bar`: "picking" while some of them are ticked, so
   * the group's bar is the only one to press; "none" while that bar holds this one's Undo; else its own. */
  function InlineReviewCard({ url, open, openFullView, openBeside, defaultCollapsed = false, grouped = false, bar = "own" }) {
    useStore();
    const link = useConnection();
    const locator = reviewLocator(url);
    const [failed, setFailed] = React.useState(null);
    const [opened, setOpened] = React.useState(null);
    const [revision, setRevision] = React.useState(0);
    const [compose, setCompose] = React.useState(null);
    // null follows the automatic default; true/false tracks explicit Expand/Collapse.
    const [manualExpanded, setManualExpanded] = React.useState(null);
    React.useEffect(() => { setManualExpanded(null); }, [url]);
    React.useEffect(() => {
      let live = true;
      if (link.status !== "connected" || !locator?.assetId) return () => { live = false; };
      store.open(locator, { fresh: revision > 0 }).then(
        (review) => { if (live) { setFailed(null); setOpened({ businessId: review.businessId, assetId: review.assetId }); } },
        (error) => { if (live) setFailed(error); },
      );
      return () => { live = false; };
    }, [url, link.status, revision]);
    const businessId = opened?.businessId ?? locator?.businessId ?? reviewOrder(store.queue).find((entry) => entry.assetId === locator?.assetId)?.businessId;
    const review = locator?.assetId && businessId ? store.cachedReview(businessId, locator.assetId) : null;
    const item = review ? reviewInlineItem(review, locator?.itemKey) : null;
    const id = review && item ? reviewItemId(review.businessId, review.assetId, item.key) : null;
    React.useEffect(() => setCompose(null), [id, item?.version]);
    // It appears whole: a problem on its job that came in a moment later would push Approve out from under the pointer,
    // or come after the click. A slow job never holds the card for long.
    const [whole, setWhole] = React.useState(null), asking = id && item.decidable && !reviewIsReport(review, item) ? id : null;
    React.useEffect(() => {
      if (!asking) return undefined;
      let live = true;
      const show = () => { if (live) setWhole(asking); }, timer = setTimeout(show, INLINE_JOB_WAIT_MS);
      void Promise.resolve(bridge.problems?.read([checkOf(review, item)])).then(show, show);
      return () => { live = false; clearTimeout(timer); };
    }, [asking]);
    const onFullView = openFullView ? () => openFullView(review, item) : open;
    if (failed && !review) {
      if (failed.code === "elsewhere") return null;
      return h(MessageCard, { label: "Black 4 review" },
        h(MessageRow, {
          title: "A Black 4 review",
          subtitle: "Couldn't read it",
          onOpen: onFullView,
          openLabel: "Full view",
        }));
    }
    if (review && !item) {
      return reviewLinkMissing(review, locator?.itemKey) ? h(MessageCard, { label: "Black 4 review" },
        h(MessageRow, { title: review.title || "A Black 4 review", subtitle: "This decision is no longer available" })) : null;
    }
    if (!review) {
      // Avoid flashing a loading skeleton for already-approved links not in the pending queue.
      const queued = reviewOrder(store.queue).some((entry) => entry.assetId === locator?.assetId && (!locator?.itemKey || entry.key === locator.itemKey));
      if (!queued) return null;
      return h(MessageCard, { label: "Loading Black 4 decision" },
        h(MessageRow, {
          title: "Black 4 review",
          loading: true,
          actions: onFullView ? [h(Button, { key: "full-view", size: "sm", variant: "ghost", onClick: onFullView }, "Full view")] : undefined,
        }));
    }
    const receipt = store.receipt(id);
    // Once decided or shelved (and not mid-save / Undo / error recovery), clear from chat.
    if (receipt?.state === "saved" || (reviewItemGone(review, item) && !receipt)) return null;
    const isReport = reviewIsReport(review, item);
    const canMark = canMarkReport(link.account, review);
    const markReadIfNeeded = () => {
      if (isReport && canMark && !review.report?.read && !review.report?.done) void store.markReport(review, "read");
    };
    const onOpenFull = onFullView ? () => { markReadIfNeeded(); onFullView(); } : null;
    const onOpenBeside = openBeside ? () => { markReadIfNeeded(); openBeside(); } : null;
    const card = item.card ?? {};
    const headline = reviewHeadline({ question: card.question, title: item.title, reviewTitle: review.title });
    const decision = receipt?.state === "saved" ? (item.decision ?? receipt.decision) : (receipt?.decision ?? item.decision);
    const state = reviewState(item, receipt);
    const badgeText = isReport
      ? (canMark ? (review.report?.done ? "Done" : review.report?.read ? "Read" : "Report") : "Report")
      : (!decision && review.shelved ? "Shelved" : state.text);
    const destination = reviewDestination(item);
    const itemAssignee = reviewAssigneeOf(review, item);
    const assigneeLabel = reviewAssigneeLabel({ assignedToMe: itemAssignee.assignedToMe, assigneeName: itemAssignee.name });
    const isPositiveState = isReport ? Boolean(review.report?.done) : Boolean(decision?.verdict === "approved" && decision?.executionStatus !== "blocked");
    // The message links an earlier version: a newer message has likely asked again, so this one waits to be opened.
    const revised = !isReport && !receipt && locator?.version && review.version > locator.version;
    const expanded = manualExpanded !== null ? manualExpanded : !defaultCollapsed && !revised;

    if (!expanded) {
      const { maker } = reviewByline(review, item);
      const makerProfile = maker.pubkey ? bridge.profile?.(maker.pubkey) : null;
      const makerName = makerProfile?.name || maker.name;
      const contextLine = [revised ? `Changed since this message. Now version ${review.version}` : null, review.businessName, makerName, assigneeLabel].filter(Boolean).join(" · ");
      const pictureKind = store.pictureKind(review.businessId, review.assetId, item.key);
      const queuedEntry = reviewOrder(store.queue).find((entry) => entry.assetId === review.assetId && entry.key === item.key);
      const thumbnail = (queuedEntry ? store.queuePicture(queuedEntry) : null)
        ?? (pictureKind ? store.picture(review.businessId, review.assetId, item.key, pictureKind) : null);
      const toolMark = destinationTile(destination, 32);
      const avatar = toolMark
        ?? (thumbnail ? null : h(Avatar, { name: makerName, picture: makerProfile?.picture, size: "small", shape: maker.agent ? "squircle" : "circle" }));
      const expandInline = () => setManualExpanded(true);
      return h(MessageCard, { key: `${id}@${item.version}`, label: headline },
        h(MessageRow, {
          title: headline,
          subtitle: contextLine,
          thumbnail: toolMark ? null : thumbnail,
          avatar,
          onActivate: onOpenBeside ?? expandInline,
          activateLabel: onOpenBeside ? `Open ${headline} beside the chat` : `Expand ${headline}`,
          expands: !onOpenBeside,
          actions: [
            destination && !isReport ? h(Chip, { key: "writes", ...destinationChipProps(destination) }) : null,
            // Only what waits shows in chat, so a card says its state once there is something to say.
            isReport ? h(Badge, { key: "state", tone: !canMark || review.report?.read ? "neutral" : "info" }, badgeText) : (receipt ? h(Badge, { key: "state", tone: isPositiveState ? "success" : "neutral" }, badgeText) : null),
            isReport && canMark ? h(Button, { key: "done", size: "sm", variant: "prominent", onClick: () => void store.markReport(review, "done") }, "Done") : null,
            // Folding it away never hides the way back while it counts down.
            receipt?.state === "pending" && bar !== "none" ? h(Button, { key: "undo", size: "sm", variant: "outline", onClick: () => store.undo(id) }, "Undo") : null,
            h(Button, { key: "expand", size: "sm", variant: "outline", "aria-expanded": false, onClick: expandInline }, "Expand"),
            onOpenFull ? h(Button, { key: "full-view", size: "sm", variant: "ghost", onClick: onOpenFull }, "Full view") : null,
          ].filter(Boolean),
        }));
    }

    const told = asking ? reviewJobOf(review, item) ?? bridge.jobs?.peek(review.businessId, review.assetId) : null;
    if (asking && whole !== asking && !receipt && !(told && bridge.jobDetails?.peek(review.businessId, told.id)) && standingOf(review, item) === "checking") {
      return h(MessageCard, { label: "Loading Black 4 decision" }, h(MessageRow, { title: headline, loading: true }));
    }
    const at = review.items.indexOf(item);
    // Once one is decided, the bar below counts what is left.
    const among = !grouped && !isReport && review.items.length > 1 && !reviewProgress(review) ? Caption(`Decision ${at + 1} of ${review.items.length}${review.title ? ` in ${review.title}` : ""}`) : null;
    const replaced = reviewReplaces(review);
    const metaChips = [
      card.stake?.text ? h(Chip, { key: "stake", glyph: STAKE_GLYPH[card.stake?.kind] ?? null, label: card.stake.text }) : null,
      ...(card.facts ?? []).slice(0, 4).map((fact, index) => h(Chip, { key: `fact-${index}`, label: fact })),
      card.recommend?.answer ? h(Chip, { key: "recommend", label: `Recommend: ${capital(String(card.recommend.answer))}${card.recommend.why ? ` · ${card.recommend.why}` : ""}` }) : null,
    ].filter(Boolean);
    const header = [
      // One line: whose it is, who made it, what it changes. The goal, the app and the person are in Details.
      h(Stack, { key: "context", gap: 2 },
        h(Byline, { review, item, size: "tiny", inline: true, where: review.businessName },
          destination && !isReport ? h(Chip, { key: "writes", ...destinationChipProps(destination) }) : null,
          // Only what waits shows in chat, so a card says its state once there is something to say.
          isReport || receipt || decision || review.shelved ? h(Badge, { key: "state", tone: isPositiveState ? "success" : "neutral" }, badgeText) : null),
        reviewerProblem(review)),
      h(Actions, { key: "controls" },
        h(Reviewer, { key: "reviewer", review, item }),
        h(CopyLinkButton, { key: "copy-link", url: reviewLink({ assetId: review.assetId, itemKey: item.key, version: item.version }) }),
        onOpenBeside ? h(IconButton, { key: "beside", label: "Open beside the chat", glyph: "columns", onClick: onOpenBeside }) : null,
        onOpenFull ? h(Button, { key: "full-view", size: "sm", variant: "ghost", onClick: onOpenFull }, "Full view") : null,
        h(IconButton, { key: "collapse", label: "Collapse", glyph: "up", onClick: () => { setCompose(null); setManualExpanded(false); } })),
    ];
    return h(DecisionCard, {
      key: `${id}@${item.version}`,
      label: headline,
      header,
      footer: isReport
        ? h(ReportBar, { review, canMark })
        : bar === "none" ? null : bar === "picking" ? h(SelectedPreview, { review, item }) : h(Decide, { review, item, compose, setCompose, progress: grouped ? null : reviewProgress(review), onReload: () => setRevision((n) => n + 1), autoFocus: false, hideDecidedStatus: true, hideTerms: true }),
    },
      h(Stack, { gap: 2 },
        replaced ? Caption(replaced) : null,
        among,
        Title(headline),
        metaChips.length ? h(ChipRow, null, ...metaChips) : null),
      h(InlineWork, { review, item, open: onOpenFull }),
      !isReport ? h(BeforeDeciding, { review, item }) : null,
      h(Details, { review, item }));
  }

  // ---- the queue -----------------------------------------------------------------
  /** Every row's leading tile, one size and shape: the system's logo, else a mark for the kind of work. */
  const rowTile = ({ destination, glyph }) => destinationTile(destination, 32) ?? h(GlyphTile, { glyph });
  /** A review on another list (a job's): the tile it has in the queue and the system it changes. Its own
   * `targets` say so when the server sends them; else its waiting item does. Null: nothing names one. */
  const rowMark = (review) => {
    const waiting = reviewListed(store.queue).find((entry) => entry.assetId === review?.id);
    const row = reviewRow(review?.targets?.length ? { ...waiting, targets: review.targets } : waiting ?? {});
    return { tile: rowTile(row), system: row.destination?.shortLabel ?? null };
  };
  const receiptWords = (receipt) => receipt ? reviewState(null, receipt).text + (receipt.state === "failed" ? " · didn't save" : receipt.state === "unknown" ? " · unconfirmed" : receipt.state === "conflict" ? " · changed" : "") : "";

  /** The Search field plus Assignee, Customer, Goal, Area, Job and Label menus over a queue, and the names of what they chose. `goals`, `areas`, `jobs`
   * and `labels` are each menu's choices, or null for no menu; `counting`: the list is on its way, so nothing counts it. */
  function queueMenus({ queue, filter, onFilter, goal = REVIEW_ALL_GOALS, goals, onGoal, area = REVIEW_ANY, areas = null, onArea = null, job = REVIEW_ANY, jobs, onJob, label = REVIEW_ANY, labels, onLabel, counting = false, assignee = REVIEW_ASSIGNEE_ALL, onAssignee, search = "", onSearch = null, attention = [] }) {
    const filterName = filter ? (reviewBusinessCounts(store.queue).find((business) => business.businessId === filter)?.businessName
      ?? reviewGroups(queue).find((group) => group.businessId === filter)?.businessName ?? attention[0]?.businessName ?? bridge.businessName?.(filter) ?? "this business") : "";
    const hasAssignees = reviewHasAssignees(store.queue ?? queue) || reviewHasAssignees(queue);
    const hasUnassigned = reviewHasUnassigned(store.queue ?? queue) || reviewHasUnassigned(queue);
    const mineCount = hasAssignees && !counting
      ? reviewOrder(queue).filter((entry) => (!filter || entry.businessId === filter) && reviewServes(entry, goal) && reviewServesArea(entry, area) && entry.assignedToMe === true).length
      : 0;
    const unassignedCount = hasUnassigned && !counting
      ? reviewOrder(queue).filter((entry) => (!filter || entry.businessId === filter) && reviewServes(entry, goal) && reviewServesArea(entry, area) && reviewMatchesAssignee(entry, REVIEW_ASSIGNEE_UNASSIGNED)).length
      : 0;
    const assigneePicker = onAssignee && (hasAssignees || assignee === REVIEW_ASSIGNEE_MINE || assignee === REVIEW_ASSIGNEE_UNASSIGNED)
      ? h(ui.FilterPills, {
        key: "assignee",
        label: "Assignee",
        value: assignee,
        onChange: onAssignee,
        items: [
          { value: REVIEW_ASSIGNEE_MINE, label: mineCount ? `Assigned to me · ${mineCount}` : "Assigned to me" },
          ...(hasUnassigned || assignee === REVIEW_ASSIGNEE_UNASSIGNED ? [{ value: REVIEW_ASSIGNEE_UNASSIGNED, label: unassignedCount ? `Unassigned · ${unassignedCount}` : "Unassigned" }] : []),
          { value: REVIEW_ASSIGNEE_ALL, label: "All" },
        ],
      })
      : null;
    // Counted as the list is: yours, or everyone's.
    const counted = (name, count) => count ? `${name} · ${count}` : name;
    // A goal, area or job only when the reviews here have one; staff always get their labels.
    const narrow = (key, name, every, value, choices, onChange, title) => (choices && onChange ? h(ui.Pill, { key, label: name, value, onChange, title,
      options: [{ id: "all", label: every }, ...choices.map((choice) => ({ id: choice.id, label: counted(choice.name, assignee === REVIEW_ASSIGNEE_MINE && choice.mine !== undefined ? choice.mine : choice.count) }))] }) : null);
    const narrowers = [
      narrow("goal", "Goal", "All goals", goal, goals, onGoal, "Work the decisions behind one goal first"),
      narrow("area", "Area", "All areas", area, areas, onArea, "Work decisions in one business area"),
      narrow("job", "Job", "All jobs", job, jobs, onJob, "Only what one job made"),
      narrow("label", "Label", "All labels", label, labels, onLabel, "Only what jobs with one label made"),
    ].filter(Boolean);
    const nameOf = (choices, value) => choices?.find((choice) => choice.id === value)?.name;
    // What the menus narrowed to, for an empty list's words.
    const chosenNames = [goal === REVIEW_NO_GOAL ? "no goal" : nameOf(goals, goal), nameOf(areas, area), nameOf(jobs, job), nameOf(labels, label)].filter(Boolean);
    // The Customer menu: every business with decisions waiting, as the server
    // counts them (the list itself is capped), and the one chosen even when
    // its last decision has just gone.
    const businesses = reviewBusinessCounts(store.queue);
    const customerOptions = [{ id: REVIEW_ALL_CUSTOMERS, label: counted("All customers", reviewWaitingCount(store.queue, assignee)) },
      ...businesses.map((business) => ({ id: business.businessId, label: counted(business.businessName, assignee === REVIEW_ASSIGNEE_MINE ? business.mine : business.count) })),
      ...(filter && !businesses.some((business) => business.businessId === filter) ? [{ id: filter, label: `${filterName} · 0` }] : [])];
    // A menu only when there is another business to switch to.
    const customerPicker = onFilter && (businesses.length > 1 || filter) && businesses.some((business) => business.businessId !== filter) ? h(ui.Pill, { key: "customer", label: "Customer", value: filter ?? REVIEW_ALL_CUSTOMERS,
      onChange: (value) => onFilter(value === REVIEW_ALL_CUSTOMERS ? null : value), title: "Work one customer's decisions", options: customerOptions }) : null;
    const hasSearchable = Boolean(String(search).trim()) || reviewOrder(queue).some((entry) => !filter || entry.businessId === filter)
      || attention.length > 0 || reviewFollowUps(queue, { businessId: filter, goal, assignee }).total > 0;
    const searchField = onSearch && hasSearchable
      ? h(ui.SearchField, { key: "search", width: "100%", label: "Search waiting reviews", placeholder: "Search reviews or jobs…", value: search, onChange: onSearch })
      : null;
    // Search first, then whose, then what: each on its own line, so a long job name never splits them up.
    const rows = [[assigneePicker, customerPicker].filter(Boolean), narrowers].filter((row) => row.length);
    const hasControls = Boolean(searchField) || rows.length > 0;
    return { filterName, chosenNames, menus: hasControls ? h(Stack, { key: "menus", gap: 2 }, searchField, ...rows.map((row, at) => h(Actions, { key: at }, ...row))) : null };
  }

  /** To decide, Not finished once there is approved work to follow up, and for
   * one business (`past`) what was decided and what was set aside. */
  function QueueLanes({ lane, onLane, waiting, follow, counting = false, past = false }) {
    const following = follow || lane === "follow";
    if (!following && !past) return null;
    return h(Tabs, { variant: "segmented", fit: true, label: "Show", value: lane, onChange: onLane, items: [
      { value: "decide", label: counting ? "To decide" : `To decide · ${waiting}` },
      ...(following ? [{ value: "follow", label: counting ? "Not finished" : `Not finished · ${follow}` }] : []),
      ...(past ? [{ value: REVIEW_DECIDED, label: "Decided" }, { value: REVIEW_SHELVED, label: "Shelved" }] : []),
    ] });
  }

  /** Approved work that isn't finished. One short line each; opening an item
   * explains where it stands. */
  function FollowUpList({ queue, selectedId, onOpen, filter, goal, assignee, search = "", onSearch = null, removal }) {
    const query = String(search ?? "").trim();
    const { stuck, open, total } = reviewFollowUps(queue, { businessId: filter, goal, assignee, search });
    const named = !filter && new Set([...stuck.entries, ...open.entries].map((entry) => entry.businessId)).size > 1;
    const titles = [...stuck.entries, ...open.entries].map((entry) => entry.title);
    const able = removal ? stuck.entries.filter(removal.can) : []; // what couldn't finish and can be removed
    const lane = (label, { entries, total: count }) => (entries.length ? h(Stack, { key: label, gap: 2 },
      h(ListGroup, { label, count }, ...entries.map((entry) => {
        const row = reviewRow(entry, { twin: titles.filter((title) => title === entry.title).length > 1 });
        return h(SelectRow, { key: entry.decisionId, title: row.title, subtitle: [named ? entry.businessName : null, row.line].filter(Boolean).join(" · "), meta: reviewAgeWords(entry.age),
          avatar: rowTile(row), selected: selectedId === entry.id,
          ...(removal?.can(entry) ? { picked: removal.ticked.has(entry.id), pickLabel: `Select ${row.full}`, onPick: (on) => removal.pick(entry, on) } : {}),
          onOpen: () => onOpen({ businessId: entry.businessId, assetId: entry.assetId, itemKey: entry.key }) });
      })),
      count > entries.length ? Caption(`Showing ${entries.length} of ${count}.`) : null) : null);
    if (!total) {
      if (query) {
        return h(EmptyState, { glyph: "search", title: "Nothing matches", description: `Nothing matched "${query}".`, frame: "none",
          action: onSearch ? h(Button, { size: "sm", variant: "outline", onClick: () => onSearch("") }, "Clear search") : undefined });
      }
      return h(EmptyState, { glyph: "check", title: "Nothing to follow up", description: "Approved work that isn't finished shows here.", frame: "none" });
    }
    return h(Stack, { gap: 4 },
      Note(removal && [...stuck.entries, ...open.entries].some(removal.can) ? "Already approved. An agent still has to finish these. Tick any you no longer want, then remove them." : "Already approved. An agent still has to finish these."),
      able.length > 1 && able.some((entry) => !removal.ticked.has(entry.id)) ? h(Actions, null, h(Button, { size: "sm", variant: "outline", onClick: () => removal.pickAll(able) }, able.length === stuck.entries.length ? `Select the ${able.length} that couldn't finish` : `Select the ${able.length} that never ran`)) : null,
      lane("Couldn't finish", stuck), lane("Waiting on an agent", open));
  }

  /** The decisions waiting, grouped by business. Selection is explicit.
   * Approved work has its own list (`lane: "follow"`). `standing(entry)`: "blocked" where its job has an open problem. */
  function QueueList({ standing, queue, selectedId, onOpen, picked, onPick, filter, onFilter, notes, goal = REVIEW_ALL_GOALS, goals, onGoal, area = REVIEW_ANY, areas = null, onArea = null, job, jobs, onJob, label, labels, onLabel, assignee = REVIEW_ASSIGNEE_ALL, onAssignee, search = "", onSearch = null, filters = true, lane = "decide", onLane, exact = false, removal }) {
    useStore();
    const query = String(search ?? "").trim();
    const groups = reviewGroups(queue).filter((group) => !filter || group.businessId === filter)
      .map((group) => ({ ...group, items: group.items.filter((entry) => reviewServes(entry, goal) && reviewServesArea(entry, area) && reviewMatchesAssignee(entry, assignee) && reviewMatchesSearch(entry, search)) })).filter((group) => group.items.length);
    const follow = reviewFollowUps(queue, { businessId: filter, goal, assignee, search });
    const { filterName, chosenNames, menus: every } = queueMenus({ queue, filter, onFilter, goal, goals, onGoal, area, areas, onArea, job, jobs, onJob, label, labels, onLabel, assignee, onAssignee, search, onSearch,
      attention: [...follow.stuck.entries, ...follow.open.entries] });
    const menus = filters ? every : null;
    // What "Assigned to me" leaves out, so an empty list never reads as nothing waiting.
    // The server's count when it is for what is shown (`exact`): the list itself is capped.
    const mineOnly = assignee === REVIEW_ASSIGNEE_MINE, drawn = groups.reduce((sum, group) => sum + group.items.length, 0);
    const known = exact && Number.isInteger(queue.total);
    const team = mineOnly ? Math.max(known && !query ? queue.total : 0, reviewShown(queue, { businessId: filter, goal, search }).length) - drawn : 0;
    const showAll = team && onAssignee ? h(Button, { size: "sm", variant: "outline", onClick: () => onAssignee(REVIEW_ASSIGNEE_ALL) }, "Show all") : undefined;
    if (lane === "follow") return h(Stack, { gap: 4 }, menus, h(FollowUpList, { queue, selectedId, onOpen, filter, goal, assignee, search, onSearch, removal }));
    return h(Stack, { gap: 4 },
      menus,
      // One business chosen: its name and count are already above the list.
      ...groups.map((group) => h(ListGroup, { key: group.businessId, ...(filter ? {} : { label: group.businessName, count: group.items.length }) },
        ...group.items.map((entry) => {
          const row = reviewRow(entry);
          const receipt = store.receipt(entry.id);
          const version = reviewVersionOf(entry, group.items.filter((other) => other.assetId === entry.assetId));
          // Under "Assigned to me" every row is yours; only a list of everyone's says whose each one is.
          const assigned = assignee === REVIEW_ASSIGNEE_MINE && entry.assignedToMe ? "" : reviewAssigneeLabel(entry);
          const rowChips = [
            standing?.(entry) === "blocked" ? { label: "Open problem", glyph: "alert", tone: "amber" } : null,
            entry.testOnly ? { label: "Test" } : null,
            version ? { label: `Version ${version.version} of ${Math.max(version.version, version.others[0].version)}`, tone: "amber" } : null,
            assigned ? { label: assigned, glyph: "people", tone: entry.assignedToMe ? "blue" : undefined } : null,
          ].filter(Boolean);
          return h(SelectRow, { key: entry.id, title: row.title, subtitle: notes?.get(entry.id) || receiptWords(receipt) || row.line, meta: reviewAgeWords(entry.age),
            chips: rowChips.length ? rowChips : undefined,
            avatar: rowTile(row),
            // The queue's own picture only: one that came with an opened review would push the rows below it down.
            thumbnail: store.queuePicture(entry), thumbnailComing: store.queuePictureComing(entry),
            selected: selectedId === entry.id,
            picked: onPick ? picked?.has(entry.id) : undefined, pickLabel: `Select ${row.full}`,
            onPick: onPick ? (value) => onPick(entry.id, value) : undefined,
            onOpen: () => onOpen({ businessId: entry.businessId, assetId: entry.assetId, itemKey: entry.key }) });
        }))),
      !groups.length ? (query
        ? h(EmptyState, { glyph: "search", title: team ? "Nothing assigned to you matches" : "Nothing matches",
            description: team ? `${team} waiting for the team matched "${query}".` : `Nothing matched "${query}".`, frame: "none",
            action: showAll && onSearch
              ? h(Actions, {}, showAll, h(Button, { size: "sm", variant: "outline", onClick: () => onSearch("") }, "Clear search"))
              : showAll || (onSearch ? h(Button, { size: "sm", variant: "outline", onClick: () => onSearch("") }, "Clear search") : undefined) })
        : h(EmptyState, { glyph: "inbox", title: team ? "Nothing assigned to you" : chosenNames.length ? `Nothing to decide for ${chosenNames.join(" and ")}` : filter ? `Nothing to decide for ${filterName}` : "Nothing to decide", frame: "none",
            description: team ? `${team}${queue.truncated && !known ? " or more" : ""} waiting for the team.` : follow.total ? `${follow.total} approved ${follow.total === 1 ? "item isn't" : "items aren't"} finished yet.` : undefined,
            action: showAll ? showAll : follow.total && onLane ? h(Button, { size: "sm", variant: "outline", onClick: () => onLane("follow") }, "See follow-up") : undefined })) : null,
      Number.isInteger(queue.waitingOnCustomer) && queue.waitingOnCustomer > 0
        ? Caption(`${queue.waitingOnCustomer} ${queue.waitingOnCustomer === 1 ? "decision is" : "decisions are"} waiting on the customer's approver.`)
        : null,
      // Yours come first in what the server lists, so only a list full of yours leaves some of them out.
      queue.truncated && query
        ? Note(`Searching the first ${queue.listed} of ${queue.total} waiting decisions.`)
        : queue.truncated && (!mineOnly || drawn >= queue.listed) ? Note(`Showing ${queue.listed} of ${queue.total}. Decide some to see the rest.`) : null);
  }

  /** The menus alone, for a page that keeps them above its scrolling list, or while the list is on its way. */
  function QueueFilters(props) {
    useStore();
    return queueMenus(props).menus;
  }

  /** Decides the picked items together (approve, or reject with one reason
   * for all): each is its own decision, call, token and receipt. */
  // First every review is read (for its tokens), then every approval starts
  // at once, so one Undo stops them all and nothing starts after it.
  const decideTogether = async (ids, order, verdict = "approved", feedback = "", still = () => true) => {
    const entries = order.filter((entry) => ids.has(entry.id));
    const ready = [];
    const refused = [];
    const changed = []; // a newer version came in: not what was picked, and not what the list said
    await Promise.all(entries.map(async (entry) => {
      try {
        const review = await store.open({ businessId: entry.businessId, assetId: entry.assetId });
        const item = review.items.find((candidate) => candidate.key === entry.key);
        if (item && item.version !== entry.version) changed.push(entry.id);
        else if (item && store.canDecide(review, item)) ready.push({ entry, review, item });
        else refused.push(entry.id);
      } catch { refused.push(entry.id); }
    }));
    const proposed = [];
    // Reading them took a moment: whoever moved on, changed what is picked or started a rejection meanwhile didn't mean this.
    if (!still()) return null;
    // Detail reads can reveal a different job, or outlast the freshness
    // window. Recheck both sources immediately before starting any countdown.
    if (verdict === "approved" && bridge.problems) {
      const checks = [...entries, ...ready.map(({ entry, review, item }) => ({
        ...entry, job: reviewJobOf(review, item) ?? entry.job,
      }))];
      if (!bridge.problems.fresh(checks) || checks.some(entry => bridge.problems.standing(entry) !== "clear")) {
        return { proposed: [], refused: [...ids].filter(id => !changed.includes(id)), changed };
      }
    }
    for (const { entry, review, item } of entries.map((entry) => ready.find((candidate) => candidate.entry === entry)).filter(Boolean)) {
      if (store.propose({ review, item, verdict, feedback })) proposed.push(entry.id); else refused.push(entry.id);
    }
    return { proposed, refused, changed };
  };

  return { useStore, useConnection, NotConnected, ReviewItem, InlineReviewCard, QueueList, QueueFilters, QueueLanes, Work, Decide, Byline, decideTogether, rowTile, approveTogether: (ids, order) => decideTogether(ids, order, "approved"), receiptWords, rowMark };
}
