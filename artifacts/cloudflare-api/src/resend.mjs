const SEND_URL = "https://api.resend.com/emails";
const senderPattern =
  /^[a-z0-9]+(?:[._+-][a-z0-9]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*lssspawellness\.com$/;

export function resendConfigured(env) {
  return (
    typeof env.RESEND_API_KEY === "string" &&
    /^re_[A-Za-z0-9_-]{10,500}$/.test(env.RESEND_API_KEY) &&
    typeof env.EMAIL_FROM === "string" &&
    env.EMAIL_FROM.length <= 254 &&
    senderPattern.test(env.EMAIL_FROM)
  );
}

function failure(code, httpStatus) {
  return Object.assign(new Error("Email API delivery failed."), {
    code,
    ...(httpStatus ? { httpStatus } : {}),
  });
}

// A sending-only key is sufficient. Configuration is not proof of delivery,
// and the dashboard never sends a message merely to check configuration.
export function verifyResendConfiguration(env) {
  return {
    ok: false,
    code: resendConfigured(env) ? "SEND_TEST_REQUIRED" : "NOT_CONFIGURED",
    provider: "resend",
    emailSent: false,
  };
}

export async function sendResend(job, mail, env, fetcher = fetch) {
  if (
    !resendConfigured(env) ||
    !/^[A-Za-z0-9:_-]{1,128}$/.test(job.id) ||
    mail.from.address !== env.EMAIL_FROM
  )
    throw failure("ECONFIG");

  const payload = {
    from: `${mail.from.name} <${env.EMAIL_FROM}>`,
    to: [typeof mail.to === "string" ? mail.to : mail.to.address],
    reply_to: mail.replyTo,
    subject: mail.subject,
    text: mail.text,
    ...(mail.html ? { html: mail.html } : {}),
  };
  let response;
  try {
    response = await fetcher(SEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        // Same persistent outbox ID on every retry. Resend retains this key
        // for 24 hours; the database sent flag remains the lasting safeguard.
        "Idempotency-Key": `lss-spa/${job.id}`,
      },
      body: JSON.stringify(payload),
      // Older Workers compatibility dates reject redirect:"error" before
      // sending. Manual never follows a redirect; every 3xx is rejected below.
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw failure(error?.name === "TimeoutError" ? "ETIMEDOUT" : "ENETWORK");
  }
  if (!response.ok) {
    // Do not return or log provider response bodies or customer addresses.
    await response.body?.cancel();
    const status = response.status;
    const code =
      status === 401
        ? "EAUTH"
        : status === 403
          ? "EPERMISSION"
          : status === 429
            ? "ERATELIMIT"
            : status === 409
              ? "EAPI_CONFLICT"
              : status >= 500
                ? "EAPI_UNAVAILABLE"
                : status >= 300 && status < 400
                  ? "EAPI_REDIRECT"
                  : "EMESSAGE";
    throw failure(code, status);
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw failure("EAPI_RESPONSE");
  }
  if (
    typeof result?.id !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(result.id)
  ) {
    throw failure("EAPI_RESPONSE");
  }
  return { accepted: true, id: result.id };
}
