import { useState } from "react";
import { Trash2 } from "lucide-react";
import { writeMail, useDraftText, useMailbox, type MailItem } from "./mailbox.ts";

export function DMPreviewLine({ core, id, children }: { core: string; id: string; children: string }) {
  const draft = useDraftText(core, id);
  if (!draft.trim()) return <span>{children}</span>;
  return (
    <span>
      <b className="dm-draft-label">Draft</b> {draft.trim().slice(0, 320)}
    </span>
  );
}

export function SidebarDraftCount({ core }: { core: string }) {
  const count = useMailbox(core).drafts.length;
  return count > 0 ? <span className="sidebar-draft-count">{count}</span> : null;
}

export function MailboxView({ core, open }: { core: string; open: (item: MailItem, draft: boolean) => boolean }) {
  const [folder, select] = useState<"drafts" | "sent">("drafts");
  const [unavailable, warn] = useState("");
  const mailbox = useMailbox(core);
  const items = mailbox[folder];
  const [discarded, setDiscarded] = useState<MailItem>();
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
            {f === "drafts" && mailbox.drafts.length > 0 && <small> {mailbox.drafts.length}</small>}
          </button>
        ))}
      </div>
      {folder === "drafts" && discarded && !mailbox.drafts.some((draft) => draft.id === discarded.id) && (
        <div className="draft-notice" role="status">
          Draft deleted
          <button
            type="button"
            onClick={() => {
              writeMail(core, discarded, discarded.text, "draft");
              setDiscarded(undefined);
            }}
          >
            Undo
          </button>
        </div>
      )}
      {unavailable && <p role="status">{unavailable}</p>}
      {items.length === 0 ? (
        <p>{folder === "drafts" ? "No drafts" : "No sent messages on this device yet"}</p>
      ) : (
        items.map((item) => (
          <div className="mailbox-item" key={item.receipt ?? item.id}>
            <button
              className="mailbox-row"
              type="button"
              onClick={() => {
                if (!open(item, folder === "drafts")) warn("This conversation is no longer available.");
              }}
            >
              <strong>
                {item.title}
                {item.channel && (item.agents ? " · Agents" : " · Captain")}
              </strong>
              <time dateTime={new Date(item.time).toISOString()}>{new Date(item.time).toLocaleDateString()}</time>
              <span>{item.text}</span>
            </button>
            {folder === "drafts" && (
              <button
                type="button"
                className="discard-draft"
                aria-label={"Delete draft for " + item.title}
                title="Delete draft"
                onClick={() => {
                  writeMail(core, item, "", "draft", item.text);
                  setDiscarded(item);
                  warn("");
                }}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ))
      )}
    </main>
  );
}
