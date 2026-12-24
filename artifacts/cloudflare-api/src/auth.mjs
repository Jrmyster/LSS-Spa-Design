import { createRemoteJWKSet, jwtVerify } from "jose";

const keySets = new Map();

export function accessConfiguration(env) {
  if (
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(
      env.ACCESS_TEAM_DOMAIN || "",
    )
  )
    return null;
  if (!/^[a-f0-9]{64}$/.test(env.ACCESS_AUD || "")) return null;
  return { issuer: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD };
}

// An identity header alone is not authentication: verify signature, audience,
// issuer and expiry even if a request reaches workers.dev around Access.
export async function authenticate(request, env, keySet) {
  const config = accessConfiguration(env);
  if (!config) return { configured: false, authenticated: false };
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || token.length > 16384)
    return { configured: true, authenticated: false };
  try {
    if (!keySet) {
      if (!keySets.has(config.issuer)) {
        keySets.set(
          config.issuer,
          createRemoteJWKSet(new URL(`${config.issuer}/cdn-cgi/access/certs`)),
        );
      }
      keySet = keySets.get(config.issuer);
    }
    const { payload } = await jwtVerify(token, keySet, {
      ...config,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "sub"],
    });
    // This dashboard is for people, not unaudited service-token identities.
    return {
      configured: true,
      authenticated:
        typeof payload.email === "string" && payload.email.length > 0,
    };
  } catch {
    return { configured: true, authenticated: false };
  }
}
