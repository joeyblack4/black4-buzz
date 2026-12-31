# Black 4 in a browser tab

Black 4 Core's own screens for people who don't have Buzz. It is the same
`plugin.js` Buzz runs, unchanged, on a small page that stands in for Buzz.
There is one set of screens: a fix in Core is a fix here.

| File | What it is |
| --- | --- |
| `main.js` | The page: who is signed in, the menu, and Core's screen for the address. |
| `host.js` | What Core asks Buzz for, answered by a page. No community, chats, agents or panels. |
| `address.js` | Which screen an address names. The old website's addresses keep working. |
| `site/` | What is served. `app.js` is built from the three files above, `style.css` is copied from Buzz. |

**Sign-in.** The person signs in on app.black4.ai as on any website, and the
browser sends its session cookie. This page never sees or holds a token. Black 4
gives it exactly the access that person has in Buzz (`browser-screens.ts` in the
server), and only to our own page.

**What isn't here.** Anything that needs Buzz itself: chats, the agents running on
your computer (Team Agents) and linking them. Core hides or explains those when
`inBrowserTab` says so (`src/workspace/part.js`).

**Where it is served.** `core.js` next to these files is Core's released
`plugin.js`. The server reads both from the production release, so this page
changes when Core is released and nothing is built or deployed for it. It fetches
the files `site/index.html` names, so a new file must be named there. The page
works under any path (`<base>`).

```sh
npm ci --prefix browser
npm run build --prefix browser   # after changing main.js, host.js or address.js
npm test --prefix browser
node browser/style.mjs <buzz-app checkout> <its version>   # when Buzz's design changed
```

`style.css` is Buzz's (Apache License 2.0, as this repository). The Inter font is
under the SIL Open Font License, in `site/inter-LICENSE.txt`.
