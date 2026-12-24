import { Menu, MenuRadioGroup, MenuRadioItem } from "@doriface/ui";
import type { HcConnection } from "@doriface/client";
import { FileText, Files, Image, Search, Film, File, ChevronDown, Clock, Star } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { guardedLocalStorage } from "../../storage/guarded.ts";
import { fileName, viewerKind } from "../../viewer/viewer-kind.ts";
import type { Session } from "../model.ts";
import { historyKey } from "./dm-preview.ts";
import { readHistory } from "./phone-chat.tsx";
import { linkedFiles } from "./shared-files.tsx";
import type { UnreadMark } from "./workspace.tsx";

type Chat = { t: Session; title: string };
const icons = { "All files": Files, Documents: FileText, Images: Image, Videos: Film, Other: File };
type Category = Exclude<keyof typeof icons, "All files">;
type Item = { key: string; name: string; target: UnreadMark; category: Category };
function category(path: string): Category {
  const name = path.replace(/:\d+(?::\d+)?$/, "");
  if (viewerKind(name) === "image") return "Images";
  if (/\.(mp4|m4v|mov|webm|mkv|avi|mpeg|mpg)$/i.test(name)) return "Videos";
  if (/\.(pdf|txt|md|rtf|docx?|odt|xlsx?|csv|tsv|pptx?|ods|odp)$/i.test(name)) return "Documents";
  return "Other";
}

