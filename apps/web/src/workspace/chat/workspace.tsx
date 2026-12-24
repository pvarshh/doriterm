import { Button, Dialog, Input, MenuItem } from "@doriface/ui";
import { guardedLocalStorage } from "../../storage/guarded.ts";
import { recordDraftCommand, trackDraftHistory } from "./draft-history.ts";
import { flushSync } from "react-dom";
import {
  createContext,
  useState,
  use,
  useEffect,
  useEffectEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  AtSign,
  Bold,
  Italic,
  Strikethrough,
  Code,
  SquareCode,
  Pilcrow,
  Minus,
  Quote,
  List,
  ListOrdered,
  Link2,
  Bookmark,
} from "lucide-react";

export type Saved = {
  from: string;
  body: string;
  time: string;
  session?: string | undefined;
  channel?: string | undefined;
  agents?: boolean | undefined;
};
export type UnreadMark = { session: string; time: string; role: "assistant" | "user" };
export type ChatTarget = Saved | UnreadMark;
export const Unread = createContext<{ mark: (cursor: UnreadMark) => void; cursors: readonly UnreadMark[] } | null>(
  null,
);
export const Later = createContext<{ items: Saved[]; toggle: (message: Saved) => void } | null>(null);
export function SaveMessage({ message, menu = false }: { message: Saved; menu?: boolean }) {
  const later = use(Later);
  if (!later) return null;
  const saved = later.items.some((item) => same(item, message));
  const label = saved ? "Remove from Saved" : "Save for later";
  if (menu)
    return (
      <MenuItem icon={<Bookmark />} onClick={() => later.toggle(message)}>
        {label}
      </MenuItem>
    );
  return (
    <button
      type="button"
      className="save-message"
      aria-label={label}
      title={label}
      aria-pressed={saved}
      onClick={() => later.toggle(message)}
    >
      <Bookmark size={15} fill={saved ? "currentColor" : "none"} />
    </button>
  );
}
export function same(a: Saved, b: Saved) {
  return (
    (!a.session || !b.session || a.session === b.session) &&
    a.time === b.time &&
    a.body === b.body &&
    a.from === b.from &&
    (!a.channel || !b.channel || a.channel === b.channel)
  );
}
/** Commit composer commands through the editing engine so typing, formatting and undo share one history. */
function replaceDraftRange(
  el: HTMLTextAreaElement,
  start: number,
  end: number,
  replacement: string,
  change: (s: string) => void,
) {
  recordDraftCommand(el);
  el.focus();
  flushSync(() => change(el.value.slice(0, start) + replacement + el.value.slice(end)));
  // Programmatic value changes do not emit a native input event.
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function selectedLines(el: HTMLTextAreaElement) {
  const { value, selectionStart: start, selectionEnd: end } = el;
  const first = value.slice(0, start).lastIndexOf("\n") + 1;
  // A selection ending at the next line's start excludes that line.
  const trailingBreak = end > start && value[end - 1] === "\n";
  const newline = value.indexOf("\n", trailingBreak ? end - 1 : end);
  const last = newline === -1 ? value.length : newline;
  const lines = value.slice(first, last).split("\n");
  return { first, last, lines };
}

function lineMarker(marker: string) {
  return marker === "1. " ? /^\d+\. / : marker === "> " ? /^> / : /^- /;
}

function formatLines(el: HTMLTextAreaElement, marker: string, change: (s: string) => void) {
  const { value, selectionStart: start, selectionEnd: end } = el;
  const { first, last, lines } = selectedLines(el);
  const ordered = marker === "1. ";
  const pattern = lineMarker(marker);
  const remove = lines.every((line) => pattern.test(line));
  const existingPrefix = marker === "> " ? pattern : /^(?:\d+\. |[-*+] )/;
  let firstShift = 0;
  const block = lines
    .map((line, i) => {
      const old = existingPrefix.exec(line)?.[0] ?? "";
      const prefix = remove ? "" : ordered ? `${i + 1}. ` : marker;
      if (i === 0) firstShift = prefix.length - old.length;
      return prefix + line.slice(old.length);
    })
    .join("\n");
  const next = value.slice(0, first) + block + value.slice(last);
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  const from = Math.max(first, start + firstShift);
  const to = Math.max(from, end + next.length - value.length);
  replaceDraftRange(el, first, last, block, change);
  el.focus();
  el.setSelectionRange(from, to);
}

export function formatParagraph(el: HTMLTextAreaElement, level: number, change: (s: string) => void) {
  const { value, selectionStart, selectionEnd } = el;
  const start = value.slice(0, selectionStart).lastIndexOf("\n") + 1;
  const boundary = Math.max(selectionStart, selectionEnd - 1);
  const end = value.indexOf("\n", boundary);
  const stop = end === -1 ? value.length : end;
  const prefix = level ? "#".repeat(level) + " " : "";
  const block = value
    .slice(start, stop)
    .split("\n")
    .map((line) => prefix + line.replace(/^#{1,6} +/, ""))
    .join("\n");
  const next = value.slice(0, start) + block + value.slice(stop);
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  replaceDraftRange(el, start, stop, block, change);
  el.focus();
  el.setSelectionRange(start, start + block.length);
}

function surroundingMark(el: HTMLTextAreaElement, marker: string) {
  return el.value.slice(0, el.selectionStart).endsWith(marker) && el.value.startsWith(marker, el.selectionEnd);
}

function activeMarks(el: HTMLTextAreaElement) {
  const { lines } = selectedLines(el);
  return ["**", "_", "~~", "`"]
    .filter((mark) => surroundingMark(el, mark))
    .concat(["1. ", "- ", "> "].filter((marker) => lines.every((line) => lineMarker(marker).test(line))))
    .join("|");
}

function formatCodeBlock(el: HTMLTextAreaElement, change: (s: string) => void) {
  const { value, selectionStart: start, selectionEnd: end } = el;
  const first = value.slice(0, start).lastIndexOf("\n") + 1;
  const boundary = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const nextLine = value.indexOf("\n", boundary);
  const last = nextLine < 0 ? value.length : nextLine;
  const body = value.slice(first, last);
  const left = value.slice(0, first);
  const right = value.slice(last);
  const opening = /(?:^|\n)(`{3,})\n$/.exec(left)?.[1];
  const closing = /^\n(`{3,})(?:\n|$)/.exec(right)?.[1];
  const remove = opening !== undefined && opening === closing;
  const runs = body.match(/`+/g) ?? [];
  const fence = "`".repeat(runs.reduce((n, run) => Math.max(n, run.length + 1), 3));
  const head = remove ? left.slice(0, -(opening.length + 1)) : left + fence + "\n";
  const tail = remove ? right.slice(opening.length + 1) : "\n" + fence + right;
  const next = head + body + tail;
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  replaceDraftRange(
    el,
    remove ? first - opening.length - 1 : first,
    remove ? last + opening.length + 1 : last,
    remove ? body : fence + "\n" + body + "\n" + fence,
    change,
  );
  el.focus();
  el.setSelectionRange(head.length + start - first, head.length + Math.min(end, last) - first);
}

export function formatSelection(el: HTMLTextAreaElement, before: string, after: string, change: (s: string) => void) {
  if (el.disabled || el.readOnly) return;
  if (!after) return formatLines(el, before, change);
  const { value, selectionStart: start, selectionEnd: end } = el;
  const left = value.slice(0, start);
  const right = value.slice(end);
  const selected = value.slice(start, end);
  const unwrap = before === after && surroundingMark(el, before);
  const head = unwrap ? left.slice(0, -before.length) : left + before;
  const next = head + selected + (unwrap ? right.slice(after.length) : after + right);
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  replaceDraftRange(
    el,
    unwrap ? start - before.length : start,
    unwrap ? end + after.length : end,
    unwrap ? selected : before + selected + after,
    change,
  );
  el.focus();
  el.setSelectionRange(head.length, head.length + selected.length);
}

export function formatShortcut(event: KeyboardEvent<HTMLTextAreaElement>, change: (s: string) => void) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.nativeEvent.isComposing) return;
  const key = event.key.toLowerCase();
  const marks: Record<string, string> = event.shiftKey ? { x: "~~", c: "`" } : { b: "**", i: "_" };
  const mark = marks[key];
  if (!mark) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) formatSelection(event.currentTarget, mark, mark, change);
}

interface LinkDraft {
  start: number;
  end: number;
  original: string;
  limit: number;
  label: string;
  url: string;
}

function linkMarkup(draft: LinkDraft) {
  const url = draft.url.trim();
  if (!URL.canParse(url) || !/^(https?:\/\/|mailto:)/i.test(url) || /[\s<>]/.test(url)) return "";
  const label = (draft.label.trim() || url).replace(/[\\[\]]/g, "\\$&");
  return "[" + label + "](" + url.replace(/[()\\]/g, "\\$&") + ")";
}

function selectedLink(el: HTMLTextAreaElement): LinkDraft {
  const label = el.value.slice(el.selectionStart, el.selectionEnd);
  return {
    start: el.selectionStart,
    end: el.selectionEnd,
    original: el.value,
    limit: el.maxLength,
    label,
    url: /^https?:\/\//i.test(label) ? label : "",
  };
}

export function pasteLink(event: ClipboardEvent<HTMLTextAreaElement>, change: (s: string) => void) {
  const el = event.currentTarget;
  if (el.disabled || el.readOnly || el.selectionStart === el.selectionEnd || event.clipboardData.files.length) return;
  const draft = selectedLink(el);
  const markup = linkMarkup({ ...draft, url: event.clipboardData.getData("text/plain") });
  if (!markup) return;
  const next = draft.original.slice(0, draft.start) + markup + draft.original.slice(draft.end);
  if (draft.limit > 0 && next.length > draft.limit) return;
  event.preventDefault();
  replaceDraftRange(el, draft.start, draft.end, markup, change);
  el.setSelectionRange(draft.start + markup.length, draft.start + markup.length);
}

export function FormatBar({
  names = [],
  field,
  change,
}: {
  names?: string[];
  field: RefObject<HTMLTextAreaElement | null>;
  change: (s: string) => void;
}) {
  const commitDraft = useEffectEvent(change);
  useEffect(() => {
    const node = field.current;
    return node ? trackDraftHistory(node, commitDraft) : undefined;
  }, [field]);
  const preference = "factory.composer.formatting";
  const [formatting, setFormatting] = useState(() => {
    const saved = guardedLocalStorage().getItem(preference);
    return saved === null ? window.matchMedia("(min-width: 701px)").matches : saved === "on";
  });
  const [marks, setMarks] = useState("");
  useEffect(() => {
    const node = field.current;
    if (!formatting || !node) return;
    const sync = () => setMarks(activeMarks(node));
    sync();
    node.addEventListener("input", sync);
    node.addEventListener("select", sync);
    node.addEventListener("selectionchange", sync);
    return () => {
      node.removeEventListener("input", sync);
      node.removeEventListener("select", sync);
      node.removeEventListener("selectionchange", sync);
    };
  }, [field, formatting]);
  const [mentions, setMentions] = useState(false);
  const [link, editLink] = useState<LinkDraft | null>(null);
  function toggleFormatting() {
    setFormatting(!formatting);
    guardedLocalStorage().setItem(preference, formatting ? "off" : "on");
    setMentions(false);
    field.current?.focus();
  }
  const toggleFromKeyboard = useEffectEvent(toggleFormatting);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    function shortcut(e: globalThis.KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || e.isComposing) return;
      if (!el || el.disabled || el.readOnly) return;
      const key = e.key.toLowerCase();
      if (key !== "u" && key !== "f") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (key === "f") toggleFromKeyboard();
      else editLink(selectedLink(el));
    }
    el.addEventListener("keydown", shortcut);
    return () => el.removeEventListener("keydown", shortcut);
  }, [field]);
  const markup = link ? linkMarkup(link) : "";
  const fits = link && (link.limit < 0 || link.original.length - (link.end - link.start) + markup.length <= link.limit);
  function applyLink() {
    const el = field.current;
    if (!el || el.disabled || el.readOnly || !link || !markup || !fits || el.value !== link.original) return;
    flushSync(() => editLink(null));
    replaceDraftRange(el, link.start, link.end, markup, change);
    el.focus();
    el.setSelectionRange(link.start + markup.length, link.start + markup.length);
  }
  function insert(value: string) {
    const node = field.current;
    if (!node || node.disabled) return;
    const at = node.selectionStart;
    const next = node.value.slice(0, at) + value + node.value.slice(node.selectionEnd);
    if (node.maxLength > 0 && next.length > node.maxLength) return;
    replaceDraftRange(node, at, node.selectionEnd, value, change);
    setMentions(false);
    node.focus();
    node.setSelectionRange(at + value.length, at + value.length);
  }
  function insertDivider(el: HTMLTextAreaElement) {
    const left = el.value.slice(0, el.selectionStart);
    const gap = !left || left.endsWith("\n\n") ? "" : left.endsWith("\n") ? "\n" : "\n\n";
    insert(gap + "---\n\n");
  }
  return (
    <div className="compose-tools">
      <button
        type="button"
        aria-label={formatting ? "Hide formatting" : "Show formatting"}
        aria-keyshortcuts="Meta+Shift+F Control+Shift+F"
        title={(formatting ? "Hide formatting" : "Show formatting") + " (⌘⇧F / Ctrl+Shift+F)"}
        aria-pressed={formatting}
        onClick={toggleFormatting}
      >
        Aa
      </button>
      <button type="button" aria-label="Mention" onClick={() => (names.length ? setMentions(!mentions) : insert("@"))}>
        <AtSign size={18} />
      </button>
      {mentions && (
        <div className="insert-options">
          {names
            .map((n) => "@" + n + " ")
            .map((value) => (
              <button key={value} type="button" onClick={() => insert(value)}>
                {value}
              </button>
            ))}
        </div>
      )}
      {formatting && (
        <div className="format-bar" role="toolbar" aria-label="Formatting">
          {(
            [
              ["Bold", Bold, "**", "**"],
              ["Italic", Italic, "_", "_"],
              ["Strikethrough", Strikethrough, "~~", "~~"],
              ["Paragraph", Pilcrow, "", ""],
              ["Link", Link2, "", ""],
              ["Numbered list", ListOrdered, "1. ", ""],
              ["Bulleted list", List, "- ", ""],
              ["Quote", Quote, "> ", ""],
              ["Code", Code, String.fromCharCode(96), String.fromCharCode(96)],
              ["Code block", SquareCode, "", ""],
              ["Divider", Minus, "", ""],
            ] as const
          ).map(([label, Icon, before, after]) =>
            label === "Paragraph" ? (
              <label key={label} className="paragraph-style" title="Paragraph style">
                <Icon size={16} />
                <select
                  aria-label="Paragraph style"
                  defaultValue=""
                  onChange={(event) => {
                    const el = field.current;
                    if (el && !el.disabled && !el.readOnly) {
                      if (event.target.value === "divider") {
                        insertDivider(el);
                      } else formatParagraph(el, Number(event.target.value), change);
                    }
                    event.target.value = "";
                  }}
                >
                  <option value="" hidden>
                    Paragraph style
                  </option>
                  <option value="0">Paragraph</option>
                  {[1, 2, 3].map((level) => (
                    <option key={level} value={level}>
                      Heading {level}
                    </option>
                  ))}
                  <option value="divider">Divider</option>
                </select>
              </label>
            ) : (
              <button
                key={label}
                type="button"
                data-start-group={label === "Link" || label === "Numbered list" || label === "Quote" || undefined}
                title={label === "Link" ? "Insert link (⌘⇧U / Ctrl+Shift+U)" : label}
                aria-keyshortcuts={label === "Link" ? "Meta+Shift+U Control+Shift+U" : undefined}
                aria-label={label}
                aria-pressed={before ? marks.split("|").includes(before) : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const el = field.current;
                  if (!el || el.disabled || el.readOnly) return;
                  if (label === "Link") {
                    editLink(selectedLink(el));
                  } else if (label === "Divider") insertDivider(el);
                  else if (label === "Code block") formatCodeBlock(el, change);
                  else formatSelection(el, before, after, change);
                }}
              >
                <Icon size={16} />
              </button>
            ),
          )}
        </div>
      )}
      {link && (
        <Dialog
          open
          title="Insert link"
          finalFocus={() => field.current ?? true}
          onOpenChange={(open) => {
            if (!open) editLink(null);
          }}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              applyLink();
            }}
          >
            <label className="grid gap-1">
              URL
              <Input
                type="text"
                inputMode="url"
                placeholder="https://"
                value={link.url}
                onChange={(e) => editLink({ ...link, url: e.target.value })}
              />
            </label>
            <label className="grid gap-1">
              Display text
              <Input value={link.label} onChange={(e) => editLink({ ...link, label: e.target.value })} />
            </label>
            {!fits && <p role="status">This link exceeds the draft’s character limit.</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => editLink(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!markup || !fits}>
                Insert link
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
