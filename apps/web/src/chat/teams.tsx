import { FormatBar, SaveMessage } from "./workspace.tsx";
import { createPortal } from "react-dom";
import type { ComponentProps } from "react";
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
  Hash,
  MessageSquare,
  SendHorizontal,
  Square,
  ArrowLeft,
  Check,
  Network,
  ChevronDown,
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
function Sender({ face, name }: { face: Persona | undefined; name: string }) {
  return face ? (
    <Avatar face={face} size={35} />
  ) : (
    <span className="channel-face" aria-hidden>
      {name.slice(0, 1)}
    </span>
  );
}
function ChannelSurface({ target, ...props }: ComponentProps<typeof Dialog> & { target: HTMLElement | null }) {
  if (!target) return <Dialog {...props} />;
  return (
    <>
      {props.trigger}
      {props.open &&
        createPortal(
          <section className={props.className} aria-label="Channel">
            <h2>{props.title}</h2>
            <div>{props.children}</div>
          </section>,
          target,
        )}
    </>
  );
}
export function Teams({
  banner,
  dismiss,
  target,
  filter,
  closeSignal,
  agents,
  connection,
  open,
}: {
  banner: boolean;
  dismiss: () => void;
  target: HTMLElement | null;
  filter: string;
  closeSignal: number;
  agents: Agent[];
  connection: HcConnection;
  open: (address: string) => void;
}) {
  const [hideStrip, hide] = useState(false);
  const [visible, show] = useState(false);
  useEffect(() => {
    show(false);
  }, [closeSignal]);
  const [key, select] = useState("");
  const [editing, edit] = useState(false);
  const [name, rename] = useState("");
  const [chosen, pick] = useState<string[]>([]);
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const [focus, highlight] = useState(-1);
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
  const names = members.map(
    (a, i) => a.title.slice(0, 60) + (members.some((b) => b !== a && a.title === b.title) ? " " + (i + 1) : ""),
  );
  const [view, setView] = useState<{ key: string; data: Thread }>();
  const [draft, setDraft] = useState("");
  const drafts = useRef(new Map<string, string>());
  const [posting, post] = useState(false);
  const [issue, warn] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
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
  const faces = new Map(names.map((n, i) => [n, members[i]?.face]));
  const latestRequest = run?.entries.findLastIndex((line) => line.kind === "request") ?? -1;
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
  }, [count, visible, selected, expanded, map]);
  function jump(i: number) {
    highlight(i);
    expand(true);
    feed.current?.querySelector('[data-index="' + i + '"]')?.scrollIntoView({ block: "start" });
  }
  function switchTo(id: string) {
    hide(false);
    select(id);
    showRuns(1);
    older(false);
    expand(false);
    setMap(false);
    highlight(-1);
    warn("");
    drafts.current.set(key, draft);
    setDraft(drafts.current.get(id) ?? "");
    setView(undefined);
  }
  async function send() {
    if (!selected || !draft.trim() || active || !run) return;
    const text = draft.trim();
    highlight(-1);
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
    highlight(-1);
    edit(false);
  }
  return (
    <>
      {banner && groups[0] && (
        <div className="resume-team">
          <button
            type="button"
            onClick={() => {
              if (groups[0]) {
                switchTo(groups[0][0]);
                show(true);
              }
            }}
          >
            <Network size={21} />
            <span>
              <b>#{groups[0][1]}</b>Open team conversation
            </span>
          </button>
          <button type="button" aria-label="Dismiss shortcut" onClick={dismiss}>
            <X size={19} />
          </button>
        </div>
      )}
      {target && visible && team && !editing && !past && !hideStrip && members.length > 1 && (
        <div className="agent-tray">
          <div>
            {members.slice(0, 3).map(({ t, title, face }) => (
              <button
                type="button"
                key={t.address}
                title={title}
                aria-label={"Open chat with " + title}
                onClick={() => {
                  show(false);
                  open(t.address);
                }}
              >
                <Avatar face={face} size={62} />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setMap(!map)}>
            <Network size={17} /> {map ? "Messages" : "Graph"}
          </button>
          <button type="button" aria-label="Hide team panel" onClick={() => hide(true)}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className="channel-links">
        {groups
          .filter(([, title]) => title.toLowerCase().includes(filter.toLowerCase().trim().replace(/^#/, "")))
          .map(([id, title]) => (
            <button
              key={id}
              aria-current={visible && key === id ? "page" : undefined}
              type="button"
              onClick={() => {
                if (key !== id) switchTo(id);
                show(true);
              }}
            >
              <Hash size={17} />
              {title}
              <span className="mini-faces">
                {agents
                  .filter((a) => a.t.labels[id])
                  .slice(0, 3)
                  .map((a) => (
                    <Avatar key={a.t.address} face={a.face} size={18} />
                  ))}
              </span>
            </button>
          ))}
      </div>
      <ChannelSurface
        target={team && !editing ? target : null}
        title={
          <span className={"directory-heading" + (team && !editing ? " room-name" : "")}>
            {team && !editing && <Hash aria-hidden size={20} />}
            {editing ? (team ? "Edit team" : "New team") : (team?.[1] ?? "Channels")}
            {!editing && team && <ChevronDown aria-hidden size={17} />}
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
          <button
            className="team-launch"
            type="button"
            aria-label="Teams"
            onClick={() => {
              if (team) switchTo("");
              show(true);
            }}
          >
            <span aria-hidden>🚀</span> Active projects <Plus size={16} />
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
            <span className="mini-faces">
              {members.slice(0, 3).map((a) => (
                <Avatar key={a.t.address} face={a.face} size={23} />
              ))}
              {members.length}
            </span>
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
                    <button
                      type="button"
                      className="directory-row"
                      key={id}
                      aria-label={n}
                      onClick={() => switchTo(id)}
                    >
                      <Hash size={18} strokeWidth={1.65} />
                      <strong>{n}</strong>
                      <small>{people.length || "History"}</small>
                      <ChevronRight size={15} />
                    </button>
                  );
                })}
              </div>
            )}
            {team && !past && (
              <div className="channel-bar">
                <button type="button" aria-pressed={!map} onClick={() => setMap(false)}>
                  <MessageSquare size={15} />
                  Messages
                </button>
                <button
                  type="button"
                  className="map-toggle"
                  aria-pressed={map}
                  aria-expanded={map}
                  onClick={() => setMap(!map)}
                >
                  <Network size={16} />
                  Graph
                </button>
                <small className="team-core">{run?.phase || members.length + " members"}</small>
              </div>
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
              <div className="handoff-scroll">
                <div className="constellation" style={{ minWidth: members.length * 90 }}>
                  <div className="tracks" aria-hidden>
                    {members.map(({ t }) => (
                      <i key={t.address} />
                    ))}
                  </div>
                  <div className="participants">
                    {members.map(({ t, title, status }, i) => (
                      <button
                        key={t.address}
                        type="button"
                        title={title}
                        aria-label={title + ", " + status}
                        onClick={() => {
                          show(false);
                          open(t.address);
                        }}
                      >
                        {members[i] && <Avatar face={members[i].face} size={35} />}
                        <strong>{title}</strong>
                        {run?.pending[t.address] && <small>{run.pending[t.address]}</small>}
                      </button>
                    ))}
                  </div>
                  {run?.entries.map((line, i) => {
                    const a = names.indexOf(line.from),
                      b = names.indexOf(line.to);
                    if (a < 0 || b < 0 || a === b || i < latestRequest) return null;
                    const left = (100 * (Math.min(a, b) + 0.5)) / members.length,
                      width = (100 * Math.abs(a - b)) / members.length;
                    const label = line.kind === "assignment" ? "Task" : line.kind === "review" ? "Review" : "Reply";
                    return (
                      <button
                        key={i}
                        className="handoff"
                        type="button"
                        data-back={a > b}
                        aria-pressed={focus === i}
                        aria-label={label + " from " + line.from + " to " + line.to}
                        style={{ marginLeft: left + "%", width: width + "%", color: members[a]?.face.color }}
                        onClick={() => jump(i)}
                      >
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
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
                          highlight(-1);
                          expand(true);
                          showRuns((n) => n + 1);
                        }}
                      >
                        Earlier request
                      </button>
                    )}
                    {run?.entries[0]?.at && (
                      <div className="day-rule">
                        <span>
                          {new Date(run.entries[0].at).toLocaleDateString(undefined, {
                            weekday: "long",
                            month: "long",
                            day: "numeric",
                          })}
                        </span>
                      </div>
                    )}
                    {run?.entries.map((line, i) => (
                      <div key={i} data-kind={line.kind} data-index={i} data-focused={focus === i}>
                        <Sender face={faces.get(line.from)} name={line.from} />
                        <section>
                          <strong>
                            {line.from}
                            {line.from !== line.to && line.to !== "Team" && <em>→ @{line.to}</em>}
                            {line.at && (
                              <time>
                                {new Date(line.at).toLocaleString(undefined, {
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}
                              </time>
                            )}
                            <SaveMessage message={{ from: line.from, body: line.body, time: String(line.at ?? i) }} />
                          </strong>
                          {line.kind === "review" ? (
                            <details>
                              <summary>Shared a report for review</summary>
                              {line.body}
                            </details>
                          ) : line.body.length > 250 && line.kind !== "answer" ? (
                            <details>
                              <summary>{line.body.slice(0, 110)}…</summary>
                              {line.body}
                            </details>
                          ) : (
                            <p>{line.body}</p>
                          )}
                        </section>
                      </div>
                    ))}
                  </div>
                ) : null}
                {target && !map && !past && count && !hideStrip ? (
                  <div className="team-strip">
                    <button type="button" onClick={() => setMap(true)}>
                      <Network size={22} />
                      <span>
                        <b>View handoffs</b> <small>{run?.phase}</small>
                        <span>{names.join(", ")}</span>
                      </span>
                    </button>
                    <button type="button" onClick={() => hide(true)} aria-label="Dismiss handoffs">
                      <X size={18} />
                    </button>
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
                    <FormatBar names={names} field={field} change={setDraft} />
                    <textarea
                      ref={field}
                      rows={1}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing &&
                          (e.metaKey || e.ctrlKey || window.matchMedia("(pointer:fine)").matches)
                        ) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                      aria-label="Message team"
                      placeholder={active ? "Team · " + (run?.phase || "Starting…") : "Message #" + team[1]}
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
                        <SendHorizontal size={17} />
                      </button>
                    )}
                  </form>
                )}
              </>
            )}
          </>
        )}
      </ChannelSurface>
    </>
  );
}
