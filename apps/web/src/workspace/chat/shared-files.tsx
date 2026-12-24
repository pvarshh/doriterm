import { createHtmlRenderer } from "@pierre/words/html";
import { openTerminalLink } from "../../desktop/bridge.ts";
import { FileText, ImageIcon, Link2, Search } from "lucide-react";
import { useContext, useMemo, useState } from "react";
import { besideFile } from "../../viewer/markdown-links.ts";
import { LinkedFile } from "../../viewer/viewer-context.ts";
import { fileName, viewerKind } from "../../viewer/viewer-kind.ts";
import type { Message } from "./conversation.ts";
import { SavedImage } from "./messages.tsx";

function sharedResources(messages: readonly Message[], cwd: string, includeLinks: boolean) {
  const links = new Map<string, { label: string; time: string }>();
  const files = new Map<string, { label: string; time: string; role: Message["role"] }>();
  const template = document.createElement("template");
  const renderer = createHtmlRenderer({ controls: false, math: false });
  try {
    for (const m of messages.toReversed()) {
      if (!m.text.includes("[") && !(includeLinks && /https?:\/\//i.test(m.text))) continue;
      template.innerHTML = renderer.render(m.text, false).html;
      for (const element of template.content.querySelectorAll("a[href], img[src]")) {
        const href = element.getAttribute("href") ?? element.getAttribute("src");
        if (includeLinks && href && element.matches("a[href]") && /^https?:\/\//i.test(href)) {
          try {
            const url = new URL(href);
            if (!links.has(url.href))
              links.set(url.href, { label: element.textContent?.trim() || url.hostname, time: m.time });
          } catch {
            continue;
          }
        }
        if (!href || /^(?:[#?]|\/\/|[a-z][\w+.-]*:)/i.test(href)) continue;
        const path = besideFile(cwd + "/chat.md", href);
        if (path && !files.has(path))
          files.set(path, {
            label: element.textContent?.trim() || element.getAttribute("alt") || "",
            time: m.time,
            role: m.role,
          });
      }
    }
  } finally {
    renderer.dispose();
  }
  return { files: [...files], links: [...links] };
}

export function linkedFiles(messages: readonly Message[], cwd: string) {
  return sharedResources(messages, cwd, false).files;
}

export default function SharedFiles({
  messages,
  cwd,
  loaded,
  error,
  retry,
  preview,
}: {
  messages: readonly Message[];
  cwd: string;
  loaded: boolean;
  error: boolean;
  retry: () => void;
  preview: (time: string, part: number) => Promise<string>;
}) {
  const open = useContext(LinkedFile);
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const suggestion = focused && !!draft.trim() && draft.trim() !== query;
  function applySearch(value: string) {
    const next = value.trim();
    setDraft(next);
    setQuery(next);
    setSort(next ? "Most relevant" : "Newest");
  }
  const [sort, setSort] = useState("Newest");
  const resources = useMemo(() => {
    const { files, links } = sharedResources(messages, cwd, true);
    return [
      ...files.map(([path, { label, time }]) => ({
        kind: viewerKind(path) === "image" ? "Media" : "Files",
        title: fileName(path),
        detail: label === fileName(path) ? "" : label,
        path,
        time,
        part: null,
      })),
      ...links.map(([path, { label, time }]) => ({
        kind: "Links",
        title: label,
        detail: new URL(path).hostname,
        path,
        time,
        part: null,
      })),
      ...messages.flatMap((m) =>
        (m.images ?? []).map((image) => ({
          kind: "Media",
          title: "Image attachment",
          detail: "",
          path: "",
          time: m.time,
          part: image.part,
        })),
      ),
    ].toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time));
  }, [messages, cwd]);
  const term = query.trim().toLowerCase();
  const matches = resources.filter(
    (item) =>
      (filter === "All" || item.kind === filter) &&
      [item.title, item.detail, item.path].some((value) => value.toLowerCase().includes(term)),
  );
  function relevance(item: (typeof matches)[number]) {
    const title = item.title.toLowerCase();
    if (title === term) return 4;
    if (title.startsWith(term)) return 3;
    if (title.includes(term)) return 2;
    return item.detail.toLowerCase().includes(term) ? 1 : 0;
  }
  const ordered =
    sort === "Most relevant"
      ? matches.toSorted((a, b) => relevance(b) - relevance(a))
      : sort === "Oldest"
        ? matches.toReversed()
        : matches;
  return (
    <section aria-label="Files and links" className="dm-shared-files">
      <div className="dm-resource-tools">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            applySearch(draft);
          }}
        >
          <label>
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label="Search files"
              placeholder="Search files"
              value={draft}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && suggestion) {
                  e.preventDefault();
                  setDraft(query);
                }
              }}
              onChange={(e) => {
                setDraft(e.target.value);
                if (!e.target.value) applySearch("");
              }}
            />
          </label>
          {suggestion && (
            <button className="dm-resource-suggestion" type="submit" onMouseDown={(e) => e.preventDefault()}>
              <Search size={15} aria-hidden /> Search for: {draft.trim()}
            </button>
          )}
        </form>
        <div className="dm-resource-options">
          <div role="group" aria-label="Resource type">
            {["All", "Files", "Media", "Links"].map((type) => (
              <button key={type} type="button" aria-pressed={filter === type} onClick={() => setFilter(type)}>
                {type}
              </button>
            ))}
          </div>
          <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
            {query && <option>Most relevant</option>}
            <option>Newest</option>
            <option>Oldest</option>
          </select>
        </div>
      </div>
      {error && (
        <button onClick={retry} type="button">
          Couldn’t refresh files · Retry
        </button>
      )}
      {!error && matches.length === 0 && (
        <p role="status">
          {!loaded
            ? "Opening files…"
            : resources.length
              ? "No matching items."
              : "No files or links in recent messages."}
        </p>
      )}
      {ordered.map(({ kind, title, detail, path, time, part }, i) => {
        if (part !== null)
          return <SavedImage key={time + "-" + part} number={i + 1} small={false} load={() => preview(time, part)} />;
        const Icon = kind === "Links" ? Link2 : kind === "Media" ? ImageIcon : FileText;
        return (
          <button
            key={path}
            type="button"
            title={path}
            onClick={() => (kind === "Links" ? openTerminalLink(path) : open?.(path))}
          >
            <Icon size={19} aria-hidden />
            <span>
              <strong>{title}</strong>
              {detail && <small>{detail}</small>}
            </span>
          </button>
        );
      })}
    </section>
  );
}
