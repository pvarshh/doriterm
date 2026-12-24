import { flushSync } from "react-dom";

const editors = new WeakMap<HTMLTextAreaElement, () => void>();

/** Capture toolbar edits alongside native typing, paste, and cut operations. */
export function recordDraftCommand(field: HTMLTextAreaElement) {
  editors.get(field)?.();
}

export function trackDraftHistory(field: HTMLTextAreaElement, change: (text: string) => void) {
  const snapshot = () => ({ text: field.value, start: field.selectionStart, end: field.selectionEnd });
  type Snapshot = ReturnType<typeof snapshot>;
  const past: Snapshot[] = [];
  const future: Snapshot[] = [];
  let current = snapshot();
  let lastTyping = 0;

  function record(typing = false) {
    // A restored, submitted, or externally replaced draft starts its own history.
    if (current.text !== field.value) {
      past.length = future.length = 0;
      lastTyping = 0;
    }
    const now = Date.now();
    const continued =
      typing &&
      now - lastTyping < 800 &&
      field.selectionStart === current.end &&
      field.selectionStart === field.selectionEnd;
    current = snapshot();
    if (!continued && past.at(-1)?.text !== current.text) {
      past.push(current);
      if (past.length > 80) past.shift();
    }
    future.length = 0;
    lastTyping = typing ? now : 0;
  }

  function restore(redo: boolean) {
    if (current.text !== field.value || field.disabled || field.readOnly) return;
    const target = (redo ? future : past).pop();
    if (!target) return;
    (redo ? past : future).push(snapshot());
    flushSync(() => change(target.text));
    field.setSelectionRange(target.start, target.end);
    current = snapshot();
    lastTyping = 0;
  }

  function before(event: InputEvent) {
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      if (event.cancelable) {
        event.preventDefault();
        restore(event.inputType === "historyRedo");
      }
    } else if (!event.isComposing) record(event.inputType === "insertText");
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    if (event.key.toLowerCase() !== "z") return;
    event.preventDefault();
    event.stopPropagation();
    restore(event.shiftKey);
  }
  function read() {
    current = snapshot();
  }
  function command() {
    record();
  }
  field.addEventListener("compositionstart", command);
  field.addEventListener("beforeinput", before);
  field.addEventListener("input", read);
  field.addEventListener("keydown", key);
  editors.set(field, command);
  return () => {
    editors.delete(field);
    field.removeEventListener("compositionstart", command);
    field.removeEventListener("beforeinput", before);
    field.removeEventListener("input", read);
    field.removeEventListener("keydown", key);
  };
}
