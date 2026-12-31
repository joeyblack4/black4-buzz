# Black 4 in a browser tab

Black 4 Core's own screens for people who don't have Buzz. It is the same
`plugin.js` Buzz runs, unchanged, on a small page that stands in for Buzz.
There is one set of screens: a fix in Core is a fix here.

| File | What it is |
| --- | --- |
| `main.js` | The page: who is signed in, the menu, and Core's screen for the address. |
| `host.js` | What Core asks Buzz for, answered by a page. No community, chats, agents or panels. |
| `address.js` | Which screen an address names. The old website's addresses keep working. |
| `card.js` | One Review, or the list, inside an AI app (below). |
| `card-calls.js` | What Core asks for there, and who answers it. |
| `site/` | What is served. `app.js` and `card.js` are built from the files above, `style.css` is copied from Buzz. |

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

**The Review card in an AI app.** Claude, ChatGPT and others draw a page of ours
inside the chat (MCP Apps) when an agent opens a Review. `site/card.html` is that
page: the card Core puts on a message in Buzz for one Review, Core's Reviews panel
for a list. It has no network of its own. The app hands it the tool's answer and
sends what the person presses under their own sign-in. An app that takes no calls
gets the decision sent straight to Black 4 with that decision's single-use token.

- An app keeps `card.html` for weeks, so the page and the files can be of different
  releases, either one the older. It fetches `style.css` and `card.js` from the
  server each time it opens, and `card.js` fetches `core.js` beside it. The server
  writes full addresses for the two names in the page, so they stay as they are.
- The card's own styles are in `card.css`. The build puts them in the page, for an
  older `card.js` after a release is rolled back, and in `card.js`, which replaces
  the page's with its own.
- Core's regular look for news never calls the app, because an app may ask the
  person each time. Only a press does.

```sh
npm ci --prefix browser
npm run build --prefix browser   # after changing any .js file here
npm test --prefix browser
node browser/style.mjs <buzz-app checkout> <its version>   # when Buzz's design changed
```

`style.css` is Buzz's (Apache License 2.0, as this repository). The Inter font is
under the SIL Open Font License, in `site/inter-LICENSE.txt`.
