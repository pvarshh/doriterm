import type { HcConnection } from "@doriface/client";
import { Sheet } from "@doriface/ui";
import { BookOpen, Lock, Minus, Plus, RefreshCw, Unlock } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { single } from "../ghostty/config.ts";
import { useTerminalConfig } from "../ghostty/config-store.ts";
import { PINCH_MAX_PT, PINCH_MIN_PT } from "../terminal/pinch-font.ts";
import { pinchFontStore, setPinchLocked, usePinchFontSize, usePinchLocked } from "../terminal/pinch-font-store.ts";

interface Source {
  readonly connection: HcConnection;
  readonly address: string;
}

// A separate read surface keeps a narrow phone from changing the shell's columns while reading.
function Reading({ connection, address }: Source) {
  const [text, setText] = useState("");
  const [error, setError] = useState(false);
  const [tick, reload] = useState(0);
  const [busy, setBusy] = useState(true);
  const [size, setSize] = useState(17);
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let ignore = false;
    void connection.call("terminal.read", { terminal: address, lines: 300 }).then(
      (result) => {
        if (ignore) return undefined;
        setText(result.text.trimEnd());
        setError(false);
        setBusy(false);
        return undefined;
      },
      () => {
        if (!ignore) {
          setError(true);
          setBusy(false);
        }
      },
    );
    return () => {
      ignore = true;
    };
  }, [address, connection, tick]);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [text]);
  return (
    <>
      <div className="reader-actions">
        <button type="button" aria-label="Smaller reading text" disabled={size <= 14} onClick={() => setSize(size - 1)}>
          A−
        </button>
        <button type="button" aria-label="Larger reading text" disabled={size >= 26} onClick={() => setSize(size + 1)}>
          A+
        </button>
        <button
          type="button"
          className="ml-auto"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            reload(tick + 1);
          }}
        >
          <RefreshCw size={16} aria-hidden />
          Refresh
        </button>
      </div>
      {error ? <p role="alert">Couldn’t refresh. Check the machine connection.</p> : null}
      <div
        ref={viewport}
        className="reader-copy"
        data-size={size}
        tabIndex={0}
        role="region"
        aria-label="Recent terminal output"
      >
        {text || (busy ? "Reading…" : "No output yet.")}
      </div>
    </>
  );
}

export function PhoneReader(props: Source) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(true);
  const locked = usePinchLocked();
  const configured = Number(single(useTerminalConfig(), "font-size"));
  const size = usePinchFontSize() ?? configured;
  const step = (delta: number) =>
    void pinchFontStore.set(Math.min(PINCH_MAX_PT, Math.max(PINCH_MIN_PT, size + delta))).catch(() => undefined);
  return (
    <Sheet
      title="Reading view"
      side="bottom"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button className="phone-read" type="button" aria-label="Reading view and zoom">
          <BookOpen size={18} aria-hidden />
          Read
        </button>
      }
    >
      <div className="phone-modes">
        <button type="button" aria-pressed={reading} onClick={() => setReading(true)}>
          Output
        </button>
        <button type="button" aria-pressed={!reading} onClick={() => setReading(false)}>
          Terminal zoom
        </button>
      </div>
      {reading && open ? <Reading {...props} /> : null}
      {!reading ? (
        <div className="reader-options">
          <div className="reader-actions">
            <button
              type="button"
              disabled={size <= PINCH_MIN_PT}
              aria-label="Smaller terminal text"
              onClick={() => step(-1)}
            >
              <Minus size={18} />
            </button>
            <output className="flex-1 text-center font-semibold">{size} pt</output>
            <button
              type="button"
              disabled={size >= PINCH_MAX_PT}
              aria-label="Larger terminal text"
              onClick={() => step(1)}
            >
              <Plus size={18} />
            </button>
            <button type="button" onClick={() => void pinchFontStore.clear().catch(() => undefined)}>
              Reset
            </button>
          </div>
          <button className="reader-lock" type="button" aria-pressed={locked} onClick={() => setPinchLocked(!locked)}>
            {locked ? <Lock size={18} /> : <Unlock size={18} />}Lock pinch zoom<span>{locked ? "On" : "Off"}</span>
          </button>
          <p className="text-sm text-muted-foreground">
            Applies to terminals on this device. Locking prevents accidental pinches and two-finger resets. The size
            buttons still work.
          </p>
        </div>
      ) : null}
    </Sheet>
  );
}
