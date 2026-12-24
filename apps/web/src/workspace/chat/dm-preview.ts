import type { HcConnection } from "@doriface/client";
import { useSyncExternalStore } from "react";
import type { Session } from "../model.ts";

export function historyKey(t: Session) {
  return JSON.stringify([t.address, t.created_ms, t.pid, t.foreground?.pid, t.cwd]);
}

type Preview = { text: string; time: number };

function previewStore() {
  const listeners = new Set<() => void>();
  let items = new Map<string, Preview>();
  return {
    snapshot: () => items,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(key: string, text: string, time: number) {
      const old = items.get(key);
      if ((old?.text === text && old.time === time) || (!old && !text)) return;
      items = new Map(items);
      items.delete(key);
      if (text) items.set(key, { text, time });
      const oldest = items.keys().next();
      if (items.size > 64 && !oldest.done) items.delete(oldest.value);
      for (const listener of listeners) listener();
    },
  };
}

const stores = new WeakMap<HcConnection, ReturnType<typeof previewStore>>();
export function dmPreviews(connection: HcConnection) {
  let store = stores.get(connection);
  if (!store) {
    store = previewStore();
    stores.set(connection, store);
  }
  return store;
}

export function useDMPreviews(connection: HcConnection) {
  const store = dmPreviews(connection);
  return useSyncExternalStore(store.subscribe, store.snapshot);
}
