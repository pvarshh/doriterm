import type { HcConnection } from "@doriface/client";

// Local, transient diagnostics. Never retain message content or send timing data.
type Sample = { title: string; ms: number; commitMs: number; cached: boolean; replyVisible: boolean };
const recent = new WeakMap<HcConnection, Sample[]>();
let pending: { connection: HcConnection; id: string; title: string; start: number } | undefined;

export function beginOpen(connection: HcConnection, id: string, title: string) {
  pending = { connection, id, title, start: performance.now() };
}

function hasVisibleReply(feed: HTMLElement) {
  const bounds = feed.getBoundingClientRect();
  for (const article of feed.querySelectorAll("article.chat-other")) {
    const box = article.getBoundingClientRect();
    if (box.bottom <= bounds.top || box.top >= bounds.bottom) continue;
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.textContent?.trim() || text.parentElement?.closest(".chat-by,button,.dm-unread-divider")) continue;
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        if (line.width > 0 && line.height > 0 && line.top >= bounds.top && line.bottom <= bounds.bottom) return true;
      }
    }
  }
  return false;
}

export function afterMessages(connection: HcConnection, id: string, cached: boolean, feed: HTMLElement | null) {
  const attempt = pending;
  if (!attempt || attempt.id !== id || attempt.connection !== connection) return;
  const commitMs = Math.round(performance.now() - attempt.start);
  // The first frame schedules paint. The next frame bounds when messages became visible.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (pending !== attempt) return;
      pending = undefined;
      if (document.hidden || !feed?.isConnected) return;
      const sample = {
        title: attempt.title,
        ms: Math.round(performance.now() - attempt.start),
        commitMs,
        cached,
        replyVisible: hasVisibleReply(feed),
      };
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
