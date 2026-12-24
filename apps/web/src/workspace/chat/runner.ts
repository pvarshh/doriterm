import { z } from "zod";
import type { HcConnection } from "@doriface/client";
import { thread, type Member } from "./collaboration.ts";
export const runnerHost = String(import.meta.env["VITE_TEAM_HOST"] ?? "");
const reply = z.object({
  archive: z.array(z.object({ team: z.string(), title: z.string() })).optional(),
  data: thread,
  more: z.boolean(),
  stamp: z.number(),
});
const bridge = `import os,socket,sys
with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
 client.settimeout(8)
 client.connect(os.path.expanduser('~/.dori-teams/queue.sock'))
 client.sendall(sys.stdin.buffer.read()+b'\\n')
 sys.stdout.buffer.write(client.makefile('rb').readline())
`;
// The endpoint is reachable only with the existing paired machine.exec capability.
// Never put the request or the conversation in a shell command or process arguments.
export async function teamRPC(
  c: HcConnection,
  key: string,
  op: "start" | "read" | "stop" | "index" | "captain" | "read-captain",
  members: Member[],
  options: { request?: string; id?: string; limit?: number } = {},
) {
  const ids = members.map(({ t, title }) => ({
    created: t.created_ms,
    pid: t.pid,
    foreground: t.foreground?.pid,
    title: title.slice(0, 100),
    address: t.address,
  }));
  return reply.parse(await queueCall(c, runnerHost, { key, op, members: ids, ...options }));
}

async function queueCall(c: HcConnection, host: string, args: unknown): Promise<unknown> {
  const input = new TextEncoder().encode(JSON.stringify(args));
  const local = host === "@local" || c.hello.core.name === host;
  const result = await c.call("machine.exec", {
    argv: ["python3", "-I", "-c", bridge],
    input: btoa(Array.from(input, (n) => String.fromCharCode(n)).join("")),
    timeout: 10,
    ...(local ? {} : { on: host }),
  });
  if (result.code !== 0 || !result.stdout) throw Error("Team service unavailable");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(result.stdout), (n) => n.charCodeAt(0))));
}
const evidence = z.object({
  runs: z.array(z.object({ id: z.string(), stamp: z.number(), title: z.string() })),
  graph: z
    .object({
      id: z.string(),
      request: z.string(),
      answer: z.string(),
      agents: z.array(
        z.object({
          name: z.string().optional(),
          work: z.array(z.string()),
          reason: z.string(),
          finding: z.string(),
          receipts: z.array(z.string()),
          sources: z.array(z.string()),
        }),
      ),
    })
    .nullable(),
});
export type Evidence = z.infer<typeof evidence>;
export async function teamEvidence(c: HcConnection, key: string, id: string | undefined, memberHosts: string[]) {
  const configured = String(import.meta.env["VITE_EVIDENCE_HOST"] || runnerHost);
  const hosts = configured ? [configured] : [...new Set([...memberHosts, "@local"])];
  const results = await Promise.allSettled(
    hosts.map(async (host) => {
      return evidence.parse(await queueCall(c, host, { key, op: "evidence", members: [], id }));
    }),
  );
  const reachable = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const result = reachable.find((r) => r.runs.length) ?? reachable[0];
  if (result) return result;
  throw Error("Team runner is unavailable");
}
