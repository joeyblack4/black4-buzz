// ---- Black 4 Context: Photos library inside Buzz (6d.3) --------------------
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw controls.

function contextSafePhotoUrl(raw) {
  try {
    const parsed = new URL(String(raw ?? "").trim());
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

function contextPhotoErrorCode(error) {
  const code = error?.serverCode ?? error?.code;
  return typeof code === "string" && code ? code : null;
}

function contextPhotoErrorText(error) {
  const code = contextPhotoErrorCode(error);
  if (error?.status === 403 || code === "forbidden" || code === "customer_permission_required") {
    return "You don't have permission to view photos for this business.";
  }
  return contextErrorText(error);
}

function contextPhotoSourceLabel(source) {
  const key = String(source ?? "").trim().toLowerCase();
  if (key === "shopify") return "Shopify";
  if (key === "instagram") return "Instagram";
  if (key === "sharepoint") return "SharePoint";
  if (key === "gmail") return "Email";
  if (key === "agent") return "Agent";
  return key ? key.charAt(0).toUpperCase() + key.slice(1) : "";
}

function contextPhotoDate(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function contextPhotoCleanTitle(raw, maxLen = 80) {
  const firstLine = String(raw ?? "").split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
  if (!firstLine) return "";
  const withoutTags = firstLine.replace(/(?:\s*#(?=[^\s#]*\p{L})[^\s#]+)+$/gu, "").replace(/[\s·|—–-]+$/, "").trim();
  if (!withoutTags || /^(?:#(?=[^\s#]*\p{L})[^\s#]+\s*)+$/u.test(withoutTags) || /^(?:asset|ast)_[a-z0-9_-]+$/i.test(withoutTags)) {
    return "";
  }
  if (withoutTags.length <= maxLen) return withoutTags;
  const cut = withoutTags.slice(0, maxLen - 1);
  const space = cut.lastIndexOf(" ");
  const trimmed = (space >= Math.floor(maxLen * 0.5) ? cut.slice(0, space) : cut).replace(/[\s,;:.·|—–-]+$/, "");
  return `${trimmed || cut.trim()}…`;
}

function contextPhotoHumanUpdater(raw) {
  const name = String(raw ?? "").trim();
  if (!name) return null;
  if (/^[a-z0-9_-]+:/i.test(name)) return null;
  if (/^(?:agent|system|worker|bot|service|cron|import|sync|describer)(?:[_-][a-z0-9_-]+)?$/i.test(name)) return null;
  if (/^(?:acct|usr|user|actor|op)_[a-z0-9_-]+$/i.test(name)) return null;
  if (name.includes("@")) return null;
  return name;
}

function contextPhotoUseLabel(use) {
  const key = String(use ?? "").trim().toLowerCase();
  if (key === "paid_ads") return "Paid ads";
  if (key === "proposal") return "Proposal";
  if (key === "website") return "Website";
  if (key === "social") return "Social";
  if (key === "print") return "Print";
  return key;
}

function contextPhotoStatusMeta(status) {
  if (status === "keep") return { tone: "good", label: "Keep" };
  if (status === "archive") return { tone: "off", label: "Archived" };
  return { tone: "moving", label: "Candidate" };
}

function contextPhotoTitle(asset, summary = null) {
  if (summary) return contextPhotoTitle({ ...summary, kind: summary.kind ?? asset?.kind });
  const fromAsset = contextPhotoCleanTitle(asset?.title);
  if (fromAsset) return fromAsset;
  const occurrences = Array.isArray(asset?.occurrences) ? asset.occurrences : [];
  const fromFirstOcc = contextPhotoCleanTitle(occurrences[0]?.title);
  if (fromFirstOcc) return fromFirstOcc;
  const fromCaption = contextPhotoCleanTitle(asset?.caption);
  if (fromCaption) return fromCaption;
  const isVideo = asset?.kind === "video";
  const rawSource = occurrences[0]?.source
    || (Array.isArray(asset?.sources) && asset.sources[0])
    || "";
  const sourceLabel = contextPhotoSourceLabel(rawSource);
  const noun = isVideo ? "Video" : "Photo";
  return sourceLabel ? `${noun} from ${sourceLabel}` : noun;
}

function contextPhotoDimensions(asset) {
  const w = Number(asset?.width ?? 0);
  const h = Number(asset?.height ?? 0);
  return w > 0 && h > 0 ? `${w} × ${h}` : null;
}

function contextPhotoDuration(asset) {
  const sec = Number(asset?.durationSeconds);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function contextPhotosScreens(React, store) {
  const h = React.createElement;
  const ui = buzzUi(React);

  function ContextPhotosView({ businessId, businessName = "this business", onBack, openExternal, embedded = false, topBar = null }) {
    const [query, setQuery] = React.useState("");
    const [submittedQuery, setSubmittedQuery] = React.useState("");
    const [kind, setKind] = React.useState("image");
    const [statusFilter, setStatusFilter] = React.useState("");
    const [sourceFilter, setSourceFilter] = React.useState("");
    const [orientationFilter, setOrientationFilter] = React.useState("");
    const [sortBy, setSortBy] = React.useState("");
    const [results, setResults] = React.useState(null);
    const [loading, setLoading] = React.useState(true);
    const [loadingMore, setLoadingMore] = React.useState(false);
    const [error, setError] = React.useState("");
    const [selectedId, setSelectedId] = React.useState(null);
    const [detail, setDetail] = React.useState(null);
    const [detailLoading, setDetailLoading] = React.useState(false);
    const [detailError, setDetailError] = React.useState("");
    const [detailErrorCode, setDetailErrorCode] = React.useState(null);

    const searchSeq = React.useRef(0);
    const detailSeq = React.useRef(0);
    const prevBusinessRef = React.useRef(businessId);

    const runSearch = async (nextQuery = submittedQuery, nextKind = kind, { offset = 0, append = false, status = statusFilter, source = sourceFilter, orientation = orientationFilter, sort = sortBy } = {}) => {
      const seq = ++searchSeq.current;
      const effectiveQuery = String(nextQuery ?? "");
      if (append) {
        setLoadingMore(true);
      } else {
        setSubmittedQuery(effectiveQuery);
        setLoading(true);
        setLoadingMore(false);
      }
      setError("");
      try {
        const res = await store.searchAssets(businessId, {
          ...(effectiveQuery.trim() ? { query: effectiveQuery.trim() } : {}),
          ...(nextKind && nextKind !== "all" ? { kind: nextKind } : {}),
          ...(status ? { status } : {}),
          ...(source ? { source } : {}),
          ...(orientation ? { orientation } : {}),
          ...(sort ? { sort } : {}),
          thumbnails: true,
          limit: 40,
          ...(offset > 0 ? { offset } : {}),
        });
        if (searchSeq.current !== seq) return;
        if (append) {
          setResults((prev) => {
            const existing = Array.isArray(prev?.assets) ? prev.assets : [];
            const seen = new Set(existing.map((item) => item.assetId));
            const added = (Array.isArray(res?.assets) ? res.assets : []).filter((item) => !seen.has(item.assetId));
            return {
              ...res,
              assets: [...existing, ...added],
              total: Number(res?.total ?? (existing.length + added.length)),
            };
          });
        } else {
          setResults(res);
        }
      } catch (err) {
        if (searchSeq.current !== seq) return;
        if (!append) setResults(null);
        setError(contextPhotoErrorText(err));
      } finally {
        if (searchSeq.current === seq) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    };

    const openPhoto = async (assetId) => {
      if (!assetId) return;
      const seq = ++detailSeq.current;
      setSelectedId(assetId);
      setDetail(null);
      setDetailError("");
      setDetailErrorCode(null);
      setDetailLoading(true);
      try {
        const asset = await store.getAsset(businessId, assetId, { image: false });
        if (detailSeq.current !== seq) return;
        if (!asset) {
          setDetailErrorCode("asset_not_found");
          return;
        }
        setDetail(asset);
      } catch (err) {
        if (detailSeq.current !== seq) return;
        setDetail(null);
        const code = contextPhotoErrorCode(err);
        setDetailErrorCode(code);
        setDetailError(code === "asset_not_found" ? "" : contextPhotoErrorText(err));
      } finally {
        if (detailSeq.current === seq) setDetailLoading(false);
      }
    };

    // Reset all state on business change so photos and search terms never leak across businesses.
    React.useEffect(() => {
      searchSeq.current += 1;
      detailSeq.current += 1;
      const businessChanged = prevBusinessRef.current !== businessId;
      prevBusinessRef.current = businessId;
      const activeQuery = businessChanged ? "" : submittedQuery;
      if (businessChanged && query) setQuery("");
      if (businessChanged && submittedQuery) setSubmittedQuery("");
      if (businessChanged) { setStatusFilter(""); setSourceFilter(""); setOrientationFilter(""); setSortBy(""); }
      setResults(null);
      setError("");
      setSelectedId(null);
      setDetail(null);
      setDetailError("");
      setDetailErrorCode(null);
      setDetailLoading(false);
      void runSearch(activeQuery, kind, businessChanged ? { status: "", source: "", orientation: "", sort: "" } : {});
    }, [businessId, kind, statusFilter, sourceFilter, orientationFilter, sortBy]);

    const selectedSummary = selectedId && Array.isArray(results?.assets)
      ? results.assets.find((item) => item.assetId === selectedId) ?? null
      : null;

    if (selectedId) {
      const shown = detail ?? selectedSummary;
      const title = contextPhotoTitle(shown, selectedSummary);
      const previewUrl = contextSafePhotoUrl(detail?.downloads?.preview);
      const originalUrl = contextSafePhotoUrl(detail?.downloads?.original);
      const playbackUrl = contextSafePhotoUrl(detail?.downloads?.playback);
      const isVideo = detail?.kind === "video";
      const videoUrl = playbackUrl || originalUrl;
      const openUrl = isVideo
        ? (videoUrl || previewUrl)
        : (originalUrl || playbackUrl || previewUrl);
      const previewOnly = Boolean(openUrl && (isVideo ? !videoUrl : !(originalUrl || playbackUrl)));
      const headerOpenLabel = previewOnly ? "Open preview" : (isVideo ? "Open video" : "Open original");
      const imageOpenLabel = previewOnly ? "Open preview" : (isVideo ? "Open video" : "Open full photo");
      const dims = contextPhotoDimensions(detail ?? selectedSummary);
      const duration = contextPhotoDuration(detail ?? selectedSummary);
      const sizeText = detail?.sizeBytes ? contextFormatBytes(detail.sizeBytes) : null;
      const statusMeta = shown?.status ? contextPhotoStatusMeta(shown.status) : null;
      const clearedUses = Array.isArray(detail?.clearedUses) ? detail.clearedUses : [];
      const tags = Array.isArray(detail?.tags) ? detail.tags : [];
      const occurrences = Array.isArray(detail?.occurrences) ? detail.occurrences : [];

      const closeDetail = () => {
        detailSeq.current += 1;
        setSelectedId(null);
        setDetail(null);
        setDetailError("");
        setDetailErrorCode(null);
        setDetailLoading(false);
      };

      const header = h(ui.PanelHeader, {
        title,
        navigation: h(ui.BackButton, { label: "Photos", onClick: closeDetail }),
        actions: openExternal && openUrl
          ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "brand", onClick: () => openExternal(openUrl) }, headerOpenLabel))
          : undefined,
      });

      const body = detailLoading
        ? h(ui.Skeleton, { layout: "detail" })
        : detailErrorCode === "asset_not_found"
          ? h(ui.EmptyState, {
              title: "This photo isn't here",
              description: "It may have been removed, or it belongs to another business.",
              frame: "none",
              action: h(ui.Button, { size: "sm", variant: "outline", onClick: closeDetail }, "Back to Photos"),
            })
        : detailError
          ? h(ui.Failure, { message: detailError, retry: () => void openPhoto(selectedId) })
          : !detail
            ? h(ui.EmptyState, { title: "This photo isn't here", description: "Choose another photo from the library.", frame: "none" })
            : h(ui.Stack, { gap: 4 },
                previewUrl
                  ? h(ui.CanvasImage, {
                      src: previewUrl,
                      alt: title,
                      onOpen: openExternal && openUrl ? () => openExternal(openUrl) : undefined,
                      openLabel: imageOpenLabel,
                    })
                  : h(ui.Notice, { title: "Preview unavailable" },
                      ui.Line("Black 4 did not return a secure preview image for this asset.")),
                detail.caption ? ui.Paragraph(detail.caption) : null,
                h(ui.Group, null,
                  statusMeta ? h(ui.Row, {
                    title: "Status",
                    description: detail.statusReason || undefined,
                    trailing: h(ui.SignalPill, { tone: statusMeta.tone }, statusMeta.label),
                  }) : null,
                  dims || duration || sizeText ? h(ui.Row, {
                    title: detail.kind === "video" ? "Video details" : "Photo details",
                    description: [dims, duration, sizeText, detail.contentType || null].filter(Boolean).join(" · "),
                  }) : null,
                  detail.score != null ? h(ui.Row, {
                    title: "Quality score",
                    trailing: ui.Caption(`${detail.score}/100`),
                  }) : null,
                  detail.updatedAt ? h(ui.Row, {
                    title: "Updated",
                    description: [contextPhotoHumanUpdater(detail.updatedBy), contextFormatAge(detail.updatedAt)].filter(Boolean).join(" · "),
                  }) : null),
                clearedUses.length
                  ? h(ui.Stack, { gap: 2 },
                      h(ui.SectionTitle, { title: "Cleared for" }),
                      h(ui.ChipRow, null, ...clearedUses.map((use) => h(ui.Chip, { key: use, label: contextPhotoUseLabel(use), tone: "good" }))))
                  : null,
                tags.length
                  ? h(ui.Stack, { gap: 2 },
                      h(ui.SectionTitle, { title: "Tags" }),
                      h(ui.ChipRow, null, ...tags.slice(0, 20).map((tag, idx) => h(ui.Chip, {
                        key: `${tag.key}:${tag.value}:${idx}`,
                        label: `${tag.key}: ${tag.value}`,
                        title: [tag.source ? `Source: ${tag.source}` : null, typeof tag.confidence === "number" ? `Confidence: ${Math.round(tag.confidence * 100)}%` : null, tag.model ? `Model: ${tag.model}` : null].filter(Boolean).join(" · ") || undefined,
                      }))))
                  : null,
                occurrences.length
                  ? h(ui.Stack, { gap: 2 },
                      h(ui.SectionTitle, { title: "Where it appears" }),
                      h(ui.Group, null, ...occurrences.map((occ, idx) => {
                        const occUrl = contextSafePhotoUrl(occ.url);
                        const sourceLabel = contextPhotoSourceLabel(occ.source) || "Library";
                        const occDate = contextPhotoDate(occ.publishedAt || occ.lastSeenAt);
                        return h(ui.Row, {
                          key: `${occ.source}:${occ.locator}:${idx}`,
                          title: contextPhotoCleanTitle(occ.title) || sourceLabel,
                          description: [sourceLabel, occDate].filter(Boolean).join(" · "),
                          trailing: openExternal && occUrl
                            ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => openExternal(occUrl) }, "Open source")
                            : undefined,
                        });
                      })))
                  : null,
                h(ui.Disclosure, { title: "Asset details", glyph: "settings" },
                  h(ui.FactList, { items: [
                    detail.assetId ? { label: "Asset ID", value: detail.assetId } : null,
                    detail.sha256 ? { label: "SHA-256", value: String(detail.sha256).slice(0, 16) } : null,
                    detail.createdAt ? { label: "Created", value: contextPhotoDate(detail.createdAt) || detail.createdAt } : null,
                    detail.firstPublishedAt ? { label: "First published", value: contextPhotoDate(detail.firstPublishedAt) || detail.firstPublishedAt } : null,
                    detail.contentType ? { label: "Content type", value: detail.contentType } : null,
                    sizeText ? { label: "File size", value: sizeText } : null,
                    dims ? { label: "Dimensions", value: dims } : null,
                    tags.some((t) => t.model || t.confidence != null) ? { label: "Tag provenance", value: [...new Set(tags.map((t) => [t.source, t.model].filter(Boolean).join("/")).filter(Boolean))].join(", ") } : null,
                  ].filter(Boolean) })));

      return h(ui.Subview, { header }, h(ui.PanelBody, { narrow: true }, body));
    }

    const assets = Array.isArray(results?.assets) ? results.assets : [];
    const total = Number(results?.total ?? assets.length);
    const submitSearch = (event) => {
      event?.preventDefault?.();
      void runSearch(query, kind);
    };

    const header = h(ui.PanelHeader, {
      title: "Photos",
      meta: businessName ? ui.Caption(businessName) : undefined,
      navigation: onBack ? h(ui.BackButton, { label: "Context", onClick: onBack }) : undefined,
      actions: h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", disabled: loading, onClick: () => void runSearch(submittedQuery, kind) }, "Refresh")),
    });

    const listBody = loading
      ? h(ui.Skeleton, { layout: "list" })
      : error
        ? h(ui.Failure, { message: error, retry: () => void runSearch(submittedQuery, kind) })
        : !assets.length
          ? h(ui.EmptyState, {
              glyph: "bulb",
              title: submittedQuery.trim() ? "No matching photos" : "No photos yet",
              description: submittedQuery.trim()
                ? "Try another search term or switch to All media."
                : "Photos imported from your store, social accounts, or folders will appear here.",
              frame: "none",
            })
          : h(ui.Stack, { gap: 3 },
              results?.closest ? ui.Caption("No exact match for every word — showing closest matches first.") : null,
              h(ui.ListGroup, { label: submittedQuery.trim() ? "Matches" : "Library", count: total },
                ...assets.map((asset) => {
                  const dims = contextPhotoDimensions(asset);
                  const duration = contextPhotoDuration(asset);
                  const sources = Array.isArray(asset.sources) ? asset.sources.map(contextPhotoSourceLabel).filter(Boolean).join(", ") : "";
                  const published = contextPhotoDate(asset.firstPublishedAt);
                  const subtitle = [dims, duration, sources, published].filter(Boolean).join(" · ") || undefined;
                  const status = asset.status === "keep" || asset.status === "archive"
                    ? contextPhotoStatusMeta(asset.status)
                    : undefined;
                  const chips = Array.isArray(asset.clearedUses) && asset.clearedUses.length
                    ? asset.clearedUses.slice(0, 3).map((use) => ({ label: contextPhotoUseLabel(use), tone: "good" }))
                    : undefined;
                  const thumbnail = contextSafePhotoUrl(asset.thumbnail);
                  return h(ui.SelectRow, {
                    key: asset.assetId,
                    title: contextPhotoTitle(asset),
                    subtitle,
                    media: { src: thumbnail, glyph: "photo" },
                    meta: asset.score != null ? `${asset.score}/100` : undefined,
                    status,
                    chips,
                    onOpen: () => void openPhoto(asset.assetId),
                  });
                })),
              assets.length < total
                ? h(ui.Actions, null,
                    h(ui.Button, {
                      size: "sm",
                      variant: "outline",
                      loading: loadingMore,
                      disabled: loading || loadingMore,
                      onClick: () => void runSearch(submittedQuery, kind, { offset: assets.length, append: true }),
                    }, `Load more (${assets.length} of ${total})`))
                : null);

    const content = h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          h(ui.Stack, { as: "form", gap: 2, onSubmit: submitSearch },
            h(ui.SearchField, {
              label: "Search photos",
              placeholder: "Search by caption, product, or scene…",
              value: query,
              onChange: setQuery,
            }),
            h(ui.Actions, null,
              h(ui.Button, { type: "submit", size: "sm", variant: "brand", disabled: loading }, "Search"),
              query.trim() || submittedQuery.trim()
                ? h(ui.Button, { size: "sm", variant: "ghost", disabled: loading, onClick: () => { setQuery(""); setSubmittedQuery(""); void runSearch("", kind); } }, "Clear")
                : null,
              embedded
                ? h(ui.Button, { size: "sm", variant: "outline", disabled: loading, onClick: () => void runSearch(submittedQuery, kind) }, "Refresh")
                : null)),
          h(ui.Tabs, {
            variant: "segmented",
            label: "Media kind",
            fullWidth: true,
            value: kind,
            items: [
              { value: "image", label: "Photos" },
              { value: "video", label: "Videos" },
              { value: "all", label: "All" },
            ],
            onChange: setKind,
          }),
          h(ui.Actions, null,
            h(ui.Pill, {
              label: "Status",
              value: statusFilter,
              disabled: loading,
              onChange: setStatusFilter,
              options: [
                { id: "", label: "All statuses" },
                { id: "keep", label: "Keep" },
                { id: "candidate", label: "Candidate" },
                { id: "archive", label: "Archived" },
              ],
            }),
            h(ui.Pill, {
              label: "Source",
              value: sourceFilter,
              disabled: loading,
              onChange: setSourceFilter,
              options: [
                { id: "", label: "All sources" },
                { id: "shopify", label: "Shopify" },
                { id: "instagram", label: "Instagram" },
                { id: "sharepoint", label: "SharePoint" },
                { id: "gmail", label: "Email" },
                { id: "agent", label: "Agent" },
              ],
            }),
            h(ui.Pill, {
              label: "Orientation",
              value: orientationFilter,
              disabled: loading,
              onChange: setOrientationFilter,
              options: [
                { id: "", label: "Any shape" },
                { id: "landscape", label: "Landscape" },
                { id: "portrait", label: "Portrait" },
                { id: "square", label: "Square" },
              ],
            }),
            h(ui.Pill, {
              label: "Sort photos",
              value: sortBy,
              disabled: loading,
              onChange: setSortBy,
              options: [
                { id: "", label: "Best match" },
                { id: "newest", label: "Newest" },
                { id: "score", label: "Highest score" },
              ],
            })),
          listBody));

    if (embedded) return h(React.Fragment, null, topBar, content);
    return h(ui.Subview, { header }, content);
  }

  return { ContextPhotosView };
}
