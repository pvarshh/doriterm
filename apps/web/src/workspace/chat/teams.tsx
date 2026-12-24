import { SectionPicker } from "./section-picker.tsx";
import { messageTime as formatMessageTime, useMessageDisplay } from "./message-display.tsx";
import { activeTeamSize, assignmentStreams } from "./workstreams.ts";
import { messagePreview } from "./message-preview.ts";
import { guardedLocalStorage } from "../../storage/guarded.ts";
import { useMailbox, writeMail } from "./mailbox.ts";
import { RowActions } from "./row-actions.tsx";
import { readDirectory, updateDirectory } from "./team-directory.ts";
import { Markdown } from "./messages.tsx";
import { ChatLinks } from "./chat-links.tsx";
import { machineOf } from "../model.ts";
import { Suspense } from "react";
import { pasteLink, formatShortcut, FormatBar, SaveMessage, type Saved } from "./workspace.tsx";
import { createPortal } from "react-dom";
import type { ComponentProps } from "react";
import type { HcConnection } from "@doriface/client";
import { Button, Dialog, DialogClose, Input, Menu, MenuItem, Tabs, TabList, Tab, TabPanel } from "@doriface/ui";
import {
  EllipsisVertical,
  Trash2,
  Users,
  ChevronRight,
  ChevronLeft,
  Search,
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
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { collaborate, readThread, stopTeam, type Thread } from "./collaboration.ts";
import { EvidencePanel } from "./evidence-panel.tsx";
import { teamRPC, runnerHost } from "./runner.ts";
import { Avatar, type Persona } from "./persona.tsx";
import type { Session } from "../model.ts";

type Agent = { t: Session; title: string; face: Persona; status: string };
const noImage = async () => null;
const prefix = "dori.team.";
function memberships(agents: Agent[]) {
  const groups = new Map<string, string>();
  for (const { t } of agents)
    for (const [key, name] of Object.entries(t.labels)) if (key.startsWith(prefix) && name) groups.set(key, name);
  return [...groups].toSorted((a, b) => a[1].localeCompare(b[1]));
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
function AddChannelMembers({
  candidates,
  add,
  cancel,
  pending,
  disabled,
  error,
}: {
  candidates: Agent[];
  add: (addresses: string[]) => void;
  cancel: () => void;
  pending: boolean;
  disabled: boolean;
  error: string;
}) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const visible = candidates.filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = candidates.filter(({ t }) => chosen.includes(t.address)).map(({ t }) => t.address);
  return (
    <fieldset disabled={pending} className="grid gap-3">
      <Input
        autoFocus
        type="search"
        aria-label="Find agents"
        placeholder="Find agents"
        value={query}
        onValueChange={setQuery}
      />
      <ul aria-label="Available agents" className="factory-members">
        {visible.map(({ t, title, face }) => (
          <li key={t.address}>
            <label className="flex w-full cursor-pointer items-center gap-2">
              <Avatar face={face} size={28} />
              <span className="flex-1">{title}</span>
              <input
                type="checkbox"
                checked={chosen.includes(t.address)}
                onChange={(e) =>
                  setChosen(e.target.checked ? [...chosen, t.address] : chosen.filter((id) => id !== t.address))
                }
              />
            </label>
          </li>
        ))}
      </ul>
      {!visible.length && <p role="status">No matching agents</p>}
      {error && <p role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={cancel}>
          Cancel
        </Button>
        <Button disabled={disabled || !selected.length} onClick={() => add(selected)}>
          Add to channel
        </Button>
      </div>
    </fieldset>
  );
}
type DetailTab = "about" | "members";
function ChannelDetails({
  name,
  members,
  initialTab,
  candidates,
  addMember,
  close,
  edit,
  disabled,
  returnFocus,
}: {
  name: string;
  members: Agent[];
  initialTab: DetailTab;
  candidates: Agent[];
  addMember: (address: string) => Promise<unknown>;
  close: () => void;
  edit: () => void;
  disabled: boolean;
  returnFocus: () => HTMLElement | true;
}) {
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [addError, setAddError] = useState("");
  async function addSelected(addresses: string[]) {
    if (pending || disabled) return;
    setPending(true);
    setAddError("");
    const results = await Promise.allSettled(addresses.map(addMember));
    setPending(false);
    if (results.some((result) => result.status === "rejected")) {
      setAddError("Some agents could not be added. Retry after reconnecting.");
    } else setAdding(false);
  }
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const [statusFilter, setStatusFilter] = useState("");
  const statuses = [...new Set([...members.map(({ status }) => status), statusFilter].filter(Boolean))].toSorted();
  const matches = members.filter(
    ({ title, status }) => title.toLowerCase().includes(term) && (!statusFilter || status === statusFilter),
  );
  return (
    <Dialog
      open
      title={
        <span className="block break-words pr-9">
          {adding ? "Add agents to #" : "# "}
          {name}
        </span>
      }
      onOpenChange={(shown) => {
        if (!shown && !pending) close();
      }}
      finalFocus={returnFocus}
    >
      <DialogClose
        type="button"
        aria-label="Close channel details"
        className="absolute right-3 top-3 grid size-8 place-items-center rounded hover:bg-secondary"
      >
        <X size={18} />
      </DialogClose>
      {adding ? (
        <AddChannelMembers
          candidates={candidates}
          pending={pending}
          disabled={disabled}
          error={addError}
          add={(ids) => void addSelected(ids)}
          cancel={() => setAdding(false)}
        />
      ) : (
        <Tabs value={tab} onValueChange={(value) => setTab(value === "members" ? "members" : "about")}>
          <TabList aria-label={"Details for #" + name}>
            <Tab value="about">About</Tab>
            <Tab value="members">Members {members.length}</Tab>
          </TabList>
          <TabPanel value="about" className="py-3">
            <strong>Channel name</strong>
            <p>#{name}</p>
            {members[0] && <p>Captain · {members[0].title}</p>}
            <Button variant="secondary" disabled={disabled} onClick={edit}>
              Edit team
            </Button>
          </TabPanel>
          <TabPanel value="members" className="py-3">
            <div className="flex items-center gap-2">
              <Input
                type="search"
                aria-label="Find members"
                placeholder="Find members"
                value={query}
                onValueChange={setQuery}
              />
              <select
                aria-label="Filter members by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded border border-border bg-background px-2 py-1 text-sm"
              >
                <option value="">All</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
            <Button
              variant="ghost"
              disabled={disabled || !candidates.length}
              onClick={() => {
                setAddError("");
                setAdding(true);
              }}
            >
              <Plus size={16} /> Add agents
            </Button>
            <ul aria-label="Channel members" className="factory-members">
              {matches.map(({ t, title, face, status }) => (
                <li key={t.address}>
                  <Avatar face={face} size={32} />
                  <strong>{title}</strong>
                  <small>{status}</small>
                </li>
              ))}
            </ul>
            {!matches.length && <p role="status">No matching members</p>}
          </TabPanel>
        </Tabs>
      )}
    </Dialog>
  );
}
function ChannelSurface({
  target,
  sectionToggle,
  ...props
}: ComponentProps<typeof Dialog> & { target: HTMLElement | null; sectionToggle: ReactNode }) {
  const heading = (action: ReactNode) => (
    <div className="team-launch">
      {sectionToggle}
      {action}
    </div>
  );
  if (!target) return heading(<Dialog {...props} />);
  return (
    <>
      {heading(props.trigger)}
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
type ChannelTarget = Saved & { receiptTime?: number };
export interface ChannelNavigation {
  create(): void;
  channels(): { id: string; title: string; visible: boolean }[];
  close(): void;
  reopen(id: string, agentsView?: boolean, destination?: ChannelTarget | "draft"): boolean;
}
export function Teams({
  starredSlot,
  sectionSlot,
  sectionChats,
  sections,
  removeSection,
  starred,
  moveChannel,
  target,
  filter,
  navigation,
  onVisit,
  visible,
  show,
  agents,
  connection,
  open,
}: {
  starredSlot: HTMLElement | null;
  sectionSlot: HTMLElement | null;
  sectionChats: (ids: string[]) => ReactNode;
  sections: { name: string; channels: string[] }[];
  removeSection: (name: string) => void;
  starred: string[];
  moveChannel: (id: string, destination: boolean | string) => void;
  target: HTMLElement | null;
  filter: string;
  navigation: Ref<ChannelNavigation>;
  visible: boolean;
  show: (open: boolean) => void;
  onVisit: (id: string, title: string, agentsView: boolean) => void;
  agents: Agent[];
  connection: HcConnection;
  open: (session: Session) => void;
}) {
  const [channelsCollapsed, collapseChannels] = useState(false);
  const channelsExpanded = !!filter.trim() || !channelsCollapsed;
  const [detailTab, setDetails] = useState<DetailTab | null>(null);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  function openDetails(tab: DetailTab, trigger: HTMLButtonElement) {
    detailTrigger.current = trigger;
    setDetails(tab);
  }
  const display = useMessageDisplay();
  const customSection = (id: string) => sections.find((section) => section.channels.includes(id));
  const pressedChannel = useRef<{ id: string; pointerId: number } | null>(null);
  useEffect(() => {
    function clear() {
      pressedChannel.current = null;
    }
    function release(event: PointerEvent) {
      const pressed = pressedChannel.current;
      if (!pressed || pressed.pointerId !== event.pointerId) return;
      clear();
      if (
        starredSlot?.closest(".starred-section")?.contains(document.elementFromPoint(event.clientX, event.clientY)) &&
        !starred.includes(pressed.id)
      )
        moveChannel(pressed.id, true);
    }
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, [starredSlot, starred, moveChannel]);
  const [key, select] = useState("");
  const [editing, edit] = useState(false);
  const [name, rename] = useState("");
  const [chosen, pick] = useState<string[]>([]);
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const [focus, highlight] = useState(-1);
  const [find, setFind] = useState<string | null>(null);
  const findTrigger = useRef<HTMLButtonElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [archive, setArchive] = useState<[string, string][]>([]);
  const [directoryQuery, setDirectoryQuery] = useState("");
  const [directory, setDirectory] = useState<Record<string, string | null>>({});
  const [quick, setQuick] = useState<{ id: string; title: string; remove: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const groups = memberships(agents).filter(([id]) => directory[id] !== null);
  const membershipKey = JSON.stringify(groups.map(([id]) => id).toSorted());
  useEffect(() => {
    let dead = false;
    void readDirectory(connection)
      .then(({ names }) => {
        if (!dead) setDirectory(names);
        return undefined;
      })
      .catch(() => undefined);
    if (!runnerHost)
      return () => {
        dead = true;
      };
    void teamRPC(connection, prefix + "00000000-0000-0000-0000-000000000000", "index", [])
      .then((result) => {
        if (!dead) setArchive((result.archive ?? []).map((row) => [row.team, row.title]));
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [connection, visible, membershipKey]);
  const sidebarIds = new Set(
    groups
      .filter(([id]) =>
        agents.some(({ t }) => t.labels[id] && (!t.labels["factory.role"] || t.status?.state === "working")),
      )
      .map(([id]) => id),
  );
  const archived = archive
    .filter(([id]) => directory[id] !== null && !groups.some(([live]) => live === id))
    .map(([id, title]): [string, string] => [id, directory[id] ?? title]);
  const past = archived.some(([id]) => id === key);
  groups.push(...archived);
  const directoryTerm = directoryQuery.trim().replace(/^#/, "").toLowerCase();
  const directoryMatches = directoryTerm
    ? groups.filter(([, title]) => title.toLowerCase().includes(directoryTerm))
    : [];
  const team = groups.find(([id]) => id === key);
  const available = agents.filter(({ t }) => !t.offline && !t.labels["factory.role"]);
  const editable = agents.filter(({ t }) => t.labels[key] || (!t.offline && !t.labels["factory.role"]));
  const members = agents
    .filter(({ t }) => !team || t.labels[key])
    .toSorted(
      (a, b) =>
        Number(b.t.labels["factory.role"] === "Lead") - Number(a.t.labels["factory.role"] === "Lead") ||
        a.t.created_ms - b.t.created_ms ||
        (a.t.pid ?? 0) - (b.t.pid ?? 0) ||
        a.t.address.localeCompare(b.t.address),
    );
  const names = members.map(
    (a, i) => a.title.slice(0, 60) + (members.some((b) => b !== a && a.title === b.title) ? " " + (i + 1) : ""),
  );
  const [view, setView] = useState<{ key: string; data: Thread }>();
  const core = connection.hello.core.id;
  const mailbox = useMailbox(core);
  const resumeKey = "factory.lastChannel." + core;
  const [resume, setResume] = useState(() => guardedLocalStorage().getItem(resumeKey));
  const [posting, post] = useState(false);
  const [unreachable, setUnreachable] = useState("");
  const [issue, warn] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const selected = team?.[0];
  const [expanded, expand] = useState(false);
  const [savedTarget, seekSaved] = useState<ChannelTarget>();
  const [limit, showRuns] = useState(1);
  const searchPage = useRef<{ stream: string; limit: number; entry?: Thread["entries"][number] | undefined } | null>(
    null,
  );
  const [graphOffset, selectGraph] = useState(0);
  const positions = useRef({ captain: { limit: 1, offset: 0 }, agents: { limit: 1, offset: 0 } });
  const [handoff, setHandoff] = useState<{ request: string; answer?: Thread["entries"][number] | undefined }>();
  const [more, older] = useState(false);
  const [map, setMap] = useState(false);
  const [focusDraft, setFocusDraft] = useState(false);
  const stream = selected + (map ? "/agents" : "/captain");
  const resumeTeam = resume && groups.find(([id]) => id === resume.split("/")[0]);
  useEffect(() => {
    if (!target || !resume || !resumeTeam) return;
    const agentsView = resume.endsWith("/agents");
    select(resumeTeam[0]);
    setMap(agentsView);
    show(true);
    onVisit(resumeTeam[0], resumeTeam[1], agentsView);
    setResume(null);
  }, [target, resume, resumeTeam, show, onVisit]);
  useEffect(() => {
    if (!target || resume) return;
    const storage = guardedLocalStorage();
    if (visible && selected) storage.setItem(resumeKey, stream);
    else storage.removeItem(resumeKey);
  }, [target, resume, visible, selected, stream, resumeKey]);
  const destination = { id: stream, title: "#" + (team?.[1] ?? ""), channel: selected ?? "", agents: map };
  const draft = mailbox.drafts.find((item) => item.id === stream)?.text ?? "";
  const setDraft = (text: string) => writeMail(core, destination, text, "draft");
  useLayoutEffect(() => {
    if (!focusDraft) return;
    const composer = field.current;
    if (visible && composer && !composer.disabled) {
      composer.focus({ preventScroll: true });
      composer.setSelectionRange(composer.value.length, composer.value.length);
    }
    setFocusDraft(false);
  }, [focusDraft, visible]);
  const roster = useRef(members);
  useEffect(() => {
    roster.current = members;
  }, [members]);
  const offline = unreachable === stream;
  const run = view?.key === stream ? view?.data : undefined;
  const active = posting || run?.active;
  const phase =
    !map && run?.active && Object.values(run.pending).includes("Captain")
      ? "Waiting for " + (names[0] ?? "captain") + "’s reply"
      : run?.phase;
  const count = run?.entries.length;
  const faces = new Map(names.map((n, i) => [n, members[i]?.face]));
  const requests =
    run?.entries.flatMap((line, index) => (line.kind === "request" ? [{ title: line.body, index }] : [])) ?? [];
  const requestIndex = Math.max(0, requests.length - 1 - graphOffset);
  const term = find?.trim().toLowerCase();
  const hits = term
    ? (run?.entries.flatMap((line, i) => (line.body.toLowerCase().includes(term) ? [i] : [])) ?? [])
    : [];
  function moveMatch(back = false) {
    const i = back
      ? (hits.findLast((index) => index < focus) ?? hits.at(-1))
      : (hits.find((index) => index > focus) ?? hits[0]);
    if (i === undefined) return;
    selectGraph(requests.filter((request) => request.index > i).length);
    jump(i);
  }
  function searchEarlier() {
    if (!more || searchPage.current) return;
    searchPage.current = { stream, limit: limit + 3, entry: run?.entries[focus] };
    expand(true);
    showRuns(limit + 3);
  }
  function closeFind() {
    searchPage.current = null;
    setFind(null);
    findTrigger.current?.focus();
  }
  useEffect(() => {
    if (!visible || !team || editing || !target) return;
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "f" ||
        document.querySelector('[role="dialog"], [role="menu"]')
      )
        return;
      event.preventDefault();
      setFind((value) => value ?? "");
      findInput.current?.focus();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [visible, key, editing, target, !!team]);
  const graphStart = requests[requestIndex]?.index ?? 0;
  const graphEnd = requests[requestIndex + 1]?.index ?? run?.entries.length ?? 0;
  const graphEntries = map ? (run?.entries.slice(graphStart, graphEnd) ?? []) : [];
  const participating = new Set(
    graphEntries.flatMap((line) => [line.from, line.to]).filter((n) => n !== "You" && n !== "Team"),
  );
  const graphMembers = members.flatMap((member, i) => {
    const laneName = names[i] ?? member.title;
    if (
      members.length > 6 &&
      participating.size &&
      !participating.has(laneName) &&
      !(graphEnd === run?.entries.length && run?.pending[member.t.address])
    )
      return [];
    return [{ ...member, laneName }];
  });
  const graphNames = past ? [...participating] : graphMembers.map((m) => m.laneName);
  const [handoffChoice, chooseHandoffs] = useState<{ channel: string; mode: string }>();
  const mode = handoffChoice?.channel === key ? handoffChoice.mode : "auto";
  const concurrent = activeTeamSize(run, requestIndex === Math.max(0, requests.length - 1));
  const overview = mode === "workstreams" || (mode === "auto" && concurrent >= 6);
  const assignments = overview && run && map ? assignmentStreams(run.entries, graphStart, graphEnd) : [];
  useEffect(() => {
    if (!visible || !selected) return;
    let dead = false;
    let timer = 0;
    let failures = 0;
    async function refresh() {
      try {
        const result = runnerHost
          ? await teamRPC(connection, selected ?? "", map ? "read" : "read-captain", roster.current, { limit })
          : await readThread(connection, selected ?? "", !map);
        if (!dead) {
          failures = 0;
          setUnreachable("");
          setView({ key: stream, data: result.data });
          older("more" in result && result.more === true);
          const pending = searchPage.current;
          if (pending?.stream === stream && pending.limit === limit) {
            searchPage.current = null;
            if (pending.entry) {
              const entry = pending.entry;
              const index = result.data.entries.findLastIndex(
                (line) =>
                  line.at === entry.at &&
                  line.kind === entry.kind &&
                  line.from === entry.from &&
                  line.to === entry.to &&
                  line.body === entry.body,
              );
              highlight(index);
              if (index >= 0) requestAnimationFrame(() => jump(index));
            }
          }
          if (past && !result.data.active) return;
        }
      } catch {
        failures++;
        if (!dead) {
          searchPage.current = null;
          setUnreachable(stream);
        }
      }
      if (!dead)
        timer = window.setTimeout(
          () => void refresh(),
          document.hidden ? 12000 : Math.min(12000, 1500 * 2 ** Math.min(failures, 3)),
        );
    }
    void refresh();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [connection, visible, selected, limit, past, stream, map]);
  useEffect(() => {
    if (feed.current && !expanded) feed.current.scrollTop = feed.current.scrollHeight;
  }, [count, visible, selected, expanded, map]);
  function jump(i: number, focusMessage = false) {
    highlight(i);
    expand(true);
    const entry = feed.current?.querySelector<HTMLElement>('[data-index="' + i + '"]');
    const details = entry?.querySelector<HTMLDetailsElement>("section > details");
    if (details) details.open = true;
    if (focusMessage) entry?.focus({ preventScroll: true });
    entry?.scrollIntoView({ block: "start" });
  }
  useEffect(() => {
    if (!visible || !run || !savedTarget || selected !== savedTarget.channel || map !== !!savedTarget.agents) return;
    let i = run.entries.findIndex(
      (e, index) =>
        e.from === savedTarget.from && e.body === savedTarget.body && String(e.at ?? index) === savedTarget.time,
    );
    if (i < 0 && savedTarget.receiptTime !== undefined) {
      // Older receipts recorded local delivery time instead of the host message timestamp.
      const receiptTime = savedTarget.receiptTime;
      const matches = run.entries.filter(
        (e) =>
          e.kind === "request" &&
          e.from === "You" &&
          e.body === savedTarget.body &&
          e.at &&
          Math.abs(e.at - receiptTime) < 30000,
      );
      if (matches.length === 1 && matches[0]) i = run.entries.indexOf(matches[0]);
    }
    if (i >= 0) {
      const following = run.entries.slice(i + 1).filter((e) => e.kind === "request").length;
      selectGraph(following);
      jump(i, true);
    } else if (more) {
      showRuns((n) => n + 1);
      return;
    } else {
      warn("This message could not be located in the channel history.");
    }
    seekSaved(undefined);
  }, [visible, run, savedTarget, selected, map, more]);
  function switchTo(id: string) {
    setDetails(null);
    searchPage.current = null;
    setFind(null);
    setResume(null);
    positions.current = { captain: { limit: 1, offset: 0 }, agents: { limit: 1, offset: 0 } };
    setHandoff(undefined);
    seekSaved(undefined);
    select(id);
    selectGraph(0);
    showRuns(1);
    older(false);
    expand(false);
    setMap(false);
    highlight(-1);
    warn("");
    setView(undefined);
  }
  useImperativeHandle(navigation, () => ({
    create: createChannel,
    channels: () =>
      groups.map(([id, title]) => ({ id, title, visible: sidebarIds.has(id) || (visible && key === id) })),
    close() {
      setResume(null);
      show(false);
    },
    reopen(id, agentsView = false, targetMessage) {
      if (!groups.some(([group]) => group === id)) return false;
      switchTo(id);
      if (targetMessage === "draft") setFocusDraft(true);
      else seekSaved(targetMessage);
      setMap(agentsView);
      edit(false);
      show(true);
      return true;
    },
  }));
  function openChannel(id: string, title: string) {
    if (key !== id) switchTo(id);
    show(true);
    onVisit(id, title, key === id && map);
  }
  function switchStream(agentsView: boolean) {
    if (map === agentsView) return;
    searchPage.current = null;
    setFind(null);
    if (team) onVisit(team[0], team[1], agentsView);
    positions.current[map ? "agents" : "captain"] = { limit, offset: graphOffset };
    if (map && run) {
      const request = run.entries[graphStart];
      const answer = run.entries.slice(graphStart + 1, graphEnd).findLast((e) => e.kind === "answer" && e.to === "You");
      setHandoff(request?.kind === "request" ? { request: request.body, answer } : undefined);
    }
    const position = positions.current[agentsView ? "agents" : "captain"];
    setMap(agentsView);
    setView(undefined);
    highlight(-1);
    expand(false);
    selectGraph(position.offset);
    showRuns(position.limit);
    older(false);
    warn("");
  }
  async function send() {
    if (!selected || !draft.trim() || active || !run || offline) return;
    const text = draft.trim();
    highlight(-1);
    post(true);
    warn("");
    try {
      let messageTime: number | undefined;
      if (runnerHost) {
        const result = await teamRPC(
          connection,
          selected,
          map ? "start" : "captain",
          map ? members : members.slice(0, 1),
          { request: text },
        );
        messageTime = result.data.entries.findLast(
          (e) => e.kind === "request" && e.from === "You" && e.body === text,
        )?.at;
        setView({ key: stream, data: result.data });
        older(result.more);
        selectGraph(0);
        showRuns(1);
        expand(false);
      } else await collaborate(connection, selected, map ? members : members.slice(0, 1), text, undefined, !map);
      writeMail(core, { ...destination, messageTime }, text, "sent", draft);
    } catch {
      warn("Couldn’t confirm delivery. Check the team before retrying.");
    } finally {
      post(false);
    }
  }
  function createChannel() {
    if (busy || posting || !available.length) return;
    begin(true);
    show(true);
  }
  function browseChannels() {
    setDirectoryQuery("");
    switchTo("");
    edit(false);
    show(true);
  }
  function begin(create: boolean) {
    if (create) switchTo(prefix + crypto.randomUUID());
    setConfirmDelete(false);
    rename(create ? "" : (team?.[1] ?? ""));
    pick(create ? [] : members.map((a) => a.t.address));
    report("");
    edit(true);
  }
  function actions(id: string, title: string, remove: boolean) {
    rename(title);
    report("");
    setQuick({ id, title, remove });
  }
  async function save(remove = false) {
    const targetKey = quick?.id ?? key;
    const label = name.trim();
    if (!remove && groups.some(([id, n]) => id !== targetKey && n.toLowerCase() === label.toLowerCase())) {
      report("That team name is already in use.");
      return;
    }
    saving(true);
    report("");
    if (quick) {
      try {
        const streams = await Promise.all(
          [false, true].map((captain) =>
            runnerHost
              ? teamRPC(connection, targetKey, captain ? "read-captain" : "read", [])
              : readThread(connection, targetKey, captain),
          ),
        );
        if (streams.some((result) => result.data.active)) throw Error("Wait for the active team run to finish.");
      } catch (cause) {
        saving(false);
        report(cause instanceof Error ? cause.message : "Could not check team activity.");
        return;
      }
    }
    const result = await Promise.allSettled(
      agents.map(async ({ t }) => {
        const next = !remove && (quick ? t.labels[targetKey] : chosen.includes(t.address)) ? label : "";
        if ((t.labels[targetKey] ?? "") !== next)
          await connection.call("terminal.label", { terminal: t.address, labels: { [targetKey]: next } });
      }),
    );
    if (result.some((r) => r.status === "rejected")) {
      saving(false);
      report("Some agents couldn't update. Reconnect and retry.");
      return;
    }
    try {
      setDirectory(await updateDirectory(connection, targetKey, remove ? null : label));
    } catch {
      saving(false);
      report("The team directory could not be updated. Retry to finish.");
      return;
    }
    saving(false);
    if (remove && (starred.includes(targetKey) || customSection(targetKey))) moveChannel(targetKey, false);
    if (quick) {
      setQuick(null);
      if (remove && key === targetKey) {
        select("");
        show(false);
      }
      return;
    }
    setConfirmDelete(false);
    if (remove) select("");
    highlight(-1);
    edit(false);
  }
  function directoryRow([id, n]: [string, string]) {
    const people = agents.filter((a) => a.t.labels[id]);
    return (
      <RowActions
        key={id}
        title={n}
        kind="team"
        rename={() => actions(id, n, false)}
        remove={() => actions(id, n, true)}
      >
        <button type="button" className="directory-row" aria-label={n} onClick={() => openChannel(id, n)}>
          <Hash size={18} strokeWidth={1.65} />
          <strong>{n}</strong>
          <small>{people.length || "History"}</small>
          <ChevronRight size={15} />
        </button>
      </RowActions>
    );
  }
  const sidebarChannels = groups
    .filter(
      ([id]) =>
        sidebarIds.has(id) || starred.includes(id) || customSection(id) || !!filter.trim() || (visible && key === id),
    )
    .filter(([, title]) => title.toLowerCase().includes(filter.toLowerCase().trim().replace(/^#/, "")));
  function channelRow([id, title]: [string, string]) {
    return (
      <RowActions
        key={id}
        kind="team"
        title={title}
        rename={() => actions(id, title, false)}
        remove={() => actions(id, title, true)}
      >
        <button
          onPointerDown={(event) => {
            if (starredSlot && event.pointerType === "mouse" && event.button === 0)
              pressedChannel.current = { id, pointerId: event.pointerId };
          }}
          aria-current={visible && key === id ? "page" : undefined}
          type="button"
          onClick={() => openChannel(id, title)}
        >
          <Hash size={17} />
          {title}
        </button>
      </RowActions>
    );
  }
  const searchButton = (
    <button
      ref={findTrigger}
      type="button"
      aria-label="Find in channel"
      title="Find in channel"
      aria-expanded={find !== null}
      onClick={() => (find === null ? setFind("") : closeFind())}
    >
      <Search size={16} />
    </button>
  );
  return (
    <>
      <div className="channel-links" hidden={!channelsExpanded}>
        {sidebarChannels
          .filter(([id]) => !starredSlot || (!starred.includes(id) && !customSection(id)))
          .map(channelRow)}
        {!filter.trim() && (
          <button type="button" onClick={browseChannels}>
            <Search size={16} aria-hidden /> Browse all channels
          </button>
        )}
      </div>
      {starredSlot &&
        createPortal(
          <div className="channel-links">{sidebarChannels.filter(([id]) => starred.includes(id)).map(channelRow)}</div>,
          starredSlot,
        )}
      {sectionSlot &&
        createPortal(
          sections.map((section) => (
            <section key={section.name} aria-label={section.name} className="custom-channel-section">
              <div className="custom-channel-heading">
                <strong>{section.name}</strong>
                <Menu
                  align="end"
                  modal={false}
                  trigger={
                    <button type="button" aria-label={"Actions for section " + section.name}>
                      <EllipsisVertical size={15} />
                    </button>
                  }
                >
                  <MenuItem icon={<Trash2 />} onClick={() => removeSection(section.name)}>
                    Remove section
                  </MenuItem>
                </Menu>
              </div>
              {sectionChats(section.channels)}
              <div className="channel-links">
                {sidebarChannels.filter(([id]) => section.channels.includes(id)).map(channelRow)}
              </div>
            </section>
          )),
          sectionSlot,
        )}
      {quick && (
        <Dialog
          open
          title={quick.remove ? "Delete #" + quick.title + "?" : "Rename team"}
          onOpenChange={(shown) => {
            if (!shown && !busy) setQuick(null);
          }}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save(quick.remove);
            }}
          >
            {quick.remove ? (
              <p>The channel will be removed. Its agents will stay available.</p>
            ) : (
              <label>
                Team name
                <Input
                  autoFocus
                  maxLength={40}
                  value={name}
                  onFocus={(event) => event.currentTarget.select()}
                  onValueChange={rename}
                />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" disabled={busy} onClick={() => setQuick(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={quick.remove ? "destructive" : "primary"}
                disabled={busy || (!quick.remove && !name.trim())}
              >
                {quick.remove ? "Delete team" : "Rename"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      <ChannelSurface
        sectionToggle={
          <button
            type="button"
            className="channel-disclosure"
            aria-expanded={channelsExpanded}
            disabled={!!filter.trim()}
            onClick={() => collapseChannels(!channelsCollapsed)}
          >
            <ChevronDown size={15} /> Channels
          </button>
        }
        target={team && !editing ? target : null}
        title={
          <span className={"directory-heading" + (team && !editing ? " room-name" : "")}>
            {target && team && !editing && (
              <SectionPicker
                key={team[0]}
                id={team[0]}
                label="Move channel"
                favorite={starred.includes(team[0])}
                sections={sections}
                moveChannel={moveChannel}
              />
            )}
            {team && !editing && <Hash aria-hidden size={20} />}
            {!editing && team ? (
              <button
                className="team-name-menu"
                type="button"
                disabled={!target && !!active}
                aria-label={"Manage team " + team[1]}
                onClick={(e) => (target ? openDetails("about", e.currentTarget) : begin(false))}
              >
                {team[1]} <ChevronDown aria-hidden size={17} />
              </button>
            ) : editing ? (
              team ? (
                "Edit team"
              ) : (
                "New team"
              )
            ) : (
              "Channels"
            )}
          </span>
        }
        className={"profile-dialog teams" + (team && !editing ? " team-room" : "")}
        open={visible}
        onOpenChange={(next) => {
          if (!busy) {
            show(next);
            if (!next) edit(false);
          }
        }}
        trigger={
          <button
            className="team-directory-launch"
            title="Create channel"
            type="button"
            aria-label="Create channel"
            disabled={busy || posting || !available.length}
            onClick={createChannel}
          >
            <Plus size={16} />
          </button>
        }
      >
        {target && team && !editing ? (
          <div className="channel-header-actions" role="toolbar" aria-label="Channel actions">
            {!past && (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`View ${members.length} team member${members.length === 1 ? "" : "s"}`}
                onClick={(e) => openDetails("members", e.currentTarget)}
              >
                <Users size={16} /> {members.length}
              </button>
            )}
            {detailTab && (
              <ChannelDetails
                name={team[1]}
                members={members}
                candidates={available.filter(({ t }) => !t.labels[team[0]])}
                addMember={(address) =>
                  connection.call("terminal.label", { terminal: address, labels: { [team[0]]: team[1] } })
                }
                initialTab={detailTab}
                close={() => setDetails(null)}
                disabled={!!active || past}
                returnFocus={() => detailTrigger.current ?? true}
                edit={() => {
                  setDetails(null);
                  begin(false);
                }}
              />
            )}
            {searchButton}
            <Menu
              key={team[0]}
              align="end"
              modal={false}
              trigger={
                <button type="button" aria-label="More channel actions">
                  <EllipsisVertical size={17} />
                </button>
              }
            >
              <MenuItem disabled={!!active} icon={<Pencil />} onClick={() => actions(team[0], team[1], false)}>
                Rename team
              </MenuItem>
              <MenuItem
                disabled={!!active}
                icon={<Trash2 />}
                destructive
                onClick={() => actions(team[0], team[1], true)}
              >
                Delete team…
              </MenuItem>
              <MenuItem icon={<X />} onClick={() => show(false)}>
                Close channel
              </MenuItem>
            </Menu>
          </div>
        ) : (
          <button
            className="profile-close"
            type="button"
            aria-label="Close teams"
            disabled={busy}
            onClick={() => show(false)}
          >
            <X size={19} />
          </button>
        )}
        {!editing && !team && (
          <button
            type="button"
            className="directory-create"
            disabled={!available.length || posting}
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
        {!target && !editing && team && !past && (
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
              {!past && (
                <div className="team-list">
                  {editable.map(({ t, face, title, status }) => (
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
              )}
              {error && <p role="alert">{error}</p>}
              <div className="team-tools">
                <button type="button" onClick={() => edit(false)}>
                  <ArrowLeft size={16} />
                  Back
                </button>
                <button type="submit" disabled={!name.trim() || (!past && !chosen.length)}>
                  <Check size={17} />
                  Save team
                </button>
              </div>
              {team &&
                (confirmDelete ? (
                  <div role="group" aria-label="Confirm team deletion">
                    <p>Delete #{team[1]} from the workspace? Its agents will stay available.</p>
                    <button type="button" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </button>
                    <button className="team-remove" type="button" onClick={() => void save(true)}>
                      Confirm deletion
                    </button>
                  </div>
                ) : (
                  <button className="team-remove" type="button" onClick={() => setConfirmDelete(true)}>
                    Delete team…
                  </button>
                ))}
            </fieldset>
          </form>
        ) : (
          <>
            {!team && groups.length > 0 && (
              <div className="directory-groups">
                <Input
                  type="search"
                  aria-label="Search channels"
                  placeholder="Search channels"
                  value={directoryQuery}
                  onValueChange={setDirectoryQuery}
                />
                {directoryTerm
                  ? directoryMatches.map(directoryRow)
                  : groups.filter(([id]) => sidebarIds.has(id)).map(directoryRow)}
                {directoryTerm && !directoryMatches.length && <p role="status">No matching channels</p>}
                {!directoryTerm && groups.length > sidebarIds.size && (
                  <details className="directory-history">
                    <summary>Other channels ({groups.length - sidebarIds.size})</summary>
                    {groups.filter(([id]) => !sidebarIds.has(id)).map(directoryRow)}
                  </details>
                )}
              </div>
            )}
            {team && (
              <div className="channel-bar">
                <button type="button" aria-pressed={!map} onClick={() => switchStream(false)}>
                  <MessageSquare size={15} />
                  Captain
                </button>
                <button
                  type="button"
                  className="map-toggle"
                  aria-pressed={map}
                  aria-expanded={map}
                  onClick={() => switchStream(true)}
                >
                  <Network size={16} />
                  Agents
                </button>
                {!target && searchButton}
                <small className="team-core">
                  {posting ? "Sending…" : phase || (target ? "" : members.length + " members")}
                </small>
              </div>
            )}
            {team && find !== null && (
              <div className="dm-find-message" role="search">
                <input
                  ref={findInput}
                  autoFocus
                  aria-label="Find in loaded messages"
                  placeholder="Find in loaded messages…"
                  value={find}
                  onChange={(event) => {
                    searchPage.current = null;
                    setFind(event.target.value);
                    highlight(-1);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      closeFind();
                    }
                    if (event.key === "Enter") {
                      event.preventDefault();
                      moveMatch(event.shiftKey);
                    }
                  }}
                />
                {term && (
                  <small role="status">
                    {hits.includes(focus)
                      ? hits.indexOf(focus) + 1 + " of " + hits.length
                      : hits.length + (hits.length === 1 ? " match" : " matches")}
                  </small>
                )}
                <button
                  type="button"
                  aria-label="Previous match"
                  disabled={!hits.length}
                  onClick={() => moveMatch(true)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button type="button" aria-label="Next match" disabled={!hits.length} onClick={() => moveMatch()}>
                  <ChevronRight size={16} />
                </button>
                {term && more && (
                  <button
                    type="button"
                    disabled={offline || searchPage.current?.stream === stream}
                    onClick={searchEarlier}
                  >
                    {searchPage.current?.stream === stream ? "Loading…" : "Search earlier"}
                  </button>
                )}
                <button type="button" aria-label="Close channel search" onClick={closeFind}>
                  <X size={16} />
                </button>
              </div>
            )}
            {!team && !groups.length && (
              <p>{available.length ? "Create a team to start a channel." : "Start a chat to add your first agent."}</p>
            )}
            <div className="channel-reading" data-handoffs={Boolean(team && map && count)}>
              {team && map && (
                <div className="handoff-scroll" role="region" aria-label="Handoff graph">
                  <EvidencePanel
                    key={key}
                    connection={connection}
                    team={key}
                    hosts={members
                      .map((m) => machineOf(m.t.address))
                      .filter(Boolean)
                      .join(",")}
                  />
                  {requests.length > 1 && (
                    <label className="handoff-request">
                      Request
                      <select
                        aria-label="Request shown in graph"
                        value={requestIndex}
                        onChange={(event) => {
                          const index = Number(event.target.value);
                          selectGraph(requests.length - 1 - index);
                          const request = requests[index];
                          if (request) jump(request.index);
                        }}
                      >
                        {requests.map((request, index) => (
                          <option key={request.index} value={index}>
                            {request.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="handoff-request handoff-view">
                    View
                    <select
                      aria-label="Handoff view"
                      value={mode}
                      onChange={(event) => chooseHandoffs({ channel: key, mode: event.target.value })}
                    >
                      <option value="auto">Auto · {concurrent >= 6 ? "Workstreams" : "Sequence"}</option>
                      <option value="sequence">Sequence</option>
                      <option value="workstreams">Workstreams</option>
                    </select>
                    {concurrent > 0 && <small>{concurrent} active</small>}
                  </label>
                  {overview ? (
                    <div className="assignment-streams" aria-label="Assignment workstreams">
                      {!assignments.length && <p>No assignments recorded for this request.</p>}
                      {assignments.map(({ owner, task, index, events }) => (
                        <details key={index}>
                          <summary>
                            <strong>{owner}</strong>
                            <span>{messagePreview(task)}</span>
                          </summary>
                          <button type="button" onClick={() => jump(index, true)}>
                            View assignment
                          </button>
                          {events.map((i) => {
                            const line = run?.entries[i];
                            return (
                              line && (
                                <button key={i} type="button" onClick={() => jump(i, true)}>
                                  {line.from} → {line.to} · {line.kind}
                                </button>
                              )
                            );
                          })}
                        </details>
                      ))}
                    </div>
                  ) : (
                    <div className="constellation" style={{ minWidth: graphNames.length * 90 }}>
                      <div className="tracks" aria-hidden>
                        {graphNames.map((n) => (
                          <i key={n} />
                        ))}
                      </div>
                      <div className="participants">
                        {past && graphNames.map((n) => <strong key={n}>{n}</strong>)}
                        {graphMembers.map(({ t, title, status, face }) => (
                          <button
                            key={t.address}
                            type="button"
                            title={title}
                            aria-label={title + ", " + status}
                            onClick={() => {
                              show(false);
                              open(t);
                            }}
                          >
                            <Avatar face={face} size={35} />
                            <strong>{title}</strong>
                            {run?.pending[t.address] && <small>{run.pending[t.address]}</small>}
                          </button>
                        ))}
                      </div>
                      {graphEntries.map((line, offset) => {
                        const i = graphStart + offset;
                        const a = graphNames.indexOf(line.from),
                          b = graphNames.indexOf(line.to);
                        if (a < 0 || b < 0 || a === b) return null;
                        const left = (100 * (Math.min(a, b) + 0.5)) / graphNames.length,
                          width = (100 * Math.abs(a - b)) / graphNames.length;
                        const label = line.kind === "assignment" ? "Task" : line.kind === "review" ? "Review" : "Reply";
                        return (
                          <button
                            key={i}
                            className="handoff"
                            type="button"
                            data-back={a > b}
                            aria-pressed={focus === i}
                            aria-label={label + " from " + line.from + " to " + line.to}
                            style={{ marginLeft: left + "%", width: width + "%", color: graphMembers[a]?.face.color }}
                            onClick={() => jump(i)}
                          >
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {team && (
                <>
                  {!map && handoff && (
                    <details className="captain-handoff">
                      <summary>Team request · {handoff.request}</summary>
                      <p>{handoff.request}</p>
                      {handoff.answer && (
                        <p>
                          <strong>{handoff.answer.from}</strong> {handoff.answer.body}
                        </p>
                      )}
                    </details>
                  )}
                  {!map && !count && run && (
                    <div className="dm-history-intro captain-intro">
                      <h3>
                        {past || !members[0] ? (
                          <Hash size={32} aria-hidden />
                        ) : (
                          <Avatar face={members[0].face} size={48} />
                        )}
                        {past ? team[1] : (members[0]?.title ?? "Captain")}
                      </h3>
                      <p>
                        {past
                          ? "This channel is archived. Open Agents for its handoffs."
                          : "This is your conversation with the captain of #" + team[1] + "."}
                      </p>
                    </div>
                  )}
                  {count ? (
                    <div ref={feed} className="team-feed" aria-label="Team activity" role="log">
                      {more && (
                        <button
                          className="earlier-run"
                          type="button"
                          onClick={() => {
                            highlight(-1);
                            expand(true);
                            selectGraph(requests.length);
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
                      {run?.entries.map((line, i) => {
                        const sender =
                          members[names.indexOf(line.from)] ?? (line.from === "You" ? members[0] : undefined);
                        const root = sender?.t.cwd ?? "";
                        const body = (
                          <ChatLinks
                            connection={connection}
                            root={root}
                            on={sender ? (machineOf(sender.t.address) ?? null) : null}
                          >
                            <Suspense fallback={line.body}>
                              <Markdown path={root + "/chat.md"} text={line.body} readImage={noImage} fullWidth />
                            </Suspense>
                          </ChatLinks>
                        );
                        return (
                          <div key={i} tabIndex={-1} data-kind={line.kind} data-index={i} data-focused={focus === i}>
                            <Sender face={faces.get(line.from)} name={line.from} />
                            <section>
                              <strong>
                                {line.from}
                                {line.from !== line.to && line.to !== "Team" && <em>→ @{line.to}</em>}
                                {line.at && <time>{formatMessageTime(line.at, display.clock24)}</time>}
                                <SaveMessage
                                  message={{
                                    from: line.from,
                                    body: line.body,
                                    time: String(line.at ?? i),
                                    channel: selected,
                                    agents: map,
                                  }}
                                />
                              </strong>
                              {line.kind === "review" ? (
                                <details>
                                  <summary>Shared a report for review</summary>
                                  {body}
                                </details>
                              ) : line.body.length > 250 && line.kind !== "answer" ? (
                                <details>
                                  <summary>{messagePreview(line.body).slice(0, 110)}…</summary>
                                  {body}
                                </details>
                              ) : (
                                <div>{body}</div>
                              )}
                            </section>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
            </div>
            {team && (
              <>
                {issue && <p role="alert">{issue}</p>}
                {past && !active ? null : members.length < (map ? 2 : 1) && !active ? (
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
                    {offline && (
                      <div className="team-reconnect" role="status">
                        Reconnecting to channel…
                      </div>
                    )}
                    {!offline && <FormatBar names={names} field={field} change={setDraft} />}
                    <textarea
                      onPaste={(e) => {
                        if (!offline) pasteLink(e, setDraft);
                      }}
                      data-chat-format={!offline || undefined}
                      ref={field}
                      rows={1}
                      onKeyDown={(e) => {
                        if (!offline) formatShortcut(e, setDraft);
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
                      aria-label={map ? "Message team" : "Message captain"}
                      placeholder={
                        posting
                          ? "Sending…"
                          : offline || active
                            ? "Write a draft…"
                            : map
                              ? "Message #" + team[1]
                              : "Message captain…"
                      }
                      maxLength={4000}
                      disabled={posting}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                    {active && map ? (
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
                      <button
                        type="submit"
                        aria-label={map ? "Send to team" : "Send to captain"}
                        disabled={active || !run || offline || !draft.trim()}
                      >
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
