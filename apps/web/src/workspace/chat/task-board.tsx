import { IssueBoard } from "./issue-board.tsx";
import type { HcConnection } from "@doriface/client";
import {
  Circle,
  CircleCheck,
  CircleDot,
  CirclePause,
  ArrowLeft,
  Columns3,
  List,
  Search,
  SlidersHorizontal,
  ChevronDown,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Session } from "../model.ts";
import { readThread, type Thread } from "./collaboration.ts";
import { Avatar, type Persona } from "./persona.tsx";
import { runnerHost, teamRPC } from "./runner.ts";

const lanes = [
  ["In progress", CircleDot],
  ["Needs attention", CirclePause],
  ["Answered", CircleCheck],
  ["Idle", Circle],
] as const;
type Lane = (typeof lanes)[number][0];
type Agent = { t: Session; title: string; face: Persona; task: string; status: string };
type Card = { key: string; lane: Lane; body: ReactNode };

export function useBoardView() {
  const [activity, showActivity] = useState(false);
  const [scope, filter] = useState("All");
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  return { activity, showActivity, scope, filter, layout, setLayout, query, setQuery, owner, setOwner };
}

export function TaskBoard({
  view,
  agents,
  connection,
  back,
  restoredTask,
  openHandoffs,
  open,
}: {
  view: ReturnType<typeof useBoardView>;
  agents: Agent[];
  connection: HcConnection;
  back: (() => void) | undefined;
  restoredTask: string | undefined;
  openHandoffs: (key: string, taskId: string) => boolean;
  open: (session: Session) => void;
}) {
  const { activity, showActivity, scope, filter, layout, setLayout, query, setQuery, owner, setOwner } = view;
  const matches = (...parts: string[]) => parts.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const groups = new Map<string, string>();
  for (const { t } of agents)
    for (const [id, name] of Object.entries(t.labels)) {
      if (id.startsWith("dori.team.") && name) groups.set(id, name);
    }
  const owners = new Map<string, string>();
  for (const { t, face, title } of agents) {
    owners.set(t.address, title && title !== face.name ? face.name + " · " + title : face.name);
  }
  for (const [id, name] of groups) owners.set(id, "#" + name);
  const keys = JSON.stringify([...groups.keys()].toSorted());
  const [teams, setTeams] = useState<Record<string, Thread | null>>({});
  useEffect(() => {
    const ids: string[] = JSON.parse(keys);
    if (!activity || !ids.length) return;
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
  }, [connection, keys, activity]);

  const cards: Card[] = [];
  if (activity && scope !== "Teams")
    for (const { t, title, task, face, status } of agents) {
      if ((owner && owner !== t.address) || !matches(task, title, face.name)) continue;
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
            <strong>{task}</strong>
            <span className="board-owner">
              {title !== face.name && <span className="board-project">{title}</span>}
              <Avatar face={face} size={16} />
              {face.name}
              {lane === "Needs attention" && <em>{status}</em>}
            </span>
          </button>
        ),
      });
    }
  if (activity && scope !== "Agents")
    for (const [id, name] of groups) {
      const run = teams[id];
      if (run === undefined) continue;
      const entries = run?.entries ?? [];
      const from = entries.findLastIndex((entry) => entry.kind === "request");
      const request = entries[from];
      const brief = request?.body.trim();
      const headline = brief?.split(/(?<=[.!?])\s|\n/u, 1)[0];
      const split = entries.slice(from + 1).filter((entry) => entry.kind === "assignment");
      const members = agents.filter(({ t }) => t.labels[id]);
      if (
        (owner && !members.some(({ t }) => t.address === owner)) ||
        !matches(
          name,
          request?.body || "",
          ...members.map((m) => m.face.name),
          ...split.map((e) => e.to + " " + e.body),
        )
      )
        continue;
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
              <strong>{headline || (run ? "No current request" : "Team status unavailable")}</strong>
              <span className="board-owner">
                <span className="board-project">#{name}</span>
                {split.length ? `${split.length} assignments` : run?.phase || "Members"}
                <ChevronDown size={13} />
              </span>
            </summary>
            {brief && brief !== headline && <p>{brief}</p>}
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
    <main className="task-board" aria-label="Task board" data-layout={layout}>
      <div className="board-top">
        {back && (
          <button type="button" aria-label="Back to workspace" onClick={back}>
            <ArrowLeft size={18} />
          </button>
        )}
        <Columns3 size={19} />
        <h1>Task board</h1>
        <div className="board-layout" role="group" aria-label="Layout">
          <button
            type="button"
            aria-label="Board view"
            aria-pressed={layout === "board"}
            onClick={() => setLayout("board")}
          >
            <Columns3 size={16} />
          </button>
          <button
            type="button"
            aria-label="List view"
            aria-pressed={layout === "list"}
            onClick={() => setLayout("list")}
          >
            <List size={16} />
          </button>
        </div>
      </div>
      <div className="board-tools">
        <div className="board-scope" role="group" aria-label="Board content">
          <button
            type="button"
            aria-pressed={!activity}
            onClick={() => {
              showActivity(false);
              setOwner("");
            }}
          >
            Tasks
          </button>
          <button
            type="button"
            aria-pressed={activity}
            onClick={() => {
              showActivity(true);
              setOwner("");
            }}
          >
            Session activity
          </button>
        </div>
        {activity && (
          <div className="board-scope" role="group" aria-label="Show activity">
            {["All", "Agents", "Teams"].map((s) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => filter(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <label className="board-filter">
          <SlidersHorizontal size={14} />
          <select aria-label="Filter by assignee" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">All assignees</option>
            {[...owners]
              .filter(([id]) => !activity || !groups.has(id))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <label className="board-search">
          <Search size={14} />
          <input
            type="search"
            placeholder="Find task…"
            aria-label="Find task"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {activity && scope !== "Agents" && [...groups.keys()].some((id) => teams[id] === undefined) && (
        <p role="status">Loading team activity…</p>
      )}
      {activity ? (
        <div className="board-lanes">
          {lanes.map(([lane, Icon]) => {
            const rows = cards.filter((card) => card.lane === lane);
            return (
              <section key={lane} aria-label={lane}>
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
              </section>
            );
          })}
        </div>
      ) : (
        <IssueBoard
          restoredTask={restoredTask}
          openHandoffs={openHandoffs}
          key={connection.hello.core.name}
          connection={connection}
          owners={owners}
          query={query}
          owner={owner}
        />
      )}
    </main>
  );
}
