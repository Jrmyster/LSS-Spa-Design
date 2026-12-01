import { useEffect, useState } from "react";
import {
  BarChart2,
  MousePointerClick,
  Users,
  TrendingUp,
  RefreshCw,
  Lock,
  Tag,
} from "lucide-react";

interface Stats {
  visits: number;
  bookingClicks: number;
  conversionRate: string;
}

interface CouponClaim {
  id: string;
  name: string;
  email: string;
  coupon: "MARCH20" | "REFER20" | "SPRING20";
  claimedAt: string;
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function AccessNotice({ unavailable }: { unavailable: boolean }) {
  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-border shadow-xl p-8 text-center">
        <Lock className="w-7 h-7 text-amber-600 mx-auto mb-4" />
        <h1 className="text-xl font-bold mb-3">Private dashboard</h1>
        <p className="text-sm text-muted-foreground mb-6">
          {unavailable
            ? "The dashboard is temporarily unavailable or its setup is incomplete. Please contact Jared."
            : "Sign in with your authorized email address to view customer records."}
        </p>
        <a
          href="/admin-stats"
          className="inline-block rounded-full bg-amber-400 px-6 py-3 font-semibold"
        >
          {unavailable ? "Try again" : "Sign in again"}
        </a>
      </div>
    </div>
  );
}

