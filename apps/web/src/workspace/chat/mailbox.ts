import { z } from "zod";
import { useCallback, useSyncExternalStore } from "react";

import { browserStorage } from "../../storage/guarded.ts";

const message = z.object({
  id: z.string(),
  title: z.string(),
  text: z.string(),
  time: z.number(),
  channel: z.string().optional(),
  agents: z.boolean().optional(),
  receipt: z.string().optional(),
  messageTime: z.number().optional(),
});
export type MailItem = z.infer<typeof message>;
export type Destination = Omit<MailItem, "text" | "time" | "receipt">;
type Folder = "draft" | "sent";
interface Mailbox {
  drafts: MailItem[];
  sent: MailItem[];
}
const cache = new Map<string, Mailbox>();
const prefix = (core: string) => "factory.mailbox." + encodeURIComponent(core) + ":";

function read(core: string): Mailbox {
  const previous = cache.get(core);
  if (previous) return previous;
  const box: Mailbox = { drafts: [], sent: [] };
  const start = prefix(core);
  try {
    const storage = browserStorage("localStorage");
    for (let i = 0; i < (storage.length ?? 0); i++) {
      const name = storage.key?.(i);
      if (!name?.startsWith(start)) continue;
      const folder = name.slice(start.length).split(":")[0];
      if (folder !== "draft" && folder !== "sent") continue;
      try {
        const item = message.parse(JSON.parse(storage.getItem(name) ?? "null"));
        (folder === "draft" ? box.drafts : box.sent).push(item);
      } catch {
        /* Ignore only the damaged entry. */
      }
    }
  } catch {
    /* Storage can be disabled in a local window. */
  }
  box.drafts.sort((a, b) => b.time - a.time);
  box.sent.sort((a, b) => b.time - a.time);
  cache.set(core, box);
  return box;
}
// Each core shares one storage listener so a cross-window edit reloads the mailbox once.
const subscribers = new Map<string, Set<() => void>>();
function subscribe(core: string, cb: () => void) {
  let listeners = subscribers.get(core);
  if (!listeners) {
    listeners = new Set();
    subscribers.set(core, listeners);
  }
  if (subscribers.size === 1 && !listeners.size) window.addEventListener("storage", reload);
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (!listeners.size) subscribers.delete(core);
    if (!subscribers.size) window.removeEventListener("storage", reload);
  };
}

function reload(event: StorageEvent) {
  for (const [core, listeners] of subscribers) {
    if (event.key !== null && !event.key.startsWith(prefix(core))) continue;
    cache.delete(core);
    for (const listener of listeners) listener();
  }
}

export function useDraftText(core: string, id: string) {
  return useSyncExternalStore(
    useCallback((cb: () => void) => subscribe(core, cb), [core]),
    () => read(core).drafts.find((item) => item.id === id)?.text ?? "",
  );
}
export function useMailbox(core: string) {
  return useSyncExternalStore(
    useCallback((cb: () => void) => subscribe(core, cb), [core]),
    () => read(core),
  );
}
export function writeMail(core: string, destination: Destination, text: string, folder: Folder, expected?: string) {
  const previous = read(core);
  const current = previous.drafts.find((item) => item.id === destination.id);
  const clear = expected === undefined || current?.text === expected;
  const item = { ...destination, text, time: Date.now(), receipt: folder === "sent" ? crypto.randomUUID() : undefined };
  const drafts = clear ? previous.drafts.filter((row) => row.id !== destination.id) : previous.drafts;
  const sent = folder === "sent" ? [item, ...previous.sent] : previous.sent;
  const box = {
    drafts: folder === "draft" && text ? [item, ...drafts] : drafts,
    sent: sent.slice(0, 100),
  };
  const start = prefix(core);
  try {
    const storage = browserStorage("localStorage");
    const draftKey = start + "draft:" + destination.id;
    if (folder === "draft" && text) storage.setItem(draftKey, JSON.stringify(item));
    else if (clear) storage.removeItem(draftKey);
    if (folder === "sent") {
      storage.setItem(start + "sent:" + item.receipt, JSON.stringify(item));
      for (const old of sent.slice(100)) storage.removeItem(start + "sent:" + old.receipt);
    }
  } catch {
    /* Keep this window usable when storage is unavailable. */
  }
  cache.set(core, box);
  for (const listener of subscribers.get(core) ?? []) listener();
}

export function appendDraft(core: string, destination: Destination, text: string) {
  const current = read(core).drafts.find((item) => item.id === destination.id)?.text;
  writeMail(core, destination, current ? current + "\n" + text : text, "draft");
}
