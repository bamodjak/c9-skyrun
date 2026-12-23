// Deploy public/ + worker/index.js as the Cloudflare Worker "c9-skyrun"
// using the Workers static-assets REST API. No dependencies.
//
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node tools/deploy.mjs
//
// (Behind an authenticating proxy, run with NODE_USE_ENV_PROXY=1 and the
// token may be omitted.) Only ever touches the script named below.
import process from "node:process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = process.env.WORKER_NAME || "c9-skyrun";
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
if (!ACCOUNT) throw new Error("set CLOUDFLARE_ACCOUNT_ID");
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}`;
const root = fileURLToPath(new URL("..", import.meta.url));
const pub = join(root, "public");

const TYPES = {
  ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json", ".json": "application/json", ".png": "image/png", "": "text/plain",
};

async function walk(dir) {
  const out = [];
  for (const d of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...await walk(p));
    else out.push(p);
  }
  return out;
}

/**
 * Call the Cloudflare API and return `result`.
 * @returns {Promise<{jwt?: string, buckets?: string[][], etag?: string, subdomain?: string}>}
 */
async function cf(path, init = {}, auth = TOKEN) {
  const headers = { ...(init.headers || {}) };
  if (auth) headers.authorization = `Bearer ${auth}`;
  const res = await fetch(path.startsWith("http") ? path : API + path, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(`${init.method || "GET"} ${path} -> ${res.status} ${JSON.stringify(body.errors || body).slice(0, 400)}`);
  }
  return body.result;
}

// _headers is configuration, not a file to serve
const files = (await walk(pub)).filter(f => relative(pub, f) !== "_headers");
const headersFile = await readFile(join(pub, "_headers"), "utf8").catch(() => null);
const manifest = {};
const byHash = new Map();
for (const f of files) {
  const buf = await readFile(f);
  const ext = extname(f);
  const hash = createHash("sha256").update(buf.toString("base64") + ext.slice(1)).digest("hex").slice(0, 32);
  const key = "/" + relative(pub, f).split(sep).join("/");
  manifest[key] = { hash, size: buf.length };
  byHash.set(hash, { buf, type: TYPES[ext] || "application/octet-stream" });
}
console.log(`assets: ${files.length} files`);

// Steps can run separately (`--step=session|upload|publish`, state kept in
// DEPLOY_STATE) for environments where an auth proxy rewrites the
// Authorization header: the upload step must send the session JWT, not the
// API token. With no --step everything runs in one go.
const stepArg = (process.argv.find(a => a.startsWith("--step=")) || "").slice(7);
const STATE = process.env.DEPLOY_STATE || join(root, ".deploy-state.json");
const runs = s => !stepArg || stepArg === s;
let state = {};
if (stepArg && stepArg !== "session") state = JSON.parse(await readFile(STATE, "utf8"));

if (runs("session")) {
  const session = await cf(`/workers/scripts/${SCRIPT}/assets-upload-session`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ manifest }),
  });
  state = { jwt: session.jwt, buckets: session.buckets || [], completion: session.jwt };
  if (stepArg) await writeFile(STATE, JSON.stringify(state));
}

if (runs("upload")) {
  for (const bucket of state.buckets) {
    const form = new FormData();
    for (const h of bucket) {
      const { buf, type } = byHash.get(h);
      form.append(h, new File([buf.toString("base64")], h, { type }));
    }
    const r = await cf(`/workers/assets/upload?base64=true`, { method: "POST", body: form }, state.jwt);
    if (r && r.jwt) state.completion = r.jwt;
  }
  console.log(`uploaded ${state.buckets.flat().length} new/changed files`);
  if (stepArg) await writeFile(STATE, JSON.stringify(state));
}

if (!runs("publish")) process.exit(0);
const completion = state.completion;

const metadata = {
  main_module: "index.js",
  compatibility_date: "2026-12-01",
  assets: {
    jwt: completion,
    config: { not_found_handling: "404-page", html_handling: "auto-trailing-slash", ...(headersFile ? { _headers: headersFile } : {}) }
  },
  bindings: [{ type: "assets", name: "ASSETS" }],
};
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
form.append("index.js", new File([await readFile(join(root, "worker/index.js"))], "index.js", { type: "application/javascript+module" }));
const up = await cf(`/workers/scripts/${SCRIPT}`, { method: "PUT", body: form });
console.log(`script ${SCRIPT} deployed (etag ${String(up.etag || "").slice(0, 12)})`);

await cf(`/workers/scripts/${SCRIPT}/subdomain`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true, previews_enabled: false }),
});
const sub = await cf(`/workers/subdomain`);
console.log(`live: https://${SCRIPT}.${sub.subdomain}.workers.dev/`);
