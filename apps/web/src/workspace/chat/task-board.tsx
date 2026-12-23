import type { HcConnection } from "@doriface/client";
import { Dialog } from "@doriface/ui";
import { Circle, CircleCheck, CircleDot, CirclePause, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Session } from "../model.ts";
import { readThread, type Thread } from "./collaboration.ts";
import { Avatar, type Persona } from "./persona.tsx";
import { runnerHost, teamRPC } from "./runner.ts";
import "./task-board.css";

const lanes = [
  ["In progress", CircleDot],
  ["Needs attention", CirclePause],
  ["Answered", CircleCheck],
  ["Idle", Circle],
] as const;
type Lane = (typeof lanes)[number][0];
type Agent = { t: Session; title: string; face: Persona; task: string; status: string };
type Card = { key: string; lane: Lane; body: ReactNode };

export function TaskBoard({
  agents,
  connection,
  close,
  open,
}: {
  agents: Agent[];
  connection: HcConnection;
  close: () => void;
  open: (session: Session) => void;
}) {
  const [scope, filter] = useState("All");
  const groups = new Map<string, string>();
  for (const { t } of agents)
    for (const [id, name] of Object.entries(t.labels)) {
      if (id.startsWith("dori.team.") && name) groups.set(id, name);
    }
  const keys = JSON.stringify([...groups.keys()].sort());
  const [teams, setTeams] = useState<Record<string, Thread | null>>({});
  useEffect(() => {
    const ids: string[] = JSON.parse(keys);
    if (!ids.length) return;
    let disposed = false;
    let timer = 0;
    async function refresh() {
      const results = await Promise.all(
        ids.map(async (id) => {
          try {
            const result = runnerHost
              ? await teamRPC(connection, id, "read", [], { limit: 1 })
              : await readThread(connection, id);
            return [id, result.data] as const;
          } catch {
            return [id, null] as const;
          }
        }),
      );
      if (disposed) return;
      setTeams(Object.fromEntries(results));
      timer = window.setTimeout(() => void refresh(), document.hidden ? 30000 : 5000);
    }
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [connection, keys]);

  const cards: Card[] = [];
  if (scope !== "Teams")
    for (const { t, title, task, face, status } of agents) {
      const lane =
        status === "Working"
          ? "In progress"
          : status === "Ready"
            ? "Idle"
            : status === "Replied"
              ? "Answered"
              : "Needs attention";
      cards.push({
        key: t.address,
        lane,
        body: (
          <button className="board-agent" type="button" onClick={() => open(t)}>
            <small>{title}</small>
            <strong>{task}</strong>
            <span className="board-owner">
              <Avatar face={face} size={18} />
              {face.name}
              {lane === "Needs attention" && <em>{status}</em>}
            </span>
          </button>
        ),
      });
    }
  if (scope !== "Agents")
    for (const [id, name] of groups) {
      const run = teams[id];
      if (run === undefined) continue;
      const entries = run?.entries ?? [];
      const from = entries.findLastIndex((entry) => entry.kind === "request");
      const request = entries[from];
      const split = entries.slice(from + 1).filter((entry) => entry.kind === "assignment");
      const lane = !run
        ? "Needs attention"
        : run.active
          ? "In progress"
          : !request
            ? "Idle"
            : run.phase === "Done" || entries.at(-1)?.kind === "answer"
              ? "Answered"
              : "Needs attention";
      cards.push({
        key: id,
        lane,
        body: (
          <details className="board-team">
            <summary>
              <small>#{name}</small>
              <strong>{request?.body || (run ? "No current request" : "Team status unavailable")}</strong>
              <span className="board-owner">
                {run?.phase || "Team"} · {split.length ? `${split.length} assignments` : "Members"}
              </span>
            </summary>
            {split.length ? (
              split.map((entry, i) => (
                <p key={i}>
                  <b>{entry.to}</b>
                  {entry.body}
                </p>
              ))
            ) : (
              <p>
                {agents
                  .filter(({ t }) => t.labels[id])
                  .map((agent) => agent.title)
                  .join(", ")}
              </p>
            )}
          </details>
        ),
      });
    }
  return (
    <Dialog
      title="Task board"
      className="profile-dialog task-board"
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <button className="profile-close" type="button" aria-label="Close board" onClick={close}>
        <X size={18} />
      </button>
      <div className="board-scope" role="group" aria-label="Show tasks">
        {["All", "Agents", "Teams"].map((s) => (
          <button key={s} type="button" aria-pressed={scope === s} onClick={() => filter(s)}>
            {s}
          </button>
        ))}
      </div>
      {scope !== "Agents" && [...groups.keys()].some((id) => teams[id] === undefined) && (
        <p role="status">Loading team activity…</p>
      )}
      <div className="board-lanes">
        {lanes.map(([lane, Icon]) => {
          const rows = cards.filter((card) => card.lane === lane);
          return (
            <section key={lane}>
              <h3>
                <Icon size={15} />
                {lane}
                <small>{rows.length}</small>
              </h3>
              {rows.map((card) => (
                <div className="board-card" key={card.key}>
                  {card.body}
                </div>
              ))}
              {!rows.length && <p className="board-empty">No tasks</p>}
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
