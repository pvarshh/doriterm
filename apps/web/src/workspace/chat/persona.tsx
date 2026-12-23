import { browserStorage } from "../../storage/guarded.ts";
import { Dialog } from "@doriface/ui";
import { useState, type CSSProperties } from "react";
import { Check, X, Aperture, Asterisk, AudioLines, Orbit, Flower } from "lucide-react";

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
export type Persona = { name: string; index: number; color: string; symbol?: number };
function defaultIndex(address: string) {
  const id = address.split("/").at(-1) ?? address;
  const number = Number.parseInt(id.replace(/^t/, ""), 36);
  return Number.isFinite(number) ? number % cast.length : 0;
}
function key(address: string) {
  return "doriterm.face." + address;
}
export function faceFor(address: string, identity?: string): Persona {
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
  const base = character(defaultIndex(address));
  if (!identity) return base;
  const symbol = Number.parseInt(address.split("/").at(-1)?.replace(/^t/, "") ?? "", 36) % 5;
  return {
    ...base,
    symbol,
    name: identity.slice(0, 28),
    color: ["#ffb477", "#8bc5ff", "#ff9aba", "#bca5ff", "#67dbc1"][symbol] ?? base.color,
  };
}
export function theme(face: Persona) {
  return { "--face": face.color } as CSSProperties;
}

export function Avatar({ face, size = 34 }: { face: Persona; size?: number }) {
  const Glyph = face.symbol === undefined ? undefined : [Flower, Orbit, AudioLines, Asterisk, Aperture][face.symbol];
  return (
    <span
      aria-hidden="true"
      className="bot-face"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.43),
        color: "#22162b",
        backgroundColor: face.color,
      }}
    >
      {Glyph ? (
        <Glyph size={Math.round(size * 0.68)} strokeWidth={face.symbol === 3 ? 3 : 2} />
      ) : (
        (Array.from(face.name.trim())[0]?.toUpperCase() ?? "·")
      )}
    </span>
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
