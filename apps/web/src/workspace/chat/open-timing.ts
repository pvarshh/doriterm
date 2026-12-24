import type { HcConnection } from "@doriface/client";

// Local, transient diagnostics. Never retain message content or send timing data.
type Sample = { title: string; ms: number; commitMs: number; cached: boolean };
const recent = new WeakMap<HcConnection, Sample[]>();
let pending: { connection: HcConnection; id: string; title: string; start: number } | undefined;

export function beginOpen(connection: HcConnection, id: string, title: string) {
  pending = { connection, id, title, start: performance.now() };
}

export function afterMessages(connection: HcConnection, id: string, cached: boolean) {
  const attempt = pending;
  if (!attempt || attempt.id !== id || attempt.connection !== connection) return;
  const commitMs = Math.round(performance.now() - attempt.start);
  // The first frame schedules paint. The next frame bounds when messages became visible.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (pending !== attempt) return;
      pending = undefined;
      if (document.hidden) return;
      const sample = { title: attempt.title, ms: Math.round(performance.now() - attempt.start), commitMs, cached };
      recent.set(connection, [sample, ...recentOpens(connection)].slice(0, 6));
    });
  });
  return () => {
    cancelAnimationFrame(frame);
  };
}

export function recentOpens(connection: HcConnection) {
  return recent.get(connection) ?? [];
}
