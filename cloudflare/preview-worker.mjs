// Preview only. No customer data, production analytics or email is collected here.
export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return Response.json({ok:false, error:"This is a website preview. Coupon submissions and visit statistics are disabled."}, {
        status:503,
        headers:{"Cache-Control":"no-store", "X-Robots-Tag":"noindex, nofollow"},
      });
    }
    return env.ASSETS.fetch(request);
  },
};
