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
  const input = new TextEncoder().encode(JSON.stringify({ key, op, members: ids, ...options }));
  const local = runnerHost === "@local" || c.hello.core.name === runnerHost;
  const result = await c.call("machine.exec", {
    argv: ["python3", "-I", "-c", bridge],
    input: btoa(Array.from(input, (n) => String.fromCharCode(n)).join("")),
    timeout: 10,
    ...(local ? {} : { on: runnerHost }),
  });
  if (result.code !== 0 || !result.stdout) throw Error("Team service unavailable");
  return reply.parse(
    JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(result.stdout), (char) => char.charCodeAt(0)))),
  );
}
