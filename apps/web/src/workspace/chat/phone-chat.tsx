import { suggestedPrompts } from "./suggested-prompts.ts";
import { dmPreviews, historyKey } from "./dm-preview.ts";
import { Menu, MenuItem } from "@doriface/ui";
import { useDraftText, writeMail } from "./mailbox.ts";
import { lazy, Suspense } from "react";
const SharedFiles = lazy(() => import("./shared-files.tsx"));
import { ChatLinks } from "./chat-links.tsx";
import { afterMessages } from "./open-timing.ts";
import { pasteLink, formatShortcut, FormatBar, type ChatTarget } from "./workspace.tsx";
import { useNow } from "../use-now.ts";
import { chatApp } from "../../appearance/chat-mode.ts";
import { Avatar, theme, type Persona } from "./persona.tsx";
import type { HcConnection } from "@doriface/client";
import {
  ArrowDown,
  CornerDownRight,
  ChevronDown,
  SendHorizontal,
  Upload,
  Files,
  Plus,
  X,
  Check,
  Square,
  AudioLines,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApprovalOverlay } from "../../approval/approval-overlay.tsx";
import { MAX_PUT_BYTES } from "../../terminal/file-plan.ts";
import { sendFiles } from "../../terminal/file-send.ts";
import { filesOf, quotePaths } from "../../terminal/paste-files.ts";
import { readContainedFile } from "../../viewer/read-file.ts";
import { imageType } from "../../viewer/viewer-kind.ts";
import { DictateButton } from "../../voice/dictate-button.tsx";
import type { Voice } from "../../voice/use-dictation.ts";
import { VoiceDock } from "../../voice/voice-dock.tsx";
import { machineOf, type Session } from "../model.ts";
import {
  latestMessage,
  attachmentPreview,
  earlierTranscript,
  currentCodex,
  transcript,
  type Message,
} from "./conversation.ts";
import { Bubble, Thumbnail, previewableImage, teamText } from "./messages.tsx";

interface Props {
  readonly desktopIntro?: boolean;
  readonly face: Persona;
  readonly terminal: Session;
  readonly connection: HcConnection;
  readonly voice: Voice;
  readonly inset: number;
  readonly savedTarget?: ChatTarget | undefined;
  readonly onDraftOpen?: (() => void) | undefined;
  readonly filesOpen?: boolean;
  readonly openFiles?: (() => void) | undefined;
  readonly searchText?: string;
  readonly closeSearch?: () => void;
  readonly title: string;
  readonly disabled: boolean;
}

// Keep only recent, successfully resolved conversations in this connection's memory.
// A reused address or new foreground process never inherits a previous chat.
type HistoryPage = { before?: string | undefined; version: string; messages: readonly Message[] };
const histories = new WeakMap<HcConnection, Map<string, HistoryPage>>();
const reads = new WeakMap<HcConnection, Map<string, Promise<HistoryPage | null>>>();
function recordPreview(connection: HcConnection, key: string, last: Message | undefined) {
  const text = last
    ? teamText(last.text)
        .trim()
        .slice(0, 2048)
        .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^\s)]+\)/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\s+/g, " ")
        .slice(0, 320) || "Image"
    : "";
  dmPreviews(connection).set(key, last?.role === "user" ? "You: " + text : text, last ? Date.parse(last.time) || 0 : 0);
}

export async function readDMPreview(connection: HcConnection, terminal: Session) {
  const key = historyKey(terminal);
  const store = dmPreviews(connection);
  const previous = store.snapshot().get(key);
  const last = await latestMessage(connection, terminal);
  if (last && store.snapshot().get(key) === previous) recordPreview(connection, key, last);
}

