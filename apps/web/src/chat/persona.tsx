import { browserStorage } from "../storage/guarded.ts";
import { Dialog } from "@doriface/ui";
import { useId, useState, type CSSProperties } from "react";
import { Check, X } from "lucide-react";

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
  return { name: String(name), color, index };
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
    if (index >= 0) {
      const p = character(index);
      const nickname = browserStorage("localStorage").getItem(key(address) + ".nickname");
      return { ...p, name: nickname?.trim().slice(0, 28) || p.name };
    }
  } catch {
    /* Private browsing may block storage. */
  }
  return character(defaultIndex(address));
}
export function theme(face: Persona) {
  return { "--face": face.color } as CSSProperties;
}

export function Avatar({ face, size = 34 }: { face: Persona; size?: number }) {
  const id = useId();
  const { color, index: i } = face;
  const warm = [
    "#e7b2ff",
    "#fa7976",
    "#b499ff",
    "#6bb9ff",
    "#ff8659",
    "#66e6c2",
    "#ffcf69",
    "#ff91a5",
    "#fee389",
    "#7786ff",
    "#edf5ff",
    "#ff8f6c",
    "#93c9ff",
  ][i];
  const x = 22 + ((i * 13) % 38);
  const y = 23 + ((i * 7) % 16);
  return (
    <svg className="bot-face" width={size} height={size} viewBox="0 0 80 80" aria-hidden>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={color} />
          <stop offset=".8" stopColor={warm} />
        </linearGradient>
      </defs>
      <rect width="80" height="80" fill={"url(#" + id + ")"} />
      <circle cx={x} cy={y} r={14 + (i % 6)} fill="#fffbef" />
      {i % 3 === 0 ? (
        <ellipse
          cx={x}
          cy={y}
          rx="24"
          ry="5"
          stroke="#fff"
          strokeWidth="1.6"
          transform={`rotate(-22 ${x} ${y})`}
          fill="none"
        />
      ) : null}
      <path
        d={[`M0 55L20 34 34 46 59 28 80 54V80H0`, `M0 35Q24 65 80 29V80H0`, `M0 53Q25 21 48 43T80 30V80H0`][i % 3]}
        opacity=".4"
        fill="#20223b"
      />
      <path
        d={i % 2 === 0 ? "M0 41Q19 43 43 57T80 46V80H0" : "M0 60Q24 56 47 44T80 43V80H0"}
        fill="#242438"
        opacity=".78"
      />
      <path d={`M0 68Q24 ${40 + i} 47 62T80 51V80H0`} fill="#141423" />
      <path d={`M${x > 40 ? 18 : 61} 13v8m-4-4h8`} stroke="white" strokeLinecap="round" strokeWidth="1.8" />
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
  const [draft, setDraft] = useState(face);
  const [failed, setFailed] = useState(false);
  function save() {
    try {
      browserStorage("localStorage").setItem(key(address), cast[draft.index]?.[0] ?? draft.name);
      browserStorage("localStorage").setItem(key(address) + ".nickname", draft.name.trim());
    } catch {
      setFailed(true);
      return;
    }
    select({ ...draft, name: draft.name.trim() });
    setOpen(false);
  }
  return (
    <Dialog
      className="profile-dialog"
      title="Chat profile"
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(face);
          setFailed(false);
        }
        setOpen(next);
      }}
      trigger={
        <button type="button" aria-label={"Change persona, " + face.name}>
          <Avatar face={face} size={40} />
        </button>
      }
    >
      <button type="button" aria-label="Close profile" className="profile-close" onClick={() => setOpen(false)}>
        <X size={18} />
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        style={theme(draft)}
      >
        <div className="profile-preview">
          <Avatar face={draft} size={72} />
          <label>
            Display name
            <input
              value={draft.name}
              placeholder="Name"
              required
              maxLength={28}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
        </div>
        <div className="face-grid">
          {cast.map(([name], i) => (
            <button
              type="button"
              aria-label={name}
              title={name}
              key={name}
              aria-pressed={draft.index === i}
              onClick={() => {
                const custom = draft.name !== cast[draft.index]?.[0] && draft.name.trim() !== "";
                setDraft({ ...character(i), name: custom ? draft.name : name });
              }}
            >
              <Avatar face={character(i)} size={43} />
              {draft.index === i ? <Check size={14} aria-hidden /> : null}
            </button>
          ))}
        </div>
        {failed && <p role="alert">Allow storage to save your profile.</p>}
        <button type="submit" disabled={!draft.name.trim()} className="profile-save">
          Save profile
        </button>
      </form>
    </Dialog>
  );
}
