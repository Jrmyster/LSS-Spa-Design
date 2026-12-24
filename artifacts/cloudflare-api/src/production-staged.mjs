import worker from "./worker.mjs";
import { authenticate } from "./auth.mjs";

// Until domain cutover is approved, every request must carry a verified Access
// identity, including static assets. This also blocks direct Worker URL bypass.
export function stagedWorker(verify = authenticate, backend = worker) {
  return {
    async fetch(request, env, ctx) {
      const identity = await verify(request, env);
      if (!identity.authenticated)
        return new Response("Sign-in required", {
          status: 401,
          headers: {
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow",
          },
        });
      const original = await backend.fetch(request, env, ctx);
      const response = new Response(original.body, original);
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      response.headers.set("Cache-Control", "no-store");
      return response;
    },
  };
}

export default stagedWorker();
