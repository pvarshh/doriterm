import type { Thread } from "./collaboration.ts";

export function activeTeamSize(run: Thread | undefined, latestRequest: boolean) {
  if (!latestRequest || !run?.active) return 0;
  return Object.values(run.pending).filter((step) => step && step !== "Waiting").length;
}

export function assignmentStreams(entries: Thread["entries"], start: number, end: number) {
  const streams: { owner: string; task: string; index: number; events: number[] }[] = [];
  const byOwner = new Map<string, number[]>();
  for (let i = start; i < end; i++) {
    const line = entries[i];
    if (!line) continue;
    if (line.kind === "assignment") {
      const events: number[] = [];
      streams.push({ owner: line.to, task: line.body, index: i, events });
      byOwner.set(line.to, events);
    } else {
      byOwner.get(line.from)?.push(i);
      if (line.to !== line.from) byOwner.get(line.to)?.push(i);
    }
  }
  return streams;
}
