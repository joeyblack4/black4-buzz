// ---- Black 4 Context: Pick & link a folder (Buzz UI kit, 6d.1) --------------
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.
// Only folders returned by Platform Control (`connect_context_sharepoint` with `read`
// and `connect_google_drive`) are selectable; files are shown read-only and never
// linkable. Legacy whole-Context folder sync is never used.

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

function contextSourceScreens(React, store) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  function CopyAction({ text, label = "Copy", onCopy }) {
    const [copied, setCopied] = React.useState(false);
    const copy = () => {
      if (onCopy) onCopy(text);
      else try { void globalThis.navigator?.clipboard?.writeText?.(text); } catch {}
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };
    return small(copied ? "Copied" : label, copy, { variant: "ghost" });
  }

  function LinkedFolder({ name, url, folder, teams = [], busy, onSave, remove }) {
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

  function LinkFolder({ businessId, openExternal, onCopy }) {
    const [saved, setSaved] = React.useState(null);
    const [spRead, setSpRead] = React.useState(null);
    const spLinks = Array.isArray(spRead?.links) ? spRead.links : [];
    const [spAccess, setSpAccess] = React.useState(null);
    const [picker, setPicker] = React.useState(null); // null | "sharepoint" | "google-drive"
    const [loading, setLoading] = React.useState(false);
    const [busyUrl, setBusyUrl] = React.useState(null);
    const [error, setError] = React.useState("");
    const [notice, setNotice] = React.useState("");

    // SharePoint browse state (populated strictly from server responses)
    const [spSites, setSpSites] = React.useState([]);
    const [spBrowse, setSpBrowse] = React.useState(null); // { url, parent, drive, items }
    const [spGrantUrl, setSpGrantUrl] = React.useState(null);

    // Google Drive browse state (populated strictly from server responses)
    const [driveStatus, setDriveStatus] = React.useState(null);
    const [driveShared, setDriveShared] = React.useState([]);
    const [driveSharedError, setDriveSharedError] = React.useState("");
    const [drivePlace, setDrivePlace] = React.useState(null); // { url, name, path, items }

    const loadSpLinks = async () => {
      const res = await store.connectSharePoint(businessId, { read: "links" });
      setSaved(res?.read?.resumableSetup ?? null);
      setSpRead(res?.read ?? null);
      setSpAccess(res?.read?.access ?? null);
      return res;
    };

    React.useEffect(() => {
      let alive = true;
      setSaved(null);
      setSpRead(null);
      setSpAccess(null);
      setPicker(null);
      setSpSites([]);
      setSpBrowse(null);
      setSpGrantUrl(null);
      setDriveStatus(null);
      setDriveShared([]);
      setDriveSharedError("");
      setDrivePlace(null);
      setError("");
      setNotice("");
      void store.connectSharePoint(businessId, { read: "links" })
        .then((res) => {
          if (!alive) return;
          setSaved(res?.read?.resumableSetup ?? null);
          setSpRead(res?.read ?? null);
          setSpAccess(res?.read?.access ?? null);
        })
        .catch(() => {});
      return () => { alive = false; };
    }, [businessId]);

    const openWeb = (from) => openExternal?.(contextFoldersUrl(businessId, from));

    const openSharePointPicker = async () => {
      setPicker("sharepoint");
      setSpBrowse(null);
      setSpGrantUrl(null);
      setError("");
      setNotice("");
      setLoading(true);
      try {
        const res = await store.connectSharePoint(businessId, { read: "sites" });
        const sites = Array.isArray(res?.read?.sites) ? res.read.sites : [];
        setSpSites(sites);
        if (res?.step === "grant" && res?.consentUrl) setSpGrantUrl(res.consentUrl);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not list SharePoint sites."));
      } finally {
        setLoading(false);
      }
    };

    const browseSharePoint = async (siteUrl) => {
      if (!siteUrl) return;
      setError("");
      setNotice("");
      setLoading(true);
      try {
        const res = await store.connectSharePoint(businessId, { read: "browse", siteUrl });
        if (res?.step === "grant") {
          setSpGrantUrl(res?.consentUrl ?? null);
          setError(res?.next || "Microsoft has not granted access to this site yet.");
          return;
        }
        setSpBrowse({
          url: res?.read?.url || siteUrl,
          parent: res?.read?.parent || null,
          drive: res?.drive ?? null,
          items: Array.isArray(res?.read?.items) ? res.read.items : [],
        });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not open SharePoint folder."));
      } finally {
        setLoading(false);
      }
    };

    const normalizeLinkUrl = (u) => String(u ?? "").trim().replace(/\/+$/, "").toLowerCase();

    const linkSharePointFolder = async (folderUrl) => {
      if (!folderUrl || busyUrl) return;
      setBusyUrl(folderUrl);
      setError("");
      setNotice("");
      try {
        const res = await store.connectSharePoint(businessId, { read: "link", siteUrl: folderUrl });
        if (Array.isArray(res?.read?.links)) setSpRead(res.read);
        if (res?.step === "grant") {
          setSpGrantUrl(res?.consentUrl ?? null);
          setError(res?.next || "Microsoft has not granted access to this site yet. The folder was not linked.");
          return;
        }
        const refreshed = await loadSpLinks();
        const linksAfter = Array.isArray(refreshed?.read?.links)
          ? refreshed.read.links
          : Array.isArray(res?.read?.links) ? res.read.links : [];
        const target = normalizeLinkUrl(folderUrl);
        if (!linksAfter.some((u) => normalizeLinkUrl(u) === target)) {
          setError(`Could not confirm ${contextFolderName(folderUrl)} was linked. Refresh and try again.`);
          return;
        }
        setNotice(`Linked ${contextFolderName(folderUrl)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not link SharePoint folder."));
      } finally {
        setBusyUrl(null);
      }
    };

    const unlinkSharePointFolder = async (folderUrl) => {
      if (!folderUrl || busyUrl) return;
      setBusyUrl(folderUrl);
      setError("");
      setNotice("");
      try {
        await store.connectSharePoint(businessId, { read: "unlink", siteUrl: folderUrl });
        await loadSpLinks();
        setNotice(`Unlinked ${contextFolderName(folderUrl)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not unlink SharePoint folder."));
      } finally {
        setBusyUrl(null);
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

    const linkDriveFolder = async (url, label) => {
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
          setError(`Could not confirm ${label || contextFolderName(url)} was linked. Refresh and try again.`);
          return;
        }
        setNotice(`Linked ${label || contextFolderName(url)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not link Google Drive folder."));
      } finally {
        setBusyUrl(null);
      }
    };

    const removeDriveFolder = async (url, label) => {
      if (!url || busyUrl) return;
      setBusyUrl(url);
      setError("");
      setNotice("");
      try {
        const res = await store.connectGoogleDrive(businessId, { action: "remove", url });
        if (res) setDriveStatus(res);
        setNotice(`Removed ${label || contextFolderName(url)}.`);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not remove Google Drive folder."));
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

    if (picker === "sharepoint") {
      const linkedSet = new Set(spLinks.map((u) => normalizeLinkUrl(u)));
      const items = spBrowse?.items ?? [];
      const folders = items.filter((item) => item?.folder === true);
      const files = items.filter((item) => item?.folder !== true);
      const inLibrary = Boolean(spBrowse?.drive);
      return h(ui.Stack, { gap: 3 },
        h(ui.Actions, null,
          small("All sources", () => { setPicker(null); setError(""); setNotice(""); }),
          spBrowse?.parent ? small("Up one level", () => void browseSharePoint(spBrowse.parent), { disabled: loading })
            : spBrowse ? small("All sites", () => { setSpBrowse(null); setError(""); }, { disabled: loading }) : null,
          spBrowse?.url && inLibrary && !linkedSet.has(normalizeLinkUrl(spBrowse.url))
            ? small("Link this folder", () => void linkSharePointFolder(spBrowse.url), { variant: "prominent", loading: busyUrl === spBrowse.url, disabled: Boolean(busyUrl) })
            : null,
          openExternal ? small("Open in browser", () => openWeb("sharepoint"), { variant: "ghost" }) : null),
        notice ? h(ui.Notice, { title: notice }) : null,
        error ? ui.ErrorLine(error) : null,
        spGrantUrl && openExternal
          ? h(ui.Callout, {
              tone: "attention",
              title: "Microsoft approval needed",
              detail: "Approve Black 4 on this SharePoint site, then come back and pick the folder.",
              action: small("Open approval link", () => openExternal(spGrantUrl), { variant: "prominent" }),
            })
          : null,
        loading ? ui.Status("Loading permitted SharePoint folders") : null,
        !loading && !spBrowse
          ? (spSites.length
              ? h(ui.Group, null, ...spSites.map((site) => h(ui.Row, {
                  key: site.url,
                  title: site.name || contextFolderName(site.url),
                  description: site.url,
                  trailing: small("Open", () => void browseSharePoint(site.url)),
                })))
              : h(ui.EmptyState, {
                  glyph: "link",
                  title: "No SharePoint sites available yet",
                  description: spAccess?.approvalUrl || openExternal
                    ? "Sign in with Microsoft or approve a SharePoint site first, then return here to pick a folder."
                    : "Ask your SharePoint administrator to approve a site for Black 4.",
                  action: openExternal ? small("Set up in browser", () => openWeb("sharepoint"), { variant: "prominent" }) : undefined,
                  frame: "none",
                }))
          : null,
        !loading && spBrowse
          ? h(ui.Stack, { gap: 3 },
              ui.Caption(inLibrary
                ? `Browsing ${contextFolderName(spBrowse.url)} · Only permitted folders can be linked.`
                : `Choose a library in ${contextFolderName(spBrowse.url)} to browse its folders.`),
              folders.length
                ? h(ui.Group, null, ...folders.map((item) => {
                    const url = contextFolderItemUrl(spBrowse.url, item);
                    const isLinked = url ? linkedSet.has(normalizeLinkUrl(url)) : false;
                    return h(ui.Row, {
                      key: url || item.name,
                      title: item.name,
                      description: isLinked ? "Already linked" : inLibrary ? "Permitted folder" : "Document library",
                      trailing: url ? h(ui.Actions, null,
                        small("Open", () => void browseSharePoint(url), { disabled: Boolean(busyUrl) }),
                        isLinked
                          ? small("Unlink", () => void unlinkSharePointFolder(url), { loading: busyUrl === url, disabled: Boolean(busyUrl) })
                          : small("Link folder", () => void linkSharePointFolder(url), { variant: "prominent", loading: busyUrl === url, disabled: Boolean(busyUrl) })) : null,
                    });
                  }))
                : h(ui.EmptyState, {
                    glyph: "link",
                    title: inLibrary ? "No subfolders here" : "No libraries here",
                    description: inLibrary ? "You can link this folder above, or go up one level." : "Go back to all sites to pick another SharePoint site.",
                    frame: "none",
                  }),
              files.length
                ? h(ui.Stack, { gap: 1 },
                    ui.Caption("Files in this folder (read-only preview; only folders can be linked)"),
                    h(ui.Group, null, ...files.slice(0, 10).map((file) => h(ui.Row, {
                      key: file.name,
                      title: file.name,
                      description: "File (not selectable)",
                    }))))
                : null)
          : null);
    }

    if (picker === "google-drive") {
      const linkedFolders = Array.isArray(driveStatus?.folders) ? driveStatus.folders : [];
      const linkedSet = new Set(linkedFolders.map((f) => contextDriveFolderKey(f.url)).filter(Boolean));
      const placeItems = drivePlace?.items ?? [];
      const placeFolders = placeItems.filter((item) => item?.folder === true);
      const placeFiles = placeItems.filter((item) => item?.folder !== true);
      const parentStep = Array.isArray(drivePlace?.path) && drivePlace.path.length > 1 ? drivePlace.path[drivePlace.path.length - 2] : null;
      return h(ui.Stack, { gap: 3 },
        h(ui.Actions, null,
          small("All sources", () => { setPicker(null); setError(""); setNotice(""); }),
          parentStep ? small("Up one level", () => void browseDriveFolder(parentStep.url), { disabled: loading })
            : drivePlace ? small("Shared folders", () => { setDrivePlace(null); setError(""); }, { disabled: loading }) : null,
          drivePlace?.url && !linkedSet.has(contextDriveFolderKey(drivePlace.url))
            ? small("Link this folder", () => void linkDriveFolder(drivePlace.url, drivePlace.name), { variant: "prominent", loading: busyUrl === drivePlace.url, disabled: Boolean(busyUrl) })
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
                    const isLinked = linkedSet.has(contextDriveFolderKey(folder.url));
                    return h(ui.Row, {
                      key: folder.url,
                      title: folder.name || contextFolderName(folder.url),
                      description: [folder.sharedBy ? `Shared by ${folder.sharedBy}` : "Shared with this business", isLinked ? "Linked" : null].filter(Boolean).join(" · "),
                      trailing: h(ui.Actions, null,
                        small("Open", () => void browseDriveFolder(folder.url), { disabled: Boolean(busyUrl) }),
                        isLinked
                          ? small("Remove", () => void removeDriveFolder(folder.url, folder.name), { loading: busyUrl === folder.url, disabled: Boolean(busyUrl) })
                          : small("Link folder", () => void linkDriveFolder(folder.url, folder.name), { variant: "prominent", loading: busyUrl === folder.url, disabled: Boolean(busyUrl) })),
                    });
                  }))
                : driveStatus?.address
                  ? h(ui.EmptyState, {
                      glyph: "link",
                      title: "No shared Drive folders yet",
                      description: driveStatus.next || `Share a Google Drive folder with ${driveStatus.address}, then refresh to pick it here.`,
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
              linkedFolders.length
                ? h(ui.Stack, { gap: 1 },
                    ui.Caption("Linked Drive folders"),
                    ...linkedFolders.map(f => h(LinkedFolder, {
                      key: f.url, url: f.url, name: f.name || contextFolderName(f.url),
                      folder: f, teams: driveStatus.teams, busy: Boolean(busyUrl),
                      onSave: teams => saveVisibility("google-drive", f.url, teams),
                      remove: small("Remove", () => void removeDriveFolder(f.url, f.name), { loading: busyUrl === f.url, disabled: Boolean(busyUrl) }),
                    })))
                : null)
          : null,
        !loading && drivePlace
          ? h(ui.Stack, { gap: 3 },
              ui.Caption(`Browsing ${drivePlace.name || contextFolderName(drivePlace.url)} · Only permitted folders can be linked.`),
              placeFolders.length
                ? h(ui.Group, null, ...placeFolders.map((item) => {
                    const isLinked = linkedSet.has(contextDriveFolderKey(item.url));
                    return h(ui.Row, {
                      key: item.url || item.name,
                      title: item.name,
                      description: isLinked ? "Already linked" : "Permitted folder",
                      trailing: item.url ? h(ui.Actions, null,
                        small("Open", () => void browseDriveFolder(item.url), { disabled: Boolean(busyUrl) }),
                        isLinked
                          ? small("Remove", () => void removeDriveFolder(item.url, item.name), { loading: busyUrl === item.url, disabled: Boolean(busyUrl) })
                          : small("Link folder", () => void linkDriveFolder(item.url, item.name), { variant: "prominent", loading: busyUrl === item.url, disabled: Boolean(busyUrl) })) : null,
                    });
                  }))
                : h(ui.EmptyState, { glyph: "link", title: "No subfolders here", description: "You can link this folder above, or go back.", frame: "none" }),
              placeFiles.length
                ? h(ui.Stack, { gap: 1 },
                    ui.Caption("Files in this folder (read-only preview; only folders can be linked)"),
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
      title: "Pick a Google Drive folder",
      description: "Read only. Choose from folders shared with your business's Black 4 address.",
      trailing: h(ui.Stack, { gap: 2 },
        hasDrivePicker
          ? small("Pick a Drive folder", () => void openDrivePicker(), { variant: saved ? "outline" : "prominent" })
          : null,
        openExternal
          ? small(hasDrivePicker ? "Open in browser" : "Link a Drive folder", () => openWeb("google-drive"), { variant: hasDrivePicker ? "ghost" : "outline" })
          : null),
    });

    const sharePointRow = h(ui.Row, {
      title: "Pick a SharePoint folder",
      description: "Read only. Browse permitted SharePoint sites and choose a folder right in Buzz.",
      trailing: h(ui.Stack, { gap: 2 },
        small("Pick a folder", () => void openSharePointPicker(), { variant: "prominent" }),
        openExternal ? small("Open in browser", () => openWeb("sharepoint"), { variant: "ghost" }) : null),
    });

    return h(ui.Stack, { gap: 3 },
      notice ? h(ui.Notice, { title: notice }) : null,
      error ? ui.ErrorLine(error) : null,
      saved
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: `Who can help: ${handoff?.whoCanHelp || "Your SharePoint Admin"}`,
            title: handoff?.headline || "Finish linking your SharePoint folder",
            detail: [handoff?.explanation, saved.savedTarget ? `Saved folder: ${saved.savedTarget}` : null].filter(Boolean).join(" "),
            action: h(ui.Actions, null,
              openExternal ? small("Continue", () => openWeb("sharepoint"), { variant: "prominent" }) : null,
              handoff?.forwardableMessage ? h(CopyAction, { text: handoff.forwardableMessage, label: "Copy message for IT", onCopy }) : null),
          })
        : null,
      h(ui.Group, null, ...(saved ? [driveRow] : [sharePointRow, driveRow])),
      spLinks.length
        ? h(ui.Stack, { gap: 1 },
            ui.Caption("Linked SharePoint folders"),
            ...spLinks.map(url => h(LinkedFolder, {
              key: url, url, name: contextFolderName(url),
              folder: spRead.shares?.find(share => share.url === url), teams: spRead.teams, busy: Boolean(busyUrl),
              onSave: teams => saveVisibility("sharepoint", url, teams),
              remove: small("Unlink", () => void unlinkSharePointFolder(url), { loading: busyUrl === url, disabled: Boolean(busyUrl) }),
            })))
        : null);
  }

  function ContextSourceView({
    businessId,
    businessName = "this business",
    permissions = { view: true, connect: false },
    onBack,
    openExternal,
    onCopyLink,
  }) {
    const header = h(ui.PanelHeader, {
      navigation: onBack ? h(ui.BackButton, { label: "Context", onClick: onBack }) : null,
      title: "Link a folder",
      glyph: "link",
    });
    const body = permissions.connect
      ? h(LinkFolder, { key: businessId, businessId, openExternal, onCopy: onCopyLink })
      : h(ui.EmptyState, {
          glyph: "link", title: "An administrator links folders", frame: "none",
          description: `Ask an administrator of ${businessName}, or Black 4 staff.`,
        });
    return h(ui.Subview, { header }, h(ui.PanelBody, null, body));
  }

  return { ContextSourceView };
}
