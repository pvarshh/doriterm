import type { HcConnection } from "@doriface/client";
import { z } from "zod";
import { agentKind } from "../agent-kind.ts";
import { machineOf, type Session } from "../model.ts";
import program from "./history.py?raw";

const message = z.object({
  role: z.enum(["assistant", "user"]),
  text: z.string(),
  time: z.string(),
  images: z.array(z.object({ part: z.number().int().nonnegative(), small: z.boolean() })).optional(),
});
export type Message = z.infer<typeof message>;
const snapshot = z.union([
  z.object({ unchanged: z.literal(true) }),
  z.object({ version: z.string(), messages: z.array(message), before: z.string().optional() }),
  z.null(),
]);

// The command is fixed. All session fields are separate arguments, never shell source.
async function readRollout(
  connection: HcConnection,
  terminal: Session,
  known: string,
  marker: string,
  image: string[] = [],
): Promise<unknown> {
  const on = machineOf(terminal.address);
  const result = await connection.call("machine.exec", {
    argv: [
      "python3",
      "-I",
      "-c",
      program,
      terminal.title ?? "",
      terminal.cwd,
      String(terminal.created_ms),
      known,
      String(terminal.pid ?? terminal.foreground?.pid ?? 0),
      marker,
      ...image,
    ],
    timeout: 6,
    ...(on === undefined ? {} : { on }),
  });
  if (result.code !== 0 || !result.stdout) return null;
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(result.stdout), (c) => c.charCodeAt(0))));
}

export async function transcript(connection: HcConnection, terminal: Session, known: string, marker = "") {
  return snapshot.parse(await readRollout(connection, terminal, known, marker));
}

export async function latestMessage(connection: HcConnection, terminal: Session) {
  const result = snapshot.parse(await readRollout(connection, terminal, "", "", ["", "", "", "preview"]));
  return result && "messages" in result ? result.messages.at(-1) : undefined;
}

export async function earlierTranscript(connection: HcConnection, terminal: Session, before: string) {
  const result = snapshot.parse(await readRollout(connection, terminal, "", "", ["", "", before]));
  if (!result || "unchanged" in result) throw Error("Earlier messages unavailable");
  return result;
}

export async function attachmentPreview(
  connection: HcConnection,
  terminal: Session,
  time: string,
  part: number,
  before = "",
) {
  const src = await readRollout(connection, terminal, "", "", [time, String(part), before]);
  if (typeof src !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(src))
    throw Error("Image unavailable");
  return src;
}

export function currentCodex(previous: Session, current: Session): boolean {
  return (
    current.state === "live" &&
    previous.created_ms === current.created_ms &&
    current.pid === previous.pid &&
    current.foreground?.pid === previous.foreground?.pid &&
    current.offline !== true &&
    agentKind(current) === "codex" &&
    current.status?.state !== "blocked" &&
    current.status?.state !== "error"
  );
}

export function segments(text: string) {
  const parts: { diff: boolean; text: string }[] = [];
  let offset = 0;
  for (const match of text.matchAll(/^```(?:diff|patch)[^\n]*\n([\s\S]*?)^```[ \t]*$/gm)) {
    const prefix = text.slice(offset, match.index).trim();
    if (prefix) parts.push({ diff: false, text: prefix });
    parts.push({ diff: true, text: (match[1] ?? "").trimEnd() });
    offset = match.index + match[0].length;
  }
  const rest = text.slice(offset).trim();
  if (rest) parts.push({ diff: false, text: rest });
  return parts;
}
