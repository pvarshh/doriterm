import { SectionPicker, type SidebarSection } from "./section-picker.tsx";
import { suggestedPrompts } from "./suggested-prompts.ts";
import { DisplaySettings, MessageDisplay, inboxDate, useDisplaySettings } from "./message-display.tsx";
import { WorkspaceAppearance, useWorkspaceAppearance } from "./workspace-appearance.tsx";
import { historyKey, useDMPreviews } from "./dm-preview.ts";
import { appendDraft } from "./mailbox.ts";
import { DMPreviewLine, MailboxView, SidebarDraftCount } from "./mailbox-view.tsx";
import { RowActions } from "./row-actions.tsx";
import { useAskSession } from "../session-context.ts";
import { TITLE_LABEL } from "../session-actions.ts";
import { z } from "zod";
import { TaskBoard, useBoardView } from "./task-board.tsx";
import { beginOpen, recentOpens } from "./open-timing.ts";
import { SidebarEdge } from "../sidebar-edge.tsx";
import { MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH } from "../layout.ts";
import { guardedLocalStorage, browserStorage } from "../../storage/guarded.ts";
import {
  FormatBar,
  formatShortcut,
  pasteLink,
  Later,
  Unread,
  same,
  type ChatTarget,
  type UnreadMark,
  type Saved,
} from "./workspace.tsx";
import { Teams, type ChannelNavigation } from "./teams.tsx";
import { ConnectionLine } from "../reconnect-status.tsx";
import { chatApp } from "../../appearance/chat-mode.ts";
import type { HcConnection } from "@doriface/client";
import {
  Dialog,
  Menu,
  MenuItem,
  MenuCaption,
  MenuSubmenu,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from "@doriface/ui";
import {
  Files,
  Shapes,
  Hash,
  House,
  Clock,
  CircleCheck,
  SearchCode,
  SunMoon,
  PanelsTopLeft,
  ContactRound,
  Columns3,
  ArrowRight,
  PanelLeft,
  Info,
  Star,
  Bell,
  MessagesSquare,
  Bookmark,
  ChevronDown,
  ArrowLeft,
  ChevronRight,
  Ellipsis,
  EllipsisVertical,
  MessageCircle,
  Plus,
  Search,
  Smartphone,
  SquarePen,
  SquareTerminal,
  X,
} from "lucide-react";
import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useSoftKeyboard } from "../../terminal/keyboard-inset.ts";
import { useDictation } from "../../voice/use-dictation.ts";
import { agentKind } from "../agent-kind.ts";
import { formatAge, terminalTitle, type Session } from "../model.ts";
import { useNow } from "../use-now.ts";
import { useShown } from "../use-shown.ts";
import { useSpaceSelection } from "../space-selection.ts";
import { Avatar, faceFor, PersonaPicker, theme, type Persona } from "./persona.tsx";

const WorkspaceFiles = lazy(() => import("./workspace-files.tsx"));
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
  start: (near: Session | undefined, name: string, failed: () => void) => void;
  connect: () => void;
  children: ReactNode;
}
function isTeamRoute(t: Session): boolean {
  const owner = t.labels["factory.route.owner"];
  if (!owner) return false;
  try {
    const route: unknown = JSON.parse(owner);
    return Array.isArray(route) && typeof route[0] === "string" && route[0].startsWith("dori.team.");
  } catch {
    return false;
  }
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
  return chatApp ? <ChatHome key={props.connection.hello.core.id} {...props} /> : props.children;
}
interface HistoryEntry {
  section: string;
  session?: string;
  channel?: string;
  taskId?: string;
  agentsView?: boolean;
  inboxOnly?: boolean;
  title?: string;
}
const vipId = (t: Session) => t.address + "#" + t.created_ms;

const previewVersion = (t: Session) => JSON.stringify([historyKey(t), t.turn, t.status_ms]);

