import { createContext, useState, use, type RefObject } from "react";
import {
  Smile,
  AtSign,
  Bold,
  Italic,
  Strikethrough,
  Code,
  Quote,
  List,
  ListOrdered,
  Link2,
  Bookmark,
} from "lucide-react";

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
export function FormatBar({
  names = [],
  field,
  change,
}: {
  names?: string[];
  field: RefObject<HTMLTextAreaElement | null>;
  change: (s: string) => void;
}) {
  const [menu, show] = useState("");
  function insert(value: string) {
    const node = field.current;
    if (!node || node.disabled) return;
    const at = node.selectionStart;
    const next = node.value.slice(0, at) + value + node.value.slice(node.selectionEnd);
    if (node.maxLength > 0 && next.length > node.maxLength) return;
    change(next);
    show("");
    node.focus();
    requestAnimationFrame(() => node.setSelectionRange(at + value.length, at + value.length));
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
        aria-label="Emoji"
        aria-pressed={menu === "emoji"}
        onClick={() => show(menu === "emoji" ? "" : "emoji")}
      >
        <Smile size={18} />
      </button>
      <button
        type="button"
        aria-label="Mention"
        onClick={() => (names.length ? show(menu === "mention" ? "" : "mention") : insert("@"))}
      >
        <AtSign size={18} />
      </button>
      {(menu === "emoji" || menu === "mention") && (
        <div className="insert-options">
          {(menu === "emoji" ? ["👍", "👀", "✅", "❤️", "🔥", "🙌"] : names.map((n) => "@" + n + " ")).map((value) => (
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
              title={label}
              aria-label={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const el = field.current;
                if (!el || el.disabled) return;
                const { value, selectionStart: start, selectionEnd: end } = el;
                const next = value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end);
                if (el.maxLength > 0 && next.length > el.maxLength) return;
                change(next);
                el.focus();
                requestAnimationFrame(() => el.setSelectionRange(start + before.length, end + before.length));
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
