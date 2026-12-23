import type { HcConnection } from "@doriface/client";
import { Dialog } from "@doriface/ui";
import { ArrowUp, Square, ArrowLeft, Check, Network, Pencil, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { collaborate, readThread, stopTeam, type Thread } from "./collaboration.ts";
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
  const groups = memberships(agents);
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
  const run = view?.key === selected ? view?.data : undefined;
  const active = posting || run?.active;
  const count = run?.entries.length;
  useEffect(() => {
    if (!visible || !selected) return;
    let dead = false;
    let timer = 0;
    async function refresh() {
      try {
        const { data } = await readThread(connection, selected ?? "");
        if (!dead) setView({ key: selected ?? "", data });
      } catch {
        if (!dead) warn("Team unavailable. Reopen to reconnect.");
      } finally {
        if (!dead) timer = window.setTimeout(() => void refresh(), 1000);
      }
    }
    void refresh();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [connection, visible, selected]);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [count, visible, selected]);
  function switchTo(id: string) {
    select(id);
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
      await collaborate(connection, selected, members, text);
    } catch {
      warn("Run interrupted or already active. Check the thread before retrying.");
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
      title="Teams"
      className="profile-dialog teams"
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
                placeholder="Design, research, launch…"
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
            {team && (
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
          <div className="team-tabs">
            <button
              type="button"
              title="New team"
              aria-label="New team"
              disabled={!agents.length || posting}
              onClick={() => begin(true)}
            >
              <Plus size={18} />
            </button>
            <button
              type="button"
              disabled={posting}
              aria-pressed={!team}
              onClick={() => {
                switchTo("");
              }}
            >
              All agents
            </button>
            {groups.map(([id, n]) => (
              <button
                type="button"
                key={id}
                disabled={posting}
                aria-pressed={id === key}
                onClick={() => {
                  switchTo(id);
                }}
              >
                {n}
              </button>
            ))}
            {team && (
              <button
                type="button"
                disabled={active}
                aria-label="Edit team"
                title="Edit team"
                onClick={() => begin(false)}
              >
                <Pencil size={15} />
              </button>
            )}
          </div>
          <div className="constellation" data-room={!!team}>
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
          {members.length > 6 && (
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
                  {run?.entries.map((line, i) => (
                    <div key={i} data-kind={line.kind}>
                      <strong>
                        {line.from}
                        {line.from !== line.to && line.to !== "Team" ? " → " + line.to : ""}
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
              {members.length < 2 && !active ? (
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
                          void stopTeam(connection, key, run.id).catch(() => warn("Team updated. Try stopping again."));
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
