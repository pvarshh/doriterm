import type { HcConnection } from "@doriface/client";
import { Dialog } from "@doriface/ui";
import {
  Box,
  Cloud,
  Layers,
  PanelsTopLeft,
  ShoppingBag,
  Command,
  Terminal,
  Braces,
  ChevronRight,
  Users,
  ArrowUp,
  Square,
  ArrowLeft,
  Check,
  Network,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { collaborate, readThread, stopTeam, type Thread } from "./collaboration.ts";
import { teamRPC, runnerHost } from "./runner.ts";
import { Avatar, type Persona } from "./persona.tsx";
import type { Session } from "../workspace/model.ts";

type Agent = { t: Session; title: string; face: Persona; status: string };
const prefix = "dori.team.";
function memberships(agents: Agent[]) {
  const groups = new Map<string, string>();
  for (const { t } of agents)
    for (const [key, name] of Object.entries(t.labels)) if (key.startsWith(prefix) && name) groups.set(key, name);
  return [...groups].toSorted((a, b) => a[1].localeCompare(b[1]));
}

function Mark({ agent }: { agent: Agent }) {
  const name = agent.title.toLowerCase();
  const Icon = name.includes("sandbox")
    ? Box
    : name.includes("workspace")
      ? PanelsTopLeft
      : name.includes("byoc")
        ? Cloud
        : name.includes("store")
          ? ShoppingBag
          : name.includes("internal")
            ? Command
            : ([Layers, Braces, Terminal, Box, Command, Cloud][agent.face.index % 6] ?? Terminal);
  return <Icon aria-hidden size={19} strokeWidth={1.65} />;
}
export function Teams({
  agents,
  connection,
  open,
}: {
  agents: Agent[];
  connection: HcConnection;
  open: (address: string) => void;
}) {
  const [visible, show] = useState(false);
  const [key, select] = useState("");
  const [editing, edit] = useState(false);
  const [name, rename] = useState("");
  const [chosen, pick] = useState<string[]>([]);
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const [page, turn] = useState(0);
  const [archive, setArchive] = useState<[string, string][]>([]);
  useEffect(() => {
    if (!runnerHost || !visible) return;
    let dead = false;
    void teamRPC(connection, prefix + "00000000-0000-0000-0000-000000000000", "index", [])
      .then((result) => {
        if (!dead) setArchive((result.archive ?? []).map((row) => [row.team, row.title]));
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [connection, visible]);
  const groups = memberships(agents);
  const archived = archive.filter(([id]) => !groups.some(([live]) => live === id));
  const past = archived.some(([id]) => id === key);
  groups.push(...archived);
  const team = groups.find(([id]) => id === key);
  const members = agents
    .filter(({ t }) => !team || t.labels[key])
    .toSorted((a, b) => a.t.address.localeCompare(b.t.address));
  const current = Math.min(page, Math.max(0, Math.ceil(members.length / 6) - 1));
  const nodes = members.slice(current * 6, current * 6 + 6);
  const [view, setView] = useState<{ key: string; data: Thread }>();
  const [draft, setDraft] = useState("");
  const [posting, post] = useState(false);
  const [issue, warn] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const selected = team?.[0];
  const [expanded, expand] = useState(false);
  const [limit, showRuns] = useState(1);
  const [more, older] = useState(false);
  const [map, setMap] = useState(false);
  const roster = useRef(members);
  useEffect(() => {
    roster.current = members;
  }, [members]);
  const run = view?.key === selected ? view?.data : undefined;
  const active = posting || run?.active;
  const count = run?.entries.length;
  useEffect(() => {
    if (!visible || !selected) return;
    let dead = false;
    let timer = 0;
    async function refresh() {
      try {
        const result = runnerHost
          ? await teamRPC(connection, selected ?? "", "read", roster.current, { limit })
          : await readThread(connection, selected ?? "");
        if (!dead) {
          warn((old) => (old.startsWith("Team unavailable") ? "" : old));
          setView({ key: selected ?? "", data: result.data });
          older("more" in result && result.more === true);
        }
      } catch {
        if (!dead) warn("Team unavailable. Reopen to reconnect.");
      } finally {
        if (!dead) timer = window.setTimeout(() => void refresh(), document.hidden ? 12000 : 1500);
      }
    }
    void refresh();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [connection, visible, selected, limit]);
  useEffect(() => {
    if (feed.current && !expanded) feed.current.scrollTop = feed.current.scrollHeight;
  }, [count, visible, selected, expanded]);
  function switchTo(id: string) {
    select(id);
    showRuns(1);
    older(false);
    expand(false);
    setMap(false);
    turn(0);
    warn("");
    setDraft("");
    setView(undefined);
  }
  async function send() {
    if (!selected || !draft.trim() || active || !run) return;
    const text = draft.trim();
    post(true);
    warn("");
    setDraft("");
    try {
      if (runnerHost) {
        const result = await teamRPC(connection, selected, "start", members, { request: text });
        setView({ key: selected, data: result.data });
        older(result.more);
        showRuns(1);
        expand(false);
      } else await collaborate(connection, selected, members, text);
    } catch {
      setDraft(text);
      warn("Couldn’t confirm delivery. Check the team before retrying.");
    } finally {
      post(false);
    }
  }
  function begin(create: boolean) {
    if (create) switchTo(prefix + crypto.randomUUID());
    rename(create ? "" : (team?.[1] ?? ""));
    pick(create ? [] : members.map((a) => a.t.address));
    report("");
    edit(true);
  }
  async function save(remove = false) {
    const label = name.trim();
    if (!remove && groups.some(([id, n]) => id !== key && n.toLowerCase() === label.toLowerCase())) {
      report("That team name is already in use.");
      return;
    }
    saving(true);
    report("");
    const result = await Promise.allSettled(
      agents.map(async ({ t }) => {
        const next = !remove && chosen.includes(t.address) ? label : "";
        if ((t.labels[key] ?? "") !== next)
          await connection.call("terminal.label", { terminal: t.address, labels: { [key]: next } });
      }),
    );
    saving(false);
    if (result.some((r) => r.status === "rejected")) {
      report("Some agents couldn't update. Reconnect and retry.");
      return;
    }
    if (remove) select("");
    turn(0);
    edit(false);
  }
  return (
    <Dialog
      title={
        <span className={"directory-heading" + (team && !editing ? " room-name" : "")}>
          {editing ? (team ? "Edit team" : "New team") : (team?.[1] ?? "Teams")}
        </span>
      }
      className={"profile-dialog teams" + (team && !editing ? " team-room" : "")}
      open={visible}
      onOpenChange={(next) => {
        if (!busy) {
          show(next);
          edit(false);
        }
      }}
      trigger={
        <button className="team-launch" type="button" aria-label="Teams">
          <Network size={17} />
          Teams
        </button>
      }
    >
      <button
        className="profile-close"
        type="button"
        aria-label="Close teams"
        disabled={busy}
        onClick={() => show(false)}
      >
        <X size={19} />
      </button>
      {!editing && !team && (
        <button
          type="button"
          className="directory-create"
          disabled={!agents.length || posting}
          onClick={() => begin(true)}
        >
          <Plus size={15} strokeWidth={2.2} />
          New team
        </button>
      )}
      {!editing && team && (
        <button type="button" className="directory-back" aria-label="All teams" onClick={() => switchTo("")}>
          <ArrowLeft size={19} />
        </button>
      )}
      {!editing && team && !past && (
        <button
          type="button"
          className="directory-edit"
          disabled={active}
          aria-label="Edit team"
          onClick={() => begin(false)}
        >
          <Pencil size={16} />
        </button>
      )}
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Team name
              <input
                placeholder="Team name"
                aria-label="Team name"
                required
                maxLength={40}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <div className="team-list">
              {agents.map(({ t, face, title, status }) => (
                <label key={t.address}>
                  <Avatar face={face} />
                  <span>
                    {title}
                    <small>
                      {face.name} · {status}
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={chosen.includes(t.address)}
                    onChange={(e) =>
                      pick(e.target.checked ? [...chosen, t.address] : chosen.filter((v) => v !== t.address))
                    }
                  />
                </label>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="team-tools">
              <button type="button" onClick={() => edit(false)}>
                <ArrowLeft size={16} />
                Back
              </button>
              <button type="submit" disabled={!name.trim() || !chosen.length}>
                <Check size={17} />
                Save team
              </button>
            </div>
            {team && !past && (
              <button
                className="team-remove"
                type="button"
                onClick={() => {
                  if (window.confirm("Remove this team from available agents? All chats will stay open."))
                    void save(true);
                }}
              >
                Remove team
              </button>
            )}
          </fieldset>
        </form>
      ) : (
        <>
          {!team && groups.length > 0 && (
            <div className="directory-groups">
              {groups.map(([id, n]) => {
                const people = agents.filter((a) => a.t.labels[id]);
                return (
                  <button type="button" className="directory-row" key={id} aria-label={n} onClick={() => switchTo(id)}>
                    <Users size={18} strokeWidth={1.65} />
                    <strong>{n}</strong>
                    <small>{people.length || "History"}</small>
                    <ChevronRight size={15} />
                  </button>
                );
              })}
            </div>
          )}
          {team && !past && (
            <button type="button" className="map-toggle" aria-expanded={map} onClick={() => setMap(!map)}>
              {members.length} {members.length === 1 ? "agent" : "agents"}
              {active && run?.phase ? " · " + run.phase : ""}{" "}
              <span>
                <Network size={14} />
                {map ? "Hide map" : "Map"}
              </span>
            </button>
          )}
          {(!team || (!past && !map && !count)) && (
            <div className="directory">
              {!team && <div className="directory-label">Agents</div>}
              {members.map((agent) => (
                <button
                  type="button"
                  className="directory-row"
                  key={agent.t.address}
                  onClick={() => {
                    show(false);
                    open(agent.t.address);
                  }}
                >
                  <Mark agent={agent} />
                  <strong>{agent.title}</strong>
                  <small data-state={agent.status}>
                    {agent.status === "Working" && (
                      <span className="equalizer">
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    {agent.status === "Replied" ? "New reply" : agent.status}
                  </small>
                </button>
              ))}
              {!members.length && <p>Start a chat to add your first agent.</p>}
            </div>
          )}
          {team && !past && map && (
            <div className="constellation" data-room="true">
              <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden="true">
                {nodes.map(({ t }, i) => {
                  const angle = (i * 2 * Math.PI) / nodes.length + (nodes.length === 2 ? Math.PI / 2 : 0);
                  return (
                    <line
                      data-active={!!run?.pending[t.address] && run.phase !== "Review" && run.phase !== "Reply"}
                      key={t.address}
                      x1="50"
                      y1="50"
                      x2={50 + 35 * Math.sin(angle)}
                      y2={50 - 35 * Math.cos(angle)}
                    />
                  );
                })}
                {(run?.phase === "Review" || run?.phase === "Reply") &&
                  nodes.map(({ t }, i) => {
                    const direction = run.phase === "Review" ? 1 : -1;
                    const next = nodes[(i + direction + nodes.length) % nodes.length];
                    if (!next || !run.pending[next.t.address] || nodes.length !== members.length) return null;
                    const a = (i * 2 * Math.PI) / nodes.length + (nodes.length === 2 ? Math.PI / 2 : 0),
                      b = a + (direction * (2 * Math.PI)) / nodes.length;
                    return (
                      <path
                        key={t.address}
                        d={`M ${50 + 35 * Math.sin(a)} ${50 - 35 * Math.cos(a)} Q 50 ${nodes.length === 2 ? (i ? 5 : 95) : 50} ${50 + 35 * Math.sin(b)} ${50 - 35 * Math.cos(b)}`}
                      />
                    );
                  })}
              </svg>
              <div className="team-core">{run?.phase || <Network size={18} />}</div>
              {nodes.map(({ t, face, title, status }, i) => {
                const angle = (i * 2 * Math.PI) / nodes.length + (nodes.length === 2 ? Math.PI / 2 : 0);
                return (
                  <button
                    key={t.address}
                    title={title}
                    aria-label={title + ", " + face.name + ", " + status}
                    type="button"
                    style={{ left: 50 + 35 * Math.sin(angle) + "%", top: 50 - 35 * Math.cos(angle) + "%" }}
                    onClick={() => {
                      show(false);
                      open(t.address);
                    }}
                  >
                    <Avatar face={face} size={38} />
                    <strong>{title}</strong>
                    <small data-tone={run?.pending[t.address] ?? status}>{run?.pending[t.address] ?? status}</small>
                  </button>
                );
              })}
            </div>
          )}
          {team && map && members.length > 6 && (
            <div className="team-tools">
              <button type="button" disabled={!current} onClick={() => turn(current - 1)}>
                Previous
              </button>
              {current + 1} / {Math.ceil(members.length / 6)}
              <button type="button" disabled={(current + 1) * 6 >= members.length} onClick={() => turn(current + 1)}>
                Next
              </button>
            </div>
          )}
          {team && (
            <>
              {count ? (
                <div ref={feed} className="team-feed" aria-label="Team activity" role="log">
                  {more && (
                    <button
                      className="earlier-run"
                      type="button"
                      onClick={() => {
                        expand(true);
                        showRuns((n) => n + 1);
                      }}
                    >
                      Earlier request
                    </button>
                  )}
                  {run?.entries.map((line, i) => (
                    <div key={i} data-kind={line.kind}>
                      <strong>
                        {line.from}
                        {line.from !== line.to && line.to !== "Team" ? " → " + line.to : ""}
                        {line.at && (
                          <time>
                            {new Date(line.at).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </time>
                        )}
                      </strong>
                      {line.kind === "review" ? (
                        <span>Review requested</span>
                      ) : line.body.length > 250 && line.kind !== "answer" ? (
                        <details>
                          <summary>{line.body.slice(0, 110)}…</summary>
                          {line.body}
                        </details>
                      ) : (
                        <p>{line.body}</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}
              {issue && <p role="alert">{issue}</p>}
              {past && !active ? null : members.length < 2 && !active ? (
                <button className="team-add" onClick={() => begin(false)} type="button">
                  Add another agent to collaborate
                </button>
              ) : (
                <form
                  className="team-compose"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send();
                  }}
                >
                  <input
                    aria-label="Message team"
                    placeholder={active ? "Team · " + (run?.phase || "Starting…") : "Message " + team[1] + "…"}
                    maxLength={4000}
                    disabled={active || !run}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  {active ? (
                    <button
                      type="button"
                      title="Stop future handoffs"
                      aria-label="Stop future handoffs"
                      disabled={!run?.active}
                      onClick={() => {
                        if (run)
                          void (
                            runnerHost
                              ? teamRPC(connection, key, "stop", members, { id: run.id })
                              : stopTeam(connection, key, run.id)
                          ).catch(() => warn("Team updated. Try stopping again."));
                      }}
                    >
                      <Square size={13} fill="currentColor" />
                    </button>
                  ) : (
                    <button type="submit" aria-label="Send to team" disabled={!draft.trim()}>
                      <ArrowUp size={19} />
                    </button>
                  )}
                </form>
              )}
            </>
          )}
        </>
      )}
    </Dialog>
  );
}
