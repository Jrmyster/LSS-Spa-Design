import { useEffect } from "react";
import { BOOKING_URL, PREVIEW_MODE } from "@/lib/content";

async function post(path: string) {
  try {
    await fetch(`/api${path}`, { method: "POST" });
  } catch {
    // fire-and-forget — never block the user interaction
  }
}

/** Call once at app mount to count the page visit. */
export function usePageTracking() {
  useEffect(() => {
    if (PREVIEW_MODE) return;
    post("/analytics/visit");

    function handleClick(e: MouseEvent) {
      const target = (e.target as HTMLElement).closest("a");
      if (target?.href?.startsWith(BOOKING_URL)) {
        post("/analytics/booking-click");
      }
    }

    document.addEventListener("click", handleClick, { capture: true });
    return () => document.removeEventListener("click", handleClick, { capture: true });
  }, []);
}
