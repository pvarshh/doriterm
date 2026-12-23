// User LaunchAgent. No browser lifetime, TCP listener, API tokens or prompt logs.
import { createConnection, createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { HcConnection } from "@doriface/client";
import { z } from "zod";
import { collaborate, empty } from "../src/workspace/chat/collaboration.ts";
import { agentKind } from "../src/workspace/agent-kind.ts";
import { watchAssignments } from "./board-dispatch.mjs";
process.umask(0o077);
const root = join(homedir(), ".dori-teams");
mkdirSync(root, { recursive: true, mode: 0o700 });
chmodSync(root, 0o700);
const socketPath = join(root, "queue.sock");
const corePath = process.env.HC_SOCKET || join(homedir(), ".local/state/herdr-core/default/default.sock");
const db = new DatabaseSync(join(root, "teams.sqlite"));
db.exec(
  "PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS runs(seq INTEGER PRIMARY KEY,team TEXT NOT NULL,id TEXT UNIQUE NOT NULL,stamp INTEGER NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS by_team ON runs(team,seq)",
);
const latest = db.prepare("SELECT * FROM runs WHERE team=? ORDER BY seq DESC LIMIT 1");
function load(key) {
  const row = latest.get(key);
  return row
    ? { data: JSON.parse(row.data), version: row.version, stamp: row.stamp }
    : { data: empty, version: 0, stamp: 0 };
}
function save(key, version, data) {
  const prev = load(key);
  if (prev.version !== version) throw Error("run changed");
  const json = JSON.stringify(data);
  if (data.id === prev.data.id)
    db.prepare("UPDATE runs SET version=?,data=? WHERE id=?").run(version + 1, json, data.id);
  else
    db.prepare("INSERT INTO runs(team,id,stamp,version,data) VALUES(?,?,?,?,?)").run(
      key,
      data.id,
      Date.now(),
      version + 1,
      json,
    );
  return version + 1;
}
// Never auto-replay a prompt after the machine or worker itself restarts.
for (const row of db.prepare("SELECT team FROM runs WHERE json_extract(data,'$.active')=1").all()) {
  const { data, version } = load(row.team);
  save(row.team, version, {
    ...data,
    active: false,
    phase: "Paused",
    pending: {},
    entries: [
      ...data.entries,
      {
        kind: "failure",
        from: "Team",
        to: "You",
        body: "Coordinator restarted. Check outstanding work before sending again.",
      },
    ],
  });
}
async function connect() {
  const socket = createConnection(corePath);
  let fault;
  socket.on("error", (err) => {
    fault = err;
  });
  return HcConnection.open({
    send: (bytes) => socket.write(bytes),
    onData: (fn) => {
      socket.on("data", fn);
      return () => socket.off("data", fn);
    },
    onClose: (fn) => {
      const close = () => fn(fault);
      socket.once("close", close);
      return () => socket.off("close", close);
    },
    close: () => socket.destroy(),
  });
}
const schema = z.object({
  key: z.string().regex(/^dori\.team\.[a-f0-9-]{36}$/),
  op: z.enum(["read", "start", "stop", "index", "captain", "read-captain"]),
  members: z
    .array(
      z.object({
        created: z.number(),
        pid: z.number(),
        foreground: z.number().optional(),
        address: z.string(),
        title: z.string().max(100),
      }),
    )
    .max(100),
  request: z.string().trim().min(1).max(4000).optional(),
  id: z.string().optional(),
  limit: z.number().int().positive().optional(),
});
const locks = new Set();
async function begin({ key, members, request, op }) {
  const captain = op === "captain";
  const storage = captain ? "captain:" + key : key;
  if (!request || members.length < (captain ? 1 : 2) || load(storage).data.active) throw Error("unavailable");
  const c = await connect();
  let occupied = [];
  try {
    const terminals = (await c.call("terminal.list", {})).terminals;
    const team = members.map((m) => {
      const matches = terminals.filter(
        (t) =>
          t.created_ms === m.created &&
          t.pid === m.pid &&
          t.foreground?.pid === m.foreground &&
          t.labels[key] &&
          t.state === "live" &&
          agentKind(t) === "codex",
      );
      if (matches.length !== 1) throw Error("membership changed");
      return { t: matches[0], title: m.title };
    });
    if (
      !captain &&
      team.length !== terminals.filter((t) => t.labels[key] && t.state === "live" && agentKind(t) === "codex").length
    )
      throw Error("missing member");
    const addresses = team.map(({ t }) => t.address);
    if (new Set(addresses).size !== addresses.length || addresses.some((a) => locks.has(a))) throw Error("busy");
    occupied = addresses;
    for (const addr of occupied) locks.add(addr);
    await new Promise((resolve, reject) => {
      let accepted = false;
      const ledger = {
        load: async () => load(storage),
        save: async (version, data) => {
          const result = save(storage, version, {
            ...data,
            title: team[0].t.labels[key],
            roster: team.map(({ t }) => ({ address: t.address, created: t.created_ms, pid: t.pid })),
          });
          accepted = true;
          resolve();
          return result;
        },
      };
      void collaborate(c, key, team, request, ledger, captain)
        .catch(() => {
          if (!accepted) {
            reject(Error("refused"));
            return;
          }
          const { version, data } = load(storage);
          if (data.active) save(storage, version, { ...data, phase: "Paused", active: false, pending: {} });
        })
        .finally(() => {
          c.close();
          for (const addr of occupied) locks.delete(addr);
        });
    });
  } catch (error) {
    c.close();
    for (const addr of occupied) locks.delete(addr);
    throw error;
  }
}
async function handle(raw) {
  const args = schema.parse(JSON.parse(raw));
  const { key, op, id, members } = args;
  if (op === "index") {
    const archive = db
      .prepare(
        "SELECT team,json_extract(data,'$.title') AS title FROM runs WHERE team NOT LIKE 'captain:%' AND seq IN (SELECT MAX(seq) FROM runs GROUP BY team) ORDER BY seq DESC",
      )
      .all();
    return { archive, data: empty, stamp: 0, more: false };
  }
  if (op === "start" || op === "captain") await begin(args);
  const storage = op === "captain" || op === "read-captain" ? "captain:" + key : key;
  if (op === "stop") {
    const { version, data } = load(key);
    if (data.id === id && data.active) save(key, version, { ...data, active: false, phase: "Stopped", pending: {} });
  }
  const { data, stamp } = load(storage);
  const pending = {};
  for (const member of members) {
    const match = data.roster?.find((r) => r.created === member.created && r.pid === member.pid);
    if (match && data.pending[match.address]) pending[member.address] = data.pending[match.address];
  }
  const limit = args.limit ?? 1;
  const rows = db.prepare("SELECT data,stamp FROM runs WHERE team=? ORDER BY seq DESC LIMIT ?").all(storage, limit + 1);
  const entries = rows
    .slice(0, limit)
    .toReversed()
    .flatMap((row) => JSON.parse(row.data).entries.map((e) => Object.assign(e, { at: e.at ?? row.stamp })));
  return { data: { ...data, pending, entries }, stamp, more: rows.length > limit };
}
rmSync(socketPath, { force: true });
createServer((socket) => {
  socket.setTimeout(12000, () => socket.destroy());
  socket.on("error", () => socket.destroy());
  let raw = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    raw += chunk;
    if (raw.length > 131072) {
      socket.destroy();
      return;
    }
    if (!raw.includes("\n")) return;
    socket.pause();
    void handle(raw).then(
      (value) => socket.end(JSON.stringify(value) + "\n"),
      () => socket.end("{}\n"),
    );
  });
}).listen(socketPath);
watchAssignments(connect, load, begin);
