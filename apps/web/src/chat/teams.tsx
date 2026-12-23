import type { HcConnection } from "@doriface/client";
import { Dialog } from "@doriface/ui";
import { ArrowLeft, Check, Network, Pencil, Plus, X } from "lucide-react";
import { useState } from "react";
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
  function begin(create: boolean) {
    if (create) select(prefix + crypto.randomUUID());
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
              aria-pressed={!team}
              onClick={() => {
                select("");
                turn(0);
              }}
            >
              All agents
            </button>
            {groups.map(([id, n]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === key}
                onClick={() => {
                  select(id);
                  turn(0);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="constellation">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              {nodes.map(({ t }, i) => {
                const angle = (i * 2 * Math.PI) / nodes.length;
                return (
                  <line key={t.address} x1="50" y1="50" x2={50 + 35 * Math.sin(angle)} y2={50 - 35 * Math.cos(angle)} />
                );
              })}
            </svg>
            <div className="team-core">
              <Network size={21} />
              {members.length} {members.length === 1 ? "agent" : "agents"}
            </div>
            {nodes.map(({ t, face, title, status }, i) => {
              const angle = (i * 2 * Math.PI) / nodes.length;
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
                  <small data-tone={status}>{status}</small>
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
          <div className="team-tools">
            {team ? (
              <button type="button" onClick={() => begin(false)}>
                <Pencil size={15} />
                Edit team
              </button>
            ) : (
              <small>{agents.length ? "Tap an agent to chat" : "Start a chat first"}</small>
            )}
            <button type="button" disabled={!agents.length} onClick={() => begin(true)}>
              <Plus size={16} />
              New team
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
