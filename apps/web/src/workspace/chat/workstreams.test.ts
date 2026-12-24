import { expect, test } from "bun:test";
import { activeTeamSize, assignmentStreams } from "./workstreams.ts";
import type { Thread } from "./collaboration.ts";

test("only in-flight deliveries on the current request count toward concurrency", () => {
  const run: Thread = {
    id: "run",
    active: true,
    phase: "Working",
    entries: [],
    pending: { one: "Working", two: "Review", three: "Waiting" },
  };
  expect(activeTeamSize(run, true)).toBe(2);
  expect(activeTeamSize(run, false)).toBe(0);
  expect(activeTeamSize({ ...run, active: false }, true)).toBe(0);
});
test("workstreams link both participants and stop at the request boundary", () => {
  const entries: Thread["entries"] = [
    { from: "Team", to: "A", kind: "assignment", body: "Inspect" },
    { from: "Team", to: "B", kind: "assignment", body: "Verify" },
    { from: "A", to: "B", kind: "review", body: "Ready" },
    { from: "B", to: "Team", kind: "report", body: "Checked" },
    { from: "You", to: "Team", kind: "request", body: "Next" },
  ];
  expect(assignmentStreams(entries, 0, 4).map((s) => s.events)).toEqual([[2], [2, 3]]);
  expect(assignmentStreams(entries, 4, 5)).toEqual([]);
});
