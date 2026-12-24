import { useState, type CSSProperties } from "react";
import { Laptop, Moon, Sun } from "lucide-react";
import { guardedLocalStorage } from "../../storage/guarded.ts";
import { useDarkScheme } from "../../terminal/use-dark-scheme.ts";

const colors = {
  Navy: "#102459",
  Aubergine: "#481449",
  Clementine: "#9c3906",
  Banana: "#8b6200",
  Jade: "#095b48",
  Lagoon: "#065681",
  Barbra: "#8e0730",
  Gray: "#38383e",
  "Mood Indigo": "#212b80",
};
const fonts = {
  "Lato (Default)": 'Lato, "Helvetica Neue", system-ui, sans-serif',
  "System UI": "system-ui, sans-serif",
  Helvetica: "Helvetica, Arial, sans-serif",
  Georgia: "Georgia, serif",
};
const validColor = (color: string | null) => (color && /^#[0-9a-f]{6}$/i.test(color) ? color : colors.Navy);

export function useWorkspaceAppearance() {
  const storage = guardedLocalStorage();
  const [mode, setMode] = useState(() => {
    const value = storage.getItem("dori.dark");
    return value === "0" ? "Light" : value === "system" || value === null ? "System" : "Dark";
  });
  const systemDark = useDarkScheme();
  const [color, setColor] = useState(() => validColor(storage.getItem("factory.workspaceColor")));
  const [font, setFont] = useState(() => {
    const name = storage.getItem("factory.workspaceFont");
    return name && Object.hasOwn(fonts, name) ? (name as keyof typeof fonts) : "Lato (Default)";
  });
  return {
    mode,
    color,
    navy: color.toLowerCase() === colors.Navy,
    font,
    dark: mode === "Dark" || (mode === "System" && systemDark),
    style: { "--workspace-color": color, fontFamily: fonts[font] } as CSSProperties,
    changeMode(value: string) {
      setMode(value);
      storage.setItem("dori.dark", value === "Light" ? "0" : value === "System" ? "system" : "1");
    },
    changeColor(value: string) {
      const next = validColor(value);
      setColor(next);
      storage.setItem("factory.workspaceColor", next);
    },
    changeFont(value: keyof typeof fonts) {
      setFont(value);
      storage.setItem("factory.workspaceFont", value);
    },
  };
}

export function WorkspaceAppearance({ appearance: a }: { appearance: ReturnType<typeof useWorkspaceAppearance> }) {
  const [custom, setCustom] = useState(!Object.values(colors).includes(a.color));
  return (
    <section className="prefs-appearance">
      <h3>
        <label htmlFor="factory-font">Font</label>
      </h3>
      <select
        id="factory-font"
        value={a.font}
        onChange={(event) => a.changeFont(event.target.value as keyof typeof fonts)}
      >
        {Object.keys(fonts).map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <hr />
      <h3>Color Mode</h3>
      <p>Choose light or dark, or follow your computer’s settings.</p>
      <div className="appearance-modes" role="group" aria-label="Color mode">
        {(["Light", "Dark", "System"] as const).map((mode) => {
          const Icon = { Light: Sun, Dark: Moon, System: Laptop }[mode];
          return (
            <button key={mode} aria-pressed={a.mode === mode} onClick={() => a.changeMode(mode)}>
              <Icon size={16} />
              {mode}
            </button>
          );
        })}
      </div>
      <div className="appearance-tabs">
        <button aria-pressed={!custom} onClick={() => setCustom(false)}>
          Workspace themes
        </button>
        <button aria-pressed={custom} onClick={() => setCustom(true)}>
          Custom theme
        </button>
      </div>
      {custom ? (
        <label>
          Workspace color
          <input type="color" value={a.color} onChange={(e) => a.changeColor(e.target.value)} />
        </label>
      ) : (
        <>
          <h4>Single color</h4>
          <div className="appearance-colors">
            {Object.entries(colors).map(([name, value]) => (
              <button key={name} aria-pressed={a.color === value} onClick={() => a.changeColor(value)}>
                <i style={{ backgroundColor: value }} />
                {name}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
