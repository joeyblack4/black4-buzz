const CORONA_BUZZ_COMMUNITY = "https://buzz.communities.buzz.xyz";

function coronaScreen(React, ui, reader) {
  const h = React.createElement;
  const Artwork = createCoronagraphArtwork(React);
  let retainedHistory;

  function HistoryPage({ viewer, memberships, scope }) {
    const history = React.useMemo(() => {
      if (retainedHistory?.scope !== scope) {
        retainedHistory = { scope, history: createCoronaHistory(reader, viewer, memberships) };
      }
      return retainedHistory.history;
    }, [scope, viewer, memberships]);
    return h(Artwork, { dayHistory: history });
  }

  function CoronagraphPage({ authority }) {
    const identity = React.useSyncExternalStore(authority.subscribe, authority.snapshot);
    const snapshot = React.useSyncExternalStore(reader.subscribe, reader.snapshot);
    const memberships = React.useMemo(() => snapshot.memberships.filter(
      ({ id, seeded }) => !seeded && id !== CORONA_BUZZ_COMMUNITY,
    ), [snapshot.memberships]);
    if (identity?.staff !== true) return null;
    const scope = JSON.stringify([identity.generation, snapshot.viewer, memberships.map((item) => item.id).sort()]);
    return h(ui.Page, {
      label: CORONA_TITLE,
      fill: true,
      header: h(ui.PanelHeader, {
        title: CORONA_TITLE,
        glyph: "radar",
        meta: ui.Caption(`${memberships.length} ${memberships.length === 1 ? "community" : "communities"}`),
      }),
    },
    snapshot.viewer && memberships.length
      ? h(HistoryPage, { key: scope, scope, viewer: snapshot.viewer, memberships })
      : h(ui.PanelBody, null, ui.Note("Join a community in Buzz to see its activity.")));
  }

  return { Page: CoronagraphPage, clear: () => { retainedHistory = undefined; } };
}
