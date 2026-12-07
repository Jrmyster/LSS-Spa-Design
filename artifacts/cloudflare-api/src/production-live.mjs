import worker from "./worker.mjs";
import { stagedWorker } from "./production-staged.mjs";

// Only the canonical public domain serves public pages. Alternate Worker URLs
// retain the existing full-site Access check, including static assets.
export function productionWorker(backend = worker, privateWorker = stagedWorker()) {
  return {
    fetch(request, env, ctx) {
      return new URL(request.url).hostname === "lssspawellness.com"
        ? backend.fetch(request, env, ctx)
        : privateWorker.fetch(request, env, ctx);
    },
    scheduled(event, env, ctx) {
      return backend.scheduled(event, env, ctx);
    },
  };
}

export default productionWorker();
