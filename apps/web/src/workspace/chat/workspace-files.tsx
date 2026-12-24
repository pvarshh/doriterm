import type { HcConnection } from "@doriface/client";
import { FileText, Files, Image, Search } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { fileName } from "../../viewer/viewer-kind.ts";
import type { Session } from "../model.ts";
import { historyKey } from "./dm-preview.ts";
import { readHistory } from "./phone-chat.tsx";
import { linkedFiles } from "./shared-files.tsx";
import type { UnreadMark } from "./workspace.tsx";

type Chat = { t: Session; title: string };
type Item = { key: string; name: string; target: UnreadMark; image: boolean };

export default function WorkspaceFiles({
  connection,
  chats,
  onOpen,
}: {
  connection: HcConnection;
  chats: readonly Chat[];
  onOpen: (id: string, target: UnreadMark) => void;
}) {
  const [filter, setFilter] = useState("All files");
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
          const batch: Item[] = linkedFiles(page.messages, t.cwd ?? "").map(([path, m]) => ({
            key: JSON.stringify([session, path]),
            name: fileName(path),
            image: /\.(?:avif|gif|jpe?g|png|webp)$/i.test(path),
            target: { session, time: m.time, role: m.role },
          }));
          for (const m of page.messages)
            for (const [i, img] of (m.images ?? []).entries()) {
              batch.push({
                key: JSON.stringify([session, m.time, img.part]),
                name: "Image " + (i + 1),
                image: true,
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
  const visible = items
    .filter(
      (i) =>
        titles.has(i.target.session) &&
        (filter === "All files" || (filter === "Images") === i.image) &&
        (i.name + " " + titles.get(i.target.session)).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .toSorted((a, b) => b.target.time.localeCompare(a.target.time));
  return (
    <>
      <aside className="workspace-file-nav" aria-label="File types">
        <h1>Files</h1>
        {(["All files", "Documents", "Images"] as const).map((f, i) => {
          const Icon = [Files, FileText, Image][i] ?? Files;
          return (
            <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              <Icon size={17} />
              {f}
            </button>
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
          <h3>Shared in recent messages</h3>
          {visible.map((i) => (
            <button key={i.key} onClick={() => onOpen(i.target.session, i.target)} title="Show in conversation">
              {i.image ? <Image size={21} /> : <FileText size={21} />}
              <span>
                <strong>{i.name}</strong>
                <small>{titles.get(i.target.session)}</small>
              </span>
            </button>
          ))}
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
