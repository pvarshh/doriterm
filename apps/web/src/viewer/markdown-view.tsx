import { useChatFileLink } from "../workspace/chat/chat-links.tsx";
import { openTerminalLink } from "../desktop/bridge.ts";
import { File as PierreFile } from "@pierre/diffs";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CODE_CLASS, CODE_OPTIONS } from "../code/code-theme.ts";
import { besideFile, isExternal, type ReadImage } from "./markdown-links.ts";
import { fenceLanguage, renderMarkdown } from "./markdown-render.ts";

const COPIED_MS = 1500;

/** Copy in a fence's header: the code to the clipboard, and a moment of "Copied" to say it went. */
function copyButton(contents: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dt-markdown-copy";
  button.textContent = "Copy";
  button.setAttribute("aria-label", "Copy code");
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(contents);
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = "Copy"), COPIED_MS);
  };
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    void copy();
  });
  return button;
}

/** Each fenced block's code drawn by Pierre in our colours with line numbers, under Words' header naming its language. */
function highlightFences(root: HTMLElement): readonly PierreFile<undefined, undefined>[] {
  const fences = [...root.querySelectorAll<HTMLElement>('[data-markdown="code-block"]')].filter(
    (block) => block.querySelector("svg") === null,
  );
  return fences.map((block) => {
    const holder = document.createElement("div");
    holder.className = CODE_CLASS;
    const pre = block.querySelector("pre");
    const contents = (pre?.textContent ?? "").replace(/\n$/, "");
    if (pre === null) block.append(holder);
    else pre.replaceWith(holder);
    block.querySelector('[data-markdown="code-header"]')?.append(copyButton(contents));
    const view = new PierreFile<undefined, undefined>({ ...CODE_OPTIONS, disableLineNumbers: false });
    const lang = fenceLanguage(block.dataset["language"]);
    view.render({ file: { name: "snippet", contents, lang }, containerWrapper: holder });
    return view;
  });
}

function showImage(image: HTMLImageElement, blob: Blob): () => void {
  const url = URL.createObjectURL(blob);
  image.src = url;
  return () => URL.revokeObjectURL(url);
}

/** Images beside the file, read from its machine; a web image loads as the page would. */
function loadImages(root: HTMLElement, path: string, readImage: ReadImage): () => void {
  const releases: (() => void)[] = [];
  let shown = true;
  for (const image of root.querySelectorAll("img")) {
    const src = image.getAttribute("src");
    if (src === null || src === "" || isExternal(src)) continue;
    image.removeAttribute("src");
    const file = besideFile(path, src);
    if (file === null) continue;
    const show = async (): Promise<void> => {
      let blob: Blob | null;
      try {
        blob = await readImage(file);
      } catch (error) {
        if (shown) image.title = error instanceof Error ? error.message : "Image unavailable";
        return;
      }
      if (shown && blob !== null) releases.push(showImage(image, blob));
    };
    void show();
  }
  return () => {
    shown = false;
    releases.forEach((release) => release());
  };
}

/** A Markdown file rendered: headings, lists, tables, links, images beside it, and code fences highlighted by Pierre. */
export default function MarkdownView({
  path,
  text,
  readImage,
  fullWidth = false,
}: {
  readonly path: string;
  readonly text: string;
  readonly readImage: ReadImage;
  /** Across the pane instead of the reading measure. */
  readonly fullWidth?: boolean;
}) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setHtml(null);
    void renderMarkdown(text).then((rendered) => current && setHtml(rendered));
    return () => {
      current = false;
    };
  }, [text]);
  const openFile = useChatFileLink();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (html === null) return;
    function onLink(event: MouseEvent) {
      event.preventDefault();
      const link = event.currentTarget;
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = link.getAttribute("href");
      if (!href) return;
      if (isExternal(href)) return openTerminalLink(href);
      if (href.startsWith("#") || href.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(href)) return;
      const file = besideFile(path, href);
      if (file) openFile?.(file);
    }
    const links = ref.current?.querySelectorAll("a");
    links?.forEach((link) => link.addEventListener("click", onLink));
    return () => links?.forEach((link) => link.removeEventListener("click", onLink));
  }, [html, path, openFile]);
  useEffect(() => {
    const root = ref.current;
    if (root === null || html === null) return;
    const views = highlightFences(root);
    const release = loadImages(root, path, readImage);
    return () => {
      views.forEach((view) => view.cleanUp());
      release();
    };
  }, [html, path, readImage]);
  if (html === null) return <div className="whitespace-pre-wrap break-words">{text}</div>;
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-card" tabIndex={0}>
      {/* oxlint-disable-next-line react/no-danger -- Words' output: raw HTML dropped, unsafe URL schemes rejected */}
      <div
        ref={ref}
        className="dt-markdown"
        data-full-width={fullWidth ? "" : undefined}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
