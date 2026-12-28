import { sendResend } from "../src/resend.mjs";

// Local test harness only. No credentials, customers or outbound requests.
export default {
  async fetch() {
    let rejectedOldMode = false;
    try {
      new Request("https://api.resend.com/emails", { redirect: "error" });
    } catch (error) {
      rejectedOldMode = error instanceof TypeError;
    }
    const env = {
      EMAIL_FROM: "hello@updates.lssspawellness.com",
      RESEND_API_KEY: "re_synthetic_runtime_fixture",
    };
    const mail = {
      from: { name: "Synthetic Test", address: env.EMAIL_FROM },
      to: "test@example.invalid",
      replyTo: "reply@example.invalid",
      subject: "Local runtime test",
      text: "Not a real message",
    };
    let requests = 0;
    let requestMode;
    const transport = (status) => async (url, options) => {
      // Validate the real transport's options using workerd's Request parser.
      const request = new Request(url, options);
      requests++;
      requestMode = request.redirect;
      return status === 200
        ? Response.json({ id: "dc90768d-de0b-4f3d-a560-cd660d2ce746" })
        : new Response(null, {
            status,
            headers: { location: "https://never-follow.example.invalid" },
          });
    };
    const accepted = await sendResend(
      { id: "runtime-test" },
      mail,
      env,
      transport(200),
    );
    const rejectedRedirects = [];
    for (const status of [301, 302, 303, 307, 308]) {
      try {
        await sendResend({ id: "runtime-test" }, mail, env, transport(status));
      } catch (error) {
        if (error.code === "EAPI_REDIRECT") rejectedRedirects.push(status);
      }
    }
    return Response.json({
      rejectedOldMode,
      requestMode,
      accepted: accepted.accepted,
      rejectedRedirects,
      requests,
    });
  },
};
