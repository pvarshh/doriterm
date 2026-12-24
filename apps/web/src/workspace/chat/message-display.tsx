import { createContext, useContext, useState } from "react";
import { guardedLocalStorage } from "../../storage/guarded.ts";

const initial = { compact: false, clock24: false, activity: true };
type Display = typeof initial;
const key = "factory.messageDisplay";
export const MessageDisplay = createContext(initial);
export const useMessageDisplay = () => useContext(MessageDisplay);
const localTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const fullTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function messageTime(date: number | string, clock24: boolean) {
  const value = new Date(date);
  return Number.isFinite(value.getTime()) ? (clock24 ? fullTime : localTime).format(value) : "";
}
const preciseLocal = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "medium" });
const precise24 = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeStyle: "medium", hourCycle: "h23" });
export function preciseMessageTime(time: number, clock24: boolean) {
  return Number.isFinite(time) ? (clock24 ? precise24 : preciseLocal).format(time) : undefined;
}
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
export function inboxDate(time: number, now: number, clock24: boolean) {
  const date = new Date(time),
    today = new Date(now);
  if (date.toDateString() === today.toDateString()) return messageTime(time, clock24);
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  return time >= weekStart.getTime() && time <= now ? weekday.format(date) : monthDay.format(date);
}

export function useDisplaySettings() {
  const [display, setDisplay] = useState<Display>(() => {
    const storage = guardedLocalStorage();
    return {
      compact: storage.getItem(key + ".compact") === "1",
      clock24: storage.getItem(key + ".clock24") === "1",
      activity: storage.getItem(key + ".activity") !== "0",
    };
  });
  function setOption(option: keyof Display, value: boolean) {
    guardedLocalStorage().setItem(key + "." + option, value ? "1" : "0");
    setDisplay((old) => ({ ...old, [option]: value }));
  }
  return { display, setOption };
}
export function DisplaySettings({ display, setOption }: ReturnType<typeof useDisplaySettings>) {
  return (
    <section className="prefs-messages">
      <h3>Theme</h3>
      <fieldset aria-label="Message layout">
        {["Clean", "Compact"].map((name) => (
          <label key={name}>
            <input
              type="radio"
              name="message-layout"
              checked={display.compact === (name === "Compact")}
              onChange={() => setOption("compact", name === "Compact")}
            />
            {name}
          </label>
        ))}
      </fieldset>
      <p>Here’s an example:</p>
      <div className="display-example" data-compact={display.compact}>
        {!display.compact && <i aria-hidden>F</i>}
        <div>
          <strong>Factory</strong> <time>{messageTime(new Date(2000, 0, 1, 15, 42).getTime(), display.clock24)}</time>
          <span>Ready for review.</span>
        </div>
      </div>
      <hr />
      <h3>Additional options</h3>
      <label>
        <input type="checkbox" checked={display.activity} onChange={(e) => setOption("activity", e.target.checked)} />
        Show when an agent is working
      </label>
      <label>
        <input type="checkbox" checked={display.clock24} onChange={(e) => setOption("clock24", e.target.checked)} />
        Show times with 24-hour clock
      </label>
    </section>
  );
}
