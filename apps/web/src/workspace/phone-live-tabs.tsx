import { Avatar, faceFor } from "../chat/persona.tsx";
import { agentKind } from "./agent-kind.ts";
import { Sheet, StatusIndicator, STATUS_LABEL, statusRank, Input } from "@doriface/ui";
import { ChevronRight, Monitor, Pin, PanelsTopLeft, Terminal, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { agentStatus } from "./attention.ts";
import { useNow } from "./use-now.ts";
import { formatAge, machineOf, terminalTitle, type Session } from "./model.ts";
import { useSpaceSelection } from "./space-selection.ts";
import { rowDetail, tabLabel } from "./phone-space-rows.ts";
import { useShown } from "./use-shown.ts";

interface Props {
  readonly terminals: readonly Session[];
  readonly host: string;
  readonly onOpen: (address: string) => void;
}

// Keep every live pane reachable, including shells without an agent and terminals
// whose layout document is still arriving. Addresses stay qualified across hosts.
function useLiveTabs({ terminals, host }: Props) {
  const { spaces } = useSpaceSelection();
  const sessions = useShown(terminals);
  const places = new Map<string, { space: string; label: string; pinned: boolean; suffix: string }>();
  for (const space of spaces) {
    space.tabPanes.forEach((panes, index) => {
      panes.forEach((address, pane) => {
        places.set(address, {
          space: space.name,
          label: space.tabNames[index] ?? "",
          pinned: space.tabPins[index] === true,
          suffix: panes.length > 1 ? ` · ${pane + 1}/${panes.length}` : "",
        });
      });
    });
  }
  return sessions
    .filter((s) => s.state === "live")
    .map((session) => {
      const address = session.address;
      const place = places.get(address);
      const label = place?.label ?? "";
      return {
        address,
        face: agentKind(session) === "codex" ? faceFor(address) : null,
        offline: session.offline === true,
        time: session.status_ms ?? session.created_ms,
        folder: (session.foreground?.cwd ?? session.cwd)?.split("/").at(-1),
        machine: machineOf(address) ?? host,
        space: place?.space ?? "",
        name: tabLabel(label, session) + (place?.suffix ?? ""),
        pinned: place?.pinned ?? false,
        detail: rowDetail(label, session),
        status: agentStatus(session),
        title: terminalTitle(session),
      };
    });
}

export function PhoneLiveTabs(props: Props & { readonly query: string }) {
  const tabs = useLiveTabs(props);
  const now = useNow();
  const [priority, setPriority] = useState(false);
  const machines = [...new Set(tabs.map((t) => t.machine))];
  const [choice, setChoice] = useState<string | null>(null);
  const current = choice !== null && machines.includes(choice) ? choice : null;
  const waiting = tabs.filter((t) => t.status === "blocked" && (current === null || current === t.machine)).length;
  const words = props.query.toLowerCase().trim().split(/\s+/);
  const filtered = tabs.filter((t) => {
    const text = [
      t.name,
      t.face?.name,
      t.machine,
      t.space,
      t.title,
      t.detail,
      t.folder,
      t.address,
      t.offline ? "offline" : STATUS_LABEL[t.status],
    ]
      .join(" ")
      .toLowerCase();
    return (!priority || t.status === "blocked") && words.every((word) => text.includes(word));
  });
  const groups = machines
    .filter((m) => current === null || m === current)
    .map((machine) => ({
      machine,
      rows: filtered
        .filter((t) => t.machine === machine)
        .toSorted(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) || statusRank(a.status) - statusRank(b.status) || b.time - a.time,
        ),
    }))
    .filter((group) => group.rows.length > 0);
  return (
    <div className="phone-directory">
      {machines.length > 1 ? (
        <div className="phone-rail" role="group" aria-label="Filter by machine">
          {[null, ...machines].map((m) => (
            <button
              type="button"
              key={m === null ? "all" : "host:" + m}
              aria-pressed={current === m}
              onClick={() => setChoice(m)}
            >
              {m === null ? "All" : m}
              <span data-numeric>{m === null ? tabs.length : tabs.filter((t) => t.machine === m).length}</span>
            </button>
          ))}
        </div>
      ) : null}
      {waiting > 0 || priority ? (
        <button
          type="button"
          className="phone-attention"
          aria-pressed={priority}
          onClick={() => setPriority(!priority)}
        >
          <StatusIndicator status="blocked" decorative />
          {waiting === 1 ? "1 needs attention" : waiting + " need attention"}
          <span>{priority ? "Show everything" : "Filter"}</span>
        </button>
      ) : null}
      {groups.map(({ machine, rows }) => (
        <section key={machine}>
          <h2>
            <Monitor aria-hidden size={16} />
            {machine}{" "}
            <span className="ml-auto text-xs" data-numeric>
              {rows.length}
            </span>
          </h2>
          <div className="phone-tab-list">
            {rows.map((t) => (
              <button type="button" key={t.address} onClick={() => props.onOpen(t.address)}>
                {t.face ? (
                  <Avatar face={t.face} size={38} />
                ) : (
                  <span className="phone-state-icon" data-state={t.status}>
                    {t.status === "idle" && !t.offline ? (
                      <Terminal size={17} aria-hidden />
                    ) : (
                      <StatusIndicator status={t.status} decorative />
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <strong className="block truncate">{t.name}</strong>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[t.face?.name, t.space, t.detail || (t.folder === t.space ? null : t.folder) || t.address]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="phone-state-label" data-state={t.status}>
                  {t.offline ? "Offline" : STATUS_LABEL[t.status]}
                  <span data-numeric>{formatAge(t.time, now)}</span>
                </span>
                {t.pinned ? <Pin aria-label="Pinned" size={14} /> : null}
                <ChevronRight aria-hidden size={16} />
              </button>
            ))}
          </div>
        </section>
      ))}
      {groups.length === 0 ? (
        <p role="status" className="p-4 text-center text-muted-foreground">
          No matching terminals
        </p>
      ) : null}
    </div>
  );
}

export function PhoneTabRail(props: Props & { readonly active: string; readonly compact?: boolean }) {
  const tabs = useLiveTabs(props);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = useRef<HTMLButtonElement>(null);
  const count = tabs.length;
  useLayoutEffect(() => {
    const node = selected.current;
    const rail = node?.parentElement;
    if (node && rail) rail.scrollLeft = node.offsetLeft - (rail.clientWidth - node.offsetWidth) / 2;
  }, [props.active, count]);
  if (count < 2) return null;
  return (
    <div className={props.compact ? "phone-switcher chat-find" : "phone-switcher"}>
      <Sheet
        title="Switch terminal"
        side="bottom"
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button type="button" aria-label="Find a terminal" className="phone-find">
            <PanelsTopLeft size={19} aria-hidden />
            <span data-numeric>{count}</span>
          </button>
        }
      >
        {open ? (
          <div className="phone-picker">
            <label className="relative block">
              <Search size={16} aria-hidden className="absolute left-3 top-3.5 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search live terminals"
                className="h-11 pl-10 text-base"
                placeholder="Tab, machine, folder or status"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <PhoneLiveTabs
              terminals={props.terminals}
              host={props.host}
              query={query}
              onOpen={(address) => {
                setOpen(false);
                setQuery("");
                if (address !== props.active) props.onOpen(address);
              }}
            />
          </div>
        ) : null}
      </Sheet>
      {props.compact ? null : (
        <nav aria-label="Live terminals" className="phone-rail phone-terminal-tabs">
          {tabs.map((t) => (
            <button
              type="button"
              key={t.address}
              ref={t.address === props.active ? selected : null}
              aria-current={t.address === props.active ? "page" : undefined}
              aria-label={`${t.name}, ${t.machine}, ${t.space || t.address}`}
              onClick={() => {
                if (t.address !== props.active) props.onOpen(t.address);
              }}
            >
              <StatusIndicator status={t.status} />
              <span className="min-w-0 text-left">
                <strong className="block truncate">{t.name}</strong>
                <span className="block truncate text-xs">{t.machine}</span>
              </span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
