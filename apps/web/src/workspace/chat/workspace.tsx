import { flushSync } from "react-dom";
import { createContext, useState, use, type KeyboardEvent, type RefObject } from "react";
import { AtSign, Bold, Italic, Strikethrough, Code, Quote, List, ListOrdered, Link2, Bookmark } from "lucide-react";

export type Saved = { from: string; body: string; time: string };
export const Later = createContext<{ items: Saved[]; toggle: (message: Saved) => void } | null>(null);
export function SaveMessage({ message }: { message: Saved }) {
  const later = use(Later);
  if (!later) return null;
  const saved = later.items.some((item) => same(item, message));
  return (
    <button
      type="button"
      className="save-message"
      aria-label={saved ? "Remove from Later" : "Save for later"}
      aria-pressed={saved}
      onClick={() => later.toggle(message)}
    >
      <Bookmark size={15} fill={saved ? "currentColor" : "none"} />
    </button>
  );
}
export function same(a: Saved, b: Saved) {
  return a.time === b.time && a.body === b.body && a.from === b.from;
}
function formatLines(el: HTMLTextAreaElement, marker: string, change: (s: string) => void) {
  const { value, selectionStart: start, selectionEnd: end } = el;
  const first = value.slice(0, start).lastIndexOf("\n") + 1;
  // A selection ending at the next line's start excludes that line.
  const trailingBreak = end > start && value[end - 1] === "\n";
  const newline = value.indexOf("\n", trailingBreak ? end - 1 : end);
  const last = newline === -1 ? value.length : newline;
  const lines = value.slice(first, last).split("\n");
  const ordered = marker === "1. ";
  const pattern = ordered ? /^\d+\. / : marker === "> " ? /^> / : /^- /;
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
  flushSync(() => change(next));
  el.focus();
  el.setSelectionRange(from, to);
}

function formatSelection(el: HTMLTextAreaElement, before: string, after: string, change: (s: string) => void) {
  if (el.disabled || el.readOnly) return;
  if (!after) return formatLines(el, before, change);
  const { value, selectionStart: start, selectionEnd: end } = el;
  const left = value.slice(0, start);
  const right = value.slice(end);
  const selected = value.slice(start, end);
  const unwrap = before === after && left.endsWith(before) && right.startsWith(after);
  const head = unwrap ? left.slice(0, -before.length) : left + before;
  const next = head + selected + (unwrap ? right.slice(after.length) : after + right);
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  flushSync(() => change(next));
  el.focus();
  el.setSelectionRange(head.length, head.length + selected.length);
}

export function formatShortcut(event: KeyboardEvent<HTMLTextAreaElement>, change: (s: string) => void) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
  const mark = event.key.toLowerCase() === "b" ? "**" : event.key.toLowerCase() === "i" ? "_" : "";
  if (!mark) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) formatSelection(event.currentTarget, mark, mark, change);
}

export function FormatBar({
  expanded = false,
  names = [],
  field,
  change,
}: {
  expanded?: boolean;
  names?: string[];
  field: RefObject<HTMLTextAreaElement | null>;
  change: (s: string) => void;
}) {
  const [menu, show] = useState(expanded ? "format" : "");
  function insert(value: string) {
    const node = field.current;
    if (!node || node.disabled) return;
    const at = node.selectionStart;
    const next = node.value.slice(0, at) + value + node.value.slice(node.selectionEnd);
    if (node.maxLength > 0 && next.length > node.maxLength) return;
    flushSync(() => change(next));
    show("");
    node.focus();
    node.setSelectionRange(at + value.length, at + value.length);
  }
  return (
    <div className="compose-tools">
      <button
        type="button"
        aria-label="Format text"
        aria-pressed={menu === "format"}
        onClick={() => show(menu === "format" ? "" : "format")}
      >
        Aa
      </button>
      <button
        type="button"
        aria-label="Mention"
        onClick={() => (names.length ? show(menu === "mention" ? "" : "mention") : insert("@"))}
      >
        <AtSign size={18} />
      </button>
      {menu === "mention" && (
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
      {menu === "format" && (
        <div className="format-bar" role="group" aria-label="Formatting">
          {(
            [
              ["Bold", Bold, "**", "**"],
              ["Italic", Italic, "_", "_"],
              ["Strikethrough", Strikethrough, "~~", "~~"],
              ["Link", Link2, "[", "](https://)"],
              ["Numbered list", ListOrdered, "1. ", ""],
              ["Bulleted list", List, "- ", ""],
              ["Quote", Quote, "> ", ""],
              ["Code", Code, String.fromCharCode(96), String.fromCharCode(96)],
            ] as const
          ).map(([label, Icon, before, after]) => (
            <button
              key={label}
              type="button"
              data-start-group={label === "Link" || label === "Numbered list" || label === "Quote" || undefined}
              title={label}
              aria-label={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const el = field.current;
                if (el) formatSelection(el, before, after, change);
              }}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
