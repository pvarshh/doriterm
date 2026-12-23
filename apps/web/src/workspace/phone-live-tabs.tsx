import { StatusIndicator } from "@doriface/ui";
import { ChevronRight, Monitor, Pin } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { agentStatus } from "./attention.ts";
import { machineOf, terminalTitle, type Session } from "./model.ts";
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
  const machines = [...new Set(tabs.map((t) => t.machine))];
  const [choice, setChoice] = useState<string | null>(null);
  const current = choice !== null && machines.includes(choice) ? choice : null;
  const words = props.query.toLowerCase().trim().split(/\s+/);
  const filtered = tabs.filter((t) => {
    const text = [t.name, t.machine, t.space, t.title, t.detail, t.address].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const groups = machines
    .filter((m) => current === null || m === current)
    .map((machine) => ({
      machine,
      rows: filtered.filter((t) => t.machine === machine).toSorted((a, b) => Number(b.pinned) - Number(a.pinned)),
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
      {groups.map(({ machine, rows }) => (
        <section key={machine}>
          <h2>
            <Monitor aria-hidden size={16} />
            {machine}
          </h2>
          <div className="phone-tab-list">
            {rows.map((t) => (
              <button type="button" key={t.address} onClick={() => props.onOpen(t.address)}>
                <StatusIndicator status={t.status} />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate">{t.name}</strong>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[t.space, t.detail || t.address].filter(Boolean).join(" · ")}
                  </span>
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

export function PhoneTabRail(props: Props & { readonly active: string }) {
  const tabs = useLiveTabs(props);
  const selected = useRef<HTMLButtonElement>(null);
  const count = tabs.length;
  useLayoutEffect(() => {
    const node = selected.current;
    const rail = node?.parentElement;
    if (node && rail) rail.scrollLeft = node.offsetLeft - (rail.clientWidth - node.offsetWidth) / 2;
  }, [props.active, count]);
  if (count < 2) return null;
  return (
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
  );
}
