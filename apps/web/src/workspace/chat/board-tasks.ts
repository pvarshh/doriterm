import type { HcConnection } from "@doriface/client";
import { HcRpcError } from "@doriface/protocol";
import { z } from "zod";
import { runnerHost } from "./runner.ts";

export const stages = ["Backlog", "To do", "In progress", "Done"] as const;
export const taskRecord = z.object({
  id: z.string(),
  title: z.string().min(1).max(240),
  description: z.string().max(16000),
  stage: z.enum(stages),
  owner: z.string(),
  ownerName: z.string(),
  revision: z.number().int(),
  execution: z
    .object({
      key: z.string().uuid(),
      target: z.string(),
      phase: z.string(),
      detail: z.string(),
      finished: z.boolean(),
    })
    .optional(),
});
export type BoardTask = z.infer<typeof taskRecord>;
const document = z.object({ schema: z.literal(1), tasks: z.array(taskRecord) });
function location(connection: HcConnection) {
  const on = runnerHost && runnerHost !== "@local" && connection.hello.core.name !== runnerHost ? runnerHost : null;
  return { name: "factory-task-board", on };
}
export async function readTasks(connection: HcConnection) {
  const { value, version } = await connection.call("doc.get", location(connection));
  return { version, tasks: value === null ? [] : document.parse(value).tasks };
}
export async function saveTask(connection: HcConnection, draft: BoardTask, attempt = 0): ReturnType<typeof readTasks> {
  let next = taskRecord.parse({ ...draft, title: draft.title.trim(), revision: draft.revision + 1 });
  const { tasks, version } = await readTasks(connection);
  const prior = tasks.find((t) => t.id === next.id);
  if (prior && JSON.stringify(prior) === JSON.stringify(next)) return { tasks, version };
  if ((prior?.revision ?? 0) !== draft.revision)
    throw Error("Another device changed this task. Reopen it to edit the latest version.");
  if (
    prior?.execution &&
    !prior.execution.finished &&
    (next.owner !== prior.owner ||
      next.stage !== prior.stage ||
      next.title !== prior.title ||
      next.description !== prior.description)
  )
    throw Error("This assignment is running. Stop it in the team before changing the task.");
  if (next.owner && next.owner !== prior?.owner) {
    const target =
      next.owner.includes("/") || next.owner.startsWith("dori.team.")
        ? next.owner
        : connection.hello.core.name + "/" + next.owner;
    next = {
      ...next,
      stage: "In progress",
      execution: {
        key: crypto.randomUUID(),
        target,
        phase: "Queued",
        detail: "",
        finished: false,
      },
    };
  } else if (!next.owner) {
    delete next.execution;
  }
  const updated = prior ? tasks.map((t) => (t.id === next.id ? next : t)) : [...tasks, next];
  try {
    const result = await connection.call("doc.set", {
      ...location(connection),
      version,
      value: {
        schema: 1,
        tasks: updated.map(({ execution, ...fields }) => (execution ? { ...fields, execution } : fields)),
      },
    });
    return { tasks: updated, version: result.version };
  } catch (e) {
    if (!(e instanceof HcRpcError && e.kind === "conflict" && attempt < 3)) throw e;
    return saveTask(connection, draft, attempt + 1);
  }
}
