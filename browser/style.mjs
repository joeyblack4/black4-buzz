// Copies Buzz's own look into browser/site/style.css, so Core's screens look the
// same in a browser tab. Run it when Buzz's design changes, on a Buzz checkout
// with its dependencies installed:
//   node browser/style.mjs <path to buzz-app> <its version>
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const buzz = resolve(process.argv[2] ?? ""), from = join(buzz, "src/shared/styles/globals.css");
const need = createRequire(join(buzz, "package.json")), version = process.argv[3];
if (!version) throw new Error("Say which Buzz version this is, for example v1.0.23.");
const { css } = await need("postcss")([need("@tailwindcss/postcss")({ optimize: true, base: buzz })]).process(readFileSync(from, "utf8"), { from });
// The few pictures the styles name go inside them.
const whole = css.replace(/url\((\.\.\/design-system\/styles\/[\w-]+\.svg)\)/g, (_all, file) => `url("data:image/svg+xml,${encodeURIComponent(readFileSync(resolve(from, "..", file), "utf8"))}")`);
writeFileSync(new URL("site/style.css", import.meta.url), `/* Buzz ${version}'s stylesheet, built from github.com/block/buzz-app. Copyright Block, Inc. Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0 */\n${whole}`);
