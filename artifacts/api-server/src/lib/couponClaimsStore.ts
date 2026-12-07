import { randomUUID } from "node:crypto";
import { readState, updateState } from "./durableStore";

export type CouponType = "MARCH20" | "REFER20" | "SPRING20";

export interface CouponClaim {
  id: string;
  name: string;
  email: string;
  coupon: CouponType;
  claimedAt: string;
}

export async function addClaim(name: string, email: string, coupon: CouponType) {
  return updateState<CouponClaim[], { ok: boolean; duplicate: boolean; claim?: CouponClaim }>("claims", [], claims => {
    const normalized = email.trim().toLowerCase();
    if (claims.some(c => c.email.toLowerCase() === normalized && c.coupon === coupon)) return { ok: false, duplicate: true };
    const claim: CouponClaim = { id: randomUUID(), name: name.trim(), email: normalized, coupon, claimedAt: new Date().toISOString() };
    claims.push(claim);
    return { ok: true, duplicate: false, claim };
  });
}
export function getAllClaims(): Promise<CouponClaim[]> { return readState("claims", []); }