function readKeys(key: string): string[] {
  try {
    const list: unknown = JSON.parse(guardedLocalStorage().getItem(key) ?? "[]");
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export default function WorkspaceFiles({
  connection,
  chats,
  onOpen,
}: {
  connection: HcConnection;
  chats: readonly Chat[];
  onOpen: (id: string, target: UnreadMark) => void;
}) {
  const [filter, setFilter] = useState<keyof typeof icons>("All files");
  const [collapsed, setCollapsed] = useState({ "Recently viewed": false, Starred: false });
  const prefix = "factory.files." + connection.hello.core.id;
  const starKey = prefix + ".stars";
  const recentKey = prefix + ".recent";
  const [stars, setStars] = useState(() => readKeys(starKey));
  const [recent, setRecent] = useState(() => readKeys(recentKey));
  function toggleStar(key: string) {
    const next = stars.includes(key) ? stars.filter((item) => item !== key) : [...stars, key];
    guardedLocalStorage().setItem(starKey, JSON.stringify(next));
    setStars(next);
  }
  function openItem(item: Item) {
    const next = [item.key, ...recent.filter((key) => key !== item.key)].slice(0, 100);
    guardedLocalStorage().setItem(recentKey, JSON.stringify(next));
    setRecent(next);
    onOpen(item.target.session, item.target);
  }
  const [sender, setSender] = useState<"all" | "user" | "assistant">("all");
  const [sort, setSort] = useState("Newest first");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [failures, setFailures] = useState(0);
  const [revision, refresh] = useState(0);
  const roster = JSON.stringify(chats.map(({ t }) => [historyKey(t), !!t.offline]).toSorted());
  const snapshot = useEffectEvent(() => chats);
  useEffect(() => {
    let stopped = false;
    setItems([]);
    setFailures(0);
    setLoading(true);
    async function scan() {
      for (const { t } of snapshot()) {
        if (stopped) return;
        if (t.offline) {
          setFailures((n) => n + 1);
          continue;
        }
        try {
          // oxlint-disable-next-line no-await-in-loop -- Keep only one transcript read in flight for the file browser.
          const page = await readHistory(connection, t);
          if (stopped) return;
          if (!page) {
            setFailures((n) => n + 1);
            continue;
          }
          const session = t.address + "#" + t.created_ms;
          const batch: Item[] = (["assistant", "user"] as const).flatMap((role) =>
            linkedFiles(
              page.messages.filter((m) => m.role === role),
              t.cwd ?? "",
            ).map(([path, m]) => ({
              key: JSON.stringify([session, path]),
              name: fileName(path),
              category: category(path),
              target: { session, time: m.time, role },
            })),
          );
          for (const m of page.messages)
            for (const [i, img] of (m.images ?? []).entries()) {
              batch.push({
                key: JSON.stringify([session, m.time, img.part]),
                name: "Image " + (i + 1),
                category: "Images",
                target: { session, time: m.time, role: m.role },
              });
            }
          if (batch.length) setItems((prev) => [...prev, ...batch]);
        } catch {
          if (!stopped) setFailures((n) => n + 1);
        }
      }
      if (!stopped) setLoading(false);
    }
    void scan();
    return () => {
      stopped = true;
    };
  }, [connection, roster, revision]);
  const titles = new Map(chats.map(({ t, title }) => [t.address + "#" + t.created_ms, title]));
  const byKey = new Map<string, Item>();
  for (const item of items) {
    const previous = byKey.get(item.key);
    if (titles.has(item.target.session) && (!previous || item.target.time > previous.target.time))
      byKey.set(item.key, item);
  }
  const matches = items
    .filter(
      (i) =>
        titles.has(i.target.session) &&
        (filter === "All files" || filter === i.category) &&
        (sender === "all" || i.target.role === sender) &&
        (i.name + " " + titles.get(i.target.session)).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .toSorted((a, b) => b.target.time.localeCompare(a.target.time));
  const visible = [...new Map(matches.toReversed().map((item) => [item.key, item])).values()].toSorted((a, b) => {
    if (sort === "Recently viewed")
      return (
        (recent.includes(a.key) ? recent.indexOf(a.key) : Infinity) -
          (recent.includes(b.key) ? recent.indexOf(b.key) : Infinity) || b.target.time.localeCompare(a.target.time)
      );
    if (sort === "Name A–Z") return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    return sort === "Oldest first"
      ? a.target.time.localeCompare(b.target.time)
      : b.target.time.localeCompare(a.target.time);
  });
  return (
    <>
      <aside className="workspace-file-nav" aria-label="File types">
        <h1>Files</h1>
        {(Object.keys(icons) as (keyof typeof icons)[]).map((f) => {
          const Icon = icons[f];
          return (
            <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              <Icon size={17} />
              {f}
            </button>
          );
        })}
        <hr />
        {(["Recently viewed", "Starred"] as const).map((name) => {
          const keys = name === "Starred" ? stars : recent;
          const files = keys.map((key) => byKey.get(key)).filter((item): item is Item => !!item);
          return (
            <section className="file-nav-section" key={name}>
              <button
                type="button"
                aria-expanded={!collapsed[name]}
                onClick={() => setCollapsed((prev) => ({ ...prev, [name]: !prev[name] }))}
              >
                {name === "Starred" ? <Star size={17} /> : <Clock size={17} />} {name}
              </button>
              {!collapsed[name] && (
                <div className="file-nav-entries">
                  {files.map((item) => {
                    const Icon = icons[item.category];
                    return (
                      <button key={item.key} type="button" title={item.name} onClick={() => openItem(item)}>
                        <Icon size={15} />
                        <span>{item.name}</span>
                      </button>
                    );
                  })}
                  {!files.length && !loading && (
                    <p>{name === "Starred" ? "Star a file to keep it here." : "Files you open will show up here."}</p>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </aside>
      <main className="workspace-file-view">
        <header>
          <h2>{filter}</h2>
        </header>
        <div className="workspace-file-list">
          <label>
            <Search size={17} />
            <input
              aria-label="Search files"
              placeholder="Search files"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="file-controls">
            <div role="group" aria-label="Shared by">
              {(
                [
                  ["all", "All"],
                  ["user", "Shared by you"],
                  ["assistant", "Shared with you"],
                ] as const
              ).map(([role, label]) => (
                <button type="button" key={role} aria-pressed={sender === role} onClick={() => setSender(role)}>
                  {label}
                </button>
              ))}
            </div>
            <Menu
              align="end"
              trigger={
                <button type="button" className="file-sort" aria-label={"Sort files: " + sort}>
                  {sort}
                  <ChevronDown size={14} />
                </button>
              }
            >
              <MenuRadioGroup label="Sort files" value={sort} onValueChange={setSort}>
                {["Recently viewed", "Newest first", "Oldest first", "Name A–Z"].map((option) => (
                  <MenuRadioItem key={option} value={option}>
                    {option}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </Menu>
          </div>
          {visible.map((i) => {
            const Icon = icons[i.category];
            return (
              <div className="workspace-file-row" key={i.key}>
                <button type="button" className="file-source" onClick={() => openItem(i)} title="Show in conversation">
                  <span className="file-kind-icon" data-kind={i.category}>
                    <Icon size={19} />
                  </span>
                  <span>
                    <strong>{i.name}</strong>
                    <small>{titles.get(i.target.session)}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="file-star"
                  aria-label={(stars.includes(i.key) ? "Unstar " : "Star ") + i.name}
                  aria-pressed={stars.includes(i.key)}
                  onClick={() => toggleStar(i.key)}
                >
                  <Star size={17} fill={stars.includes(i.key) ? "currentColor" : "none"} />
                </button>
              </div>
            );
          })}
          {loading && <p role="status">Looking for files…</p>}
          {!loading && !visible.length && <p>No matching files in recent messages.</p>}
          {failures > 0 && (
            <button onClick={() => refresh((n) => n + 1)}>Retry unavailable conversations ({failures})</button>
          )}
        </div>
      </main>
    </>
  );
}
