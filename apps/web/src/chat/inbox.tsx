import { Teams } from "./teams.tsx";
import { ConnectionLine } from "../workspace/reconnect-status.tsx";
import { chatApp } from "./mode.ts";
import type { HcConnection } from "@doriface/client";
import { Dialog } from "@doriface/ui";
import {
  ArrowLeft,
  ChevronRight,
  Ellipsis,
  MessageCircle,
  Plus,
  Search,
  Smartphone,
  SquarePen,
  SquareTerminal,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useSoftKeyboard } from "../terminal/keyboard-inset.ts";
import { useDictation } from "../voice/use-dictation.ts";
import { agentKind } from "../workspace/agent-kind.ts";
import { formatAge, terminalTitle, type Session } from "../workspace/model.ts";
import { useNow } from "../workspace/use-now.ts";
import { useShown } from "../workspace/use-shown.ts";
import { useSpaceSelection } from "../workspace/space-selection.ts";
import { Avatar, faceFor, PersonaPicker, theme, type Persona } from "./persona.tsx";

const Chat = lazy(() => import("./phone-chat.tsx"));
interface Props {
  connection: HcConnection;
  sessions: readonly Session[];
  active: string | null;
  narrow: boolean;
  loaded: boolean;
  disabled: boolean;
  open: (address: string) => void;
  back: () => void;
  start: (near: Session | undefined) => void;
  connect: () => void;
  children: ReactNode;
}
function subject(t: Session) {
  return (
    terminalTitle(t)
      .replace(/^[⠀-⣿]+\s*/u, "")
      .replace(/ \| [^|]+$/, "")
      .trim() || "New chat"
  );
}
function activity(t: Session) {
  if (t.offline) return "Reconnecting";
  switch (t.status?.state) {
    case "working":
      return "Working";
    case "blocked":
      return "Needs you";
    case "error":
      return "Check chat";
    case "done":
      return "Replied";
    default:
      return "Ready";
  }
}

