// ---- Black 4 Context: Connect a folder (Buzz UI kit, 6d.1 / 8g / 8h) --------
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.
// Only folders returned by Platform Control (`connect_context_sharepoint` with `read`
// and `connect_google_drive`) are selectable; files are shown read-only and never
// connectable. SharePoint uses Microsoft sign-in (`catalog-microsoft-sharepoint`)
// right in this panel. Legacy whole-Context folder sync is never used.

function contextFolderItemUrl(parentUrl, item) {
  if (typeof item?.url === "string" && item.url.trim()) return item.url.trim();
  const base = String(parentUrl ?? "").replace(/\/+$/, "");
  const name = String(item?.name ?? "").trim();
  if (!base || !name) return null;
  return `${base}/${encodeURIComponent(name)}`;
}

function contextFolderName(url) {
  try {
    const u = new URL(String(url ?? ""));
    const parts = u.pathname.split("/").filter(Boolean);
    const tail = parts[parts.length - 1];
    return tail ? decodeURIComponent(tail) : u.host;
  } catch {
    return String(url ?? "Folder");
  }
}

/** Case-sensitive Google Drive folder identifier (Drive IDs are case-sensitive). */
function contextDriveFolderKey(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const match = u.pathname.match(/\/folders\/([^/?#]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
    const idParam = u.searchParams.get("id");
    if (idParam) return idParam;
    return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return raw.replace(/\/+$/, "");
  }
}

/** Ready-to-send IT approval note for read-only SharePoint sign-in (adapted from #1790). */
function sharePointItApprovalNote({ businessName = "our company", approvalUrl }) {
  return [
    "Hi IT,",
    "",
    `I'm connecting SharePoint to Black 4 for ${businessName}, and Microsoft says our company needs an admin to approve it first. This is a one-time approval for the whole company.`,
    "",
    "What is being approved: Black 4 SharePoint (delegated read-only).",
    "What Microsoft allows: read-only delegated permissions (Files.Read.All, Sites.Read.All, User.Read) covering what the signed-in account can already read. Files stay in SharePoint and nothing can be changed, moved, or deleted.",
    "What Black 4 agents can read: Black 4 limits agent reads to the specific SharePoint folders we connect in Black 4, for the people or teams we allow on each folder.",
    "Who can approve: a Global Administrator or Cloud Application Administrator.",
    "How long it takes: about a minute.",
    "",
    "Approve here (read-only):",
    approvalUrl,
    "",
    "Review or revoke it any time: Microsoft Entra admin center → Enterprise applications.",
    "",
    "Once it's approved, let me know and I'll sign in again in Black 4.",
  ].join("\n");
}

function contextSourceScreens(React, store, { pollMs = 4000, providerDownMs = 10_000, now = () => Date.now() } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  function CopyAction({ text, label = "Copy", onCopy, variant = "ghost" }) {
    const [copied, setCopied] = React.useState(false);
    const copy = () => {
      if (onCopy) onCopy(text);
      else try { void globalThis.navigator?.clipboard?.writeText?.(text); } catch {}
      setCopied(true);
      const timer = setTimeout(() => setCopied(false), 1500);
      timer.unref?.();
    };
    return small(copied ? "Copied" : label, copy, { variant });
  }

  function ConnectedFolder({ name, url, folder, teams = [], busy, onSave, remove }) {
    const [draft, setDraft] = React.useState(null);
    const [failure, setFailure] = React.useState("");
    const selected = teams.filter(team => folder?.teams?.includes(team.id));
    const visibility = folder?.audience === "everyone" ? "Visible to everyone"
      : folder?.audience === "managers" ? "Visible to managers only"
      : folder?.audience === "teams"
        ? selected.length && selected.length === folder.teams.length
          ? `Visible to ${selected.map(team => team.name).join(", ")}` : "Team names unavailable"
      : null;
    const save = async () => {
      const ids = draft.mode === "teams" ? draft.ids : draft.mode === "everyone" ? ["*"] : [];
      if (busy || (draft.mode === "teams" && !ids.length)) return;
      setFailure("");
      try {
        await onSave(ids);
        setDraft(null);
      } catch (err) {
        setFailure(String(err?.message ?? err ?? "Could not save folder visibility."));
      }
    };
    const question = "Who can see this folder?";
    return h(ui.Stack, { gap: 2 },
      h(ui.Group, null, h(ui.Row, {
        title: name, description: visibility ?? url,
        trailing: !draft ? h(ui.Stack, { gap: 2 },
          visibility ? small("Visibility", () => setDraft({ mode: folder.audience, ids: selected.map(team => team.id) }),
            { disabled: busy, "aria-label": `Visibility for ${name}` }) : null,
          remove) : null,
      })),
      draft ? h(ui.Stack, { gap: 2 },
        ui.Caption(url),
        h(ui.SectionTitle, { title: question }),
        h(ui.ChoiceCards, { label: question, variant: "default", value: draft.mode, disabled: busy,
          onChange: mode => setDraft({ ...draft, mode }),
          options: [{ id: "managers", title: "Only managers" }, { id: "everyone", title: "Everyone" },
            { id: "teams", title: "Teams", disabled: !teams.length, description: teams.length ? undefined : "No teams in this business yet." }],
        }),
        draft.mode === "teams" ? h(ui.Group, null, ...teams.map(team => h(ui.Row, {
          key: team.id, title: team.name,
          trailing: h(ui.Checkbox, { label: team.name, checked: draft.ids.includes(team.id), disabled: busy,
            onCheckedChange: checked => setDraft({ ...draft, ids: checked ? [...draft.ids, team.id] : draft.ids.filter(id => id !== team.id) }),
          }),
        }))) : null,
        failure ? ui.ErrorLine(failure) : null,
        h(ui.Actions, null,
          small("Cancel", () => { setDraft(null); setFailure(""); }, { disabled: busy }),
          small("Save", save, { variant: "prominent", "aria-label": "Save visibility", disabled: busy || (draft.mode === "teams" && !draft.ids.length) })))
        : null);
  }

  function ConnectFolder({ businessId, businessName = "this business", initialSource = null, openExternal, onCopy }) {
    const startSource = initialSource === "sharepoint" || initialSource === "google-drive" ? initialSource : null;
    const [saved, setSaved] = React.useState(null);
    const [spRead, setSpRead] = React.useState(null);
    const spLinks = Array.isArray(spRead?.links) ? spRead.links : [];
    const [spAccess, setSpAccess] = React.useState(undefined); // undefined = not loaded yet, null = server omitted access, object = { account?, failing?, approvalUrl? }
    const [picker, setPicker] = React.useState(startSource); // null | "sharepoint" | "google-drive"
    const [loading, setLoading] = React.useState(Boolean(startSource));
    const [busyUrl, setBusyUrl] = React.useState(null);
    const [error, setError] = React.useState("");
    const [notice, setNotice] = React.useState("");

    // SharePoint sign-in & browse state (populated strictly from server responses)
    const [spSites, setSpSites] = React.useState([]);
    const [spSitesLoaded, setSpSitesLoaded] = React.useState(false);
    const [spBrowse, setSpBrowse] = React.useState(null); // { url, parent, drive, items }
    const [spGrantUrl, setSpGrantUrl] = React.useState(null);
    const [spPasteUrl, setSpPasteUrl] = React.useState("");
    const [spSignIn, setSpSignIn] = React.useState(null); // { externalConnectionId, link, until, checking, problem }
    const [spStarting, setSpStarting] = React.useState(false);
    const [spDisconnecting, setSpDisconnecting] = React.useState(false);
    const [spDisconnectConfirm, setSpDisconnectConfirm] = React.useState(null); // { connectionId, accountLabel, guard }
    const [spDisconnectLoading, setSpDisconnectLoading] = React.useState(false);
    const [spItState, setSpItState] = React.useState({ open: false, seq: 0 });
    const resetSpIt = () => setSpItState((cur) => ({ open: false, seq: cur.seq + 1 }));
    const autoOpenSpIt = () => setSpItState((cur) => ({ open: true, seq: cur.seq + 1 }));
    const signInAttempt = React.useRef(0);
    const browseSeq = React.useRef(0);
    const pollTimer = React.useRef(null);

    // Google Drive browse state (populated strictly from server responses)
    const [driveStatus, setDriveStatus] = React.useState(null);
    const [driveShared, setDriveShared] = React.useState([]);
    const [driveSharedError, setDriveSharedError] = React.useState("");
    const [drivePlace, setDrivePlace] = React.useState(null); // { url, name, path, items }

    const clearPoll = () => {
      if (pollTimer.current) {
        clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
    };

    const stopSignIn = () => {
      signInAttempt.current++;
      clearPoll();
      setSpSignIn(null);
      setSpStarting(false);
    };

    const loadSpLinks = async () => {
      const res = await store.connectSharePoint(businessId, { read: "links" });
      setSaved(res?.read?.resumableSetup ?? null);
      setSpRead(res?.read ?? null);
      setSpAccess(res?.read?.access ?? null);
      return res;
    };

    const loadSpSites = async ({ afterSignIn = false } = {}) => {
      const seq = ++browseSeq.current;
      setLoading(true);
      setError("");
      try {
        const res = await store.connectSharePoint(businessId, { read: "sites" });
        if (browseSeq.current !== seq) return;
        const sites = Array.isArray(res?.read?.sites) ? res.read.sites : [];
        setSpSites(sites);
        setSpSitesLoaded(true);
        if (res?.step === "grant" && res?.consentUrl) setSpGrantUrl(res.consentUrl);
      } catch (err) {
        if (browseSeq.current !== seq) return;
        const code = err?.serverCode ?? err?.code;
        if (code === "sign_in_required") {
          setSpSites([]);
          setSpSitesLoaded(false);
          setSpBrowse(null);
          setSpAccess((prev) => ({ ...(prev && typeof prev === "object" ? prev : {}), account: null, failing: false }));
          if (afterSignIn) autoOpenSpIt();
          return;
        }
        if (afterSignIn) autoOpenSpIt();
        setError(String(err?.message ?? err ?? "Could not list SharePoint sites."));
      } finally {
        if (browseSeq.current === seq) setLoading(false);
      }
    };

    const openDrivePicker = async () => {
      setPicker("google-drive");
      setDrivePlace(null);
      setError("");
      setDriveSharedError("");
      setNotice("");
      setLoading(true);
      try {
        const statusRes = await store.connectGoogleDrive(businessId, { action: "status" });
        setDriveStatus(statusRes ?? null);
        if (!statusRes?.address) {
          setDriveShared([]);
          return;
        }
        try {
          const sharedRes = await store.connectGoogleDrive(businessId, { action: "shared" });
          if (sharedRes) setDriveStatus((prev) => ({ ...(prev ?? {}), ...sharedRes }));
          setDriveShared(Array.isArray(sharedRes?.shared) ? sharedRes.shared : Array.isArray(statusRes?.shared) ? statusRes.shared : []);
        } catch (sharedErr) {
          setDriveShared([]);
          setDriveSharedError(String(sharedErr?.message ?? sharedErr ?? "Could not load shared Google Drive folders."));
        }
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not load Google Drive folders."));
      } finally {
        setLoading(false);
      }
    };

    React.useEffect(() => {
      let alive = true;
      stopSignIn();
      browseSeq.current++;
      setSaved(null);
      setSpRead(null);
      setSpAccess(undefined);
      setPicker(startSource);
      setSpSites([]);
      setSpSitesLoaded(false);
      setSpBrowse(null);
      setSpGrantUrl(null);
      setSpPasteUrl("");
      setSpDisconnectConfirm(null);
      setSpDisconnectLoading(false);
      resetSpIt();
      setDriveStatus(null);
      setDriveShared([]);
      setDriveSharedError("");
      setDrivePlace(null);
      setError("");
      setNotice("");
      if (startSource === "google-drive") {
        void openDrivePicker();
        void store.connectSharePoint(businessId, { read: "links" })
          .then((res) => {
            if (!alive) return;
            setSaved(res?.read?.resumableSetup ?? null);
            setSpRead(res?.read ?? null);
            setSpAccess(res?.read?.access ?? null);
          })
          .catch(() => {});
        return () => { alive = false; stopSignIn(); };
      }
      if (startSource === "sharepoint") setLoading(true);
      void store.connectSharePoint(businessId, { read: "links" })
        .then(async (res) => {
          if (!alive) return;
          const access = res?.read?.access ?? null;
          setSaved(res?.read?.resumableSetup ?? null);
          setSpRead(res?.read ?? null);
          setSpAccess(access);
          if (startSource === "sharepoint") {
            const shouldListSites = !access || (Boolean(access.account) && !access.failing);
            if (shouldListSites) await loadSpSites();
            else setLoading(false);
          }
        })
        .catch((err) => {
          if (!alive) return;
          setSpAccess(null);
          if (startSource === "sharepoint") {
            setError(String(err?.message ?? err ?? "Could not load SharePoint status."));
            setLoading(false);
          }
        });
      return () => { alive = false; stopSignIn(); };
    }, [businessId, startSource]);

    const openWeb = (from) => openExternal?.(contextFoldersUrl(businessId, from));

    const openSharePointPicker = async () => {
      setPicker("sharepoint");
      setSpBrowse(null);
      setSpGrantUrl(null);
      resetSpIt();
      setError("");
      setNotice("");
      let access = spAccess;
      if (access === undefined) {
        setLoading(true);
        try {
          const res = await loadSpLinks();
          access = res?.read?.access ?? null;
        } catch (err) {
          setError(String(err?.message ?? err ?? "Could not load SharePoint status."));
          setLoading(false);
          return;
        }
      }
      const shouldListSites = !access || (Boolean(access.account) && !access.failing);
      if (shouldListSites) await loadSpSites();
      else setLoading(false);
    };

    const checkSharePointSignIn = async (attemptId, active) => {
      if (signInAttempt.current !== attemptId) return;
      if (now() >= active.until) {
        clearPoll();
        setSpSignIn(null);
        setError("That Microsoft sign-in link expired. Sign in again for a new one.");
        return;
      }
      clearPoll();
      setSpSignIn((cur) => (cur && cur.externalConnectionId === active.externalConnectionId ? { ...cur, checking: true, problem: "" } : cur));
      try {
        await store.finalizeSharePointSignIn(businessId, active.externalConnectionId);
        if (signInAttempt.current !== attemptId) return;
        clearPoll();
        setSpSignIn(null);
        // Clear any previous account's browse/sites view and invalidate in-flight reads before loading the new account.
        browseSeq.current++;
        setSpBrowse(null);
        setSpSites([]);
        setSpSitesLoaded(false);
        setSpGrantUrl(null);
        setSpPasteUrl("");
        setSpDisconnectConfirm(null);
        const refreshed = await loadSpLinks();
        if (signInAttempt.current !== attemptId) return;
        const access = refreshed?.read?.access ?? null;
        if (!access?.account || access.failing) {
          autoOpenSpIt();
          setError(access?.failing
            ? "That Microsoft sign-in isn't working yet. Check IT approval or sign in again."
            : "Could not confirm your Microsoft sign-in. Refresh and try again.");
          return;
        }
        await loadSpSites({ afterSignIn: true });
      } catch (err) {
        if (signInAttempt.current !== attemptId) return;
        const code = err?.serverCode ?? err?.code;
        if (code === "connect_session_pending" || code === "provider_signin_unavailable") {
          setSpSignIn((cur) => (cur && cur.externalConnectionId === active.externalConnectionId ? { ...cur, checking: false } : cur));
          const delay = code === "provider_signin_unavailable" ? providerDownMs : pollMs;
          pollTimer.current = setTimeout(() => void checkSharePointSignIn(attemptId, active), delay);
          pollTimer.current.unref?.();
          return;
        }
        clearPoll();
        setSpSignIn(null);
        autoOpenSpIt();
        setError(String(err?.message ?? err ?? "Could not finish signing in to Microsoft."));
        void loadSpLinks().catch(() => {});
      }
    };

    const startSharePointSignIn = async () => {
      if (spStarting || spDisconnecting || spDisconnectLoading || typeof store.startSharePointSignIn !== "function") return;
      const attemptId = ++signInAttempt.current;
      clearPoll();
      setSpDisconnectConfirm(null);
      resetSpIt();
      setSpStarting(true);
      setSpSignIn(null);
      setError("");
      setNotice("");
      try {
        const started = await store.startSharePointSignIn(businessId);
        if (signInAttempt.current !== attemptId) return;
        const until = (started.expiresAt && Date.parse(started.expiresAt)) || (now() + 30 * 60_000);
        const active = { externalConnectionId: started.externalConnectionId, link: started.connectLink, until, checking: false, problem: "" };
        setSpSignIn(active);
        openExternal?.(started.connectLink);
        pollTimer.current = setTimeout(() => void checkSharePointSignIn(attemptId, active), pollMs);
        pollTimer.current.unref?.();
      } catch (err) {
        if (signInAttempt.current !== attemptId) return;
        setError(String(err?.message ?? err ?? "Could not start Microsoft sign-in."));
      } finally {
        if (signInAttempt.current === attemptId) setSpStarting(false);
      }
    };

    const askDisconnectSharePointAccount = async () => {
      if (spDisconnecting || spDisconnectLoading || spStarting || typeof store.disconnectSharePointSignIn !== "function") return;
      setSpDisconnectLoading(true);
      setError("");
      setNotice("");
      try {
        const connection = typeof store.getSharePointSignInConnection === "function"
          ? await store.getSharePointSignInConnection(businessId)
          : null;
        if (!connection?.id) {
          await loadSpLinks().catch(() => {});
          setError("Black 4 couldn't find an active Microsoft sign-in to disconnect. Refresh and try again.");
          return;
        }
        const guard = typeof connectionDisconnectGuard === "function"
          ? connectionDisconnectGuard(connection.connectionView)
          : null;
        setSpDisconnectConfirm({
          connectionId: connection.id,
          accountLabel: connection.connectedAccountLabel || spAccess?.account || "Microsoft",
          guard,
        });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not check the Microsoft sign-in before disconnecting."));
      } finally {
        setSpDisconnectLoading(false);
      }
    };

    const confirmDisconnectSharePointAccount = async () => {
      if (!spDisconnectConfirm?.connectionId || spDisconnecting || spStarting || typeof store.disconnectSharePointSignIn !== "function") return;
      const targetConnectionId = spDisconnectConfirm.connectionId;
      stopSignIn();
      browseSeq.current++;
      setSpDisconnecting(true);
      setError("");
      setNotice("");
      try {
        await store.disconnectSharePointSignIn(businessId, targetConnectionId);
        setSpDisconnectConfirm(null);
        resetSpIt();
        setSpSites([]);
        setSpSitesLoaded(false);
        setSpBrowse(null);
        setSpGrantUrl(null);
        setSpPasteUrl("");
        const refreshed = await loadSpLinks();
        if (refreshed?.read?.access?.account) {
          setError("Could not confirm Microsoft sign-in was disconnected. Refresh and try again.");
          return;
        }
        setNotice("Disconnected Microsoft sign-in.");
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not disconnect Microsoft sign-in."));
      } finally {
        setSpDisconnecting(false);
      }
    };

    const browseSharePoint = async (siteUrl) => {
      const target = String(siteUrl ?? "").trim();
      if (!target) return;
      const seq = ++browseSeq.current;
      resetSpIt();
      setError("");
      setNotice("");
      setLoading(true);
      try {
        const res = await store.connectSharePoint(businessId, { read: "browse", siteUrl: target });
        if (browseSeq.current !== seq) return;
        if (res?.step === "grant") {
          setSpGrantUrl(res?.consentUrl ?? null);
          setError(res?.next || "Microsoft has not granted access to this site yet.");
          return;
        }
        setSpBrowse({
          url: res?.read?.url || target,
          parent: res?.read?.parent || null,
          drive: res?.drive ?? null,
          items: Array.isArray(res?.read?.items) ? res.read.items : [],
        });
      } catch (err) {
        if (browseSeq.current !== seq) return;
        setError(String(err?.message ?? err ?? "Could not open SharePoint folder."));
      } finally {
        if (browseSeq.current === seq) setLoading(false);
      }
    };

    const normalizeLinkUrl = (u) => String(u ?? "").trim().replace(/\/+$/, "").toLowerCase();

    const connectSharePointFolder = async (folderUrl, { setupVersion = undefined, via = undefined } = {}) => {
      if (!folderUrl || busyUrl) return;
      setBusyUrl(folderUrl);
      setError("");
      setNotice("");
      try {
        const res = await store.connectSharePoint(businessId, {
          read: "link",
          siteUrl: folderUrl,
          ...(via ? { via } : {}),
          ...(setupVersion ? { setupVersion } : {}),
        });
        if (Array.isArray(res?.read?.links)) setSpRead(res.read);
        if (res?.step === "grant") {
          setSpGrantUrl(res?.consentUrl ?? null);
          setError(res?.next || "Microsoft has not granted access to this site yet. The folder was not connected.");
          return;
        }
        const refreshed = await loadSpLinks();
        const linksAfter = Array.isArray(refreshed?.read?.links)
          ? refreshed.read.links
          : Array.isArray(res?.read?.links) ? res.read.links : [];
        const target = normalizeLinkUrl(folderUrl);
        if (!linksAfter.some((u) => normalizeLinkUrl(u) === target)) {
          setError(`Could not confirm ${contextFolderName(folderUrl)} was connected. Refresh and try again.`);
          return;
        }
        setNotice(`Connected ${contextFolderName(folderUrl)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not connect SharePoint folder."));
      } finally {
        setBusyUrl(null);
      }
    };

    const disconnectSharePointFolder = async (folderUrl) => {
      if (!folderUrl || busyUrl) return;
      setBusyUrl(folderUrl);
      setError("");
      setNotice("");
      try {
        await store.connectSharePoint(businessId, { read: "unlink", siteUrl: folderUrl });
        await loadSpLinks();
        setNotice(`Disconnected ${contextFolderName(folderUrl)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not disconnect SharePoint folder."));
      } finally {
        setBusyUrl(null);
      }
    };

    const discardSavedSetup = async () => {
      if (!saved?.version || busyUrl) return;
      setBusyUrl("__discard__");
      setError("");
      setNotice("");
      try {
        await store.connectSharePoint(businessId, { read: "discard", setupVersion: saved.version });
        await loadSpLinks();
        setNotice("Cleared saved setup.");
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not clear saved setup."));
      } finally {
        setBusyUrl(null);
      }
    };

    const getDriveAddress = async () => {
      if (busyUrl) return;
      setBusyUrl("__drive_address__");
      setError("");
      setDriveSharedError("");
      setNotice("");
      try {
        const res = await store.connectGoogleDrive(businessId, { action: "address" });
        if (res) setDriveStatus(res);
        setNotice(res?.next || "Business Drive address is ready. Share a folder with it as Viewer, then refresh here.");
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not create a Google Drive address."));
      } finally {
        setBusyUrl(null);
      }
    };

    const browseDriveFolder = async (url) => {
      if (!url) return;
      setError("");
      setNotice("");
      setLoading(true);
      try {
        const res = await store.connectGoogleDrive(businessId, { action: "browse", url });
        setDrivePlace(res?.place ?? null);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not open Google Drive folder."));
      } finally {
        setLoading(false);
      }
    };

    const connectDriveFolder = async (url, label) => {
      if (!url || busyUrl) return;
      setBusyUrl(url);
      setError("");
      setNotice("");
      try {
        const res = await store.connectGoogleDrive(businessId, { action: "use", url });
        if (res) setDriveStatus(res);
        const targetKey = contextDriveFolderKey(url);
        const foldersAfter = Array.isArray(res?.folders) ? res.folders : [];
        if (!targetKey || !foldersAfter.some((f) => contextDriveFolderKey(f?.url) === targetKey)) {
          setError(`Could not confirm ${label || contextFolderName(url)} was connected. Refresh and try again.`);
          return;
        }
        setNotice(`Connected ${label || contextFolderName(url)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not connect Google Drive folder."));
      } finally {
        setBusyUrl(null);
      }
    };

    const disconnectDriveFolder = async (url, label) => {
      if (!url || busyUrl) return;
      setBusyUrl(url);
      setError("");
      setNotice("");
      try {
        const res = await store.connectGoogleDrive(businessId, { action: "remove", url });
        if (res) setDriveStatus(res);
        setNotice(`Disconnected ${label || contextFolderName(url)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not disconnect Google Drive folder."));
      } finally {
        setBusyUrl(null);
      }
    };

    const saveVisibility = async (provider, url, teams) => {
      const drive = provider === "google-drive";
      setBusyUrl(url);
      setNotice("");
      setError("");
      try {
        const result = drive
          ? await store.connectGoogleDrive(businessId, { action: "share", url, teams })
          : await store.connectSharePoint(businessId, { read: "share", siteUrl: url, teams });
        const shares = drive ? result?.folders : result?.read?.shares;
        // Only display a confirmed audience. Drive folder IDs are case-sensitive.
        if (!shares?.some(folder => folder.url === url && folder.audience) || (!drive && !result.read.links?.includes(url))) {
          throw new Error("Could not confirm folder visibility. Refresh and try again.");
        }
        if (drive) setDriveStatus(result);
        else setSpRead(result.read);
      } finally {
        setBusyUrl(null);
      }
    };

    const handoff = saved?.handoff && typeof connectionHandoff === "function" ? connectionHandoff({ resumableSetup: saved }) : null;
    const spHasAccessInfo = Boolean(spAccess && typeof spAccess === "object");
    const spSignedIn = Boolean(spAccess?.account && !spAccess?.failing);
    const spNeedsSignIn = spHasAccessInfo && !spSignedIn;
    const spApprovalUrl = typeof spAccess?.approvalUrl === "string" && spAccess.approvalUrl.trim() ? spAccess.approvalUrl.trim() : null;
    const spItNote = spApprovalUrl ? sharePointItApprovalNote({ businessName, approvalUrl: spApprovalUrl }) : null;
    const canSignInHere = typeof store.startSharePointSignIn === "function" && typeof store.finalizeSharePointSignIn === "function";
    const spConnectedList = spLinks.length
      ? h(ui.Stack, { gap: 1 },
          ui.Caption("Connected SharePoint folders"),
          ...spLinks.map(url => h(ConnectedFolder, {
            key: url, url, name: contextFolderName(url),
            folder: spRead?.shares?.find(share => share.url === url), teams: spRead?.teams, busy: Boolean(busyUrl),
            onSave: teams => saveVisibility("sharepoint", url, teams),
            remove: small("Disconnect", () => void disconnectSharePointFolder(url), { loading: busyUrl === url, disabled: Boolean(busyUrl) }),
          })))
      : null;

    const spItApprovalCard = spApprovalUrl
      ? h(ui.Callout, {
          tone: "attention",
          eyebrow: "One-time IT approval",
          title: "If Microsoft asks for IT approval",
          detail: "If Microsoft shows “Need admin approval” or “Approval required” (for example AADSTS90097), your company requires a one-time IT admin approval before signing in. Send IT this note; once they approve, sign in again.",
          action: h(ui.Actions, null,
            h(CopyAction, { text: spItNote, label: "Copy message for IT", onCopy, variant: "outline" }),
            openExternal ? small("Open approval link", () => openExternal(spApprovalUrl)) : null,
            h(CopyAction, { text: spApprovalUrl, label: "Copy approval link", onCopy })),
        })
      : null;

    const spItApprovalDisclosure = spItApprovalCard
      ? h(ui.Disclosure, {
          key: `sp-it-${spItState.seq}`,
          title: "Microsoft asks for IT approval?",
          defaultOpen: spItState.open,
        }, spItApprovalCard)
      : null;

    const spDisconnectConfirmCard = spDisconnectConfirm
      ? h(ui.Notice, { title: `Disconnect ${spDisconnectConfirm.accountLabel}?` },
          h(ui.Stack, { gap: 2 },
            ui.Line("Folders connected with this Microsoft sign-in stop working until someone signs in again. Nothing in SharePoint is deleted."),
            ...(spDisconnectConfirm.guard?.warnings ?? []).map((warning, idx) => h(React.Fragment, { key: idx },
              spDisconnectConfirm.guard.widensInheritedAccess && warning.startsWith("Warning:") ? ui.ErrorLine(warning) : ui.Caption(warning))),
            spDisconnectConfirm.guard?.explanation
              ? ui.Caption([spDisconnectConfirm.guard.explanation.reason, spDisconnectConfirm.guard.explanation.nextStep ? `Next: ${spDisconnectConfirm.guard.explanation.nextStep}` : null].filter(Boolean).join(" "))
              : null,
            h(ui.Actions, null,
              small("Confirm disconnect", () => void confirmDisconnectSharePointAccount(), { variant: "destructive", loading: spDisconnecting, disabled: spDisconnecting }),
              small("Keep it", () => setSpDisconnectConfirm(null), { disabled: spDisconnecting }))))
      : null;

    const spSignInWaiting = spSignIn
      ? h(ui.Notice, { title: "Finish signing in to SharePoint" },
          h(ui.Stack, { gap: 2 },
            spSignIn.problem ? ui.Line(spSignIn.problem, { role: "alert", danger: true })
              : ui.Line("Sign in on the Microsoft page that opened in your browser, then come back here. This updates by itself."),
            h(ui.Actions, null,
              small("Check now", () => void checkSharePointSignIn(signInAttempt.current, spSignIn), { loading: spSignIn.checking }),
              openExternal ? small("Open the page again", () => openExternal(spSignIn.link)) : null,
              small("Cancel", stopSignIn, { variant: "ghost" }))))
      : null;

    if (picker === "sharepoint") {
      const linkedSet = new Set(spLinks.map((u) => normalizeLinkUrl(u)));
      const items = spBrowse?.items ?? [];
      const folders = items.filter((item) => item?.folder === true);
      const files = items.filter((item) => item?.folder !== true);
      const inLibrary = Boolean(spBrowse?.drive);
      const spVia = spSignedIn ? "signin" : undefined;
      return h(ui.Stack, { gap: 3 },
        h(ui.Actions, null,
          small("All sources", () => { stopSignIn(); browseSeq.current++; setSpDisconnectConfirm(null); resetSpIt(); setPicker(null); setError(""); setNotice(""); }),
          spBrowse?.parent ? small("Up one level", () => void browseSharePoint(spBrowse.parent), { disabled: loading })
            : spBrowse ? small("All sites", () => { browseSeq.current++; setSpBrowse(null); setError(""); }, { disabled: loading }) : null,
          spBrowse?.url && inLibrary && !linkedSet.has(normalizeLinkUrl(spBrowse.url))
            ? small("Connect this folder", () => void connectSharePointFolder(spBrowse.url, { via: spVia }), { variant: "prominent", loading: busyUrl === spBrowse.url, disabled: Boolean(busyUrl) })
            : null),
        notice ? h(ui.Notice, { title: notice }) : null,
        error ? ui.ErrorLine(error) : null,
        spSignInWaiting,
        spDisconnectConfirmCard,
        spNeedsSignIn && !spSignIn
          ? h(ui.Group, null, h(ui.Row, {
              title: spAccess?.failing ? "Sign in to SharePoint again" : "Sign in with Microsoft",
              description: spAccess?.failing
                ? `The sign-in for ${spAccess.account} stopped working. Nothing you chose is lost.`
                : "Read only. Black 4 reads only the folders you choose and can't change, move, or delete files.",
              trailing: h(ui.Stack, { gap: 2 },
                canSignInHere
                  ? small(spAccess?.failing ? "Sign in again" : "Sign in", () => void startSharePointSignIn(), {
                      variant: "prominent",
                      loading: spStarting,
                      disabled: spStarting || spDisconnecting || spDisconnectLoading,
                    })
                  : openExternal ? small("Open in browser", () => openWeb("sharepoint"), { variant: "prominent" }) : null,
                spAccess?.account && typeof store.disconnectSharePointSignIn === "function"
                  ? small("Disconnect sign-in", () => void askDisconnectSharePointAccount(), { variant: "ghost", loading: spDisconnectLoading, disabled: spStarting || spDisconnecting || spDisconnectLoading || Boolean(spDisconnectConfirm) })
                  : null),
            }))
          : null,
        !spNeedsSignIn && spSignedIn
          ? h(ui.Group, null, h(ui.Row, {
              title: `Signed in as ${spAccess.account}`,
              description: "Read only. Agents only read the folders you connect.",
              trailing: h(ui.Stack, { gap: 2 },
                canSignInHere ? small("Switch account", () => void startSharePointSignIn(), { loading: spStarting, disabled: spStarting || spDisconnecting || spDisconnectLoading || Boolean(spSignIn) }) : null,
                typeof store.disconnectSharePointSignIn === "function" ? small("Disconnect sign-in", () => void askDisconnectSharePointAccount(), { variant: "ghost", loading: spDisconnectLoading, disabled: spStarting || spDisconnecting || spDisconnectLoading || Boolean(spDisconnectConfirm) }) : null),
            }))
          : null,
        spNeedsSignIn || spSignIn || spItState.open ? spItApprovalDisclosure : null,
        spGrantUrl && openExternal
          ? h(ui.Callout, {
              tone: "attention",
              title: "Microsoft approval needed",
              detail: "Approve Black 4 on this SharePoint site, then come back and choose the folder.",
              action: small("Open approval link", () => openExternal(spGrantUrl), { variant: "prominent" }),
            })
          : null,
        !spNeedsSignIn && loading ? ui.Status("Loading permitted SharePoint folders") : null,
        !spNeedsSignIn && !loading && !spBrowse
          ? h(ui.Stack, { gap: 3 },
              spSites.length
                ? h(ui.Group, null, ...spSites.map((site) => h(ui.Row, {
                    key: site.url,
                    title: site.name || contextFolderName(site.url),
                    description: site.url,
                    trailing: small("Open", () => void browseSharePoint(site.url)),
                  })))
                : spSitesLoaded || !canSignInHere
                  ? h(ui.EmptyState, {
                      glyph: "link",
                      title: "No SharePoint sites listed yet",
                      description: spSignedIn
                        ? "Paste a SharePoint site or folder address below to open it directly."
                        : "Sign in with Microsoft first, then choose a folder here.",
                      action: !spSignedIn && canSignInHere
                        ? small("Sign in with Microsoft", () => void startSharePointSignIn(), { variant: "prominent" })
                        : openExternal ? small("Open in browser", () => openWeb("sharepoint"), { variant: "outline" }) : undefined,
                      frame: "none",
                    })
                  : null,
              spSignedIn
                ? h(ui.Stack, { gap: 2 },
                    h(ui.TextField, {
                      label: "Or paste a SharePoint folder address",
                      placeholder: "https://yourcompany.sharepoint.com/sites/Operations/Shared%20Documents",
                      rows: 1,
                      value: spPasteUrl,
                      onChange: setSpPasteUrl,
                      disabled: loading || Boolean(busyUrl),
                    }),
                    h(ui.Actions, null,
                      small("Open address", () => void browseSharePoint(spPasteUrl), {
                        disabled: !spPasteUrl.trim() || loading || Boolean(busyUrl),
                      })))
                : null)
          : null,
        !spNeedsSignIn && !loading && spBrowse
          ? h(ui.Stack, { gap: 3 },
              ui.Caption(inLibrary
                ? `Browsing ${contextFolderName(spBrowse.url)} · Only permitted folders can be connected.`
                : `Choose a library in ${contextFolderName(spBrowse.url)} to browse its folders.`),
              folders.length
                ? h(ui.Group, null, ...folders.map((item) => {
                    const url = contextFolderItemUrl(spBrowse.url, item);
                    const isConnected = url ? linkedSet.has(normalizeLinkUrl(url)) : false;
                    return h(ui.Row, {
                      key: url || item.name,
                      title: item.name,
                      description: isConnected ? "Already connected" : inLibrary ? "Permitted folder" : "Document library",
                      trailing: url ? h(ui.Stack, { gap: 2 },
                        small("Open", () => void browseSharePoint(url), { disabled: Boolean(busyUrl) }),
                        !isConnected
                          ? small("Connect folder", () => void connectSharePointFolder(url, { via: spVia }), { variant: "prominent", loading: busyUrl === url, disabled: Boolean(busyUrl) })
                          : null) : null,
                    });
                  }))
                : h(ui.EmptyState, {
                    glyph: "link",
                    title: inLibrary ? "No subfolders here" : "No libraries here",
                    description: inLibrary ? "You can connect this folder above, or go up one level." : "Go back to all sites to pick another SharePoint site.",
                    frame: "none",
                  }),
              files.length
                ? h(ui.Stack, { gap: 1 },
                    ui.Caption("Files in this folder (read-only preview; only folders can be connected)"),
                    h(ui.Group, null, ...files.slice(0, 10).map((file) => h(ui.Row, {
                      key: file.name,
                      title: file.name,
                      description: "File (not selectable)",
                    }))))
                : null)
          : null,
        spConnectedList);
    }

    if (picker === "google-drive") {
      const connectedFolders = Array.isArray(driveStatus?.folders) ? driveStatus.folders : [];
      const connectedSet = new Set(connectedFolders.map((f) => contextDriveFolderKey(f.url)).filter(Boolean));
      const placeItems = drivePlace?.items ?? [];
      const placeFolders = placeItems.filter((item) => item?.folder === true);
      const placeFiles = placeItems.filter((item) => item?.folder !== true);
      const parentStep = Array.isArray(drivePlace?.path) && drivePlace.path.length > 1 ? drivePlace.path[drivePlace.path.length - 2] : null;
      return h(ui.Stack, { gap: 3 },
        h(ui.Actions, null,
          small("All sources", () => { setPicker(null); setError(""); setNotice(""); }),
          parentStep ? small("Up one level", () => void browseDriveFolder(parentStep.url), { disabled: loading })
            : drivePlace ? small("Shared folders", () => { setDrivePlace(null); setError(""); }, { disabled: loading }) : null,
          drivePlace?.url && !connectedSet.has(contextDriveFolderKey(drivePlace.url))
            ? small("Connect this folder", () => void connectDriveFolder(drivePlace.url, drivePlace.name), { variant: "prominent", loading: busyUrl === drivePlace.url, disabled: Boolean(busyUrl) })
            : null,
          openExternal ? small("Open in browser", () => openWeb("google-drive"), { variant: "ghost" }) : null),
        notice ? h(ui.Notice, { title: notice }) : null,
        error ? (driveStatus ? ui.ErrorLine(error) : h(ui.Failure, { message: error, retry: () => void openDrivePicker() })) : null,
        driveStatus?.address
          ? h(ui.Group, null, h(ui.Row, {
              title: "Share folders with this address",
              description: driveStatus.address,
              trailing: h(CopyAction, { text: driveStatus.address, label: "Copy address", onCopy }),
            }))
          : null,
        loading ? ui.Status("Loading shared Google Drive folders") : null,
        !loading && driveStatus && !drivePlace
          ? h(ui.Stack, { gap: 3 },
              driveSharedError
                ? h(ui.Failure, { message: driveSharedError, retry: () => void openDrivePicker() })
                : driveShared.length
                ? h(ui.Group, null, ...driveShared.map((folder) => {
                    const isConnected = connectedSet.has(contextDriveFolderKey(folder.url));
                    return h(ui.Row, {
                      key: folder.url,
                      title: folder.name || contextFolderName(folder.url),
                      description: [folder.sharedBy ? `Shared by ${folder.sharedBy}` : "Shared with this business", isConnected ? "Connected" : null].filter(Boolean).join(" · "),
                      trailing: h(ui.Stack, { gap: 2 },
                        small("Open", () => void browseDriveFolder(folder.url), { disabled: Boolean(busyUrl) }),
                        isConnected
                          ? small("Disconnect", () => void disconnectDriveFolder(folder.url, folder.name), { loading: busyUrl === folder.url, disabled: Boolean(busyUrl) })
                          : small("Connect folder", () => void connectDriveFolder(folder.url, folder.name), { variant: "prominent", loading: busyUrl === folder.url, disabled: Boolean(busyUrl) })),
                    });
                  }))
                : driveStatus?.address
                  ? h(ui.EmptyState, {
                      glyph: "link",
                      title: "No shared Drive folders yet",
                      description: driveStatus.next || `Share a Google Drive folder with ${driveStatus.address}, then refresh to choose it here.`,
                      action: small("Refresh", () => void openDrivePicker()),
                      frame: "none",
                    })
                  : driveStatus?.available
                    ? h(ui.EmptyState, {
                        glyph: "link",
                        title: "Get this business’s Drive address",
                        description: driveStatus.next || "Create a dedicated sharing address for this business, then share Google Drive folders with it as Viewer.",
                        action: small("Get address", () => void getDriveAddress(), { variant: "prominent", loading: busyUrl === "__drive_address__", disabled: Boolean(busyUrl) }),
                        frame: "none",
                      })
                    : h(ui.EmptyState, {
                        glyph: "link",
                        title: "Google Drive folders unavailable",
                        description: "Google Drive folder sharing is not enabled for this business yet.",
                        frame: "none",
                      }),
              connectedFolders.length
                ? h(ui.Stack, { gap: 1 },
                    ui.Caption("Connected Drive folders"),
                    ...connectedFolders.map(f => h(ConnectedFolder, {
                      key: f.url, url: f.url, name: f.name || contextFolderName(f.url),
                      folder: f, teams: driveStatus.teams, busy: Boolean(busyUrl),
                      onSave: teams => saveVisibility("google-drive", f.url, teams),
                      remove: small("Disconnect", () => void disconnectDriveFolder(f.url, f.name), { loading: busyUrl === f.url, disabled: Boolean(busyUrl) }),
                    })))
                : null)
          : null,
        !loading && drivePlace
          ? h(ui.Stack, { gap: 3 },
              ui.Caption(`Browsing ${drivePlace.name || contextFolderName(drivePlace.url)} · Only permitted folders can be connected.`),
              placeFolders.length
                ? h(ui.Group, null, ...placeFolders.map((item) => {
                    const isConnected = connectedSet.has(contextDriveFolderKey(item.url));
                    return h(ui.Row, {
                      key: item.url || item.name,
                      title: item.name,
                      description: isConnected ? "Already connected" : "Permitted folder",
                      trailing: item.url ? h(ui.Stack, { gap: 2 },
                        small("Open", () => void browseDriveFolder(item.url), { disabled: Boolean(busyUrl) }),
                        isConnected
                          ? small("Disconnect", () => void disconnectDriveFolder(item.url, item.name), { loading: busyUrl === item.url, disabled: Boolean(busyUrl) })
                          : small("Connect folder", () => void connectDriveFolder(item.url, item.name), { variant: "prominent", loading: busyUrl === item.url, disabled: Boolean(busyUrl) })) : null,
                    });
                  }))
                : h(ui.EmptyState, { glyph: "link", title: "No subfolders here", description: "You can connect this folder above, or go back.", frame: "none" }),
              placeFiles.length
                ? h(ui.Stack, { gap: 1 },
                    ui.Caption("Files in this folder (read-only preview; only folders can be connected)"),
                    h(ui.Group, null, ...placeFiles.slice(0, 10).map((file) => h(ui.Row, {
                      key: file.url || file.name,
                      title: file.name,
                      description: "File (not selectable)",
                    }))))
                : null)
          : null);
    }

    const hasDrivePicker = typeof store.connectGoogleDrive === "function";
    const driveRow = h(ui.Row, {
      title: "Connect a Google Drive folder",
      description: "Read only. Choose from folders shared with your business's Black 4 address.",
      trailing: h(ui.Stack, { gap: 2 },
        hasDrivePicker
          ? small("Choose a Drive folder", () => void openDrivePicker(), { variant: saved ? "outline" : "prominent" })
          : null,
        openExternal
          ? small(hasDrivePicker ? "Open in browser" : "Connect a Drive folder", () => openWeb("google-drive"), { variant: hasDrivePicker ? "ghost" : "outline" })
          : null),
    });

    const sharePointRow = h(ui.Row, {
      title: "Connect a SharePoint folder",
      description: spSignedIn
        ? `Signed in as ${spAccess.account}. Choose a folder to connect.`
        : "Read only. Sign in with Microsoft, choose a folder, and choose who can see it.",
      trailing: h(ui.Stack, { gap: 2 },
        small(spNeedsSignIn ? "Sign in to SharePoint" : "Choose a folder", () => void openSharePointPicker(), { variant: "prominent" })),
    });

    const savedIsApp = saved?.chosenMethod === "app";
    return h(ui.Stack, { gap: 3 },
      notice ? h(ui.Notice, { title: notice }) : null,
      error ? ui.ErrorLine(error) : null,
      saved
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: `Who can help: ${handoff?.whoCanHelp || "Your SharePoint Admin"}`,
            title: handoff?.headline || "Finish connecting your SharePoint folder",
            detail: [handoff?.explanation, saved.savedTarget ? `Saved folder: ${saved.savedTarget}` : null].filter(Boolean).join(" "),
            action: h(ui.Actions, null,
              savedIsApp
                ? (openExternal ? small("Continue", () => openWeb("sharepoint"), { variant: "prominent" }) : null)
                : small("Check again", () => void connectSharePointFolder(saved.savedTarget, { setupVersion: saved.version, via: "signin" }), { variant: "prominent", loading: busyUrl === saved.savedTarget, disabled: Boolean(busyUrl) }),
              handoff?.forwardableMessage ? h(CopyAction, { text: handoff.forwardableMessage, label: "Copy message for IT", onCopy }) : null,
              saved.version ? small("Discard", () => void discardSavedSetup(), { variant: "ghost", loading: busyUrl === "__discard__", disabled: Boolean(busyUrl) }) : null),
          })
        : null,
      h(ui.Group, null, ...(savedIsApp ? [driveRow] : [sharePointRow, driveRow])),
      spConnectedList);
  }

  function ContextSourceView({
    businessId,
    businessName = "this business",
    initialSource = null,
    permissions = { view: true, connect: false },
    onBack,
    openExternal,
    onCopyLink,
  }) {
    const header = h(ui.PanelHeader, {
      navigation: onBack ? h(ui.BackButton, { label: "Context", onClick: onBack }) : null,
      title: "Connect a folder",
      glyph: "link",
    });
    const body = permissions.connect
      ? h(ConnectFolder, { key: `${businessId}:${initialSource ?? ""}`, businessId, businessName, initialSource, openExternal, onCopy: onCopyLink })
      : h(ui.EmptyState, {
          glyph: "link", title: "An administrator connects folders", frame: "none",
          description: `Ask an administrator of ${businessName}, or Black 4 staff.`,
        });
    return h(ui.Subview, { header }, h(ui.PanelBody, null, body));
  }

  return { ContextSourceView };
}