function ChatHome(props: Props) {
  const previews = useDMPreviews(props.connection);
  const ask = useAskSession();
  const { sessions, narrow, active, open, children } = props;
  const displaySettings = useDisplaySettings();
  const appearance = useWorkspaceAppearance();
  const { dark } = appearance;
  const [more, menu] = useState(false);
  const [split, setSplit] = useState(() => guardedLocalStorage().getItem("factory.sidebar.collapsed") === "1");
  function setSidebarCollapsed(collapsed: boolean) {
    setSplit(collapsed);
    guardedLocalStorage().setItem("factory.sidebar.collapsed", collapsed ? "1" : "0");
  }
  const [savedWidth, resizeSidebar] = useState(() => {
    const width = Number(guardedLocalStorage().getItem("factory.sidebar.width"));
    return width >= MIN_SIDEBAR_WIDTH && width <= MAX_SIDEBAR_WIDTH ? width : undefined;
  });
  useEffect(() => {
    if (savedWidth === undefined) return;
    const persistWidth = () => guardedLocalStorage().setItem("factory.sidebar.width", String(savedWidth));
    const timer = window.setTimeout(persistWidth, 120);
    window.addEventListener("pagehide", persistWidth);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", persistWidth);
    };
  }, [savedWidth]);
  const sectionKey = "factory.desktop.section." + props.connection.hello.core.id;
  const [page, navigate] = useState(() => {
    const saved = narrow ? null : guardedLocalStorage().getItem(sectionKey);
    return saved && ["DMs", "Activity", "Later", "Board", "Files", "Agents & tools", "Drafts & sent"].includes(saved)
      ? saved
      : "Home";
  });
  useEffect(() => {
    if (!narrow) guardedLocalStorage().setItem(sectionKey, page);
  }, [narrow, page, sectionKey]);
  const [recent, record] = useState<HistoryEntry[]>(() => [{ section: page }]);
  const [cursor, move] = useState(0);
  const boardView = useBoardView();
  const [restoredTask, setRestoredTask] = useState<string>();
  const [draftToFocus, focusDraft] = useState<string>();
  const [dmQuery, findDM] = useState("");
  const [prefPane, setPrefPane] = useState<"VIP" | "Appearance" | "Messages & media" | null>(null);
  const [vipSearch, setVipSearch] = useState("");
  const [dmScope, setDMScope] = useState("All conversations");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [savedTarget, revealSaved] = useState<ChatTarget>();
  const bookmarkKey = "factory.bookmarks." + props.connection.hello.core.id;
  const [bookmarks, setBookmarks] = useState(() => {
    try {
      return z
        .object({
          vipUnreads: z.boolean().default(true),
          vip: z.array(z.string()).default([]),
          starred: z.array(z.string()),
          sections: z.array(z.object({ name: z.string(), channels: z.array(z.string()) })).default([]),
          unread: z
            .array(z.object({ session: z.string(), time: z.string(), role: z.enum(["assistant", "user"]) }))
            .default([]),
          saved: z.array(
            z.object({
              from: z.string(),
              body: z.string(),
              time: z.string(),
              session: z.string().optional(),
              channel: z.string().optional(),
              agents: z.boolean().optional(),
            }),
          ),
        })
        .parse(JSON.parse(browserStorage("localStorage").getItem(bookmarkKey) ?? "{}"));
    } catch {
      return {
        vipUnreads: true,
        vip: [] as string[],
        starred: [] as string[],
        sections: [] as { name: string; channels: string[] }[],
        saved: [] as Saved[],
        unread: [] as UnreadMark[],
      };
    }
  });
  const { starred, saved } = bookmarks;
  const [removedBookmark, setRemovedBookmark] = useState<{ item: Saved; index: number }>();
  const recipientField = useRef<HTMLInputElement>(null);
  const unsentField = useRef<HTMLTextAreaElement>(null);
  const savedList = useRef<HTMLDivElement>(null);
  const undoBookmark = useRef<HTMLButtonElement>(null);
  function moveConversation(id: string, destination: boolean | string) {
    setBookmarks((old) => {
      const sections = old.sections.map((section) => ({
        ...section,
        channels: section.channels.filter((channel) => channel !== id),
      }));
      const nextStars = old.starred.filter((channel) => channel !== id);
      if (destination === true) nextStars.push(id);
      if (typeof destination === "string") {
        const section = sections.find((item) => item.name === destination);
        if (section) section.channels.push(id);
        else sections.push({ name: destination, channels: [id] });
      }
      return { ...old, sections, starred: nextStars };
    });
    if (destination === true) expandStars(true);
  }
  function save(update: (list: Saved[]) => Saved[]) {
    setBookmarks((old) => ({ ...old, saved: update(old.saved) }));
  }
  useEffect(() => {
    try {
      browserStorage("localStorage").setItem(bookmarkKey, JSON.stringify(bookmarks));
    } catch {
      /* Keep the current session usable when storage is full. */
    }
  }, [bookmarks, bookmarkKey]);
  const [starsExpanded, expandStars] = useState(true);
  const [collapsed, collapse] = useState(false);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const [dmWidth, setDMWidth] = useState(() => {
    const stored = Number(guardedLocalStorage().getItem("factory.dm-list.width"));
    return stored >= MIN_SIDEBAR_WIDTH && stored <= 720 ? stored : undefined;
  });
  const isDMList = page === "DMs";
  const [dmClosed, setDMClosed] = useState(false);
  const inboxOnly = !narrow && isDMList && dmClosed;
  function closeDM() {
    setDMClosed(true);
    if (split) setSidebarCollapsed(false);
    rememberVisit({ section: "DMs", inboxOnly: true });
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#factory-chat-sidebar input")?.focus());
  }
  const sidebarMax = isDMList ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(720, windowWidth - 460)) : MAX_SIDEBAR_WIDTH;
  const dmDefault = Math.min(546, Math.round(windowWidth * 0.36));
  const sidebarWidth = isDMList ? Math.min(dmWidth ?? savedWidth ?? dmDefault, sidebarMax) : (savedWidth ?? 253);
  useEffect(() => {
    if (dmWidth === undefined) return;
    const persist = () => guardedLocalStorage().setItem("factory.dm-list.width", String(dmWidth));
    const timer = window.setTimeout(persist, 120);
    window.addEventListener("pagehide", persist);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", persist);
    };
  }, [dmWidth]);
  const directory = !narrow && page === "Agents & tools";
  const [agentQuery, searchAgents] = useState("");
  const [profileId, showProfile] = useState("");
  const profileTrigger = useRef<HTMLButtonElement | null>(null);
  function closeProfile() {
    showProfile("");
    profileTrigger.current?.focus();
  }
  const [agentScope, setAgentScope] = useState("All agents");
  const board = page === "Board";
  const mailbox = !narrow && page === "Drafts & sent";
  const [teamsVisible, showTeams] = useState(false);
  const channelNavigation = useRef<ChannelNavigation>(null);
  const [sectionSlot, setSectionSlot] = useState<HTMLDivElement | null>(null);
  const [starredSlot, setStarredSlot] = useState<HTMLDivElement | null>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const search = useRef<HTMLInputElement>(null);
  function visit(next: string, at?: number) {
    setNewChat(false);
    if (next === "More") {
      menu(true);
      return;
    }
    searchAgents("");
    showProfile("");
    setAgentScope("All agents");
    if (at !== undefined) move(at);
    else rememberVisit({ section: next });
    setRemovedBookmark(undefined);
    setRestoredTask(at === undefined ? undefined : recent[at]?.taskId);
    findDM("");
    if (!narrow && split && next !== "Board") setSidebarCollapsed(false);
    setDMClosed(at !== undefined && !!recent[at]?.inboxOnly);
    navigate(next);
    collapse(false);
    setFilter("");
    channelNavigation.current?.close();
    if (next === "Search") requestAnimationFrame(() => search.current?.focus());
  }
  const [jump, setJump] = useState<string | null>(null);
  const [jumpIndex, setJumpIndex] = useState(0);
  const [jumpChannels, setJumpChannels] = useState<ReturnType<ChannelNavigation["channels"]>>([]);
  function openJump() {
    setJumpChannels(channelNavigation.current?.channels() ?? []);
    setJumpIndex(0);
    setJump("");
  }
  const [tabsOpen, showTabs] = useState(false);
  const [tabQuery, searchTabs] = useState("");
  const [tools, setTools] = useState(false);
  const [launchName, trackLaunch] = useState("");
  const [reviewLaunch, setReviewLaunch] = useState(false);
  const launching = launchName ? sessions.find((session) => session.name === launchName) : undefined;
  const setup = !!launchName && !narrow;
  const [hooksFor, setHooksFor] = useState("");
  const launchAddress = launching?.address;
  const hookReview = !!launchName && hooksFor === launchName;
  useEffect(() => {
    if (!setup || reviewLaunch || !launchAddress) return;
    let stopped = false;
    let timer = 0;
    async function checkPrompt(address: string) {
      try {
        const screen = await props.connection.call("terminal.read", { terminal: address, lines: 0 });
        if (!stopped && /Hooks need review/i.test(screen.text) && /Review hooks/i.test(screen.text)) {
          setHooksFor(launchName);
          return;
        }
      } catch {
        // The terminal can be unavailable while its process starts.
      }
      if (!stopped) timer = window.setTimeout(() => void checkPrompt(address), 2000);
    }
    void checkPrompt(launchAddress);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [setup, launchName, launchAddress, props.connection, reviewLaunch]);
  useEffect(() => {
    if (launching && (launching.state !== "live" || launching.status?.app === "codex")) trackLaunch("");
  }, [launching]);
  const [newChat, setNewChat] = useState(false);
  const [pickProject, setPickProject] = useState(false);
  const [recipient, setRecipient] = useState("");
  const unsentKey = "factory.unaddressed." + props.connection.hello.core.id;
  const [unsent, setUnsent] = useState(() => guardedLocalStorage().getItem(unsentKey) ?? "");
  function editUnsent(text: string) {
    setUnsent(text);
    if (text) guardedLocalStorage().setItem(unsentKey, text);
    else guardedLocalStorage().removeItem(unsentKey);
  }
  function newMessage() {
    if (!narrow) visit("DMs");
    setRecipient("");
    setJumpIndex(0);
    setPickProject(false);
    setJumpChannels(channelNavigation.current?.channels() ?? []);
    setNewChat(true);
  }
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
  const tabs = live.filter((t) => t.state === "live" || t.offline);
  const matches = tabs.filter((t) =>
    [names.get(t.address), subject(t), t.name].join(" ").toLowerCase().includes(tabQuery.trim().toLowerCase()),
  );
  const agents = live
    .filter((s) => s.state === "live" && agentKind(s) === "codex")
    .map((t) => ({
      t,
      face:
        overrides[t.address] ??
        faceFor(
          t.address,
          Object.keys(t.labels).some((k) => k.startsWith("dori.team.")) ? t.labels["herdr.name"] : undefined,
        ),
      title: t.labels[TITLE_LABEL] || names.get(t.address) || subject(t),
      time: t.status_ms ?? t.created_ms,
    }))
    .toSorted((a, b) => b.time - a.time);
  // Background routes run the captain and team conversations for existing members.
  // Keep their sessions addressable through All tabs, outside the workspace roster.
  const workspaceAgents = agents.filter(({ t }) => !isTeamRoute(t));
  const chats = workspaceAgents.filter(
    ({ t }) => !Object.entries(t.labels).some(([key, name]) => key.startsWith("dori.team.") && name),
  );
  const lastChatKey = "factory.desktop.last-chat." + props.connection.hello.core.id;
  const [fallback, remember] = useState(() => guardedLocalStorage().getItem(lastChatKey));
  const selected =
    agents.find(({ t }) => t.address === active) ??
    (narrow ? undefined : (chats.find(({ t }) => vipId(t) === fallback) ?? (props.loaded ? chats[0] : undefined)));
  const selectedId = selected?.t.address;
  const selectedSession = selected && vipId(selected.t);
  useEffect(() => {
    if (!selectedSession || setup || narrow) return;
    remember(selectedSession);
    guardedLocalStorage().setItem(lastChatKey, selectedSession);
  }, [selectedSession, setup, narrow, lastChatKey]);
  const unreadIds = new Set(bookmarks.unread.map((item) => item.session));
  const isUnread = (t: Session) => unreadIds.has(t.address + "#" + t.created_ms);

  const isVIP = (t: Session) => bookmarks.vip.includes(vipId(t));
  const unreadCount = chats.filter(({ t }) => isUnread(t)).length;
  const shown = chats
    .filter(({ t }) => page !== "DMs" || narrow || !unreadOnly || isUnread(t))
    .filter(
      ({ t }) =>
        page !== "DMs" || narrow || dmScope !== "VIP" || bookmarks.vip.includes(t.address + "#" + t.created_ms),
    )
    .filter(
      (c) =>
        page !== "DMs" || !dmQuery || [c.title, c.face.name].join(" ").toLowerCase().includes(dmQuery.toLowerCase()),
    )
    .toSorted((a, b) => {
      if (page === "DMs") {
        const aTime = previews.get(historyKey(a.t))?.time || a.time;
        const bTime = previews.get(historyKey(b.t))?.time || b.time;
        return bTime - aTime;
      }
      return (
        Number(isVIP(b.t)) - Number(isVIP(a.t)) ||
        Number(starred.includes(b.t.address)) - Number(starred.includes(a.t.address))
      );
    })
    .filter(
      ({ title, face, t }) =>
        (page !== "Activity" || !["Ready"].includes(activity(t))) &&
        [title, face.name, subject(t), activity(t)].join(" ").toLowerCase().includes(filter.trim().toLowerCase()),
    );
  const profile = directory && profileId ? chats.find(({ t }) => vipId(t) === profileId) : undefined;
  const directoryChats = directory
    ? chats.filter(({ title, face, t }) => {
        if (agentScope === "Starred" && !starred.includes(t.address)) return false;
        if (agentScope === "Working" && activity(t) !== "Working") return false;
        if (agentScope === "Needs attention" && !["Needs you", "Check chat", "Reconnecting"].includes(activity(t)))
          return false;
        return (title + " " + face.name).toLowerCase().includes(agentQuery.trim().toLowerCase());
      })
    : [];
  const destinationQuery = jump ?? (newChat && !pickProject ? recipient : null);
  const candidates =
    destinationQuery === null
      ? []
      : [
          ...jumpChannels
            .filter((channel) => channel.visible || destinationQuery.trim())
            .map(({ id, title }) => ({
              id,
              name: "#" + title,
              face: null,
              search: "#" + title,
              choose: () => {
                if (!channelNavigation.current?.reopen(id)) return;
                if (jump === null && newChat && !narrow && unsent) {
                  appendDraft(
                    props.connection.hello.core.id,
                    { id: id + "/captain", title: "#" + title, channel: id, agents: false },
                    unsent,
                  );
                  editUnsent("");
                }
                if (board || mailbox) navigate("Home");
                rememberVisit({ section: board || mailbox ? "Home" : page, channel: id, title: "#" + title });
              },
            })),
          ...chats.map((chat) => ({
            id: chat.t.address,
            name: chat.title,
            face: chat.face,
            search: chat.title + " " + chat.face.name,
            choose: () => {
              if (jump === null && newChat && !narrow && unsent) {
                appendDraft(props.connection.hello.core.id, { id: vipId(chat.t), title: chat.title }, unsent);
                editUnsent("");
              }
              enter(chat.t);
            },
          })),
        ].filter((item) => item.search.toLowerCase().includes(destinationQuery.trim().toLowerCase()));
  const recentIds = recent
    .slice(0, cursor + 1)
    .toReversed()
    .flatMap((entry) =>
      entry.channel ? [entry.channel] : entry.session ? [entry.session.slice(0, entry.session.lastIndexOf("#"))] : [],
    );
  const recentDestinations = !destinationQuery?.trim()
    ? [...new Set(recentIds)].flatMap((id) => candidates.filter((item) => item.id === id)).slice(0, 6)
    : [];
  const destinations = [...recentDestinations, ...candidates.filter((item) => !recentDestinations.includes(item))];
  const highlighted = Math.min(jumpIndex, destinations.length - 1);
  function goToDestination(index: number) {
    const item = destinations[index];
    if (!item) return;
    if (jump === null) setNewChat(false);
    else setJump(null);
    item.choose();
  }
  function destinationKeys(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      goToDestination(highlighted);
      return;
    }
    if (!destinations.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    const next = (highlighted + (e.key === "ArrowDown" ? 1 : -1) + destinations.length) % destinations.length;
    setJumpIndex(next);
    const list = e.currentTarget.ownerDocument.getElementById(e.currentTarget.getAttribute("aria-controls") ?? "");
    list?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: "nearest" });
  }
  function rememberVisit(entry: HistoryEntry, departingTask?: string) {
    const current = recent[cursor];
    if (
      current?.section === entry.section &&
      current.session === entry.session &&
      current.channel === entry.channel &&
      current.inboxOnly === entry.inboxOnly &&
      current.agentsView === entry.agentsView
    )
      return;
    const previous = recent.slice(0, cursor + 1);
    if (departingTask && current?.section === "Board") previous[cursor] = { ...current, taskId: departingTask };
    const history = [...previous, entry].slice(-100);
    record(history);
    move(history.length - 1);
  }
  const historyChats = new Map(agents.map((chat) => [chat.t.address + "#" + chat.t.created_ms, chat]));
  const available = (entry: HistoryEntry) => !entry.session || historyChats.has(entry.session);
  const previousVisit = recent.findLastIndex((entry, at) => at < cursor && available(entry));
  const nextVisit = recent.findIndex((entry, at) => at > cursor && available(entry));
  function openUnread(t: Session) {
    const id = t.address + "#" + t.created_ms;
    const marker = bookmarks.unread.find((item) => item.session === id);
    revealSaved(marker);
    if (marker) setBookmarks((old) => ({ ...old, unread: old.unread.filter((item) => item.session !== id) }));
  }
  function restoreVisit(at: number) {
    const entry = recent[at];
    if (!entry) return;
    visit(entry.section, at);
    const chat = entry.session && historyChats.get(entry.session);
    if (chat) {
      openUnread(chat.t);
      open(chat.t.address);
    }
    if (entry.channel) channelNavigation.current?.reopen(entry.channel, entry.agentsView);
  }
  function enter(t: Session) {
    setNewChat(false);
    setDMClosed(false);
    focusDraft(undefined);
    openUnread(t);
    const destination = directory ? "DMs" : board || mailbox || page === "Later" ? "Home" : page;
    navigate(destination);
    if (agentKind(t) === "codex") {
      rememberVisit({
        section: destination,
        session: t.address + "#" + t.created_ms,
        title: t.labels[TITLE_LABEL] || names.get(t.address) || subject(t),
      });
    }
    if (inboxOnly || t.address !== selectedId)
      beginOpen(
        props.connection,
        t.address + "#" + t.created_ms,
        t.labels[TITLE_LABEL] || names.get(t.address) || subject(t),
      );
    channelNavigation.current?.close();
    open(t.address);
  }
  useEffect(() => {
    if (tools || more || setup) return;
    function shortcut(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return;
      if (
        !narrow &&
        !props.disabled &&
        e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "n"
      ) {
        e.preventDefault();
        if (!e.repeat) newMessage();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (narrow) visit("Search");
        else openJump();
        return;
      }
      if (!narrow && e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === "[" || e.key === "]")) {
        e.preventDefault();
        const at = e.key === "[" ? previousVisit : nextVisit;
        if (at >= 0) restoreVisit(at);
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("textarea,input,[contenteditable=true]")) return;
      if (e.key === "m" || e.code === "KeyM") {
        e.preventDefault();
        menu(true);
        return;
      }
      if (mailbox || board || teamsVisible) return;
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || !shown.length) return;
      const index = shown.findIndex((c) => c.t.address === selectedId);
      const next =
        shown[
          ((index < 0 ? (e.key === "ArrowDown" ? -1 : 0) : index) + (e.key === "ArrowDown" ? 1 : -1) + shown.length) %
            shown.length
        ];
      if (next) {
        e.preventDefault();
        enter(next.t);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  const projects = new Map<string, Session>();
  for (const { t } of chats) if (!t.offline && !projects.has(t.cwd)) projects.set(t.cwd, t);
  const choose = (near?: Session) => {
    setNewChat(false);
    const name = "chat-" + crypto.randomUUID().slice(0, 8);
    if (!narrow) {
      visit("Home");
      setReviewLaunch(false);
      trackLaunch(name);
    }
    props.start(near, name, () => trackLaunch((current) => (current === name ? "" : current)));
  };
  const groupStars = !narrow && (page === "Home" || board || mailbox);
  const vipUnread =
    page === "Home" && !narrow && bookmarks.vipUnreads ? shown.filter(({ t }) => isVIP(t) && isUnread(t)) : [];
  const remaining = vipUnread.length ? shown.filter((chat) => !vipUnread.includes(chat)) : shown;
  const pinned = groupStars ? remaining.filter(({ t }) => starred.includes(t.address)) : [];
  const mainChats = groupStars
    ? remaining.filter(
        ({ t }) =>
          !starred.includes(t.address) && !bookmarks.sections.some((section) => section.channels.includes(t.address)),
      )
    : shown;
  // Fetch only sidebar snippets, one at a time, after giving the selected DM priority.
  const previewRows = page === "DMs" && !narrow ? shown.slice(0, 16).filter(({ t }) => !t.offline) : [];
  const roster = JSON.stringify(previewRows.map(({ t }) => previewVersion(t)).toSorted());
  const attempted = useRef(new Set<string>());
  const pendingRows = useEffectEvent(() => previewRows.map(({ t }) => t));
  useEffect(() => {
    let cancelled = false;
    const rows = pendingRows();
    const versions = new Set(rows.map(previewVersion));
    for (const key of attempted.current) if (!versions.has(key)) attempted.current.delete(key);
    async function fill(index = 0): Promise<void> {
      const t = rows[index];
      if (!t || cancelled || document.hidden) return;
      const version = previewVersion(t);
      if (!attempted.current.has(version)) {
        attempted.current.add(version);
        try {
          const { readDMPreview } = await import("./phone-chat.tsx");
          if (cancelled) {
            attempted.current.delete(version);
            return;
          }
          await readDMPreview(props.connection, t);
        } catch {
          attempted.current.delete(version);
        }
      }
      return fill(index + 1);
    }
    let running = false;
    const start = async () => {
      if (running || document.hidden || cancelled) return;
      running = true;
      try {
        await fill();
      } finally {
        running = false;
      }
    };
    const timer = window.setTimeout(start, 500);
    document.addEventListener("visibilitychange", start);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [roster, props.connection]);
  const warmTimer = useRef(0);
  const warmTicket = useRef(0);
  function cancelWarm() {
    window.clearTimeout(warmTimer.current);
    warmTicket.current++;
  }
  useEffect(() => cancelWarm, [props.connection, page]);
  function warmDM(t: Session) {
    cancelWarm();
    if ((page !== "DMs" && page !== "Home") || narrow || t.offline) return;
    const ticket = warmTicket.current;
    warmTimer.current = window.setTimeout(() => {
      void import("./phone-chat.tsx")
        .then(({ warmHistory }) => (ticket === warmTicket.current ? warmHistory(props.connection, t) : undefined))
        .catch(() => undefined);
    }, 140);
  }
  function renderChat({ t, face, title, time }: (typeof shown)[number]) {
    const unread = isUnread(t);
    const preview = previews.get(historyKey(t));
    const stamp = preview?.time || time;
    return (
      <RowActions
        key={t.address}
        title={title}
        kind="agent"
        disabled={t.offline}
        rename={() => ask({ kind: "rename", address: t.address })}
        remove={() => ask({ kind: "delete-agent", address: t.address })}
      >
        <button
          type="button"
          className="thread-link"
          data-unread={unread || undefined}
          aria-label={unread ? title + ", unread" : undefined}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") warmDM(t);
          }}
          onPointerLeave={cancelWarm}
          onFocus={() => warmDM(t)}
          onBlur={cancelWarm}
          draggable={groupStars}
          onDragStart={(event) => {
            event.dataTransfer.setData("application/x-factory-conversation", t.address);
            event.dataTransfer.effectAllowed = "move";
          }}
          title={title + " · " + activity(t)}
          aria-current={
            !inboxOnly && !board && !mailbox && !teamsVisible && selected?.t.address === t.address ? "page" : undefined
          }
          onClick={() => {
            enter(t);
          }}
        >
          <span className="portrait">
            <Avatar face={face} size={page === "DMs" ? (narrow ? 30 : 36) : narrow ? 24 : 17} />
            <i data-tone={activity(t)} />
          </span>
          <span className="thread-detail">
            <span>
              <strong>{title}</strong>
              <small title={new Date(stamp).toLocaleString()}>
                {page === "DMs" ? inboxDate(stamp, now, displaySettings.display.clock24) : formatAge(time, now)}
              </small>
            </span>
            <span>
              {page === "DMs" && (
                <DMPreviewLine core={props.connection.hello.core.id} id={vipId(t)}>
                  {preview?.text ||
                    t.title
                      ?.split(" | ")[0]
                      ?.replace(/^[\u2800-\u28ff]+\s*/u, "")
                      .replace(/^\[Team .*/, "Team conversation") ||
                    face.name}
                </DMPreviewLine>
              )}
              {page !== "DMs" && face.name !== title && <span>{face.name}</span>}
              <span className="thread-state" data-tone={activity(t)}>
                {activity(t)}
              </span>
            </span>
          </span>
          {starred.includes(t.address) && <Star aria-label="Starred" className="pinned-agent" size={12} />}
        </button>
      </RowActions>
    );
  }
  if (tools || (setup && reviewLaunch))
    return (
      <>
        {children}
        <button
          type="button"
          className="inbox-return"
          onClick={() => {
            trackLaunch("");
            if (narrow && !selected) props.back();
            setTools(false);
          }}
        >
          <MessageCircle size={17} /> Chats
        </button>
      </>
    );
  const working = chats.filter(({ t }) => t.status?.state === "working").length;
  function toggleTheme() {
    appearance.changeMode(dark ? "Light" : "Dark");
  }
  const workspaceActions = (
    <>
      <MenuItem icon={<SunMoon />} onClick={() => setPrefPane("Appearance")}>
        Preferences
      </MenuItem>
      <MenuItem icon={<House />} onClick={() => visit("Home")}>
        Workspace home
      </MenuItem>
      <MenuItem icon={<Ellipsis />} onClick={() => menu(true)}>
        More workspace options
      </MenuItem>
      <MenuItem icon={<Smartphone />} onClick={props.connect}>
        Add device
      </MenuItem>
      <MenuItem icon={<SquareTerminal />} onClick={() => setTools(true)}>
        Advanced workspace
      </MenuItem>
    </>
  );
  const rail = (
    <div className="workspace-rail" role="navigation" aria-label="Workspace">
      {!narrow && (
        <Menu
          modal={false}
          trigger={
            <button type="button" className="workspace-logo" aria-label="Workspace menu" title="Nodus Factory">
              <img alt="" src="/icon.svg" />
            </button>
          }
        >
          {workspaceActions}
        </Menu>
      )}
      {(
        [
          ["Home", House],
          ["DMs", MessagesSquare],
          ["Activity", Bell],
          ...(!narrow
            ? ([
                ["Files", Files],
                ["Board", CircleCheck],
                ["Agents & tools", Shapes],
              ] as const)
            : []),
          ...(narrow
            ? ([
                ["More", Ellipsis],
                ["Search", Search],
              ] as const)
            : []),
        ] as const
      ).map(([label, Icon]) => (
        <button
          key={label}
          aria-label={label === "Board" ? "To-dos" : label}
          title={label === "Board" ? "Task board" : undefined}
          type="button"
          aria-current={(mailbox ? "Home" : page) === label ? "page" : undefined}
          onClick={() => visit(label)}
        >
          <span>
            <Icon size={21} strokeWidth={1.9} />
            {label === "Activity" && working > 0 && <i />}
          </span>
          {narrow && label === "Search" ? (
            <span className="sr-only">Search</span>
          ) : label === "Board" ? (
            "To-dos"
          ) : (
            label
          )}
        </button>
      ))}
      {!narrow && (
        <>
          <Menu
            modal={false}
            trigger={
              <button type="button" className="rail-new" aria-label="Create new" title="Create new">
                <Plus size={21} />
              </button>
            }
          >
            <MenuCaption>Create</MenuCaption>
            <MenuItem icon={<SquarePen />} disabled={props.disabled} onClick={newMessage}>
              New direct message
            </MenuItem>
            <MenuItem
              icon={<Hash />}
              disabled={!agents.length || props.disabled}
              onClick={() => {
                visit("Home");
                channelNavigation.current?.create();
              }}
            >
              New team channel
            </MenuItem>
          </Menu>
          <Menu
            modal={false}
            trigger={
              <button type="button" className="rail-you" aria-label="Your workspace menu" title="You">
                Y
              </button>
            }
          >
            <MenuCaption>You</MenuCaption>
            <MenuItem icon={<SquarePen />} onClick={() => visit("Drafts & sent")}>
              Drafts &amp; sent
            </MenuItem>
            <MenuItem icon={<Bookmark />} onClick={() => visit("Later")}>
              Saved
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<SunMoon />} onClick={toggleTheme}>
              Use {dark ? "light" : "dark"} mode
            </MenuItem>
          </Menu>
        </>
      )}
    </div>
  );
  const searchField = (
    <div className="query-row">
      <label className="inbox-search">
        <Search size={17} />
        <input
          ref={search}
          placeholder={narrow ? "Jump to or search…" : "Search Nodus Factory"}
          aria-label="Search chats"
          value={filter}
          onChange={(e) => {
            if (page !== "Search") visit("Search");
            setFilter(e.target.value);
            collapse(false);
          }}
        />
        {filter && (
          <button type="button" onClick={() => setFilter("")} aria-label="Clear search">
            <X size={15} />
          </button>
        )}
      </label>
    </div>
  );
  const composeRecipients = newChat && (
    <>
      <button type="button" className="profile-close" aria-label="Close new message" onClick={() => setNewChat(false)}>
        <X size={18} />
      </button>
      {!pickProject && (
        <div className="dm-recipient-picker">
          <label>
            To:{" "}
            <input
              autoFocus
              type="search"
              role="combobox"
              aria-autocomplete="list"
              ref={recipientField}
              aria-expanded="true"
              aria-controls="recipient-results"
              aria-activedescendant={highlighted >= 0 ? "recipient-option-" + highlighted : undefined}
              value={recipient}
              placeholder="Find an agent or channel"
              onChange={(event) => {
                setRecipient(event.target.value);
                setJumpIndex(0);
              }}
              onKeyDown={(event) => {
                if (!narrow && event.key === "Escape" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  unsentField.current?.focus();
                } else destinationKeys(event);
              }}
            />
          </label>
          <div className="dm-recipient-menu">
            <div className="dm-recipient-results" role="listbox" id="recipient-results" aria-label="Recipients">
              {destinations.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  id={"recipient-option-" + i}
                  aria-selected={highlighted === i}
                  tabIndex={-1}
                  onClick={() => goToDestination(i)}
                >
                  {item.face ? <Avatar face={item.face} size={24} /> : <Hash size={20} aria-hidden />}
                  <span>{item.face ? item.name : item.name.slice(1)}</span>
                  {item.face && item.face.name !== item.name && <small>{item.face.name}</small>}
                  {!narrow && highlighted === i && <kbd aria-hidden="true">Enter</kbd>}
                </button>
              ))}
              {destinations.length === 0 && <p role="status">No matching conversations</p>}
            </div>
            <button type="button" onClick={() => setPickProject(true)}>
              <Plus size={17} /> Start a new agent
            </button>
          </div>
        </div>
      )}
      {pickProject && (
        <div className="project-choices">
          <button type="button" onClick={() => setPickProject(false)}>
            <ArrowLeft size={16} /> Back to recipients
          </button>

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
      )}
    </>
  );
  const workspace = (
    <Later.Provider
      value={{
        items: saved,
        toggle: (item) =>
          save((list) => (list.some((x) => same(x, item)) ? list.filter((x) => !same(x, item)) : [item, ...list])),
      }}
    >
      <div
        className="inbox workspace-shell"
        style={appearance.style}
        data-navy={appearance.navy || undefined}
        data-tinted={appearance.color !== "#481449" || undefined}
        data-compact={displaySettings.display.compact || undefined}
        data-hide-activity={!displaySettings.display.activity || undefined}
        data-scheme={dark ? "dark" : "light"}
        data-folded={split && !narrow}
        data-chat-history-keys={narrow ? undefined : true}
        data-section={page}
        data-small={narrow}
      >
        {!narrow && rail}
        {!narrow && (
          <div className="query-row">
            <button
              className="inbox-search desktop-search-trigger"
              type="button"
              aria-label="Jump to a conversation"
              aria-keyshortcuts="Meta+K Control+K"
              onClick={openJump}
            >
              <Search size={16} />
              Search Nodus Factory
            </button>
          </div>
        )}
        {!narrow && (
          <div className="workspace-history">
            <button
              onClick={() => setSidebarCollapsed(!split)}
              type="button"
              aria-label="Toggle sidebar"
              aria-expanded={!split}
              aria-controls="factory-chat-sidebar"
              title={split ? "Show sidebar" : "Hide sidebar"}
            >
              <PanelLeft size={18} />
            </button>
            <button
              type="button"
              disabled={previousVisit < 0}
              aria-label="Previous section"
              aria-keyshortcuts="Meta+["
              title="Back (⌘[)"
              onClick={() => restoreVisit(previousVisit)}
            >
              <ArrowLeft size={19} />
            </button>
            <button
              type="button"
              disabled={nextVisit < 0}
              aria-label="Next section"
              aria-keyshortcuts="Meta+]"
              title="Forward (⌘])"
              onClick={() => restoreVisit(nextVisit)}
            >
              <ArrowRight size={19} />
            </button>
            <Menu
              modal={false}
              trigger={
                <button type="button" aria-label="Show history" title="Show history">
                  <Clock size={19} />
                </button>
              }
            >
              {recent
                .map((entry, at) => (
                  <MenuItem
                    key={at}
                    disabled={!available(entry)}
                    aria-current={cursor === at ? "page" : undefined}
                    onClick={() => restoreVisit(at)}
                  >
                    {(entry.session ? historyChats.get(entry.session)?.title : undefined) ??
                      entry.title ??
                      (entry.section === "Later" ? "Saved" : entry.section === "Board" ? "Task board" : entry.section)}
                    {entry.channel && (entry.agentsView ? " · Agents" : " · Captain")}
                  </MenuItem>
                ))
                .toReversed()}
            </Menu>
          </div>
        )}
        {jump !== null && (
          <Dialog
            open
            title="Jump to a conversation"
            className="profile-dialog tab-browser desktop-jump"
            onOpenChange={(opened) => {
              if (!opened) setJump(null);
            }}
          >
            <label>
              <Search size={17} />
              <input
                aria-label="Find a channel or DM"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls="jump-results"
                aria-activedescendant={highlighted >= 0 ? "jump-option-" + highlighted : undefined}
                placeholder="Search conversations and channels"
                value={jump}
                onChange={(e) => {
                  setJump(e.target.value);
                  setJumpIndex(0);
                }}
                onKeyDown={destinationKeys}
              />
            </label>
            <div className="tab-results jump-results" role="listbox" aria-label="Conversations" id="jump-results">
              {destinations.map((item, i) => (
                <Fragment key={item.id}>
                  {i === 0 && recentDestinations.length > 0 && (
                    <div role="presentation" className="jump-group">
                      Recent places
                    </div>
                  )}
                  {i === recentDestinations.length && (
                    <div role="presentation" className="jump-group">
                      {jump?.trim() ? "Matching conversations" : "Conversations"}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    key={item.id}
                    id={"jump-option-" + i}
                    aria-selected={i === highlighted}
                    tabIndex={-1}
                    onClick={() => goToDestination(i)}
                  >
                    {item.name.startsWith("#") ? <Hash size={18} /> : <MessageCircle size={18} />}
                    <span>{item.name}</span>
                    {i === highlighted && <kbd aria-hidden>Enter</kbd>}
                  </button>
                </Fragment>
              ))}
            </div>
            {!destinations.length && <p role="status">No matching conversations</p>}
            {jump.trim() && (
              <button
                type="button"
                className="jump-search-all"
                onClick={() => {
                  visit("Search");
                  setFilter(jump.trim());
                  setJump(null);
                }}
              >
                <Search size={15} /> Search workspace for “{jump.trim()}”
              </button>
            )}
          </Dialog>
        )}
        <Dialog title="All tabs" className="profile-dialog tab-browser" open={tabsOpen} onOpenChange={showTabs}>
          <button className="profile-close" aria-label="Close tabs list" type="button" onClick={() => showTabs(false)}>
            <X size={18} />
          </button>
          <label>
            <Search size={17} />
            <input
              type="search"
              placeholder="Find a tab"
              aria-label="Find a tab"
              value={tabQuery}
              onChange={(e) => searchTabs(e.target.value)}
            />
          </label>
          <div className="tab-results">
            {matches.map((t) => {
              const chat = agents.find((c) => c.t.address === t.address);
              return (
                <button
                  type="button"
                  key={t.address}
                  disabled={t.offline}
                  onClick={() => {
                    showTabs(false);
                    enter(t);
                    if (!chat) setTools(true);
                  }}
                >
                  {chat ? <Avatar face={chat.face} size={24} /> : <SquareTerminal size={21} />}
                  <span>{t.labels[TITLE_LABEL] || names.get(t.address) || subject(t)}</span>
                  <small>{t.offline ? "Reconnecting" : chat ? activity(t) : "Terminal"}</small>
                </button>
              );
            })}
            {!matches.length && <p>{tabQuery ? "No matching tabs" : "No open tabs"}</p>}
          </div>
        </Dialog>
        <Dialog title="More" className="profile-dialog workspace-more" open={more} onOpenChange={menu}>
          <button
            type="button"
            onClick={() => {
              toggleTheme();
              menu(false);
            }}
          >
            <SunMoon size={19} />
            Use {dark ? "light" : "dark"} mode
          </button>
          <button
            type="button"
            onClick={() => {
              menu(false);
              visit("DMs");
            }}
          >
            <MessagesSquare size={18} />
            Direct messages
          </button>
          <button
            type="button"
            onClick={() => {
              menu(false);
              visit("Board");
            }}
          >
            <Columns3 size={18} />
            Task board
          </button>
          <button className="profile-close" aria-label="Close menu" type="button" onClick={() => menu(false)}>
            <X size={18} />
          </button>
          <button
            type="button"
            onClick={() => {
              menu(false);
              visit("Later");
            }}
          >
            <Bookmark size={19} />
            Saved
          </button>
          <button
            type="button"
            onClick={() => {
              menu(false);
              props.connect();
            }}
          >
            <Smartphone size={19} />
            Add device
          </button>
          <button
            type="button"
            onClick={() => {
              menu(false);
              setTools(true);
            }}
          >
            <SquareTerminal size={19} />
            Advanced workspace
          </button>
          {more && recentOpens(props.connection).length > 0 && (
            <details className="chat-timing">
              <summary>Chat open times</summary>
              {recentOpens(props.connection).map(({ title, ms, commitMs, cached, replyVisible }, i) => (
                <div key={i}>
                  <span>{title}</span>
                  <small>
                    {cached ? "Cached" : "Fetched"} · {ms} ms to {replyVisible ? "visible reply" : "conversation"} (
                    {commitMs} ms to render)
                  </small>
                </div>
              ))}
            </details>
          )}
        </Dialog>
        {!directory && (page !== "Files" || narrow) && (!narrow || (!board && !selected)) && (
          <aside
            id="factory-chat-sidebar"
            aria-label="Chats"
            inert={!narrow && split}
            style={narrow ? undefined : { position: "relative", width: sidebarWidth, maxWidth: sidebarMax }}
          >
            {!narrow && !split && (
              <SidebarEdge
                width={sidebarWidth}
                rail={false}
                railWidth={0}
                showWordmark={false}
                collapsible={false}
                onChange={({ sidebarWidth: nextWidth }) => {
                  if (nextWidth !== undefined) (isDMList ? setDMWidth : resizeSidebar)(nextWidth);
                }}
              />
            )}
            <div className="inbox-top" data-native={window.location.protocol === "app:" || undefined}>
              <h1 aria-label="Chats">
                {page === "Home" || board || mailbox ? (
                  narrow ? (
                    <>
                      <span className="workspace-logo">
                        <img alt="" src="/icon.svg" />
                      </span>
                      Nodus Factory
                    </>
                  ) : (
                    <Menu
                      modal={false}
                      trigger={
                        <button className="workspace-name" type="button" aria-label="Nodus Factory workspace menu">
                          Nodus Factory <ChevronDown size={14} />
                        </button>
                      }
                    >
                      {workspaceActions}
                    </Menu>
                  )
                ) : page === "DMs" ? (
                  narrow ? (
                    "Direct messages"
                  ) : (
                    <Menu
                      className="dm-header-menu"
                      modal={false}
                      trigger={
                        <button className="workspace-name" type="button">
                          Direct messages <ChevronDown size={14} />
                        </button>
                      }
                    >
                      <MenuItem
                        onClick={() => {
                          setVipSearch("");
                          setPrefPane("VIP");
                        }}
                      >
                        Manage VIP
                      </MenuItem>
                      <MenuSubmenu label="Filter conversations">
                        <MenuRadioGroup label="Show" value={dmScope} onValueChange={setDMScope}>
                          <MenuRadioItem value="All conversations">All conversations</MenuRadioItem>
                          <MenuRadioItem value="VIP">VIP only</MenuRadioItem>
                        </MenuRadioGroup>
                      </MenuSubmenu>
                    </Menu>
                  )
                ) : page === "Later" ? (
                  "Saved"
                ) : (
                  page
                )}
              </h1>
              {page === "DMs" && !narrow && (
                <button
                  type="button"
                  className="dm-unreads-switch"
                  aria-pressed={unreadOnly}
                  aria-label={`Filter by unread messages; ${unreadCount} unread`}
                  onClick={() => setUnreadOnly(!unreadOnly)}
                >
                  Unreads <span aria-hidden />
                </button>
              )}
              <button
                type="button"
                aria-label="New message"
                title="New message (⌘N)"
                aria-keyshortcuts="Meta+N"
                onClick={newMessage}
                disabled={props.disabled}
              >
                {narrow ? <Plus size={22} /> : <SquarePen size={19} />}
              </button>
            </div>
            <ConnectionLine />
            {page === "DMs" && (
              <label className="dm-find">
                <Search size={15} />
                <input value={dmQuery} onChange={(e) => findDM(e.target.value)} placeholder="Find a DM…" />
              </label>
            )}
            {narrow && searchField}
            {!narrow && (page === "Home" || board || mailbox) && (
              <label className="sidebar-find">
                <SearchCode size={17} />
                <input
                  aria-label="Find a conversation"
                  placeholder="Find a conversation…"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    collapse(false);
                  }}
                />
              </label>
            )}
            {(page === "Home" || board || mailbox) && (
              <div className="jump-list">
                {!narrow && (
                  <button
                    type="button"
                    aria-current={mailbox ? "page" : undefined}
                    onClick={() => visit("Drafts & sent")}
                  >
                    <SquarePen size={18} />
                    <span>Drafts &amp; sent</span>
                    <SidebarDraftCount core={props.connection.hello.core.id} />
                  </button>
                )}
                {narrow ? (
                  <button type="button" aria-current={board ? "page" : undefined} onClick={() => visit("Board")}>
                    <Columns3 size={18} />
                    <span>Task board</span>
                  </button>
                ) : (
                  <button type="button" onClick={() => visit("Later")}>
                    <Bookmark size={18} />
                    <span>Saved</span>
                  </button>
                )}
                {!narrow && (
                  <button type="button" onClick={() => visit("Agents & tools")}>
                    <ContactRound size={18} />
                    <span>Directories</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="All tabs"
                  onClick={() => {
                    searchTabs("");
                    showTabs(true);
                  }}
                >
                  <PanelsTopLeft size={18} />
                  <span>
                    All tabs<small>{tabs.length} open</small>
                  </span>
                </button>
              </div>
            )}
            {vipUnread.length > 0 && (
              <section className="starred-section" aria-label="VIP unreads">
                <span className="starred-heading">VIP unreads</span>
                {vipUnread.map(renderChat)}
              </section>
            )}
            {groupStars && (
              <section
                className="starred-section"
                aria-label="Starred conversations"
                onDragOver={(event) => {
                  if (event.dataTransfer.types.includes("application/x-factory-conversation")) event.preventDefault();
                }}
                onDrop={(event) => {
                  const address = event.dataTransfer.getData("application/x-factory-conversation");
                  const known =
                    chats.some(({ t }) => t.address === address) ||
                    channelNavigation.current?.channels().some(({ id }) => id === address);
                  if (!known) return;
                  event.preventDefault();
                  moveConversation(address, true);
                }}
              >
                {pinned.length || starred.some((id) => id.startsWith("dori.team.")) ? (
                  <>
                    <button
                      className="starred-heading"
                      type="button"
                      aria-expanded={starsExpanded}
                      onClick={() => expandStars(!starsExpanded)}
                    >
                      <Star size={15} /> Starred
                    </button>
                    {starsExpanded && pinned.map(renderChat)}
                  </>
                ) : (
                  <>
                    <span className="starred-heading">
                      <Star size={15} /> Starred
                    </span>
                    <p className="starred-drop-hint">Drag and drop important stuff here</p>
                  </>
                )}
                <div ref={setStarredSlot} hidden={!starsExpanded} />
              </section>
            )}
            {groupStars && <div className="custom-section-slot" ref={setSectionSlot} />}
            <div className="inbox-count">
              <Teams
                starredSlot={starredSlot}
                starred={starred}
                sectionSlot={sectionSlot}
                sections={bookmarks.sections}
                removeSection={(name) =>
                  setBookmarks((old) => ({ ...old, sections: old.sections.filter((section) => section.name !== name) }))
                }
                moveChannel={moveConversation}
                sectionChats={(ids) => remaining.filter(({ t }) => ids.includes(t.address)).map(renderChat)}
                target={narrow ? null : target}
                filter={filter}
                navigation={channelNavigation}
                visible={teamsVisible}
                show={showTeams}
                onVisit={(channel, title, agentsView) => {
                  setNewChat(false);
                  if (board || mailbox) navigate("Home");
                  rememberVisit({
                    section: board || mailbox ? "Home" : page,
                    channel,
                    agentsView,
                    title: "#" + title,
                  });
                }}
                agents={workspaceAgents.map((c) => ({
                  t: c.t,
                  title: c.title,
                  face: c.face,
                  status: activity(c.t),
                }))}
                connection={props.connection}
                open={enter}
              />
              <button
                className="dm-title"
                type="button"
                aria-expanded={!collapsed}
                onClick={() => collapse(!collapsed)}
              >
                <ChevronDown size={15} />
                {page === "Activity" ? "Recent activity" : page === "DMs" ? "Conversations" : "Direct messages"}{" "}
              </button>
            </div>
            {page === "Later" && (
              <div className="later-list" ref={savedList}>
                {removedBookmark && !saved.some((item) => same(item, removedBookmark.item)) && (
                  <div className="draft-notice" role="status">
                    Removed from Saved
                    <button
                      type="button"
                      ref={undoBookmark}
                      onClick={() => {
                        const { item, index } = removedBookmark;
                        save((list) => [...list.slice(0, index), item, ...list.slice(index)]);
                        setRemovedBookmark(undefined);
                        requestAnimationFrame(() =>
                          savedList.current
                            ?.querySelector<HTMLElement>(`section[data-saved-index="${index}"] button`)
                            ?.focus(),
                        );
                      }}
                    >
                      Undo
                    </button>
                  </div>
                )}
                {saved.length === 0 ? (
                  <p>Messages you save appear here.</p>
                ) : (
                  saved.map((item, i) => (
                    <section key={i} data-saved-index={i}>
                      <strong>{item.from}</strong>
                      {item.session && historyChats.get(item.session) && (
                        <small className="saved-source">{historyChats.get(item.session)?.title}</small>
                      )}
                      <button
                        type="button"
                        aria-label="Remove from Saved"
                        onClick={() => {
                          setRemovedBookmark({ item, index: i });
                          save((list) => list.filter((x) => x !== item));
                          requestAnimationFrame(() => undoBookmark.current?.focus());
                        }}
                      >
                        <X size={15} />
                      </button>
                      <p className="saved-excerpt">
                        {item.body.replace(/\[([^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")}
                      </p>
                      {item.session && historyChats.has(item.session) && (
                        <button
                          type="button"
                          className="saved-jump"
                          onClick={() => {
                            const chat = item.session && historyChats.get(item.session);
                            if (!chat) return;
                            enter(chat.t);
                            revealSaved({ ...item });
                          }}
                        >
                          Show in conversation
                        </button>
                      )}
                      {item.channel && channelNavigation.current?.channels().some((c) => c.id === item.channel) && (
                        <button
                          type="button"
                          className="saved-jump"
                          onClick={() => {
                            if (!item.channel || !channelNavigation.current?.reopen(item.channel, item.agents, item))
                              return;
                            navigate("Home");
                            rememberVisit({
                              section: "Home",
                              channel: item.channel,
                              agentsView: !!item.agents,
                              title: item.from,
                            });
                          }}
                        >
                          Show in channel
                        </button>
                      )}
                    </section>
                  ))
                )}
              </div>
            )}
            <nav aria-label="Conversations" hidden={collapsed || page === "Later"}>
              {mainChats.map(renderChat)}
              {shown.length === 0 && (
                <p>
                  {page === "Activity"
                    ? "You’re all caught up"
                    : filter || dmQuery || (page === "DMs" && !narrow && dmScope === "VIP")
                      ? "No matching chats"
                      : page === "DMs" && unreadOnly && props.loaded
                        ? "No unread direct messages"
                        : props.loaded
                          ? "Start your first conversation"
                          : "Opening chats…"}
                </p>
              )}
            </nav>
            {narrow && rail}
          </aside>
        )}
        {!narrow && <div className="channel-slot" ref={setTarget} />}
        {newChat && !narrow ? (
          <main
            className="dm-compose-pane"
            aria-label="New message"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                setNewChat(false);
              }
            }}
          >
            <header>
              <h1>{pickProject ? "Start a new agent" : "New message"}</h1>
            </header>
            {composeRecipients}
            {!pickProject && (
              <div className="dm-unaddressed-compose">
                <textarea
                  ref={unsentField}
                  onKeyDown={(event) => formatShortcut(event, editUnsent)}
                  onPaste={(event) => pasteLink(event, editUnsent)}
                  value={unsent}
                  onChange={(e) => editUnsent(e.target.value)}
                  aria-label="Message (no recipient selected)"
                  placeholder="Start a message…"
                />
                <FormatBar
                  field={unsentField}
                  change={editUnsent}
                  names={[...new Set(chats.map(({ face }) => face.name))]}
                />
                {unsent.trim() && (
                  <button type="button" className="dm-choose-recipient" onClick={() => recipientField.current?.focus()}>
                    Choose recipient <ArrowRight size={14} />
                  </button>
                )}
              </div>
            )}
          </main>
        ) : directory ? (
          <main className="agent-directory">
            <nav aria-label="Agents and tools navigation">
              <header>
                <h1>Agents &amp; tools</h1>
                <button
                  type="button"
                  disabled={props.disabled}
                  onClick={() => {
                    newMessage();
                    setPickProject(true);
                  }}
                >
                  <Plus size={16} />
                  <span className="sr-only">New agent</span>
                </button>
              </header>
              <div className="directory-current">
                <Shapes size={16} /> All agents
              </div>
              <button type="button" onClick={() => visit("Board")}>
                <CircleCheck size={18} />
                Task board
              </button>
              <button type="button" onClick={() => setTools(true)}>
                <SquareTerminal size={18} />
                Advanced workspace
              </button>
            </nav>
            <section>
              <header>
                <h1>All agents</h1>
              </header>
              <h2>
                <span>Workspace agents</span>
              </h2>
              <div className="directory-body" data-profile={!!profile}>
                <div className="directory-results">
                  <label>
                    <Search size={16} />
                    <input
                      type="search"
                      aria-label="Search agents"
                      placeholder="Search agents"
                      value={agentQuery}
                      onChange={(event) => searchAgents(event.target.value)}
                    />
                  </label>
                  <Menu
                    modal={false}
                    trigger={
                      <button type="button" className="directory-filter" aria-label={"Filter agents: " + agentScope}>
                        {agentScope}
                        <ChevronDown size={14} />
                      </button>
                    }
                  >
                    <MenuRadioGroup label="Filter agents" value={agentScope} onValueChange={setAgentScope}>
                      {["All agents", "Working", "Needs attention", "Starred"].map((scope) => (
                        <MenuRadioItem key={scope} value={scope}>
                          {scope}
                        </MenuRadioItem>
                      ))}
                    </MenuRadioGroup>
                  </Menu>
                  <ul aria-label="Workspace agents">
                    {directoryChats.map(({ t, title, face }) => (
                      <li key={t.address}>
                        <button type="button" onClick={() => enter(t)}>
                          <Avatar face={face} size={36} />
                          <span>
                            <strong>{title}</strong>
                            <small>
                              {face.name} · {activity(t)}
                            </small>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="agent-info"
                          aria-label={"About " + face.name + " in " + title}
                          aria-expanded={profileId === vipId(t)}
                          onClick={(event) => {
                            profileTrigger.current = event.currentTarget;
                            showProfile(profileId === vipId(t) ? "" : vipId(t));
                          }}
                        >
                          <Info size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {directoryChats.length === 0 && (
                    <div>
                      <p role="status">
                        {agentQuery || agentScope !== "All agents" ? "No matching agents" : "No agents yet"}
                      </p>
                      {(agentQuery || agentScope !== "All agents") && (
                        <button
                          type="button"
                          onClick={() => {
                            searchAgents("");
                            setAgentScope("All agents");
                          }}
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {profile && (
                  <div
                    className="directory-profile"
                    role="region"
                    aria-label={"About " + profile.face.name}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.stopPropagation();
                        closeProfile();
                      }
                    }}
                  >
                    <header>
                      <strong>Agent</strong>
                      <button type="button" autoFocus aria-label="Close agent details" onClick={closeProfile}>
                        <X size={18} />
                      </button>
                    </header>
                    <div className="directory-profile-content" key={vipId(profile.t)}>
                      <h3>
                        <Avatar face={profile.face} size={40} />
                        {profile.face.name}
                      </h3>
                      <p>
                        {profile.title} · {activity(profile.t)}
                      </p>
                      <div className="agent-profile-actions">
                        <button type="button" onClick={() => enter(profile.t)}>
                          <MessageCircle size={16} />
                          Message
                        </button>
                        <Menu
                          modal={false}
                          trigger={
                            <button type="button" aria-label="More agent options">
                              <Ellipsis size={16} />
                            </button>
                          }
                        >
                          <MenuItem
                            disabled={profile.t.offline}
                            onClick={() => ask({ kind: "rename", address: profile.t.address })}
                          >
                            Rename agent
                          </MenuItem>
                          <MenuItem
                            disabled={profile.t.offline}
                            onClick={() => ask({ kind: "delete-agent", address: profile.t.address })}
                          >
                            Delete agent…
                          </MenuItem>
                        </Menu>
                      </div>
                      <h4>Suggested prompts</h4>
                      {suggestedPrompts.map(([prompt, text]) => (
                        <button
                          className="profile-prompt"
                          key={prompt}
                          type="button"
                          onClick={() => {
                            const id = vipId(profile.t);
                            appendDraft(props.connection.hello.core.id, { id, title: profile.title }, text);
                            enter(profile.t);
                            focusDraft(id);
                          }}
                        >
                          <ArrowRight size={14} />
                          {prompt}
                        </button>
                      ))}
                      <h4>Current task</h4>
                      <p>{subject(profile.t)}</p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </main>
        ) : page === "Files" && !narrow ? (
          <Suspense fallback={<p role="status">Opening files…</p>}>
            <WorkspaceFiles
              connection={props.connection}
              chats={chats}
              onOpen={(id, messageTarget) => {
                const chat = historyChats.get(id);
                if (!chat) return;
                visit("DMs");
                setDMClosed(false);
                open(chat.t.address);
                revealSaved(messageTarget);
                rememberVisit({ section: "DMs", session: id, title: chat.title });
              }}
            />
          </Suspense>
        ) : mailbox ? (
          <MailboxView
            core={props.connection.hello.core.id}
            open={(item, draft) => {
              if (item.channel) {
                if (
                  !channelNavigation.current?.reopen(
                    item.channel,
                    item.agents,
                    draft
                      ? "draft"
                      : {
                          from: "You",
                          body: item.text.trim(),
                          channel: item.channel,
                          agents: item.agents,
                          time: String(item.messageTime ?? ""),
                          ...(item.messageTime === undefined ? { receiptTime: item.time } : {}),
                        },
                  )
                )
                  return false;
                navigate("Home");
                rememberVisit({
                  section: "Home",
                  channel: item.channel,
                  agentsView: !!item.agents,
                  title: item.title,
                });
                return true;
              }
              const chat = historyChats.get(item.id);
              if (!chat) return false;
              enter(chat.t);
              if (draft) focusDraft(item.id);
              return true;
            }}
          />
        ) : board ? (
          <TaskBoard
            view={boardView}
            restoredTask={restoredTask}
            openHandoffs={(key, taskId) => {
              const channel = channelNavigation.current?.channels().find((item) => item.id === key);
              if (!channel || !channelNavigation.current?.reopen(key, true)) return false;
              navigate("Home");
              rememberVisit({ section: "Home", channel: key, agentsView: true, title: "#" + channel.title }, taskId);
              return true;
            }}
            agents={workspaceAgents.map((c) => ({
              t: c.t,
              title: c.title,
              face: c.face,
              task: c.t.title?.startsWith("[Team ")
                ? "Team conversation"
                : c.t.title
                    ?.split(" | ")[0]
                    ?.replace(/^[⠀-⣿]+\s*/u, "")
                    .trim() || subject(c.t),
              status: activity(c.t),
            }))}
            connection={props.connection}
            back={narrow ? () => visit("Home") : undefined}
            open={(session) => {
              enter(session);
            }}
          />
        ) : setup ? null : inboxOnly ? (
          <div className="inbox-empty dm-closed-pane" role="region" aria-label="Select a direct message">
            <span className="dm-closed-bubble" aria-hidden="true">
              <i />
            </span>
          </div>
        ) : selected ? (
          <OpenChat
            key={selected.t.address + ":" + selected.t.created_ms}
            {...selected}
            onDraftOpen={
              draftToFocus === selected.t.address + "#" + selected.t.created_ms
                ? () => focusDraft(undefined)
                : undefined
            }
            savedTarget={
              savedTarget?.session === selected.t.address + "#" + selected.t.created_ms ? savedTarget : undefined
            }
            favorite={starred.includes(selected.t.address)}
            moveConversation={moveConversation}
            sections={bookmarks.sections}
            connection={props.connection}
            closeDM={!narrow && isDMList ? closeDM : undefined}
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
              <button type="button" disabled={props.disabled} onClick={newMessage}>
                New chat
              </button>
            </div>
          )
        )}
        <Dialog
          title="Preferences"
          open={prefPane !== null}
          onOpenChange={(visible) => {
            if (!visible) setPrefPane(null);
          }}
          className="factory-prefs"
        >
          <button className="prefs-close" aria-label="Close preferences" onClick={() => setPrefPane(null)}>
            <X size={18} />
          </button>
          <div className="prefs-layout">
            <nav aria-label="Preferences">
              {(["VIP", "Appearance", "Messages & media"] as const).map((pane) => (
                <button
                  key={pane}
                  aria-current={prefPane === pane ? "page" : undefined}
                  onClick={() => setPrefPane(pane)}
                >
                  {pane === "VIP" ? (
                    <Star size={15} />
                  ) : pane === "Appearance" ? (
                    <SunMoon size={15} />
                  ) : (
                    <MessageCircle size={15} />
                  )}{" "}
                  {pane}
                </button>
              ))}
            </nav>
            {prefPane === "Messages & media" ? (
              <DisplaySettings {...displaySettings} />
            ) : prefPane === "Appearance" ? (
              <WorkspaceAppearance appearance={appearance} />
            ) : (
              <section>
                <h3>VIP notifications</h3>
                <label>
                  <input
                    type="checkbox"
                    checked={bookmarks.vipUnreads}
                    onChange={(event) => {
                      const value = event.target.checked;
                      setBookmarks((old) => ({ ...old, vipUnreads: value }));
                    }}
                  />
                  Create VIP unreads section
                </label>
                <p>Show unread VIP conversations at the top of Home.</p>
                <hr />
                <h3>VIP list</h3>
                <p>Choose which agents appear first in Home, DMs and Activity.</p>
                <label className="prefs-find">
                  <Search size={16} />
                  <input
                    value={vipSearch}
                    onChange={(event) => setVipSearch(event.target.value)}
                    placeholder="Search to add agents"
                  />
                </label>
                {[true, false].map((included) => {
                  const matchingAgents = chats.filter(
                    ({ t, title, face }) =>
                      isVIP(t) === included &&
                      (title + " " + face.name).toLowerCase().includes(vipSearch.trim().toLowerCase()),
                  );
                  return (
                    matchingAgents.length > 0 && (
                      <div key={String(included)}>
                        <h4>{included ? "VIPs" : "Recommended"}</h4>
                        {matchingAgents.map(({ t, title, face }) => (
                          <div key={t.address} className="prefs-agent">
                            <Avatar face={face} size={32} />
                            <strong>{title}</strong>
                            <small>{face.name}</small>
                            <button
                              aria-label={(included ? "Remove " : "Add ") + title}
                              onClick={() => {
                                const id = vipId(t);
                                setBookmarks((old) => ({
                                  ...old,
                                  vip: old.vip.includes(id)
                                    ? old.vip.filter((value) => value !== id)
                                    : [...old.vip, id],
                                }));
                              }}
                            >
                              {included ? "Remove" : "Add"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )
                  );
                })}
                {!chats.some(({ title, face }) =>
                  (title + " " + face.name).toLowerCase().includes(vipSearch.trim().toLowerCase()),
                ) && <p>No matching agents</p>}
              </section>
            )}
          </div>
        </Dialog>
        <Dialog
          className="profile-dialog new-dm"
          title={hookReview ? "Review Codex hooks" : "Opening your chat"}
          description={
            hookReview
              ? "Codex is waiting for you to review new or changed hooks. You can also skip them for this session."
              : launching
                ? "Your chat opens when Codex is ready."
                : "Starting Codex…"
          }
          open={setup}
          onOpenChange={(visible) => {
            if (!visible) trackLaunch("");
          }}
        >
          <button type="button" className="profile-close" aria-label="Close" onClick={() => trackLaunch("")}>
            <X size={18} />
          </button>
          {launching && (
            <div className="project-choices">
              <button
                type="button"
                onClick={() => {
                  open(launching.address);
                  setReviewLaunch(true);
                }}
              >
                {hookReview ? "Open hook review" : "Review startup in Terminal"}
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </Dialog>
        <Dialog
          className="profile-dialog new-dm"
          title={pickProject ? "Start a new agent" : "New message"}
          open={newChat && narrow}
          onOpenChange={setNewChat}
          description={pickProject ? "Choose a project to start in." : undefined}
        >
          {composeRecipients}
        </Dialog>
      </div>
    </Later.Provider>
  );
  return (
    <Unread.Provider
      value={{
        cursors: bookmarks.unread,
        mark: (marker) =>
          setBookmarks((old) => ({
            ...old,
            unread: [...old.unread.filter((item) => item.session !== marker.session), marker],
          })),
      }}
    >
      <MessageDisplay.Provider value={displaySettings.display}>{workspace}</MessageDisplay.Provider>
    </Unread.Provider>
  );
}

function OpenChat({
  closeDM,
  onDraftOpen,
  savedTarget,
  favorite,
  moveConversation,
  sections,
  t,
  face,
  title,
  connection,
  select,
  back,
  terminal,
}: {
  closeDM: (() => void) | undefined;
  onDraftOpen: (() => void) | undefined;
  savedTarget: ChatTarget | undefined;
  favorite: boolean;
  moveConversation: (id: string, destination: boolean | string) => void;
  sections: SidebarSection[];
  t: Session;
  face: Persona;
  title: string;
  connection: HcConnection;
  select: (face: Persona) => void;
  back: (() => void) | undefined;
  terminal: () => void;
}) {
  const ask = useAskSession();
  const [manage, setManage] = useState(false);
  const [tab, setTab] = useState<"messages" | "files">("messages");
  function openFiles() {
    setTab("files");
    findInChat(null);
  }

  const [findText, findInChat] = useState<string | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const findButton = useRef<HTMLButtonElement>(null);
  const [lastSavedTarget, setLastSavedTarget] = useState(savedTarget);
  if (lastSavedTarget !== savedTarget) {
    setLastSavedTarget(savedTarget);
    if (savedTarget) {
      setTab("messages");
      findInChat(null);
    }
  }
  const finding = findText !== null;
  useEffect(() => {
    if (finding) findInput.current?.focus();
  }, [finding]);
  function closeFind() {
    findInChat(null);
    findButton.current?.focus();
  }
  const voice = useDictation();
  const [scope, setScope] = useState<HTMLElement | null>(null);
  useEffect(() => {
    function findShortcut(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.defaultPrevented ||
        event.altKey ||
        event.shiftKey ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "f"
      )
        return;
      if (!scope?.getClientRects().length || document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      setTab("messages");
      findInChat((text) => text ?? "");
      findInput.current?.focus();
      findInput.current?.select();
    }
    window.addEventListener("keydown", findShortcut);
    return () => window.removeEventListener("keydown", findShortcut);
  }, [scope]);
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
        {!back && (
          <SectionPicker
            id={t.address}
            label="Move conversation"
            favorite={favorite}
            sections={sections}
            moveChannel={moveConversation}
          />
        )}
        <PersonaPicker address={t.address} face={face} select={select} />
        <div>
          <h2>
            <button
              type="button"
              className="agent-name-menu"
              aria-label={"Conversation details for " + title}
              onClick={() => setManage(true)}
            >
              <span>{title}</span>
              <ChevronDown size={14} aria-hidden />
            </button>
          </h2>
          <p>
            {face.name} <span>·</span> {activity(t)}
          </p>
        </div>
        <button
          ref={findButton}
          type="button"
          aria-label="Find in conversation"
          title="Find in conversation (⌘F / Ctrl+F)"
          aria-keyshortcuts="Meta+F Control+F"
          aria-expanded={finding}
          onClick={() => {
            setTab("messages");
            if (finding) closeFind();
            else findInChat("");
          }}
        >
          <Search size={18} />
        </button>
        <Menu
          modal={false}
          align="end"
          trigger={
            <button type="button" aria-label="More conversation actions" title="More conversation actions">
              <EllipsisVertical size={18} />
            </button>
          }
        >
          <MenuItem icon={<Info />} onClick={() => setManage(true)}>
            Conversation details
          </MenuItem>
          <MenuItem icon={<Star />} onClick={() => moveConversation(t.address, !favorite)}>
            {favorite ? "Remove from Starred" : "Add to Starred"}
          </MenuItem>
          <MenuItem icon={<SquareTerminal />} onClick={terminal}>
            Open raw terminal
          </MenuItem>
          <MenuSeparator />
          <MenuItem disabled={t.offline === true} onClick={() => ask({ kind: "rename", address: t.address })}>
            Rename agent
          </MenuItem>
          <MenuItem
            destructive
            disabled={t.offline === true}
            onClick={() => ask({ kind: "delete-agent", address: t.address })}
          >
            Delete agent…
          </MenuItem>
        </Menu>
        {closeDM && (
          <button type="button" aria-label="Close conversation" title="Close conversation" onClick={closeDM}>
            <X size={18} />
          </button>
        )}
      </header>
      {!back && (
        <div className="channel-bar dm-tabs">
          <button aria-pressed={tab === "messages"} onClick={() => setTab("messages")} type="button">
            <MessageCircle size={15} fill="currentColor" />
            Messages
          </button>
          <button aria-pressed={tab === "files"} onClick={openFiles} type="button">
            <Files size={15} />
            Files &amp; links
          </button>
        </div>
      )}
      {finding && (
        <div className="dm-find-message" role="search">
          <Search size={16} aria-hidden />
          <input
            ref={findInput}
            type="search"
            aria-label="Find a message"
            placeholder="Find a message…"
            value={findText ?? ""}
            onChange={(e) => findInChat(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                const result = scope?.querySelector<HTMLButtonElement>(".dm-show-context");
                if (result) {
                  e.preventDefault();
                  result.click();
                }
              }
              if (e.key === "Escape") {
                e.preventDefault();
                closeFind();
              }
            }}
          />
          <button type="button" aria-label="Close conversation search" onClick={closeFind}>
            <X size={16} />
          </button>
        </div>
      )}
      <Dialog title={title} open={manage} onOpenChange={setManage} className="profile-dialog workspace-more">
        <div className="agent-dialog-summary">
          <Avatar face={face} size={42} />
          <div>
            <strong>{face.name}</strong>
            <p>Codex · {activity(t)}</p>
          </div>
        </div>
        <button
          type="button"
          disabled={t.offline}
          onClick={() => {
            setManage(false);
            ask({ kind: "rename", address: t.address });
          }}
        >
          Rename agent
        </button>
        <button
          type="button"
          disabled={t.offline}
          onClick={() => {
            setManage(false);
            ask({ kind: "delete-agent", address: t.address });
          }}
        >
          Delete agent…
        </button>
        <button type="button" onClick={() => setManage(false)}>
          Cancel
        </button>
      </Dialog>
      <Suspense fallback={<div role="status" aria-label="Opening chat" className="chat-loading" />}>
        <Chat
          desktopIntro={!back}
          onDraftOpen={onDraftOpen}
          connection={connection}
          terminal={t}
          voice={voice}
          disabled={t.offline === true}
          title={title}
          face={face}
          filesOpen={tab === "files"}
          openFiles={back ? undefined : openFiles}
          savedTarget={savedTarget}
          searchText={findText ?? ""}
          closeSearch={closeFind}
          inset={keyboard.inset}
        />
      </Suspense>
    </main>
  );
}
