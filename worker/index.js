// Cloudflare Worker for SkyRun. Static files in public/ are served directly
// by Workers static assets; this script only answers what isn't a file.
// noinspection JSUnusedGlobalSymbols (entry point called by the Workers runtime)
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") {
      return Response.json({ ok: true, app: "skyrun" }, { headers: { "cache-control": "no-store" } });
    }
    return env.ASSETS.fetch(request);
  },
};
