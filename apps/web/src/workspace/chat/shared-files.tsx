import { createHtmlRenderer } from "@pierre/words/html";
import { FileText } from "lucide-react";
import { useContext, useMemo } from "react";
import { besideFile } from "../../viewer/markdown-links.ts";
import { LinkedFile } from "../../viewer/viewer-context.ts";
import { fileName } from "../../viewer/viewer-kind.ts";
import type { Message } from "./conversation.ts";
import { SavedImage } from "./messages.tsx";

export function linkedFiles(messages: readonly Message[], cwd: string) {
  const files = new Map<string, { label: string; time: string; role: Message["role"] }>();
  const template = document.createElement("template");
  const renderer = createHtmlRenderer({ controls: false, math: false });
  try {
    for (const m of messages.toReversed()) {
      if (!m.text.includes("[")) continue;
      template.innerHTML = renderer.render(m.text, false).html;
      for (const element of template.content.querySelectorAll("a[href], img[src]")) {
        const href = element.getAttribute("href") ?? element.getAttribute("src");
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
  return [...files];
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
  const files = useMemo(() => linkedFiles(messages, cwd), [messages, cwd]);
  const images = messages
    .toReversed()
    .flatMap((m) => (m.images ?? []).map((image) => ({ time: m.time, part: image.part })));
  return (
    <section aria-label="Shared files" className="dm-shared-files">
      {error && (
        <button onClick={retry} type="button">
          Couldn’t refresh files · Retry
        </button>
      )}
      {!error && !files.length && !images.length && (
        <p role="status">{loaded ? "No files in recent messages." : "Opening files…"}</p>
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
      {images.map(({ time, part }, i) => (
        <SavedImage key={time + "-" + part} number={i + 1} small={false} load={() => preview(time, part)} />
      ))}
    </section>
  );
}
