import { preciseMessageTime, messageTime, useMessageDisplay } from "./message-display.tsx";
import { Dialog, DialogClose, Menu, PointMenu, MenuItem } from "@doriface/ui";
import { SaveMessage, Unread } from "./workspace.tsx";
import { chatApp } from "../../appearance/chat-mode.ts";
import { z } from "zod";
export function teamText(text: string) {
  const match = /^\[Team [a-f0-9-]{36} (Planning|Working|Review|Reply|Summarizing) \d+\] (.+)$/.exec(text);
  if (!match?.[2]) return text;
  try {
    const { request, instruction } = z
      .object({ request: z.string(), instruction: z.string() })
      .parse(JSON.parse(match[2]));
    if (match[1] === "Review" && instruction.includes("Report: "))
      return instruction.split(" No edits. Report: ").join("\n");
    if (match[1] === "Reply" && instruction.includes("Feedback: ")) return instruction.split(" Feedback: ").join("\n");
    return (
      "Team · " +
      match[1] +
      "\n" +
      request +
      (match[1] === "Working" ? "\n" + instruction.split("Assignment: ").at(-1) : "")
    );
  } catch {
    return text;
  }
}
import { Avatar, type Persona } from "./persona.tsx";
import { EllipsisVertical, Mail, Check, ChevronDown, Copy, FileDiff, X } from "lucide-react";
import { use, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReadImage } from "../../viewer/markdown-links.ts";
import { segments, type Message } from "./conversation.ts";
export const Markdown = lazy(() => import("../../viewer/markdown-view.tsx"));

function Patch({ text }: { readonly text: string }) {
  const lines = text.split("\n");
  const added = lines.filter((line) => /^\+(?!\+\+)/.test(line)).length;
  const removed = lines.filter((line) => /^-(?!--)/.test(line)).length;
  const title = lines.find((line) => line.startsWith("+++ "))?.replace(/^\+\+\+ (?:b\/)?/, "") ?? "Changes";
  return (
    <details className="chat-patch">
      <summary>
        <FileDiff size={17} aria-hidden />
        <strong className="truncate">{title}</strong>
        <span className="chat-add">+{added}</span>
        <span className="chat-del">−{removed}</span>
        <ChevronDown size={15} aria-hidden />
      </summary>
      <pre>
        {lines.map((line, i) => (
          <span key={i} data-sign={line[0]}>
            {line + "\n"}
          </span>
        ))}
      </pre>
    </details>
  );
}

export function previewableImage(file: File) {
  return /^image\/(png|jpeg|webp|gif)$/i.test(file.type);
}

export function Thumbnail({ file }: { readonly file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!previewableImage(file)) return undefined;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  if (!previewableImage(file)) {
    return (
      <span className="chat-file-chip" title={file.name}>
        <strong>{file.name}</strong>
        <small>{Math.ceil(file.size / 1024)} KB</small>
      </span>
    );
  }
  return url ? <img src={url} alt={file.name} /> : null;
}

export function SavedImage({ number, small, load }: { number: number; small: boolean; load: () => Promise<string> }) {
  const [src, setSrc] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const button = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const fetchPreview = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setStatus("loading");
    try {
      setSrc(await load());
    } catch {
      setStatus("failed");
    } finally {
      pending.current = false;
    }
  }, [load]);
  useEffect(() => {
    const target = button.current;
    if (!small || !target || status !== "idle" || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        void fetchPreview();
      }
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [small, status, fetchPreview]);
  if (src) {
    const label = "Attached image " + number;
    return (
      <Dialog
        title={label}
        className="w-[min(70rem,calc(100%-2rem))]"
        trigger={
          <button type="button" className="block max-w-full cursor-zoom-in" aria-label={"Enlarge image " + number}>
            <img src={src} alt={label} />
          </button>
        }
      >
        <DialogClose
          type="button"
          aria-label="Close image"
          className="absolute top-3 right-3 grid size-9 place-items-center"
        >
          <X size={20} />
        </DialogClose>
        <img src={src} alt={label} className="mx-auto max-h-[75dvh] w-full object-contain" />
      </Dialog>
    );
  }
  return (
    <button
      type="button"
      className="chat-image-preview"
      disabled={status === "loading"}
      ref={button}
      onClick={fetchPreview}
    >
      {status === "loading" ? "Loading" : status === "failed" ? "Retry" : "View"} image {number}
    </button>
  );
}

