import { join } from "node:path";
import { hcOn } from "./machine-switch.ts";
export function startChat(core: "host" | "machine", labels: string[] = []) {
  const out: unknown = JSON.parse(
    hcOn(core, [
      "run",
      "--bg",
      "--name",
      "mobile-layout",
      ...labels.flatMap((label) => ["--label", label]),
      "--",
      "python3",
      join(import.meta.dirname, "chat-fixture.py"),
    ]),
  );
  if (!out || typeof out !== "object" || !("address" in out)) throw Error("No terminal");
  return String(out.address);
}
