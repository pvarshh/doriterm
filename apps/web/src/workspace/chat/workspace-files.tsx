import {
  Dialog,
  Button,
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuSeparator,
  MenuRadioGroup,
  MenuRadioItem,
} from "@doriface/ui";
import type { HcConnection } from "@doriface/client";
import {
  FileText,
  Trash2,
  EllipsisVertical,
  Pencil,
  X,
  FileCode,
  Mail,
  FileType,
  Files,
  Plus,
  Image,
  Search,
  Film,
  File,
  ChevronDown,
  Clock,
  Star,
  ListFilter,
  Sheet,
  Presentation,
  Music,
} from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { CanvasBody, FileTemplates, readCanvases, type CanvasFile } from "./file-templates.tsx";
import { browserStorage, guardedLocalStorage } from "../../storage/guarded.ts";
import { fileName, viewerKind } from "../../viewer/viewer-kind.ts";
import type { Session } from "../model.ts";
import { historyKey } from "./dm-preview.ts";
import { readHistory } from "./phone-chat.tsx";
import { linkedFiles } from "./shared-files.tsx";
import type { UnreadMark } from "./workspace.tsx";

type Chat = { t: Session; title: string };
const icons = {
  Documents: FileText,
  Spreadsheets: Sheet,
  Presentations: Presentation,
  PDFs: FileType,
  Audio: Music,
  Videos: Film,
  Images: Image,
  Snippets: FileCode,
  Emails: Mail,
  Other: File,
};
type Category = keyof typeof icons;
const categories = Object.keys(icons) as Category[];
type Item = {
  key: string;
  name: string;
  target: UnreadMark | { canvas: CanvasFile; time: string; role: "user" };
  category: Category;
};
function category(path: string): Category {
  const name = path.replace(/:\d+(?::\d+)?$/, "");
  if (viewerKind(name) === "image") return "Images";
  if (/\.(mp4|m4v|mov|webm|mkv|avi|mpeg|mpg)$/i.test(name)) return "Videos";
  if (/\.(xlsx?|csv|tsv|ods)$/i.test(name)) return "Spreadsheets";
  if (/\.(pptx?|odp|key)$/i.test(name)) return "Presentations";
  if (/\.(mp3|wav|m4a|aac|ogg|flac|aiff)$/i.test(name)) return "Audio";
  if (viewerKind(name) === "pdf") return "PDFs";
  if (/\.(eml|msg)$/i.test(name)) return "Emails";
  if (/\.(js|jsx|mjs|cjs|ts|tsx|py|rs|go|rb|swift|kt|java|cpp|c|h|sh|json|ya?ml|toml|css|html|sql)$/i.test(name))
    return "Snippets";
  if (/\.(txt|md|rtf|docx?|odt)$/i.test(name)) return "Documents";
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
  const [section, setSection] = useState<"All files" | "Canvases" | "Deleted">("All files");
  const canvasView = section === "Canvases";
  const deletedView = section === "Deleted";
  const searchLabel = deletedView ? "Search deleted files" : canvasView ? "Search canvases" : "Search files";
  const [types, setTypes] = useState(categories);
  const [collapsed, setCollapsed] = useState({ "Recently viewed": false, Starred: false });
  const prefix = "factory.files." + connection.hello.core.id;
  const canvasPrefix = prefix + ".canvas.";
  const [canvases, setCanvases] = useState(() => readCanvases(canvasPrefix));
  const [edit, setEdit] = useState<CanvasFile | null>(null);
  function saveCanvas(canvas: CanvasFile) {
    browserStorage("localStorage").setItem(canvasPrefix + canvas.id, JSON.stringify(canvas));
    setCanvases(readCanvases(canvasPrefix));
  }
  const [details, setDetails] = useState<Item | null>(null);
  const [writeError, setWriteError] = useState("");
  function changeDeleted(canvas: CanvasFile, deleted: boolean) {
    try {
      saveCanvas({ ...canvas, deleted });
      if (deleted && splitId === canvas.id) setSplitId(null);
      setWriteError("");
    } catch {
      setWriteError(deleted ? "Couldn’t move this canvas to Deleted." : "Couldn’t restore this canvas.");
    }
  }
  const [splitId, setSplitId] = useState<string | null>(null);
  const splitCanvas = canvases.find((c) => c.id === splitId && !c.deleted);
  const starKey = prefix + ".stars";
  const recentKey = prefix + ".recent";
  const [stars, setStars] = useState(() => readKeys(starKey));
  const [recent, setRecent] = useState(() => readKeys(recentKey));
  function toggleStar(key: string) {
    const next = stars.includes(key) ? stars.filter((item) => item !== key) : [...stars, key];
    guardedLocalStorage().setItem(starKey, JSON.stringify(next));
    setStars(next);
  }
  function rememberOpen(item: Item) {
    const next = [item.key, ...recent.filter((key) => key !== item.key)].slice(0, 100);
    guardedLocalStorage().setItem(recentKey, JSON.stringify(next));
    setRecent(next);
  }
  function openItem(item: Item) {
    rememberOpen(item);
    if ("canvas" in item.target) setEdit(item.target.canvas);
    else onOpen(item.target.session, item.target);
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
  function location(item: Item) {
    return "canvas" in item.target ? "You · Canvas" : titles.get(item.target.session);
  }
  const library = items.concat(
    canvases
      .filter((c) => !c.deleted)
      .map((canvas): Item => ({
        key: "canvas:" + canvas.id,
        name: canvas.title,
        category: "Documents",
        target: { canvas, time: canvas.time, role: "user" },
      })),
  );
  const byKey = new Map<string, Item>();
  for (const item of library) {
    const previous = byKey.get(item.key);
    if (location(item) && (!previous || item.target.time > previous.target.time)) byKey.set(item.key, item);
  }
  const matches = library
    .filter(
      (i) =>
        location(i) &&
        (canvasView ? "canvas" in i.target : types.includes(i.category)) &&
        (sender === "all" || i.target.role === sender) &&
        (i.name + " " + location(i)).toLowerCase().includes(query.trim().toLowerCase()),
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
      <aside className="workspace-file-nav" aria-label="File navigation">
        <h1>Files</h1>
        {(["All files", "Canvases", "Deleted"] as const).map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={section === name}
            onClick={() => {
              setSection(name);
              if (name === "Deleted") setSplitId(null);
              setWriteError("");
              setTypes(categories);
              setSender("all");
              setQuery("");
            }}
          >
            {name === "Deleted" ? (
              <Trash2 size={17} />
            ) : name === "Canvases" ? (
              <FileText size={17} />
            ) : (
              <Files size={17} />
            )}{" "}
            {name}
          </button>
        ))}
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
          <h2>{section}</h2>
          {!deletedView && (
            <button
              className="new-canvas"
              type="button"
              aria-label="New canvas"
              onClick={() => setEdit({ id: crypto.randomUUID(), title: "", body: "", time: new Date().toISOString() })}
            >
              <Plus size={15} />
              New canvas
            </button>
          )}
        </header>
        <div className="workspace-file-list">
          <label>
            <Search size={17} />
            <input
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {writeError && <p role="alert">{writeError}</p>}
          {deletedView ? (
            <div className="file-deleted-list">
              {canvases
                .filter((c) => c.deleted && c.title.toLowerCase().includes(query.trim().toLowerCase()))
                .map((canvas) => (
                  <div className="workspace-file-row" key={canvas.id}>
                    <FileText size={18} />
                    <strong>{canvas.title}</strong>
                    <button
                      type="button"
                      aria-label={"Restore " + canvas.title}
                      onClick={() => changeDeleted(canvas, false)}
                    >
                      Restore
                    </button>
                  </div>
                ))}
              {!canvases.some((c) => c.deleted && c.title.toLowerCase().includes(query.trim().toLowerCase())) && (
                <p>{query ? "No matching deleted files." : "No deleted files."}</p>
              )}
            </div>
          ) : (
            <>
              {" "}
              <FileTemplates canvasView={canvasView} edit={edit} onEdit={setEdit} onSave={saveCanvas} />
              <div className="file-controls">
                <div role="group" aria-label="Shared by">
                  {(
                    [
                      ["all", canvasView ? "All Canvases" : "All"],
                      ["user", "Created by you"],
                      ["assistant", "Shared with you"],
                    ] as const
                  ).map(([role, label]) => (
                    <button type="button" key={role} aria-pressed={sender === role} onClick={() => setSender(role)}>
                      {label}
                    </button>
                  ))}
                </div>
                {!canvasView && (
                  <Menu
                    align="end"
                    className="file-type-popover"
                    trigger={
                      <button
                        type="button"
                        className="file-type-filter"
                        aria-label={`Filter by file type: ${types.length} selected`}
                      >
                        <ListFilter size={15} />
                        {types.length} {types.length === 1 ? "Type" : "Types"}
                        <ChevronDown size={14} />
                      </button>
                    }
                  >
                    {categories.map((type) => {
                      const Icon = icons[type];
                      return (
                        <MenuCheckboxItem
                          key={type}
                          checked={types.includes(type)}
                          onCheckedChange={(checked) =>
                            setTypes((current) =>
                              checked ? [...current, type] : current.filter((item) => item !== type),
                            )
                          }
                        >
                          <Icon aria-hidden size={15} />
                          {type}
                        </MenuCheckboxItem>
                      );
                    })}
                    <MenuSeparator />
                    <MenuItem
                      closeOnClick={false}
                      disabled={types.length === categories.length}
                      onClick={() => setTypes(categories)}
                    >
                      Select all
                    </MenuItem>
                    <MenuItem closeOnClick={false} disabled={!types.length} onClick={() => setTypes([])}>
                      Clear all
                    </MenuItem>
                    <MenuItem
                      disabled={types.length === categories.length && sender === "all"}
                      onClick={() => {
                        setTypes(categories);
                        setSender("all");
                      }}
                    >
                      Reset Filters
                    </MenuItem>
                  </Menu>
                )}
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
                const canvas = "canvas" in i.target ? i.target.canvas : null;
                return (
                  <div className="workspace-file-row" key={i.key}>
                    <button
                      type="button"
                      className="file-source"
                      onClick={() => openItem(i)}
                      title={"canvas" in i.target ? "Open canvas" : "Show in conversation"}
                    >
                      <span className="file-kind-icon" data-kind={i.category}>
                        <Icon size={19} />
                      </span>
                      <span>
                        <strong>{i.name}</strong>
                        <small>{location(i)}</small>
                      </span>
                    </button>
                    <Menu
                      align="end"
                      trigger={
                        <button className="file-star" type="button" aria-label={"More actions for " + i.name}>
                          <EllipsisVertical size={17} />
                        </button>
                      }
                    >
                      <MenuItem onClick={() => openItem(i)}>{canvas ? "Open canvas" : "Show in conversation"}</MenuItem>
                      <MenuItem onClick={() => toggleStar(i.key)}>
                        {stars.includes(i.key) ? "Remove from Starred" : "Add to Starred"}
                      </MenuItem>
                      <MenuItem onClick={() => setDetails(i)}>View file details</MenuItem>
                      {canvas && (
                        <MenuItem
                          onClick={() => {
                            rememberOpen(i);
                            setSplitId(canvas.id);
                          }}
                        >
                          Open in split view
                        </MenuItem>
                      )}
                      {canvas && (
                        <MenuItem destructive onClick={() => changeDeleted(canvas, true)}>
                          Move to Deleted
                        </MenuItem>
                      )}
                    </Menu>
                  </div>
                );
              })}
              {!canvasView && loading && <p role="status">Looking for files…</p>}
              {(canvasView || !loading) && !visible.length && (
                <p>{canvasView ? "No matching canvases." : "No matching files in recent messages."}</p>
              )}
              {!canvasView && failures > 0 && (
                <button onClick={() => refresh((n) => n + 1)}>Retry unavailable conversations ({failures})</button>
              )}
            </>
          )}
          {details && (
            <Dialog
              open
              title="File details"
              onOpenChange={(open) => {
                if (!open) setDetails(null);
              }}
              actions={<Button onClick={() => setDetails(null)}>Done</Button>}
            >
              <strong>{details.name}</strong>
              <p>
                {details.category} · {location(details)}
              </p>
            </Dialog>
          )}
        </div>
      </main>
      {splitCanvas && (
        <section className="file-canvas-split" aria-label="Canvas split view">
          <header>
            <button
              type="button"
              aria-pressed={stars.includes("canvas:" + splitCanvas.id)}
              aria-label={"Star " + splitCanvas.title}
              onClick={() => toggleStar("canvas:" + splitCanvas.id)}
            >
              <Star size={16} fill={stars.includes("canvas:" + splitCanvas.id) ? "currentColor" : "none"} />
            </button>
            <strong>{splitCanvas.title}</strong>
            <button type="button" aria-label="Edit canvas" onClick={() => setEdit(splitCanvas)}>
              <Pencil size={16} />
            </button>
            <button type="button" aria-label="Close split view" onClick={() => setSplitId(null)}>
              <X size={18} />
            </button>
          </header>
          <article>
            <h2>{splitCanvas.title}</h2>
            <CanvasBody text={splitCanvas.body} />
          </article>
        </section>
      )}
    </>
  );
}