export function Inbox(props: Props) {
  return chatApp ? <ChatHome {...props} /> : props.children;
}
function ChatHome(props: Props) {
  const { sessions, narrow, active, open, children } = props;
  const [tools, setTools] = useState(false);
  const [newChat, setNewChat] = useState(false);
  const [filter, setFilter] = useState("");
  const [overrides, change] = useState<Record<string, Persona>>({});
  const { spaces } = useSpaceSelection();
  const now = useNow();
  const names = new Map<string, string>();
  for (const space of spaces)
    space.tabPanes.forEach((panes, i) => {
      const name = space.tabNames[i];
      if (name) for (const addr of panes) names.set(addr, name);
    });
  const live = useShown(sessions);
  const chats = live
    .filter((s) => s.state === "live" && agentKind(s) === "codex")
    .map((t) => ({
      t,
      face: overrides[t.address] ?? faceFor(t.address),
      title: names.get(t.address) || subject(t),
      time: t.status_ms ?? t.created_ms,
    }))
    .toSorted((a, b) => b.time - a.time);
  const [fallback, remember] = useState<string>();
  const selected =
    chats.find(({ t }) => t.address === active) ??
    (narrow ? undefined : (chats.find(({ t }) => t.address === fallback) ?? chats[0]));
  const selectedId = selected?.t.address;
  useEffect(() => {
    if (selectedId) remember(selectedId);
  }, [selectedId]);
  const shown = chats.filter(({ title, face, t }) =>
    [title, face.name, subject(t), activity(t)].join(" ").toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const projects = new Map<string, Session>();
  for (const { t } of chats) if (!t.offline && !projects.has(t.cwd)) projects.set(t.cwd, t);
  const choose = (near?: Session) => {
    setNewChat(false);
    props.start(near);
  };
  if (tools)
    return (
      <>
        {children}
        <button type="button" className="inbox-return" onClick={() => setTools(false)}>
          <MessageCircle size={17} /> Chats
        </button>
      </>
    );
  const working = chats.filter(({ t }) => t.status?.state === "working").length;
  return (
    <div className="inbox" data-small={narrow}>
      {(!narrow || !selected) && (
        <aside aria-label="Chats">
          <div className="inbox-top" data-native={window.location.protocol === "app:" || undefined}>
            <h1>Chats</h1>
            <button type="button" aria-label="New chat" onClick={() => setNewChat(true)} disabled={props.disabled}>
              <SquarePen size={19} />
            </button>
          </div>
          <ConnectionLine />
          <label className="inbox-search">
            <Search size={17} />
            <input
              placeholder="Search chats"
              aria-label="Search chats"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {filter && (
              <button type="button" onClick={() => setFilter("")} aria-label="Clear search">
                <X size={15} />
              </button>
            )}
          </label>
          <div className="inbox-count">
            <Teams
              agents={chats.map((c) => ({ t: c.t, title: c.title, face: c.face, status: activity(c.t) }))}
              connection={props.connection}
              open={open}
            />
            <div className="dm-title">Direct messages {working > 0 && <span>{working} working</span>}</div>
          </div>
          <nav aria-label="Conversations">
            {shown.map(({ t, face, title, time }) => (
              <button
                key={t.address}
                type="button"
                className="thread-link"
                aria-current={selected?.t.address === t.address ? "page" : undefined}
                onClick={() => open(t.address)}
              >
                <span className="portrait">
                  <Avatar face={face} size={44} />
                  <i data-tone={activity(t)} />
                </span>
                <span className="thread-detail">
                  <span>
                    <strong>{title}</strong>
                    <small>{formatAge(time, now)}</small>
                  </span>
                  <span>
                    <span>{face.name}</span>
                    <span className="thread-state" data-tone={activity(t)}>
                      {activity(t)}
                    </span>
                  </span>
                </span>
              </button>
            ))}
            {shown.length === 0 && (
              <p>{filter ? "No matching chats" : props.loaded ? "Start your first conversation" : "Opening chats…"}</p>
            )}
          </nav>
          <footer>
            <button type="button" onClick={props.connect}>
              <Smartphone size={18} />
              Add device
              <Plus size={16} />
            </button>
            <button
              type="button"
              onClick={() => setTools(true)}
              aria-label="Advanced workspace"
              title="Advanced workspace"
            >
              <Ellipsis size={20} />
            </button>
          </footer>
        </aside>
      )}
      {selected ? (
        <OpenChat
          key={selected.t.address + ":" + selected.t.created_ms}
          {...selected}
          connection={props.connection}
          back={narrow ? props.back : undefined}
          select={(face) => change((old) => ({ ...old, [selected.t.address]: face }))}
          terminal={() => {
            open(selected.t.address);
            setTools(true);
          }}
        />
      ) : (
        !narrow && (
          <div className="inbox-empty">
            <MessageCircle size={34} />
            <h2>{props.loaded ? "What are you working on?" : "Opening chats…"}</h2>
            <button type="button" disabled={props.disabled} onClick={() => setNewChat(true)}>
              New chat
            </button>
          </div>
        )
      )}
      <Dialog title="New chat" open={newChat} onOpenChange={setNewChat} description="Choose a project to start in.">
        <div className="project-choices">
          {[...projects].map(([path, t]) => (
            <button type="button" key={path} onClick={() => choose(t)}>
              {path.split("/").at(-1) || "Project"}
              <ChevronRight size={18} />
            </button>
          ))}
          <button type="button" onClick={() => choose()}>
            Home
            <ChevronRight size={18} />
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function OpenChat({
  t,
  face,
  title,
  connection,
  select,
  back,
  terminal,
}: {
  t: Session;
  face: Persona;
  title: string;
  connection: HcConnection;
  select: (face: Persona) => void;
  back: (() => void) | undefined;
  terminal: () => void;
}) {
  const voice = useDictation();
  const [scope, setScope] = useState<HTMLElement | null>(null);
  const keyboard = useSoftKeyboard(scope);
  const { dictation } = voice;
  useEffect(() => () => dictation.close(), [dictation]);
  return (
    <main className="inbox-chat" ref={setScope} style={theme(face)}>
      <header>
        {back && (
          <button aria-label="Back to chats" type="button" onClick={back}>
            <ArrowLeft size={20} />
          </button>
        )}
        <PersonaPicker address={t.address} face={face} select={select} />
        <div>
          <h2>{title}</h2>
          <p>
            {face.name} <span>·</span> {activity(t)}
          </p>
        </div>
        <button type="button" aria-label="Open raw terminal" title="Open raw terminal" onClick={terminal}>
          <SquareTerminal size={19} />
        </button>
      </header>
      <Suspense fallback={<p>Opening chat…</p>}>
        <Chat
          connection={connection}
          terminal={t}
          voice={voice}
          disabled={t.offline === true}
          title={title}
          face={face}
          inset={keyboard.inset}
        />
      </Suspense>
    </main>
  );
}