function MatchExcerpt({ text, query }: { text: string; query: string }) {
  // Present link labels and emphasized prose as they appear in the conversation.
  // Keep source matches available when someone searches for a destination or markup.
  const readable = text.replace(
    /(`+)([^\n`]+?)\1|!?\[([^\]\n]+)\]\((?:[^()\s]|\([^()\s]*\))+\)|(\*\*|~~)([^\n]+?)\4/g,
    (_token, _ticks, code: string | undefined, label: string | undefined, _marker, emphasis: string | undefined) =>
      code ?? label ?? emphasis ?? "",
  );
  if (readable.toLowerCase().includes(query)) text = readable;
  const match = text.toLowerCase().indexOf(query);
  if (match < 0) return <p>{text.slice(0, 200)}</p>;
  const start = Math.max(0, match - 96);
  const end = Math.min(text.length, match + query.length + 124);
  return (
    <p className="dm-result-excerpt">
      {start > 0 && "…"}
      {text.slice(start, match)}
      <mark>{text.slice(match, match + query.length)}</mark>
      {text.slice(match + query.length, end)}
      {end < text.length && "…"}
    </p>
  );
}

export const Bubble = memo(function Bubble({
  message,
  session,
  previous,
  preview,
  inContext,
  focusRequest,
  searchQuery,
  showContext,
  face,
  path,
  readImage,
  files,
}: {
  readonly session?: string;
  readonly preview?: (part: number) => Promise<string>;
  readonly face: Persona;
  readonly message: Message;
  readonly previous?: Message | undefined;
  readonly inContext?: boolean;
  readonly focusRequest?: object | undefined;
  readonly searchQuery?: string | undefined;
  readonly showContext?: (() => void) | undefined;
  readonly path: string;
  readonly readImage: ReadImage;
  readonly files?: readonly File[] | undefined;
}) {
  const display = useMessageDisplay();
  const unread = use(Unread);
  const boundary =
    session && unread?.cursors.some((c) => c.session === session && c.time === message.time && c.role === message.role);
  const article = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (inContext && article.current) {
      article.current.focus({ preventScroll: true });
      article.current.scrollIntoView({ block: "center" });
    }
  }, [inContext, focusRequest]);
  const [copied, setCopied] = useState(false);
  const mine = message.role === "user";
  const stamp = Date.parse(message.time);
  const gap = previous?.role === message.role ? stamp - Date.parse(previous.time) : NaN;
  const teamTurn = mine && (message.text.startsWith("[Team ") || previous?.text.startsWith("[Team "));
  const continued = !display.compact && chatApp && !boundary && !teamTurn && gap >= 0 && gap <= 5 * 60_000;
  const clock = messageTime(stamp, display.clock24);
  const timestamp = (
    <time dateTime={message.time || undefined} title={preciseMessageTime(stamp, display.clock24)}>
      {clock}
    </time>
  );
  const handoff = mine && message.text.startsWith("[Team ") && teamText(message.text) !== message.text;
  let caption = teamText(message.text);
  // The terminal prefixes attached files with numbered placeholders. Keep
  // literal references inside the caption and messages without attachments.
  const count = files?.filter(previewableImage).length ?? message.images?.length ?? 0;
  for (let n = 1; n <= count; n++) {
    const marker = "[Image #" + n + "]";
    if (!caption.startsWith(marker) || (caption.length > marker.length && !/\s/.test(caption[marker.length] ?? "")))
      break;
    caption = caption.slice(marker.length).trimStart();
  }
  const entry = {
    session,
    time: message.time,
    from: handoff ? "Team" : mine ? "You" : face.name,
    body: teamText(message.text),
  };
  const bookmark = <SaveMessage message={entry} />;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  function copyMessage() {
    void navigator.clipboard.writeText(mine ? caption : message.text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }
  const copyLabel = copied ? "Copied" : mine ? "Copy message" : "Copy reply";
  const menuItems = (
    <>
      {session && unread && message.time && (
        <MenuItem icon={<Mail />} onClick={() => unread.mark({ session, time: message.time, role: message.role })}>
          Mark unread
        </MenuItem>
      )}
      <SaveMessage message={entry} menu />
      {caption && (
        <MenuItem icon={<Copy />} onClick={copyMessage}>
          Copy message
        </MenuItem>
      )}
    </>
  );
  const actions = (
    <span className="dm-message-actions" role="group" aria-label="Message actions">
      {bookmark}
      {(!mine || caption) && (
        <button type="button" title={copyLabel} aria-label={copyLabel} onClick={copyMessage}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
      )}
      {session && chatApp && (
        <Menu
          modal={false}
          align="end"
          trigger={
            <button className="dm-more-actions" type="button" title="More actions" aria-label="More message actions">
              <EllipsisVertical size={15} />
            </button>
          }
        >
          {menuItems}
        </Menu>
      )}
    </span>
  );
  return (
    <article
      className={mine ? "chat-mine" : "chat-other"}
      ref={article}
      onContextMenu={(event) => {
        if (
          !chatApp ||
          !window.matchMedia("(pointer:fine)").matches ||
          window.getSelection()?.toString() ||
          (event.target instanceof Element && event.target.closest("a,button,img,input,summary,[role=menu]"))
        )
          return;
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
      tabIndex={inContext ? -1 : undefined}
      aria-current={inContext ? "location" : undefined}
      data-continued={continued || undefined}
      aria-label={handoff ? "Team" : mine ? "You" : face.name}
    >
      {boundary && <div className="dm-unread-divider">New</div>}
      {mine && chatApp && (
        <div className="chat-by">
          <span className="self-face" aria-hidden>
            {handoff ? "#" : "Y"}
          </span>
          <span className="face-name">{handoff ? "Team" : "You"}</span>
          {timestamp}
          {actions}
        </div>
      )}
      {!mine ? (
        <div className="chat-by">
          <Avatar face={face} size={30} /> <span className="face-name">{face.name}</span> {timestamp}
          {actions}
        </div>
      ) : null}
      {searchQuery ? (
        <MatchExcerpt text={teamText(message.text)} query={searchQuery} />
      ) : mine ? (
        <div className="chat-bubble">
          {/https?:\/\/|mailto:|\]\(|\*\*|~~|_|\x60|^\s*(?:>|- |\d+\. |#{1,6} |---\s*$)/im.test(caption) ? (
            <Suspense fallback={caption}>
              <Markdown text={caption} path={path} readImage={readImage} linkedPreview={chatApp} fullWidth />
            </Suspense>
          ) : (
            caption
          )}
          {!files?.length &&
            preview &&
            message.images?.map(({ part, small }, index) => (
              <SavedImage key={message.time + ":" + part} number={index + 1} small={small} load={() => preview(part)} />
            ))}
          {files?.map((file, i) => (
            <Thumbnail key={i} file={file} />
          ))}
        </div>
      ) : (
        <Suspense fallback={<div className="whitespace-pre-wrap">{message.text}</div>}>
          {segments(message.text).map((part, i) =>
            part.diff ? (
              <Patch key={i} text={part.text} />
            ) : (
              <Markdown key={i} text={part.text} path={path} readImage={readImage} linkedPreview={chatApp} fullWidth />
            ),
          )}
        </Suspense>
      )}
      {menu && (
        <PointMenu at={menu} onClose={() => setMenu(null)} label="Message actions">
          {menuItems}
        </PointMenu>
      )}
      {showContext && (
        <button type="button" className="dm-show-context" onClick={showContext}>
          Show in conversation
        </button>
      )}
    </article>
  );
});
