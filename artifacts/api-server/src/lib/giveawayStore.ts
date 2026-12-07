import { randomUUID } from "node:crypto";
import { readState, updateState } from "./durableStore";

export interface GiveawayEntry {
  id: string;
  name: string;
  email: string;
  enteredAt: string;
}

export async function addEntry(name: string, email: string) {
  return updateState<GiveawayEntry[], { ok: boolean; duplicate: boolean; entry?: GiveawayEntry }>("giveaway", [], entries => {
    const normalized = email.trim().toLowerCase();
    if (entries.some(e => e.email.toLowerCase() === normalized)) return { ok: false, duplicate: true };
    const entry: GiveawayEntry = { id: randomUUID(), name: name.trim(), email: normalized, enteredAt: new Date().toISOString() };
    entries.push(entry);
    return { ok: true, duplicate: false, entry };
  });
}
export function getAllEntries(): Promise<GiveawayEntry[]> { return readState("giveaway", []); }
