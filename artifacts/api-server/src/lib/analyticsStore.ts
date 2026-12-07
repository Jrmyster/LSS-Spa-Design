import { readState, updateState } from "./durableStore";
interface AnalyticsData { visits: number; bookingClicks: number; }
const initial: AnalyticsData = { visits: 0, bookingClicks: 0 };
export function incrementVisits() {
  return updateState("analytics", initial, data => { data.visits += 1; return data; });
}
export function incrementBookingClicks() {
  return updateState("analytics", initial, data => { data.bookingClicks += 1; return data; });
}
export async function getStats() {
  const data = await readState("analytics", initial);
  return { ...data, conversionRate: data.visits > 0 ? ((data.bookingClicks / data.visits) * 100).toFixed(1) : "0.0" };
}