export function readHistory(connection: HcConnection, terminal: Session): Promise<HistoryPage | null> {
  const key = historyKey(terminal);
  const pending = reads.get(connection) ?? new Map<string, Promise<HistoryPage | null>>();
  const running = pending.get(key);
  if (running) return running;
  reads.set(connection, pending);
  const pages = histories.get(connection) ?? new Map<string, HistoryPage>();
  histories.set(connection, pages);
  const previous = pages.get(key);
  const request = transcript(connection, terminal, previous?.version ?? "")
    .then((data) => {
      if (!data) return null;
      if ("unchanged" in data) return previous ?? null;
      if (!chatApp && !data.messages.length) return null;
      if (chatApp) {
        const last = data.messages.findLast((message) => message.text.trim() || message.images?.length);
        recordPreview(connection, key, last);
      }
      pages.delete(key);
      pages.set(key, data);
      if (pages.size > 16) {
        const oldest = pages.keys().next().value;
        if (oldest !== undefined) pages.delete(oldest);
      }
      return data;
    })
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

// A deliberate hover or keyboard focus can get a cold read started before selection.
export async function warmHistory(connection: HcConnection, terminal: Session) {
  if (terminal.offline || histories.get(connection)?.has(historyKey(terminal)) || reads.get(connection)?.size) return;
  await readHistory(connection, terminal);
}

function useHistory({ terminal, connection }: Props, revision: number) {
  const key = historyKey(terminal);
  const [page, setPage] = useState(() => ({ connection, key, data: histories.get(connection)?.get(key) }));
  const snapshot = page.connection === connection && page.key === key ? page.data : histories.get(connection)?.get(key);
  const messages = snapshot?.messages ?? [];
  const latest = useRef(terminal);
  useLayoutEffect(() => {
    latest.current = terminal;
  }, [terminal]);
  const [screen, setScreen] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const { address, turn, status, created_ms: created, cwd, pid: shell } = terminal;
  const pid = terminal.foreground?.pid;
  const active = status?.state === "working";
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let loaded = false;
    let busy = false;
    let attempts = 0;
    async function refresh(initial = false) {
      // Opening a DM is an explicit read. A native window can still report
      // itself hidden while its selected conversation is mounting.
      if (stopped || (!initial && document.hidden) || busy) return;
      busy = true;
      try {
        // The live session list already supplies the address, creation time and PID.
        // Only fall back to terminal output after revalidating the current process.
        const session = latest.current;
        if (session.offline || historyKey(session) !== key) return;
        const data = await readHistory(connection, session).catch((cause: unknown) => {
          if (chatApp) throw cause;
          return null;
        });
        if (stopped) return;
        if (data) {
          loaded = true;
          setPage((old) =>
            old.connection === connection && old.key === key && old.data === data ? old : { connection, key, data },
          );
          setScreen(null);
        } else if (chatApp) {
          setError((turn ?? 0) > 0);
          return;
        } else {
          const current = await connection.call("terminal.get", { terminal: address });
          if (stopped) return;
          if (current.created_ms !== created || current.pid !== shell || current.foreground?.pid !== pid)
            throw Error("Session changed");
          const read = await connection.call("terminal.read", { terminal: address, lines: 180 });
          if (stopped) return;
          setScreen(read.text.trimEnd());
        }
        setError(false);
      } catch {
        if (!stopped) setError(true);
      } finally {
        busy = false;
        if (!stopped)
          timer = window.setTimeout(() => void refresh(), !loaded && attempts++ < 3 ? 1000 : active ? 2600 : 12000);
      }
    }
    const wake = () => {
      window.clearTimeout(timer);
      void refresh();
    };
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    setScreen(null);
    void refresh(true);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [address, connection, active, turn, created, cwd, pid, shell, revision, key, terminal.offline]);
  return { messages, before: snapshot?.before, screen, error, resolved: snapshot !== undefined };
}

interface Pending {
  readonly text: string;
  readonly sent: string;
  readonly files: readonly File[];
  readonly after: string;
}
const calendarDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });

function dayLabel(key: string, first: string, today: Date, yesterday: Date) {
  if (key === today.toDateString()) return "Today";
  if (key === yesterday.toDateString()) return "Yesterday";
  return calendarDate.format(new Date(first));
}

function daysOfMessages(messages: readonly Message[]) {
  const days: { key: string; first: string; messages: Message[] }[] = [];
  for (const message of messages) {
    const date = new Date(message.time);
    const key = Number.isFinite(date.getTime()) ? date.toDateString() : "";
    let day = days.at(-1);
    if (!day || day.key !== key) {
      day = { key, first: message.time, messages: [] };
      days.push(day);
    }
    day.messages.push(message);
  }
  return days;
}

