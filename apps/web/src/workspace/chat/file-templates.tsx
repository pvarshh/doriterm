import { Button, Dialog } from "@doriface/ui";
import { ChevronDown, ChevronRight, FileText, Bold, Italic, Heading2, List } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { browserStorage } from "../../storage/guarded.ts";

import { formatParagraph, formatSelection, formatShortcut, pasteLink } from "./workspace.tsx";
const Markdown = lazy(() => import("../../viewer/markdown-view.tsx"));
const noImage = async () => null;

export function CanvasBody({ text }: { text: string }) {
  return (
    <Suspense fallback={<p className="canvas-plain">{text}</p>}>
      <Markdown text={text} path="/canvas.md" readImage={noImage} fullWidth />
    </Suspense>
  );
}

const templates = [
  {
    title: "Employee Onboarding",
    description: "Welcome new people.",
    color: "blue",
    body: "Welcome to the team. Use this canvas to plan your first week.\n\n## Your first week\n- Set up your workspace.\n- Meet your onboarding partner.\n- Pick a first project.\n\n## People to meet\n**Onboarding partner:**\n\n**Project lead:**\n\n## First project\nDescribe the outcome and how you’ll review it.",
    lines: ["Welcome to the team", "Your first week", "People to meet", "First project"],
  },
  {
    title: "Project tracker",
    description: "Manage and monitor tasks as a team.",
    tracker: true,
    color: "mint",
    body: "## Project milestones\n| Task | Assignee | Status |\n| --- | --- | --- |\n| Define scope | | Planned |\n| First milestone | | Planned |",
    lines: ["Task  ·  Assignee  ·  Status", "Define the scope", "Assign the first milestone", "Review progress"],
  },
  {
    title: "Monthly Newsletter",
    description: "Share updates with your organization.",
    color: "violet",
    lines: ["This month at a glance", "Team highlights", "Coming up", "Links and resources"],
  },
  {
    title: "Feedback tracker",
    description: "Collect feedback and track follow-ups.",
    tracker: true,
    color: "amber",
    body: "## Feedback log\n| Feedback | Owner | Next action |\n| --- | --- | --- |\n| | | |",
    lines: ["Feedback  ·  Owner  ·  Status", "What we heard", "Next action", "Follow-up date"],
  },
  {
    title: "Out of Office Coverage Plan",
    description: "Share how your work will be covered.",
    color: "mint",
    lines: ["Dates away", "Who is covering", "Work to hand off", "Escalation contacts"],
  },
];
export type CanvasFile = { id: string; title: string; body: string; time: string; deleted?: boolean };
export function readCanvases(prefix: string): CanvasFile[] {
  const store = browserStorage("localStorage");
  const result: CanvasFile[] = [];
  try {
    for (let i = 0; i < (store.length ?? 0); i++) {
      const key = store.key?.(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const value = JSON.parse(store.getItem(key) ?? "null") as CanvasFile | null;
        if (
          value &&
          typeof value.title === "string" &&
          typeof value.body === "string" &&
          typeof value.time === "string" &&
          key === prefix + value.id
        )
          result.push(value);
      } catch {
        continue;
      }
    }
  } catch {
    return [];
  }
  return result;
}

export function FileTemplates({
  canvasView,
  edit,
  onEdit,
  onSave,
}: {
  canvasView: boolean;
  edit: CanvasFile | null;
  onEdit: (value: CanvasFile | null) => void;
  onSave: (value: CanvasFile) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [preview, setPreview] = useState<(typeof templates)[number] | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const changeBody = (body: string) => {
    if (edit) onEdit({ ...edit, body });
  };
  const templateBody = preview ? (preview.body ?? preview.lines.map((line) => "## " + line).join("\n\n")) : "";
  const [error, setError] = useState("");
  return (
    <section className="file-templates">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Templates
      </button>
      {expanded && (
        <div className="template-gallery">
          {templates
            .filter((t) => !canvasView || !t.tracker)
            .map((t) => (
              <button key={t.title} type="button" onClick={() => setPreview(t)}>
                <div className="template-cover" data-color={t.color} aria-hidden>
                  <div>
                    {t.lines.map((line, i) => (
                      <span key={line}>
                        {i === 0 ? <FileText size={14} /> : null}
                        {line}
                      </span>
                    ))}
                  </div>
                </div>
                <strong>{t.title}</strong>
                <small>{t.description}</small>
              </button>
            ))}
        </div>
      )}
      {preview && (
        <Dialog
          open
          title={preview.title}
          description={preview.description}
          onOpenChange={(open) => {
            if (!open) setPreview(null);
          }}
          actions={
            <>
              <Button onClick={() => setPreview(null)}>Cancel</Button>
              <Button
                onClick={() => {
                  onEdit({
                    id: crypto.randomUUID(),
                    title: preview.title,
                    body: templateBody,
                    time: new Date().toISOString(),
                  });
                  setError("");
                  setPreview(null);
                }}
              >
                Use Template
              </Button>
            </>
          }
        >
          <div className="file-template-preview">
            <CanvasBody text={templateBody} />
          </div>
        </Dialog>
      )}
      {edit && (
        <Dialog
          open
          title="Edit canvas"
          description="Saved in this workspace on this Mac."
          onOpenChange={(open) => {
            if (!open) {
              onEdit(null);
              setError("");
            }
          }}
          actions={
            <>
              <Button
                onClick={() => {
                  onEdit(null);
                  setError("");
                }}
              >
                Cancel
              </Button>
              <Button
                disabled={!edit.title.trim()}
                onClick={() => {
                  try {
                    onSave({ ...edit, title: edit.title.trim(), time: new Date().toISOString() });
                    onEdit(null);
                    setError("");
                  } catch {
                    setError("Couldn’t save this canvas. Your draft is still here.");
                  }
                }}
              >
                Save canvas
              </Button>
            </>
          }
        >
          <div className="file-template-editor">
            <input
              placeholder="Untitled canvas"
              aria-label="Canvas title"
              value={edit.title}
              onChange={(e) => onEdit({ ...edit, title: e.target.value })}
            />
            <div className="canvas-format-bar" role="group" aria-label="Canvas formatting">
              {(
                [
                  ["Heading", Heading2, "", ""],
                  ["Bold", Bold, "**", "**"],
                  ["Italic", Italic, "_", "_"],
                  ["Bulleted list", List, "- ", ""],
                ] as const
              ).map(([label, Icon, before, after]) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  title={label}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const el = field.current;
                    if (!el) return;
                    if (label === "Heading") formatParagraph(el, 2, changeBody);
                    else formatSelection(el, before, after, changeBody);
                  }}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>
            <textarea
              ref={field}
              onKeyDown={(e) => formatShortcut(e, changeBody)}
              onPaste={(e) => pasteLink(e, changeBody)}
              aria-label="Canvas content"
              value={edit.body}
              onChange={(e) => onEdit({ ...edit, body: e.target.value })}
            />
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog>
      )}
    </section>
  );
}
