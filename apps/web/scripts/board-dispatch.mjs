// Assignments are durable outbox entries in the shared board document.
const document = { name: "factory-task-board" };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const executable = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
async function prepare(c, task, key) {
  const sessions = async () => (await c.call("terminal.list", {})).terminals;
  const all = await sessions();
  const target = task.execution.target;
  const address = target.startsWith(c.hello.core.name + "/") ? target.slice(c.hello.core.name.length + 1) : target;
  const sources = all.filter(
    (t) => t.state === "live" && (target.startsWith("dori.team.") ? t.labels[target] : t.address === address),
  );
  if (!sources.length) throw Error("The assigned agent or team is offline.");
  const seats = [sources[0], sources[1] ?? sources[0]];
  const roles = ["Lead", "Reviewer"];
  await Promise.all(
    seats.map(async (source, i) => {
      if (all.some((t) => t.labels[key] && t.labels["factory.role"] === roles[i])) return;
      const on = source.address.includes("/") ? source.address.split("/")[0] : null;
      await c.call("terminal.run", {
        on,
        cwd: source.cwd,
        argv: [executable, "--no-alt-screen", "--sandbox", i === 0 ? "workspace-write" : "read-only"],
        no_parent: true,
        no_notify: true,
        wait: false,
        labels: {
          [key]: task.title.slice(0, 80),
          "factory.role": roles[i],
          "herdr.name": (source.labels["herdr.name"] || task.ownerName) + " · " + roles[i],
        },
      });
    }),
  );
  const deadline = Date.now() + 60000;
  async function ready() {
    const roster = (await sessions()).filter((t) => t.labels[key]);
    const ordered = roles.map((role) => roster.find((t) => t.labels["factory.role"] === role));
    if (ordered.every((t) => t && ["idle", "done"].includes(t.status?.state)))
      return ordered.map((t) => ({
        address: t.address,
        created: t.created_ms,
        pid: t.pid,
        foreground: t.foreground?.pid,
        title: t.labels["herdr.name"],
      }));
    if (Date.now() >= deadline) throw Error("Open the new team chats to check Codex startup.");
    await delay(900);
    return ready();
  }
  return ready();
}
async function update(c, task, phase, finished, detail = "") {
  if (task.execution.phase === phase && task.execution.detail === detail && task.execution.finished === finished)
    return;
  const { version, value } = await c.call("doc.get", document);
  const row = value?.tasks.find((t) => t.id === task.id);
  if (row?.execution?.key !== task.execution.key || row.execution.finished) return;
  if (row.execution.phase === phase && row.execution.detail === detail && row.execution.finished === finished) return;
  row.revision++;
  Object.assign(row.execution, { phase, finished, detail });
  await c.call("doc.set", { ...document, version, value });
}
// Only release single-turn assignment workers after their final exchange is durable.
async function releaseFinished(c, tasks, load) {
  const finished = new Set(tasks.filter((t) => t.execution?.finished).map((t) => "dori.team." + t.execution.key));
  if (!finished.size) return;
  const { terminals } = await c.call("terminal.list", {});
  await Promise.all(
    terminals.map(async (t) => {
      if (!["Lead", "Reviewer"].includes(t.labels["factory.role"])) return;
      const keys = Object.keys(t.labels).filter((k) => k.startsWith("dori.team."));
      const key = keys[0];
      if (keys.length !== 1 || !finished.has(key)) return;
      const { data } = load(key);
      const answer = data.entries.at(-1);
      if (data.active || answer?.kind !== "answer" || !answer.at) return;
      const owns = data.roster?.some((r) => r.address === t.address && r.created === t.created_ms && r.pid === t.pid);
      if (!owns) return;
      const current = await c.call("terminal.get", { terminal: t.address });
      if (
        current.created_ms !== t.created_ms ||
        current.pid !== t.pid ||
        current.foreground?.pid !== t.pid ||
        current.argv[0] !== executable ||
        current.labels[key] !== t.labels[key] ||
        current.turn !== 1 ||
        current.status?.state !== "done" ||
        current.status_ms > answer.at
      )
        return;
      await c.call("terminal.kill", { terminal: t.address });
    }),
  );
}
export function watchAssignments(connect, load, begin) {
  const processing = new Set();
  let lastSweep = 0;
  let sweptVersion = -1;
  async function sync(task) {
    const c = await connect();
    try {
      const key = "dori.team." + task.execution.key;
      let { data } = load(key);
      if (!data.id) {
        await update(c, task, "Starting team", false);
        let members;
        try {
          members = await prepare(c, task, key);
          await begin({
            key,
            members,
            request:
              task.title +
              "\n" +
              task.description +
              "\nThe lead owns implementation. Reviewers independently check the acceptance criteria and evidence. Identify unfinished work.",
          });
        } catch (e) {
          if (!load(key).data.id) await update(c, task, "Blocked", true, String(e.message || e));
          return;
        }
        data = load(key).data;
      }
      const last = data.entries.at(-1);
      await update(
        c,
        task,
        data.phase === "Done" ? "Ready for review" : data.phase,
        !data.active,
        data.active ? "" : (last?.body || "").slice(0, 6000),
      );
    } finally {
      c.close();
    }
  }
  async function poll() {
    const c = await connect();
    try {
      const { value, version } = await c.call("doc.get", document);
      if (sweptVersion !== version || Date.now() - lastSweep > 60000) {
        await releaseFinished(c, value?.tasks ?? [], load).catch((e) =>
          console.error("Assignment cleanup:", e.message),
        );
        sweptVersion = version;
        lastSweep = Date.now();
      }
      const pending = (value?.tasks ?? []).filter((t) => t.execution && !t.execution.finished);
      // Already admitted assignments keep their slots across polls and restarts.
      let slots = 2 - pending.filter((t) => processing.has(t.id) || t.execution.phase !== "Queued").length;
      for (const task of pending) {
        if (processing.has(task.id)) continue;
        if (task.execution.phase === "Queued") {
          if (slots <= 0) continue;
          slots--;
        }
        processing.add(task.id);
        void sync(task)
          .catch((e) => console.error("Assignment sync:", e.message))
          .finally(() => processing.delete(task.id));
      }
    } finally {
      c.close();
    }
  }
  async function tick() {
    try {
      await poll();
    } catch (e) {
      console.error("Board sync:", e.message);
    }
    setTimeout(tick, 3000).unref();
  }
  void tick();
}