export default function AdminStats() {
  const [access, setAccess] = useState<
    "checking" | "authorized" | "required" | "unavailable"
  >("checking");
  const [claimCount, setClaimCount] = useState(0);
  const [couponCounts, setCouponCounts] = useState<Record<string, number>>({});
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [claims, setClaims] = useState<CouponClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [emailResult, setEmailResult] = useState("");
  const [testingEmail, setTestingEmail] = useState(false);
  const [testResult, setTestResult] = useState("");

  const testEmail = async () => {
    setTestingEmail(true);
    setTestResult("");
    try {
      const response = await fetch("/api/admin/email-test", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("Test unavailable");
      const data: {
        ok: boolean;
        accepted?: number;
        code?: string;
        failures?: string[];
      } = await response.json();
      setTestResult(
        data.ok
          ? "Resend accepted both test emails. Check Jared's Gmail and Kim's business inbox to confirm receipt. Submissions and automatic sending remain disabled."
          : `Test stopped (${data.code ?? data.failures?.join(", ") ?? "UNKNOWN"}). ${data.accepted ?? 0} emails accepted. Submissions and automatic sending remain disabled.`,
      );
    } catch {
      setTestResult(
        "The test result could not be confirmed. Check the email status before trying again. Submissions and automatic sending remain disabled.",
      );
    } finally {
      setTestingEmail(false);
    }
  };

  const checkEmail = async () => {
    setCheckingEmail(true);
    setEmailResult("");
    try {
      const response = await fetch("/api/admin/email-verify", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("Check unavailable");
      const data: {
        ok: boolean;
        code?: string;
        responseCode?: number;
        stage?: string;
        originalCode?: string;
        reason?: string;
      } = await response.json();
      setEmailResult(
        data.ok
          ? "Email server connection verified. No email was sent."
          : data.code === "SEND_TEST_REQUIRED"
            ? "Resend is configured. A delivery test is still required. No email was sent."
            : `Email connection needs attention (${data.code ?? "UNKNOWN"}${data.responseCode ? ` ${data.responseCode}` : ""}${data.stage ? `, ${data.stage}` : ""}${data.originalCode ? `, ${data.originalCode}` : ""}${data.reason ? `, ${data.reason}` : ""}). No email was sent.`,
      );
    } catch {
      setEmailResult(
        "Could not verify the email connection. Refresh your sign-in and try again.",
      );
    } finally {
      setCheckingEmail(false);
    }
  };

  const fetchAll = async () => {
    setLoading(true);
    setError(false);
    try {
      const [statsRes, claimsRes] = await Promise.all([
        fetch("/api/admin/stats", { credentials: "same-origin" }),
        fetch("/api/admin/claims", { credentials: "same-origin" }),
      ]);
      if (
        [statsRes.status, claimsRes.status].some(
          (status) => status === 401 || status === 403,
        )
      ) {
        setStats(null);
        setClaims([]);
        setAccess("required");
        return;
      }
      if (!statsRes.ok || !claimsRes.ok) {
        setAccess("unavailable");
        throw new Error("Failed");
      }
      setAccess("authorized");
      const statsData: Stats = await statsRes.json();
      const claimsData: {
        claims: CouponClaim[];
        count: number;
        couponCounts: Record<string, number>;
        nextOffset: number | null;
      } = await claimsRes.json();
      setStats(statsData);
      setClaims(claimsData.claims);
      setClaimCount(claimsData.count);
      setCouponCounts(claimsData.couponCounts);
      setNextOffset(claimsData.nextOffset);
      setLastRefresh(new Date());
    } catch {
      setAccess("unavailable");
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAll();
  }, []);

  const loadMore = async () => {
    if (nextOffset === null || loadingMore) return;
    setLoadingMore(true);
    setError(false);
    try {
      const response = await fetch(`/api/admin/claims?offset=${nextOffset}`, {
        credentials: "same-origin",
      });
      if (response.status === 401 || response.status === 403) {
        setStats(null);
        setClaims([]);
        setAccess("required");
        return;
      }
      if (!response.ok) throw new Error("Failed");
      const data: { claims: CouponClaim[]; nextOffset: number | null } =
        await response.json();
      setClaims((existing) => [
        ...new Map(
          [...existing, ...data.claims].map((claim) => [claim.id, claim]),
        ).values(),
      ]);
      setNextOffset(data.nextOffset);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  if (access === "checking")
    return (
      <p role="status" className="p-8">
        Checking dashboard access…
      </p>
    );
  if (access !== "authorized")
    return <AccessNotice unavailable={access === "unavailable"} />;

  const statCards = stats
    ? [
        {
          label: "Total Website Visits",
          value: stats.visits.toLocaleString(),
          icon: <Users className="w-6 h-6 text-sky-600" />,
          bg: "bg-sky-50 border-sky-200",
          iconBg: "bg-sky-100",
        },
        {
          label: "Total 'Book Now' Clicks",
          value: stats.bookingClicks.toLocaleString(),
          icon: <MousePointerClick className="w-6 h-6 text-amber-600" />,
          bg: "bg-amber-50 border-amber-200",
          iconBg: "bg-amber-100",
        },
        {
          label: "Conversion Rate",
          value: `${stats.conversionRate}%`,
          icon: <TrendingUp className="w-6 h-6 text-emerald-600" />,
          bg: "bg-emerald-50 border-emerald-200",
          iconBg: "bg-emerald-100",
        },
        {
          label: "Coupon Claims",
          value: claimCount.toLocaleString(),
          icon: <Tag className="w-6 h-6 text-violet-600" />,
          bg: "bg-violet-50 border-violet-200",
          iconBg: "bg-violet-100",
        },
      ]
    : [];

  const march20Count = couponCounts.MARCH20 ?? 0;
  const refer20Count = couponCounts.REFER20 ?? 0;
  const spring20Count = couponCounts.SPRING20 ?? 0;

  return (
    <div className="min-h-screen bg-stone-50 font-sans">
      {/* Header */}
      <div className="bg-white border-b border-border shadow-sm">
        <div className="max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-sm">
              <BarChart2 className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-foreground leading-none">
                Analytics Dashboard
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                LSS Spa &amp; Wellness — Private
              </p>
            </div>
          </div>
          <button
            onClick={fetchAll}
            disabled={loading}
            className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 px-3 py-1.5 rounded-lg hover:bg-stone-100"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-10 space-y-10">
        <section
          className="rounded-xl border bg-white p-4"
          aria-label="Website email connection"
        >
          <p className="text-sm mb-3">
            Check the website's email connection without sending a message.
          </p>
          <button
            onClick={checkEmail}
            disabled={checkingEmail}
            className="rounded-lg bg-amber-100 px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {checkingEmail
              ? "Checking email connection…"
              : "Verify email connection"}
          </button>
          {emailResult && (
            <p role="status" className="mt-3 text-sm">
              {emailResult}
            </p>
          )}
        </section>
        {import.meta.env.VITE_BACKEND_PREVIEW === "true" && (
          <section
            className="rounded-xl border bg-white p-4"
            aria-label="Private migration email test"
          >
            <p className="text-sm mb-3">
              Retry the two migration test emails to Jared and Kim's business
              inbox. This one-time test creates no new customer claim.
            </p>
            <button
              onClick={testEmail}
              disabled={testingEmail || !!testResult}
              className="rounded-lg bg-amber-100 px-4 py-2 text-sm font-semibold disabled:opacity-50"
            >
              {testingEmail
                ? "Testing delivery…"
                : "Send the two migration test emails"}
            </button>
            {testResult && (
              <p role="status" className="mt-3 text-sm">
                {testResult}
              </p>
            )}
          </section>
        )}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            Could not load data. Please try refreshing.
          </div>
        )}

        {/* ── Stat cards ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl border bg-white p-6 animate-pulse h-28"
                />
              ))
            : statCards.map((card) => (
                <div
                  key={card.label}
                  className={`rounded-2xl border ${card.bg} p-5 flex flex-col gap-3`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl ${card.iconBg} flex items-center justify-center`}
                  >
                    {card.icon}
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-foreground leading-none mb-1">
                      {card.value}
                    </p>
                    <p className="text-xs text-muted-foreground leading-snug">
                      {card.label}
                    </p>
                  </div>
                </div>
              ))}
        </div>

        {/* ── Analytics detail table ── */}
        {stats && (
          <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-border">
              <h2 className="font-semibold text-foreground text-sm">
                Website Analytics
              </h2>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-stone-50 border-b border-border">
                  <th className="text-left px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    Metric
                  </th>
                  <th className="text-right px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    Value
                  </th>
                  <th className="text-right px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    Notes
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="px-6 py-4 font-medium text-foreground">
                    Website Visits
                  </td>
                  <td className="px-6 py-4 text-right font-semibold text-sky-700">
                    {stats.visits.toLocaleString()}
                  </td>
                  <td className="px-6 py-4 text-right text-muted-foreground text-xs">
                    Page loads (anonymous)
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-4 font-medium text-foreground">
                    Book Now Clicks
                  </td>
                  <td className="px-6 py-4 text-right font-semibold text-amber-700">
                    {stats.bookingClicks.toLocaleString()}
                  </td>
                  <td className="px-6 py-4 text-right text-muted-foreground text-xs">
                    Clicks to Square booking
                  </td>
                </tr>
                <tr className="bg-emerald-50/50">
                  <td className="px-6 py-4 font-semibold text-foreground">
                    Conversion Rate
                  </td>
                  <td className="px-6 py-4 text-right font-bold text-emerald-700 text-base">
                    {stats.conversionRate}%
                  </td>
                  <td className="px-6 py-4 text-right text-muted-foreground text-xs">
                    Clicks ÷ Visits
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="px-6 py-3 border-t border-border bg-stone-50">
              <p className="text-xs text-muted-foreground">
                Last refreshed: {lastRefresh.toLocaleTimeString()} &nbsp;·&nbsp;
                No personal data in analytics
              </p>
            </div>
          </div>
        )}

        {/* ── Coupon Claims table ── */}
        <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-foreground text-sm">
                Coupon Claims (Lead Bridge)
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {spring20Count} Spring Sale &nbsp;·&nbsp; {refer20Count}{" "}
                Referral &nbsp;·&nbsp; {march20Count} March (legacy)
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-green-100 text-green-700 border border-green-200">
                SPRING20 ×{spring20Count}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-violet-100 text-violet-700 border border-violet-200">
                REFER20 ×{refer20Count}
              </span>
              {march20Count > 0 && (
                <span className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-stone-100 text-stone-500 border border-stone-200">
                  MARCH20 ×{march20Count}
                </span>
              )}
            </div>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-10 rounded-lg bg-stone-100 animate-pulse"
                />
              ))}
            </div>
          ) : claims.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-muted-foreground">
              No coupon claims yet. New claims will appear here after clients
              submit their information.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-stone-50 border-b border-border">
                    <th className="text-left px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      Name
                    </th>
                    <th className="text-left px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      Email
                    </th>
                    <th className="text-left px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      Coupon
                    </th>
                    <th className="text-left px-6 py-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      Claimed At
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {claims.map((claim) => (
                    <tr
                      key={claim.id}
                      className="hover:bg-stone-50 transition-colors"
                    >
                      <td className="px-6 py-3.5 font-medium text-foreground">
                        {claim.name}
                      </td>
                      <td className="px-6 py-3.5 text-muted-foreground">
                        <a
                          href={`mailto:${claim.email}`}
                          className="hover:text-foreground hover:underline transition-colors"
                        >
                          {claim.email}
                        </a>
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`inline-block text-[10px] font-extrabold uppercase tracking-widest border rounded-full px-2.5 py-0.5 ${
                            claim.coupon === "SPRING20"
                              ? "bg-green-100 text-green-700 border-green-200"
                              : claim.coupon === "REFER20"
                                ? "bg-violet-100 text-violet-700 border-violet-200"
                                : "bg-stone-100 text-stone-500 border-stone-200"
                          }`}
                        >
                          {claim.coupon}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-muted-foreground text-xs tabular-nums">
                        {formatDate(claim.claimedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="px-6 py-3 border-t border-border bg-stone-50">
            <p className="text-xs text-muted-foreground">
              Showing {claims.length} of {claimCount} claims · Most recent first
            </p>
            {nextOffset !== null && (
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="mt-3 rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {loadingMore ? "Loading…" : "Load older claims"}
              </button>
            )}
          </div>
        </div>

        <p className="text-center text-xs text-muted-foreground pb-4">
          Customer records are restricted to authorized accounts.
        </p>
      </div>
    </div>
  );
}
