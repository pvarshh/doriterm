import type { HcConnection } from "@doriface/client";
import { z } from "zod";
import { runnerHost } from "./runner.ts";

const entries = z.record(z.string(), z.string().nullable());
function location(connection: HcConnection) {
  const on = runnerHost && runnerHost !== "@local" && connection.hello.core.name !== runnerHost ? runnerHost : null;
  return { name: "factory-team-directory", on };
}

export async function readDirectory(connection: HcConnection) {
  const { value, version } = await connection.call("doc.get", location(connection));
  return { version, names: entries.parse(value ?? {}) };
}

// Keep archived run titles and deletions independent of the lifetime of member terminals.
export async function updateDirectory(connection: HcConnection, key: string, name: string | null) {
  const { names, version } = await readDirectory(connection);
  const value = { ...names, [key]: name };
  await connection.call("doc.set", { ...location(connection), version, value });
  return value;
}
