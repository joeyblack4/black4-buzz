// Draws a fixture with Plugin QA's own capture code in a real browser and
// checks the decoded PNG: an opaque image and a CSS background (solid red)
// must be gone, and a permitted marker (solid green) must still show, which
// also proves the export is not blank. Opt-in, not part of npm test:
//   node scripts/plugin-qa-pixel-check.mjs [path to Chrome]
import { execFile } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const chrome = process.argv[2] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const dir = mkdtempSync(join(tmpdir(), "plugin-qa-pixel-"));
copyFileSync(new URL("../plugins/plugin-qa/plugin.js", import.meta.url), join(dir, "plugin.js"));
const red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
writeFileSync(join(dir, "index.html"), `<!doctype html><meta charset="utf-8">
<body style="margin:0;background:#fff">
<div id="root" data-plugin-id="example.plugin" style="width:400px;height:120px;background:#fff;position:relative">
  <div id="marker" style="position:absolute;left:10px;top:10px;width:80px;height:80px;background:rgb(0,200,0)"></div>
  <img id="secret-image" src="${red}" style="position:absolute;left:110px;top:10px;width:80px;height:80px">
  <div id="secret-bg" style="position:absolute;left:210px;top:10px;width:80px;height:80px;background-image:url('${red}');background-size:cover"></div>
  <div id="scroller" style="position:absolute;left:10px;top:100px;width:80px;height:15px;overflow:auto;display:flex;flex-direction:column;gap:5px"><div style="flex:0 0 15px;background:rgb(255,255,255)"></div><div style="flex:0 0 15px;background:rgb(0,0,255)"></div></div>
  <svg id="secret-vector" style="position:absolute;left:310px;top:10px" width="80" height="80"><rect width="80" height="80" fill="rgb(255,0,0)"/></svg>
</div>
<pre id="out">pending</pre>
<script type="module">
  import { qaPrepareCapture, qaRasterize } from "./plugin.js";
  const out = document.getElementById("out");
  try {
    const root = document.getElementById("root");
    document.getElementById("scroller").scrollTop = 20;
    await new Promise((r) => setTimeout(r, 200));
    const { clone, report } = qaPrepareCapture(root, { doc: document });
    const box = root.getBoundingClientRect();
    const data = await qaRasterize(clone, { doc: document, width: box.width, height: box.height });
    const img = new Image();
    await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = "data:image/png;base64," + data; });
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let redCount = 0, green = 0, grey = 0, blue = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 200 && px[i + 1] < 60 && px[i + 2] < 60) redCount++;
      if (px[i] < 60 && px[i + 1] > 150 && px[i + 2] < 60) green++;
      if (px[i] < 40 && px[i + 1] < 40 && px[i + 2] > 200) blue++;
      if (Math.abs(px[i] - 156) < 8 && Math.abs(px[i + 1] - 163) < 8 && Math.abs(px[i + 2] - 175) < 8) grey++;
    }
    out.textContent = JSON.stringify({ ok: true, width: c.width, height: c.height, red: redCount, green, grey, blue, report });
  } catch (e) { out.textContent = JSON.stringify({ ok: false, error: String(e && e.message || e) }); }
</script>`);
const server = createServer((req, res) => {
  const file = req.url === "/" ? "index.html" : req.url.slice(1);
  let body;
  try { body = readFileSync(join(dir, file)); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "text/html" });
  res.end(body);
}).listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  // Asynchronous, so this server can answer the browser while it runs.
  execFile(chrome, ["--headless=new", "--disable-gpu", "--virtual-time-budget=5000", "--dump-dom", `http://127.0.0.1:${port}/`],
    { encoding: "utf8", timeout: 60000, maxBuffer: 16 * 1024 * 1024 }, (error, dom) => {
      server.close();
      rmSync(dir, { recursive: true, force: true });
      const raw = /<pre id="out">([\s\S]*?)<\/pre>/.exec(dom ?? "")?.[1];
      const result = raw ? JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")) : { ok: false, error: String(error?.message ?? "no output") };
      console.log(JSON.stringify(result));
      // Three placeholders of 80x80 in the spots the media held, beside an intact marker.
      const pass = result.ok && result.red === 0 && result.green > 5000 && result.grey > 3 * 5000 && result.blue > 600;
      console.log(pass ? "PASS: red media gone, placeholders in place, green marker visible, scrolled content drawn" : "FAIL");
      process.exit(pass ? 0 : 1);
    });
});
