import { browserStorage } from "../storage/guarded.ts";
import { Sheet } from "@doriface/ui";
import { useState, type CSSProperties } from "react";
import { Check } from "lucide-react";

// A machine-qualified and a local view of the same terminal share its default face.
// Only the visual preference lives in the browser. It never enters the prompt.
const cast = [
  ["Orbit", "#9fbdff"],
  ["Pip", "#ffbb89"],
  ["Mochi", "#ffaed2"],
  ["Echo", "#80e5ce"],
  ["Sol", "#ffda75"],
  ["Kite", "#9ae1fc"],
  ["Fenn", "#bde795"],
  ["Nova", "#c2acff"],
  ["Bram", "#ff938a"],
  ["Iris", "#d5a1ef"],
  ["Pebble", "#adc9d6"],
  ["Milo", "#efd196"],
  ["Pixel", "#a4ebbc"],
] as const;
function character(index: number) {
  const [name, color] = cast[index] ?? cast[0];
  return { name, color, index };
}
export type Persona = ReturnType<typeof character>;
function defaultIndex(address: string) {
  const id = address.split("/").at(-1) ?? address;
  const number = Number.parseInt(id.replace(/^t/, ""), 36);
  return Number.isFinite(number) ? number % cast.length : 0;
}
function key(address: string) {
  return "doriterm.face." + address;
}
export function faceFor(address: string) {
  try {
    const choice = browserStorage("localStorage").getItem(key(address));
    const index = cast.findIndex(([name]) => name === choice);
    if (index >= 0) return character(index);
  } catch {
    /* Private browsing may block storage. */
  }
  return character(defaultIndex(address));
}
export function theme(face: Persona) {
  return { "--face": face.color } as CSSProperties;
}

export function Avatar({ face, size = 34 }: { face: Persona; size?: number }) {
  const { index: i, color } = face;
  const ink = "#182034";
  return (
    <svg className="bot-face" aria-hidden="true" width={size} height={size} viewBox="0 0 48 48">
      <rect width="48" height="48" rx="16" fill={color} />
      <path d="M0 33 Q24 46 48 21V48H0Z" fill={ink} opacity=".09" />
      <g stroke={ink} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
        {i === 12 ? (
          <path d="M14 18v-6l5 2 5-6 5 6 5-2v6" fill={ink} />
        ) : i % 4 === 0 ? (
          <path d="M16 20 11 9 21 15M32 20 37 9 27 15" fill={ink} />
        ) : i % 4 === 1 ? (
          <>
            <path d="M24 17v-6" />
            <circle cx="24" cy="9" r="2" fill={ink} />
          </>
        ) : i % 4 === 2 ? (
          <path d="M18 17 14 10M30 17 34 10M7 24v6M41 24v6" />
        ) : (
          <path d="M18 17 Q16 6 25 15 Q26 7 31 11" />
        )}
      </g>
      <rect x="9" y="15" width="30" height="22" rx={i % 3 === 0 ? 11 : 8} fill={ink} />
      <g stroke={color} strokeWidth="3.3" strokeLinecap="round" fill="none">
        {i % 3 === 1 ? (
          <path d="M16 26q2-5 5 0m6 0q2-5 5 0" />
        ) : i % 3 === 0 ? (
          <path d="M16 23l4 3-4 3m12-3h5" />
        ) : (
          <path d="M18 24v4m12-4v4" />
        )}
      </g>
      <path d="M22 31q2 2 4 0" stroke="white" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}
export function PersonaPicker({
  address,
  face,
  select,
}: {
  address: string;
  face: Persona;
  select: (next: Persona) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(true);
  return (
    <Sheet
      title="Session persona"
      side="bottom"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button type="button" aria-label={"Change persona, " + face.name}>
          <Avatar face={face} size={38} />
        </button>
      }
    >
      <p className="px-4 text-sm text-muted-foreground">
        {saved
          ? "Choose a look for this chat on this device. Codex instructions stay the same."
          : "Storage is unavailable. Your choice lasts until you leave the chat."}
      </p>
      <div className="face-grid">
        {cast.map(([name], i) => (
          <button
            type="button"
            key={name}
            aria-pressed={i === face.index}
            onClick={() => {
              try {
                browserStorage("localStorage").setItem(key(address), name);
                setSaved(true);
                setOpen(false);
              } catch {
                setSaved(false);
              }
              select(character(i));
            }}
          >
            <Avatar face={character(i)} size={42} />
            {name}
            {i === face.index ? <Check size={14} aria-hidden /> : null}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
