import { useState } from "react";
import { useMailbox, type MailItem } from "./mailbox.ts";

export function MailboxView({ core, open }: { core: string; open: (item: MailItem) => boolean }) {
  const [folder, select] = useState<"drafts" | "sent">("drafts");
  const [unavailable, warn] = useState("");
  const items = useMailbox(core)[folder];
  return (
    <main className="mailbox-view">
      <h1>Drafts &amp; sent</h1>
      <div className="mailbox-tabs">
        {(["drafts", "sent"] as const).map((f) => (
          <button
            type="button"
            key={f}
            aria-pressed={folder === f}
            onClick={() => {
              select(f);
              warn("");
            }}
          >
            {f === "drafts" ? "Drafts" : "Sent"}
          </button>
        ))}
      </div>
      {unavailable && <p role="status">{unavailable}</p>}
      {items.length === 0 ? (
        <p>{folder === "drafts" ? "No drafts" : "No sent messages on this device yet"}</p>
      ) : (
        items.map((item) => (
          <button
            className="mailbox-row"
            type="button"
            key={item.receipt ?? item.id}
            onClick={() => {
              if (!open(item)) warn("This conversation is no longer available.");
            }}
          >
            <strong>
              {item.title}
              {item.channel && (item.agents ? " · Agents" : " · Captain")}
            </strong>
            <time dateTime={new Date(item.time).toISOString()}>{new Date(item.time).toLocaleDateString()}</time>
            <span>{item.text}</span>
          </button>
        ))
      )}
    </main>
  );
}
