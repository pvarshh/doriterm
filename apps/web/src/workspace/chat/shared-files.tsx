import { createHtmlRenderer } from "@pierre/words/html";
import { openTerminalLink } from "../../desktop/bridge.ts";
import { FileText, Link2 } from "lucide-react";
import { useContext, useMemo } from "react";
import { besideFile } from "../../viewer/markdown-links.ts";
import { LinkedFile } from "../../viewer/viewer-context.ts";
import { fileName } from "../../viewer/viewer-kind.ts";
import type { Message } from "./conversation.ts";
import { SavedImage } from "./messages.tsx";

function sharedResources(messages: readonly Message[], cwd: string, includeLinks: boolean) {
  const links = new Map<string, string>();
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
            if (!links.has(url.href)) links.set(url.href, element.textContent?.trim() || url.hostname);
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
  const { files, links } = useMemo(() => sharedResources(messages, cwd, true), [messages, cwd]);
  const images = messages
    .toReversed()
    .flatMap((m) => (m.images ?? []).map((image) => ({ time: m.time, part: image.part })));
  return (
    <section aria-label="Files and links" className="dm-shared-files">
      {error && (
        <button onClick={retry} type="button">
          Couldn’t refresh files · Retry
        </button>
      )}
      {!error && !files.length && !images.length && !links.length && (
        <p role="status">{loaded ? "No files or links in recent messages." : "Opening files…"}</p>
      )}
      {files.map(([path, { label }]) => (
        <button type="button" key={path} onClick={() => open?.(path)}>
          <FileText size={19} aria-hidden />
          <span>
            <strong>{fileName(path)}</strong>
            {label && label !== fileName(path) && <small>{label}</small>}
          </span>
        </button>
      ))}
      {links.map(([href, label]) => (
        <button type="button" key={href} title={href} onClick={() => openTerminalLink(href)}>
          <Link2 size={19} aria-hidden />
          <span>
            <strong>{label}</strong>
            <small>{new URL(href).hostname}</small>
          </span>
        </button>
      ))}
      {images.map(({ time, part }, i) => (
        <SavedImage key={time + "-" + part} number={i + 1} small={false} load={() => preview(time, part)} />
      ))}
    </section>
  );
}
