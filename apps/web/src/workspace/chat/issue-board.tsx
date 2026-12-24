import { messagePreview } from "./message-preview.ts";
import type { HcConnection } from "@doriface/client";
import { Circle, CircleDashed, CircleDot, CircleCheck, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readTasks, saveTask, stages, type BoardTask } from "./board-tasks.ts";
type Stage = BoardTask["stage"];
const icons = { Backlog: CircleDashed, "To do": Circle, "In progress": CircleDot, Done: CircleCheck };
export function IssueBoard({
  connection,
  owners,
  restoredTask,
  openHandoffs,
  query,
  owner,
}: {
  connection: HcConnection;
  owners: Map<string, string>;
  restoredTask: string | undefined;
  openHandoffs: (key: string, taskId: string) => boolean;
  query: string;
  owner: string;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof readTasks>>>();
  const [draft, edit] = useState<BoardTask>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const cancelButton = useRef<HTMLButtonElement | null>(null);
  const original = useRef<BoardTask | undefined>(undefined);
  const editing = !!draft;
  useLayoutEffect(() => {
    if (editing) return;
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
  }, [editing]);
  const [pendingRestore, restore] = useState(restoredTask);
  if (pendingRestore && data) {
    original.current = data.tasks.find((task) => task.id === pendingRestore);
    edit(original.current);
    restore(undefined);
  }
  const [busy, saving] = useState(false);
  const [error, report] = useState("");
  const [readError, warn] = useState(false);
  useEffect(() => {
    let disposed = false;
    let timer = 0;
    async function refresh() {
      try {
        const fresh = await readTasks(connection);
        if (!disposed) {
          setData((old) => (old && old.version > fresh.version ? old : fresh));
          warn(false);
        }
      } catch {
        if (!disposed) warn(true);
      } finally {
        if (!disposed) timer = window.setTimeout(() => void refresh(), 4000);
      }
    }
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [connection]);
  function begin(task: BoardTask, button: HTMLButtonElement) {
    original.current = task;
    opener.current = button;
    report("");
    edit(task);
  }
  function cancel() {
    edit(undefined);
    report("");
  }
  function start(stage: Stage, button: HTMLButtonElement) {
    begin(
      {
        id: crypto.randomUUID(),
        revision: 0,
        title: "",
        description: "",
        stage,
        owner,
        ownerName: owners.get(owner) || "",
      },
      button,
    );
  }
  async function commit(task: BoardTask) {
    saving(true);
    report("");
    try {
      const saved = await saveTask(connection, task);
      setData((old) => (old && old.version > saved.version ? old : saved));
      edit(undefined);
    } catch (e) {
      report(e instanceof Error ? e.message : "Could not save task. Try again.");
    } finally {
      saving(false);
    }
  }
  function ownerLabel(task: BoardTask) {
    const live = owners.get(task.owner);
    if (live) return live;
    const [name, title, ...rest] = task.ownerName.split(" · ");
    return name && name === title && !rest.length ? name : task.ownerName || "Unassigned";
  }
  const dirty =
    draft &&
    original.current &&
    (draft.title !== original.current.title ||
      draft.description !== original.current.description ||
      draft.owner !== original.current.owner ||
      draft.stage !== original.current.stage);
  const rows = (data?.tasks ?? []).filter(
    (t) =>
      (!owner || t.owner === owner) &&
      [t.title, t.description, ownerLabel(t)].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      {readError && (
        <p role="status" className="issue-notice">
          Can’t refresh shared tasks. Reconnecting…
        </p>
      )}
      {!data && !readError && (
        <p role="status" className="issue-notice">
          Loading shared tasks…
        </p>
      )}
      {error && (
        <p role="alert" className="issue-notice">
          {error}
        </p>
      )}
      {draft && (
        <form
          className="issue-editor"
          onKeyDown={(event) => {
            if (
              event.key !== "Escape" ||
              event.nativeEvent.isComposing ||
              busy ||
              event.target instanceof HTMLSelectElement
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            if (dirty) cancelButton.current?.focus();
            else cancel();
          }}
          onSubmit={(e) => {
            e.preventDefault();
            void commit(draft);
          }}
        >
          <h2>{draft.revision ? "Edit task" : "New task"}</h2>
          <input
            autoFocus
            aria-label="Task title"
            placeholder="Task title"
            required
            maxLength={240}
            value={draft.title}
            onChange={(e) => edit({ ...draft, title: e.target.value })}
          />
          <textarea
            aria-label="Description"
            placeholder="Description"
            maxLength={16000}
            value={draft.description}
            onChange={(e) => edit({ ...draft, description: e.target.value })}
          />
          {draft.execution && (
            <p role="status">
              {draft.execution.phase}
              {draft.execution.detail && (
                <span className="block whitespace-pre-line">{messagePreview(draft.execution.detail)}</span>
              )}
            </p>
          )}
          {draft.execution &&
            data?.tasks.some(
              (task) =>
                task === draft ||
                (task.id === draft.id &&
                  task.title === draft.title &&
                  task.description === draft.description &&
                  task.owner === draft.owner &&
                  task.stage === draft.stage),
            ) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (draft.execution && !openHandoffs("dori.team." + draft.execution.key, draft.id))
                    report("The team channel is unavailable. Its latest result is shown here.");
                }}
              >
                View team handoffs
              </button>
            )}
          <div className="issue-properties">
            <label>
              Status
              <select value={draft.stage} onChange={(e) => edit({ ...draft, stage: e.target.value as Stage })}>
                {stages.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Assignee
              <select
                value={draft.owner}
                onChange={(e) => edit({ ...draft, owner: e.target.value, ownerName: owners.get(e.target.value) || "" })}
              >
                <option value="">Unassigned</option>
                {draft.owner && !owners.has(draft.owner) && <option value={draft.owner}>{ownerLabel(draft)}</option>}
                {[...owners].map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" disabled={busy} ref={cancelButton} onClick={cancel}>
              {dirty ? "Discard changes" : "Cancel"}
            </button>
            <button type="submit" disabled={busy || !draft.title.trim()}>
              {busy
                ? "Saving…"
                : draft.owner && draft.owner !== data?.tasks.find((t) => t.id === draft.id)?.owner
                  ? "Assign and start"
                  : "Save task"}
            </button>
          </div>
        </form>
      )}
      {data && (
        <div className="board-lanes">
          {stages.map((stage) => {
            const Icon = icons[stage];
            const column = rows.filter((t) => t.stage === stage);
            return (
              <section
                key={stage}
                aria-label={stage}
                onDragOver={(e) => {
                  if (!draft && !busy && e.dataTransfer.types.includes("application/x-factory-task"))
                    e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const task = rows.find((t) => t.id === e.dataTransfer.getData("application/x-factory-task"));
                  if (task && task.stage !== stage && !draft && !busy) void commit({ ...task, stage });
                }}
              >
                <h3>
                  <Icon size={15} />
                  {stage}
                  <small>{column.length}</small>
                  <button
                    className="issue-add"
                    aria-label={`New task in ${stage}`}
                    disabled={!!draft || busy}
                    onClick={(event) => start(stage, event.currentTarget)}
                  >
                    <Plus size={16} />
                  </button>
                </h3>
                {column.map((task) => (
                  <div
                    className="board-card"
                    key={task.id}
                    draggable={!draft && !busy}
                    onDragStart={(e) => e.dataTransfer.setData("application/x-factory-task", task.id)}
                  >
                    <button
                      type="button"
                      className="board-agent"
                      disabled={!!draft || busy}
                      onClick={(event) => begin(task, event.currentTarget)}
                    >
                      <strong>{task.title}</strong>
                      <span className="board-owner">{ownerLabel(task)}</span>
                      {task.execution && <small>{task.execution.phase}</small>}
                    </button>
                  </div>
                ))}
                {stage === "Backlog" && !data.tasks.length && !draft && (
                  <button className="issue-first" onClick={(event) => start(stage, event.currentTarget)}>
                    <Plus size={15} />
                    Create first task
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