export default function PhoneChat(props: Props) {
  const { connection, terminal, voice, inset, title, disabled, face } = props;
  const { address, cwd } = terminal;
  const id = address + "#" + terminal.created_ms;
  const core = connection.hello.core.id;
  const draft = useDraftText(core, id);
  const [files, setFiles] = useState<readonly File[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [revision, refresh] = useState(0);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const [away, setAway] = useState(false);
  const [limit, setLimit] = useState(16);
  const [contextMessage, setContextMessage] = useState<Message>();
  const live = useHistory(props, revision);
  const identity = historyKey(terminal);
  const [archive, setArchive] = useState<{
    identity: string;
    connection: HcConnection;
    cursor: string;
    newer: readonly string[];
    page: HistoryPage;
  }>();
  const viewed = archive?.identity === identity && archive.connection === connection ? archive : undefined;
  const [paging, setPaging] = useState(false);
  const [pageError, setPageError] = useState<"older" | "newer" | null>(null);
  const request = useRef(0);
  useEffect(() => {
    setPaging(false);
    setPageError(null);
    setArchive(undefined);
    return () => {
      request.current++;
    };
  }, [identity, connection]);
  const { screen, error, resolved } = live;
  const messages = viewed?.page.messages ?? live.messages;
  const before = viewed ? viewed.page.before : live.before;
  const query = props.searchText?.trim().toLowerCase();
  const [searchedToStart, setSearchedToStart] = useState(false);
  const scanTicket = useRef<number | null>(null);
  useLayoutEffect(() => {
    setSearchedToStart(false);
    return () => {
      if (scanTicket.current !== null && scanTicket.current === request.current) {
        request.current++;
        scanTicket.current = null;
        setPaging(false);
      }
    };
  }, [query, identity, connection]);
  async function loadPage(direction: "older" | "newer", search = "") {
    let cursor = direction === "older" ? before : viewed?.newer.at(-1);
    if (!cursor || paging) return;
    const ticket = ++request.current;
    if (search) scanTicket.current = ticket;
    setPaging(true);
    setPageError(null);
    try {
      const newer = viewed
        ? direction === "older"
          ? [...viewed.newer, viewed.cursor]
          : viewed.newer.slice(0, -1)
        : [];
      let page = await earlierTranscript(connection, terminal, cursor);
      if (search) {
        while (
          ticket === request.current &&
          !page.messages.some((m) => teamText(m.text).toLowerCase().includes(search))
        ) {
          if (!page.before) {
            setSearchedToStart(true);
            return;
          }
          newer.push(cursor);
          cursor = page.before;
          // oxlint-disable-next-line no-await-in-loop -- Each response supplies the cursor for the next page.
          page = await earlierTranscript(connection, terminal, cursor);
        }
      }
      if (ticket !== request.current) return;
      follow.current = false;
      setSearchedToStart(false);
      setArchive({ identity, connection, cursor, newer, page });
      setLimit(page.messages.length);
      setContextMessage(undefined);
      requestAnimationFrame(() => {
        if (ticket === request.current && feed.current)
          feed.current.scrollTop = !search && direction === "older" ? feed.current.scrollHeight : 0;
      });
    } catch {
      if (ticket === request.current) setPageError(direction);
    } finally {
      if (ticket === scanTicket.current) scanTicket.current = null;
      if (ticket === request.current) setPaging(false);
    }
  }
  const visibleMessages = useMemo(
    () =>
      query
        ? messages.filter((m) => teamText(m.text).toLowerCase().includes(query)).toReversed()
        : messages.slice(-limit),
    [messages, query, limit],
  );
  const days = useMemo(() => daysOfMessages(visibleMessages), [visibleMessages]);
  const showIntro =
    props.desktopIntro &&
    chatApp &&
    !query &&
    !before &&
    messages.length <= limit &&
    !error &&
    !terminal.offline &&
    (messages.length ? resolved || !!viewed : !pending && !viewed && (resolved || (terminal.turn ?? 0) === 0));
  const availableDays = useMemo(
    () =>
      daysOfMessages(messages)
        .filter((day) => day.key)
        .toReversed(),
    [messages],
  );
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const feed = useRef<HTMLDivElement>(null);
  const ready = messages.length > 0;
  const cached = useRef(ready);
  useLayoutEffect(
    () => (ready ? afterMessages(connection, id, cached.current, feed.current) : undefined),
    [connection, id, ready],
  );
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!props.onDraftOpen) return;
    const composer = field.current;
    if (composer && !composer.disabled) {
      composer.focus({ preventScroll: true });
      composer.setSelectionRange(composer.value.length, composer.value.length);
    }
    props.onDraftOpen();
  }, [props.onDraftOpen]);
  const stack = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (!query || !feed.current) return;
    follow.current = false;
    feed.current.scrollTop = 0;
  }, [query, resolved]);
  const applied = useRef<ChatTarget | undefined>(undefined);
  const target = props.savedTarget;
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!target || !resolved || applied.current === target) return;
    applied.current = target;
    const index = messages.findIndex(
      (m) => m.time === target.time && ("role" in target ? m.role === target.role : teamText(m.text) === target.body),
    );
    setMissing(index < 0);
    if (index < 0) return;
    follow.current = false;
    setLimit((n) => Math.max(n, messages.length - index));
    setContextMessage(messages[index]);
  }, [messages, resolved, target]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const update = (value: string) => {
    writeMail(core, { id, title }, value, "draft");
  };
  useLayoutEffect(() => {
    const node = field.current;
    if (node) {
      node.style.height = "auto";
      node.style.height = Math.min(node.scrollHeight, 132) + "px";
    }
  }, [draft, voice.state.kind]);
  useLayoutEffect(() => {
    const box = feed.current;
    const body = stack.current;
    if (!box || !body) return undefined;
    const down = () => {
      if (follow.current) box.scrollTop = box.scrollHeight;
    };
    const observer = new ResizeObserver(down);
    observer.observe(box);
    observer.observe(body);
    down();
    return () => observer.disconnect();
  }, []);
  const bottom = () => {
    request.current++;
    setPaging(false);
    setPageError(null);
    if (viewed) {
      setArchive(undefined);
      setLimit(16);
    }

    setContextMessage(undefined);
    follow.current = true;
    setAway(false);
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  };
  const on = machineOf(address) ?? null;
  const readImage = useCallback(
    async (path: string) => {
      if (!cwd || cwd === "/" || !path.startsWith(cwd + "/") || !/\.(png|jpe?g|webp|gif)$/i.test(path)) return null;
      const read = await readContainedFile(connection, path, on, { kind: "folder", folder: cwd });
      return read.kind === "read" ? new Blob([new Uint8Array(read.data)], { type: imageType(path) }) : null;
    },
    [connection, cwd, on],
  );
  const waiting = terminal.status?.state === "blocked" || terminal.status?.state === "error";
  const recording = chatApp && voice.state.kind !== "idle";
  const [draggingFiles, setDraggingFiles] = useState(false);
  const locked = disabled || waiting || sending || recording;
  function attach(selected: readonly File[]) {
    const accepted = selected.filter(
      (file) => (props.openFiles || previewableImage(file)) && file.size <= MAX_PUT_BYTES,
    );
    setProblem(
      accepted.length !== selected.length || files.length + accepted.length > 4
        ? props.openFiles
          ? "Choose up to four files, each 8 MB or smaller."
          : "Choose up to four PNG, JPEG, GIF or WebP images, each 8 MB or smaller."
        : "",
    );
    setFiles([...files, ...accepted].slice(0, 4));
  }
  async function submit() {
    if (locked || (!draft.trim() && !files.length)) return;
    setSending(true);
    setProblem("");
    try {
      const uploaded = files.length ? await sendFiles(connection, address, files) : null;
      if (uploaded?.refused.length) {
        setProblem(uploaded.refused.join(" "));
        return;
      }
      const sent = [draft.trim(), uploaded ? quotePaths(uploaded.texts).trim() : ""].filter(Boolean).join("\n");
      const current = await connection.call("terminal.get", { terminal: address });
      if (!alive.current) return;
      if (!currentCodex(terminal, current)) {
        setProblem("The active session changed or needs approval. Check Terminal before sending.");
        return;
      }
      await connection.call("terminal.send", { terminal: address, text: sent, force: false });
      setPending({ text: draft.trim(), sent, files, after: messages.at(-1)?.time ?? "" });
      writeMail(core, { id, title }, draft.trim() || files.map((file) => file.name).join(", "), "sent", draft);
      setFiles([]);
      refresh((n) => n + 1);
      bottom();
    } catch {
      setProblem("Delivery unconfirmed. Check Terminal before retrying.");
    } finally {
      setSending(false);
    }
  }
  const echo = pending
    ? messages.findLast((m) => m.role === "user" && m.text.trim() === pending.sent && m.time > pending.after)
    : undefined;
  const busy = terminal.status?.state === "working";
  return (
    <ChatLinks connection={connection} on={on} root={cwd ?? ""}>
      {props.filesOpen && (
        <Suspense fallback={<p role="status">Opening files…</p>}>
          <SharedFiles
            messages={messages}
            cwd={cwd ?? ""}
            loaded={resolved || (terminal.turn ?? 0) === 0}
            error={error || !!terminal.offline}
            retry={() => refresh((n) => n + 1)}
            preview={(time, part) => attachmentPreview(connection, terminal, time, part)}
          />
        </Suspense>
      )}
      <div
        className="chat-phone"
        onDragOver={(event) => {
          if (!props.openFiles || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = locked ? "none" : "copy";
          setDraggingFiles(!locked);
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
            setDraggingFiles(false);
        }}
        onDrop={(event) => {
          setDraggingFiles(false);
          if (!props.openFiles || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.stopPropagation();
          if (!locked) {
            attach(filesOf(event.dataTransfer));
            field.current?.focus();
          }
        }}
        style={{ ...theme(face), marginBottom: inset, ...(props.filesOpen ? { display: "none" } : {}) }}
      >
        {draggingFiles && !locked && (
          <div className="chat-drop-target" role="status">
            <Upload size={28} aria-hidden />
            <strong>Drop files to attach to {title}</strong>
          </div>
        )}
        <ApprovalOverlay
          connection={connection}
          terminal={terminal}
          output={(below) => (
            <>
              <div className="chat-scroll-wrap">
                <div
                  className="chat-scroll"
                  ref={feed}
                  onScroll={(e) => {
                    const box = e.currentTarget;
                    follow.current = !query && box.scrollHeight - box.scrollTop - box.clientHeight < 68;
                    setAway(!follow.current);
                  }}
                >
                  <div
                    ref={stack}
                    className="chat-stack"
                    data-empty-intro={(showIntro && !messages.length) || undefined}
                  >
                    {target && missing && <p role="status">This message is outside the recent conversation history.</p>}
                    {query && resolved && (
                      <p role="status" className="dm-match-count">
                        {visibleMessages.length === 0
                          ? "No matching messages"
                          : visibleMessages.length === 1
                            ? "1 matching message"
                            : visibleMessages.length + " matching messages"}
                      </p>
                    )}
                    {query &&
                      before &&
                      (searchedToStart ? (
                        <p className="dm-match-count" role="status">
                          No earlier matches
                        </p>
                      ) : (
                        <button
                          type="button"
                          className="chat-earlier"
                          disabled={paging}
                          onClick={() => void loadPage("older", query)}
                        >
                          {paging
                            ? "Searching earlier messages…"
                            : pageError === "older"
                              ? "Retry earlier search"
                              : "Search earlier messages"}
                        </button>
                      ))}
                    {!query && before && messages.length <= limit && (
                      <button
                        type="button"
                        className="chat-earlier"
                        disabled={paging}
                        onClick={() => void loadPage("older")}
                      >
                        {paging
                          ? "Loading earlier messages…"
                          : pageError === "older"
                            ? "Retry earlier messages"
                            : "Load earlier history"}
                      </button>
                    )}
                    {!query && messages.length > limit ? (
                      <button
                        type="button"
                        className="chat-earlier"
                        onClick={() => {
                          const box = feed.current;
                          const height = box?.scrollHeight ?? 0;
                          setLimit((n) => n + 16);
                          requestAnimationFrame(() => {
                            if (box) box.scrollTop += box.scrollHeight - height;
                          });
                        }}
                      >
                        Earlier messages
                      </button>
                    ) : null}
                    {showIntro && (
                      <div className="dm-history-intro">
                        <h3>
                          <Avatar face={face} size={messages.length ? 56 : 96} />
                          {face.name}
                        </h3>
                        <p>
                          This is the beginning of your direct message history with <strong>{face.name}</strong>.
                        </p>
                        {!messages.length && (
                          <div className="dm-intro-prompts" aria-label="Suggested prompts">
                            {suggestedPrompts.map(([label, text]) => (
                              <button
                                type="button"
                                key={label}
                                disabled={locked}
                                onClick={() => {
                                  update([draft, text].filter(Boolean).join("\n"));
                                  field.current?.focus();
                                }}
                              >
                                <CornerDownRight size={14} aria-hidden />
                                {label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {days.map((day, index) => (
                      <div className="chat-day" key={day.key + index}>
                        {chatApp && day.key && (
                          <div className="chat-day-divider">
                            {query ? (
                              <time dateTime={day.first} title={calendarDate.format(new Date(day.first))}>
                                {dayLabel(day.key, day.first, today, yesterday)}
                              </time>
                            ) : (
                              <Menu
                                align="center"
                                modal={false}
                                trigger={
                                  <button
                                    type="button"
                                    className="chat-date-jump"
                                    aria-label={"Jump to date, " + calendarDate.format(new Date(day.first))}
                                  >
                                    <time dateTime={day.first} title={calendarDate.format(new Date(day.first))}>
                                      {dayLabel(day.key, day.first, today, yesterday)}
                                    </time>
                                    <ChevronDown size={12} aria-hidden />
                                  </button>
                                }
                              >
                                {availableDays.map((destination) => (
                                  <MenuItem
                                    key={destination.first}
                                    onClick={() => {
                                      const message = destination.messages[0];
                                      if (!message) return;
                                      follow.current = false;
                                      setLimit((n) => Math.max(n, messages.length - messages.indexOf(message)));
                                      setContextMessage({ ...message });
                                      requestAnimationFrame(() => {
                                        const row = stack.current?.querySelector<HTMLElement>(
                                          'article[aria-current="location"]',
                                        );
                                        row?.focus({ preventScroll: true });
                                        row?.scrollIntoView({ block: "center" });
                                      });
                                    }}
                                  >
                                    {calendarDate.format(new Date(destination.first))}
                                  </MenuItem>
                                ))}
                                <MenuItem onClick={bottom}>Latest message</MenuItem>
                              </Menu>
                            )}
                          </div>
                        )}
                        {day.messages.map((m, i) => (
                          <Bubble
                            session={id}
                            face={face}
                            focusRequest={target?.time === m.time ? target : undefined}
                            inContext={
                              !query &&
                              contextMessage?.time === m.time &&
                              contextMessage.role === m.role &&
                              contextMessage.text === m.text
                            }
                            searchQuery={query}
                            showContext={
                              query && props.closeSearch
                                ? () => {
                                    follow.current = false;
                                    setLimit((n) => Math.max(n, messages.length - messages.indexOf(m) + 1));
                                    setContextMessage(m);
                                    props.closeSearch?.();
                                  }
                                : undefined
                            }
                            preview={(part) => attachmentPreview(connection, terminal, m.time, part, viewed?.cursor)}
                            previous={query ? undefined : day.messages[i - 1]}
                            key={m.time + "-" + i}
                            message={echo === m && pending ? { ...m, text: pending.text } : m}
                            files={echo === m ? pending?.files : undefined}
                            path={cwd + "/chat.md"}
                            readImage={readImage}
                          />
                        ))}
                      </div>
                    ))}
                    {viewed && (
                      <div className="archive-navigation">
                        {viewed.newer.length > 0 && (
                          <button
                            className="chat-earlier"
                            type="button"
                            disabled={paging}
                            onClick={() => void loadPage("newer")}
                          >
                            {pageError === "newer" ? "Retry newer messages" : "Newer messages"}
                          </button>
                        )}
                        <button className="chat-earlier" type="button" onClick={bottom}>
                          Back to latest messages
                        </button>
                      </div>
                    )}
                    {!viewed &&
                    !messages.length &&
                    !pending &&
                    !error &&
                    !terminal.offline &&
                    chatApp &&
                    (resolved || (terminal.turn ?? 0) === 0) ? (
                      showIntro ? null : (
                        <p className="chat-first-message">Start a conversation with {face.name}.</p>
                      )
                    ) : !viewed && !messages.length && !pending && terminal.offline ? (
                      <p role="status" className="chat-first-message">
                        Offline · Waiting to reconnect
                      </p>
                    ) : !viewed && !messages.length && !pending && screen === null && !error ? (
                      <div role="status" aria-label="Opening conversation" className="chat-loading">
                        <i />
                        <i />
                        <i />
                      </div>
                    ) : null}
                    {screen !== null && !chatApp ? (
                      <details className="chat-output" open={!chatApp && !waiting}>
                        <summary>Live terminal output</summary>
                        <pre>{screen || "Waiting for output…"}</pre>
                      </details>
                    ) : null}
                    {!viewed && !query && pending && !echo ? (
                      <Bubble
                        face={face}
                        message={{ role: "user", text: pending.text, time: "" }}
                        files={pending.files}
                        path=""
                        readImage={readImage}
                      />
                    ) : null}
                    {busy ? (
                      <div role="status" className="chat-progress">
                        <span />
                        {chatApp ? "Working…" : terminal.status?.msg || "Working…"}
                      </div>
                    ) : null}
                    {error ? (
                      <button type="button" className="chat-earlier" onClick={() => refresh((n) => n + 1)}>
                        Couldn’t refresh · Retry
                      </button>
                    ) : null}
                  </div>
                </div>
                {away ? (
                  <button className="chat-down" aria-label="Latest message" type="button" onClick={bottom}>
                    <ArrowDown size={19} />
                  </button>
                ) : null}
              </div>
              {below}
            </>
          )}
        />
        {problem ? (
          <p className="chat-note" role="alert">
            {problem}
          </p>
        ) : null}
        <form
          className="chat-compose"
          data-recording={recording || undefined}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {files.length ? (
            <div className="chat-attachments">
              {files.map((file, i) => (
                <button
                  type="button"
                  disabled={sending}
                  key={i}
                  aria-label={"Remove " + file.name}
                  onClick={() => setFiles(files.filter((_, index) => index !== i))}
                >
                  <Thumbnail file={file} />
                  <X size={16} />
                </button>
              ))}
            </div>
          ) : null}
          {recording &&
          (voice.state.kind === "listening" || voice.state.kind === "transcribing" || voice.state.kind === "ready") ? (
            <Recording voice={voice} insert={(text) => update([draft, text].filter(Boolean).join(" "))} />
          ) : (
            <>
              {" "}
              {voice.state.kind !== "idle" ? (
                <VoiceDock
                  voice={voice}
                  target={title}
                  onType={(text) => update([draft, text].filter(Boolean).join(" "))}
                  onClose={() => field.current?.focus()}
                />
              ) : null}
              <div hidden={recording} className="compose-fields">
                {" "}
                {chatApp && <FormatBar field={field} change={update} />}
                <textarea
                  data-chat-format={chatApp || undefined}
                  ref={field}
                  rows={1}
                  aria-label="Message Codex"
                  placeholder={
                    waiting
                      ? "Respond to the request first"
                      : disabled
                        ? "Session unavailable"
                        : "Message " + face.name + "…"
                  }
                  value={draft}
                  disabled={disabled || sending}
                  onChange={(e) => update(e.target.value)}
                  onPaste={(e) => {
                    const pasted = [...e.clipboardData.files];
                    if (pasted.length) {
                      e.preventDefault();
                      attach(pasted);
                    } else if (chatApp) pasteLink(e, update);
                  }}
                  onKeyDown={(e) => {
                    if (
                      props.openFiles &&
                      !locked &&
                      (e.metaKey || e.ctrlKey) &&
                      !e.shiftKey &&
                      !e.altKey &&
                      e.key.toLowerCase() === "o"
                    ) {
                      e.preventDefault();
                      if (!e.repeat) input.current?.click();
                      return;
                    }
                    if (chatApp) formatShortcut(e, update);
                    if (
                      e.key === "Enter" &&
                      (e.metaKey ||
                        e.ctrlKey ||
                        (chatApp && !e.shiftKey && window.matchMedia("(pointer:fine)").matches)) &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                />
                <div className="chat-actions">
                  <input
                    hidden
                    type="file"
                    multiple
                    accept={props.openFiles ? undefined : "image/png,image/jpeg,image/webp,image/gif"}
                    ref={input}
                    onChange={(e) => {
                      attach([...(e.target.files ?? [])]);
                      e.target.value = "";
                    }}
                  />
                  {props.openFiles ? (
                    <Menu
                      disabled={locked}
                      modal={false}
                      trigger={
                        <button type="button" aria-label="Attach files" title="Attach">
                          <Plus size={21} />
                        </button>
                      }
                    >
                      <MenuItem icon={<Upload />} keys={["⌘", "O"]} onClick={() => input.current?.click()}>
                        Upload from your computer
                      </MenuItem>
                      <MenuItem icon={<Files />} onClick={props.openFiles}>
                        Browse files in this conversation
                      </MenuItem>
                    </Menu>
                  ) : (
                    <button
                      type="button"
                      aria-label="Attach images"
                      disabled={locked}
                      onClick={() => input.current?.click()}
                    >
                      <Plus size={21} />
                    </button>
                  )}
                  <span className="chat-status">
                    {sending
                      ? "Sending…"
                      : waiting
                        ? "Needs you"
                        : busy
                          ? "Working"
                          : disabled
                            ? "Unavailable"
                            : "Codex"}
                  </span>
                  {voice.state.kind === "idle" && !locked ? (
                    <DictateButton prominent voice={voice} target={title} />
                  ) : null}
                  <button
                    type="submit"
                    className="chat-send"
                    aria-label="Send message"
                    disabled={locked || (!draft.trim() && !files.length)}
                  >
                    <SendHorizontal size={18} strokeWidth={2} />
                  </button>
                </div>
              </div>
            </>
          )}{" "}
        </form>
      </div>
    </ChatLinks>
  );
}

function Recording({ voice, insert }: { voice: Voice; insert: (text: string) => void }) {
  const { state, dictation } = voice;
  const now = useNow(1000, state.kind === "listening" || state.kind === "transcribing");
  const seconds = "since" in state ? Math.max(0, Math.floor((now - state.since) / 1000)) : 0;
  const ready = state.kind === "ready";
  return (
    <div className="record-line">
      <button type="button" aria-label="Cancel dictation" onClick={() => dictation.close()}>
        <X size={20} />
      </button>
      <div>
        {ready ? (
          <textarea
            aria-label="Review dictation"
            rows={2}
            value={state.transcript}
            onChange={(e) => dictation.edit(e.target.value)}
          />
        ) : (
          <>
            <div className="record-meter">
              <AudioLines size={18} />
              <span>{state.kind === "listening" ? "Listening" : "Transcribing…"}</span>
              <time>
                {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </time>
            </div>
            {state.kind === "listening" && state.text && (
              <p
                ref={(el) => {
                  if (el) el.scrollTop = el.scrollHeight;
                }}
              >
                {state.text}
              </p>
            )}
          </>
        )}
      </div>
      <button
        type="button"
        aria-label={ready ? "Use transcript" : "Finish dictation"}
        disabled={ready ? !state.transcript.trim() : state.kind !== "listening"}
        onClick={() => {
          if (ready) {
            const value = dictation.take();
            if (value) insert(value);
          } else dictation.stop();
        }}
      >
        {ready ? <Check size={20} /> : <Square size={14} fill="currentColor" />}
      </button>
    </div>
  );
}
