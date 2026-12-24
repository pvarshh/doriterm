import { spawn, execFileSync } from "node:child_process";
import { E2E_HOST_ENV } from "./config.ts";
import { readSavedEnv } from "./saved-env.ts";
import { test, expect } from "./fixtures.ts";
import { PHONE } from "./phone-key-bar.ts";
import { startChat } from "./start-chat.ts";
import { endAgent, startShell } from "./agents.ts";
import { routeHcSocket } from "./hc-socket.ts";
import { atRest } from "./at-rest.ts";
import { stubSpeech } from "./speech-stub.ts";

for (const phone of [true, false])
  test.describe(phone ? "phone" : "desktop", () => {
    test.use({
      ...PHONE,
      isMobile: phone,
      hasTouch: phone,
      viewport: phone ? PHONE.viewport : { width: 1280, height: 820 },
      serviceWorkers: "block",
    });
    test("shared inbox, chat profile, dictation, tools and adding devices", async ({ page }, info) => {
      test.skip(process.env["VITE_DORI_CHAT"] !== "1", "Installed Nodus Factory build");
      const speech = await stubSpeech(page);
      const addr = startChat("machine");
      const shell = startShell("host", "forward-hidden");
      try {
        await page.goto("/");
        const threads = page.getByRole("navigation", { name: "Conversations" });
        await expect(threads.locator(".thread-link")).toHaveCount(1, { timeout: 12000 });
        await expect(page.getByText("forward-hidden")).toHaveCount(0);
        await expect(page.locator(".inbox")).not.toContainText("build-box");
        const mark = page.locator(".workspace-logo");
        if (phone) {
          await expect(mark).toHaveCSS("overflow", "hidden");
          await expect(mark).toHaveCSS("background-color", "rgb(16, 17, 20)");
        } else {
          await expect(page.getByRole("button", { name: "Workspace menu", exact: true })).toBeVisible();
          await page.getByRole("button", { name: "Nodus Factory workspace menu" }).click();
          await expect(page.getByRole("menuitem", { name: "Workspace home" })).toBeVisible();
          await page.keyboard.press("Escape");
        }
        await expect(page.getByRole("button", { name: "Sidebar options" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
        await expect(page.locator(".inbox-top h1")).toHaveCSS("white-space", "nowrap");
        if (!phone) {
          const divider = page.getByRole("separator", { name: "Resize sidebar" });
          const sidebar = page.getByRole("complementary", { name: "Chats" });
          await divider.press("ArrowRight");
          await expect(sidebar).toHaveCSS("width", "265px");
          await page.reload();
          await expect(sidebar).toHaveCSS("width", "265px");
          const bounds = await divider.boundingBox();
          if (!bounds) throw Error("Missing sidebar divider");
          await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 60);
          await page.mouse.down();
          await page.mouse.move(bounds.x + 65, bounds.y + 60);
          await page.mouse.up();
          await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(310);
          await page.getByRole("button", { name: "Toggle sidebar" }).click();
          await page.keyboard.press("Meta+k");
          const jump = page.getByRole("combobox", { name: "Find a channel or DM" });
          await expect(jump).toBeFocused();
          await jump.fill("No such session");
          await expect(page.getByRole("status").filter({ hasText: "No matching conversations" })).toBeVisible();
          await jump.fill("");
          await jump.press("Enter");
          await expect(jump).toHaveCount(0);
          await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeVisible();
          await page.getByRole("button", { name: "DMs", exact: true }).click();
          await page.getByRole("button", { name: "Jump to a conversation" }).click();
          await jump.fill("fixture");
          await page.getByRole("button", { name: "Search workspace for “fixture”" }).click();
          await page.getByRole("button", { name: "Show history" }).click();
          await expect(page.getByRole("menuitem", { name: "Search", exact: true })).toBeVisible();
          await page.getByRole("menuitem", { name: "Home", exact: true }).click();
          const find = page.getByLabel("Find a conversation", { exact: true });
          await find.fill("unmatched text");
          await expect(threads.locator(".thread-link")).toHaveCount(0);
          await find.fill("");
          await expect(threads.locator(".thread-link")).toHaveCount(1);
        }
        if (!phone) {
          const mailbox = page.getByRole("button", { name: "Drafts & sent", exact: true });
          await threads.locator(".thread-link").first().click();
          const field = page.locator(".compose-fields textarea");
          await field.fill("Desktop draft round trip");
          await mailbox.click();
          await expect(mailbox).toHaveAttribute("aria-current", "page");
          await expect(threads.locator('[aria-current="page"]')).toHaveCount(0);
          await expect(page.getByRole("button", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
          await expect(page.locator(".mailbox-row")).toContainText("Desktop draft round trip");
          await page.getByRole("button", { name: /^Delete draft for / }).click();
          await expect(page.locator(".mailbox-row")).toHaveCount(0);
          await page.getByRole("button", { name: "Undo", exact: true }).click();
          await expect(page.locator(".mailbox-row")).toContainText("Desktop draft round trip");
          await page.reload();
          await mailbox.click();
          await page.locator(".mailbox-row").click();
          await expect(field).toHaveValue("Desktop draft round trip");
          await page.getByRole("button", { name: "Send message" }).click();
          await expect(field).toHaveValue("");
          await mailbox.click();
          await expect(page.getByText("No drafts", { exact: true })).toBeVisible();
          await page.getByRole("button", { name: "Sent", exact: true }).click();
          await expect(page.locator(".mailbox-row")).toContainText("Desktop draft round trip");
          await page.getByRole("button", { name: "Home", exact: true }).click();
        }
        await page.screenshot({ path: info.outputPath("home.png"), scale: "css" });
        const allTabs = page.getByRole("button", { name: "All tabs", exact: true });
        if (phone) {
          await expect(allTabs).toBeInViewport({ ratio: 0.99 });
          await expect(page.locator(".inbox-top")).toContainText("Nodus Factory");
        }
        await allTabs.click();
        const list = page.getByRole("dialog", { name: "All tabs" });
        await expect(list.locator(".tab-results button")).toHaveCount(2);
        await list.getByLabel("Find a tab").fill("forward-hidden");
        await list.getByRole("button", { name: /forward-hidden/ }).click();
        await expect(page.locator(".inbox-return")).toBeVisible();
        await expect(page.getByRole("group", { name: /forward-hidden.*output/i }).first()).toBeVisible();
        await page.locator(".inbox-return").click();
        await expect(allTabs).toBeVisible();
        if (phone) {
          await expect(page.locator(".workspace-rail")).toBeInViewport();
          await expect(page.locator(".inbox-top")).toBeInViewport();
        }
        await page.getByRole("button", { name: "Browse all channels", exact: true }).click();
        await page.getByRole("button", { name: "New team" }).click();
        await page.getByLabel("Team name").fill("Orbit lab");
        await page.locator(".team-list input").first().check();
        await page.getByRole("button", { name: "Save team" }).click();
        await expect(page.getByRole("heading", { name: /Orbit lab/ })).toBeVisible();
        await atRest(page);
        await page.screenshot({ path: info.outputPath("teams.png"), scale: "css" });
        await page.getByRole("button", { name: "Agents", exact: true }).click();
        await page.locator(".participants button").first().click();
        await expect(page.getByText("one column on phones")).toBeVisible({ timeout: 12000 });
        await expect(page.locator(".chat-patch summary")).toBeVisible();
        await atRest(page);
        await page.screenshot({ path: info.outputPath("chat.png"), scale: "css" });
        await page.getByRole("button", { name: /Change persona/ }).click();
        await page.getByRole("button", { name: "Mochi", exact: true }).click();
        await page.getByLabel("Display name").fill("Studio");
        await atRest(page);
        await page.screenshot({ path: info.outputPath("picker.png"), scale: "css" });
        await page.getByRole("button", { name: "Save profile" }).click();
        const box = page.getByPlaceholder("Message Studio…");
        await expect(box).toBeVisible();
        await expect.poll(async () => (await box.boundingBox())?.width ?? 0).toBeGreaterThan(110);
        if (!phone) {
          await expect(page.getByRole("button", { name: "Format text" })).toHaveAttribute("aria-pressed", "true");
          const toolbar = await page.getByRole("group", { name: "Formatting" }).boundingBox();
          const input = await box.boundingBox();
          expect(toolbar && input && toolbar.y + toolbar.height <= input.y).toBe(true);
          await page.getByRole("button", { name: "Bold", exact: true }).click();
          await expect(box).toHaveValue("****");
          await box.fill("draft");
          await box.press("ControlOrMeta+a");
          await box.press("Meta+b");
          await expect(box).toHaveValue("**draft**");
          await box.press("Meta+b");
          await expect(box).toHaveValue("draft");
          await box.press("Meta+i");
          await expect(box).toHaveValue("_draft_");
          const checkToggle = async (label: string, expected: string) => {
            await box.fill("First\nSecond");
            await box.press("ControlOrMeta+a");
            const control = page.getByRole("button", { name: label, exact: true });
            await control.click();
            await expect(box).toHaveValue(expected);
            await control.click();
            await expect(box).toHaveValue("First\nSecond");
          };
          await checkToggle("Numbered list", "1. First\n2. Second");
          await checkToggle("Bulleted list", "- First\n- Second");
          await checkToggle("Quote", "> First\n> Second");
          await box.fill("Read this");
          await box.press("ControlOrMeta+a");
          const linkButton = page.getByRole("button", { name: "Link", exact: true });
          await box.press("Meta+Shift+u");
          const linkEditor = page.getByRole("dialog", { name: "Insert link" });
          await expect(linkEditor.getByLabel("Display text")).toHaveValue("Read this");
          await linkEditor.getByRole("button", { name: "Cancel" }).click();
          await expect(box).toHaveValue("Read this");
          await linkButton.click();
          await linkEditor.getByLabel("URL", { exact: true }).fill("https://example.com/guide");
          await linkEditor.getByLabel("URL", { exact: true }).press("Enter");
          await expect(box).toHaveValue("[Read this](https://example.com/guide)");
          await box.fill("- First\n- Second\nKeep");
          await box.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(1, 17));
          await page.getByRole("button", { name: "Numbered list", exact: true }).click();
          await expect(box).toHaveValue("1. First\n2. Second\nKeep");
          await box.fill("");
          await expect(box).toHaveValue("");
        }
        await page.getByRole("button", { name: "Save for later" }).first().click();
        await page.locator(".voice-pill").click();
        await page.getByRole("button", { name: "Allow", exact: true }).click();
        await expect(page.getByText("Listening").first()).toBeVisible();
        await speech.say(["Voice check", true]);
        await atRest(page);
        await page.screenshot({ path: info.outputPath("voice.png"), scale: "css" });
        await speech.end();
        await page.getByRole("button", { name: "Use transcript" }).click();
        await expect(box).toHaveValue("Voice check");
        await page.getByRole("button", { name: "Open raw terminal" }).click();
        await expect(page.getByRole("group", { name: /Mobile layout .* output/i }).first()).toBeVisible();
        await page.evaluate(() => {
          const observer = new MutationObserver(() => {
            if (document.querySelector(".chat-loading")) document.body.dataset["coldOpen"] = "true";
          });
          observer.observe(document.body, { subtree: true, childList: true });
        });
        await page.locator(".inbox-return").click();
        await expect(box).toHaveValue("Voice check");
        await expect(page.getByText("one column on phones")).toBeVisible();
        await expect(page.locator("body")).not.toHaveAttribute("data-cold-open", "true");
        if (phone) await page.getByRole("button", { name: "Back to chats" }).click();
        const rail = page.getByRole("navigation", { name: "Workspace" });
        await rail.getByText("More").click();
        await page.getByRole("dialog").getByText("Saved").click();
        await expect(page.locator(".later-list")).toContainText("layout");
        await rail.getByText("Home").click();
        await expect(threads.locator(".thread-link")).toHaveCount(0);
        await page.locator(".channel-links button").first().click();
        await expect(page.locator(".team-room")).toBeVisible();
        await page.getByLabel("Close teams").click();
        if (phone) await rail.getByText("More").click();
        else await page.getByRole("button", { name: "Workspace menu", exact: true }).click();
        await page.getByRole(phone ? "button" : "menuitem", { name: "Add device" }).click();
        await page.getByText("Get the phone app").click();
        await expect(page.getByRole("button", { name: "Ready to pair" })).toBeVisible();
        await page.getByRole("button", { name: "Ready to pair" }).click();
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await page.getByRole("button", { name: "New chat", exact: true }).click();
        await expect(page.getByText("Choose a project to start in.")).toBeVisible();
      } finally {
        endAgent("machine", addr);
        endAgent("host", shell);
      }
    });
  });

test("a team spans hosts, survives reload and opens the chosen member", async ({ page }, info) => {
  test.skip(process.env["VITE_DORI_CHAT"] !== "1", "Installed Nodus Factory build");
  const service = process.env["DORI_TEAM_TEST"];
  const worker = service
    ? spawn(process.execPath, [service], {
        env: { ...process.env, ...readSavedEnv(E2E_HOST_ENV).env },
        stdio: "inherit",
      })
    : undefined;
  const socket = service ? null : await routeHcSocket(page);
  const a = startChat("host"),
    b = startChat("machine");
  try {
    await page.goto("/");
    const teams = page.getByRole("button", { name: "Browse all channels", exact: true });
    await expect(page.locator(".thread-link")).toHaveCount(2, { timeout: 12000 });
    const rows = page.locator(".thread-link");
    await rows.first().click();
    await rows.last().click();
    await expect(rows.last()).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Previous section" }).click();
    await expect(rows.first()).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Next section" }).click();
    await expect(rows.last()).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Meta+BracketLeft");
    await expect(rows.first()).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Meta+BracketRight");
    await expect(rows.last()).toHaveAttribute("aria-current", "page");
    await teams.click();
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Team name").fill("Launch");
    await page.locator(".team-list input").first().check();
    await page.locator(".team-list input").last().check();
    await page.getByRole("button", { name: "Save team" }).click();
    await expect(page.getByRole("heading", { name: /Launch/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Launch", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Jump to a conversation" }).click();
    const switcher = page.getByRole("combobox", { name: "Find a channel or DM" });
    await switcher.fill("#launch");
    await expect(page.getByRole("option", { name: "#Launch" })).toBeVisible();
    await switcher.press("Enter");
    await expect(page.getByRole("heading", { name: /Manage team Launch/ })).toBeVisible();
    await page.getByRole("button", { name: "To-dos", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Task board", exact: true })).toBeVisible();
    await page.keyboard.press("Meta+BracketLeft");
    await expect(page.getByRole("heading", { name: /Manage team Launch/ })).toBeVisible();
    if (socket) {
      const seen = () => socket.sent().filter((f) => f.includes("cp-dt-")).length;
      const before = seen();
      const failRead = socket.hold("doc.get");
      await expect.poll(seen).toBeGreaterThan(before);
      failRead(true);
      await expect(page.getByRole("status").filter({ hasText: "Reconnecting to channel" })).toBeVisible();
      const captain = page.getByLabel("Message captain", { exact: true });
      await captain.fill("Keep this draft");
      const send = page.getByRole("button", { name: "Send to captain" });
      await expect(send).toBeDisabled();
      await expect(send).toBeEnabled({ timeout: 12000 });
      await expect(captain).toHaveValue("Keep this draft");
    }
    await page.locator(".map-toggle").click();
    await page.getByRole("button", { name: "To-dos", exact: true }).click();
    await page.keyboard.press("Meta+BracketLeft");
    await expect(page.getByRole("button", { name: "Agents", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Meta+BracketRight");
    await expect(page.getByRole("heading", { name: "Task board", exact: true })).toBeVisible();
    await page.keyboard.press("Meta+BracketLeft");
    await expect(page.getByRole("button", { name: "Agents", exact: true })).toHaveAttribute("aria-pressed", "true");
    const nodes = page.locator(".participants button");
    await expect(nodes).toHaveCount(2);
    await expect(page.getByLabel("Message team")).toBeEnabled({ timeout: 3000 });
    await page.getByLabel("Message team").fill("Check the app");
    await page.getByRole("button", { name: "Send to team" }).click();
    if (service) {
      await expect(page.locator(".team-core")).toHaveText("Planning", { timeout: 5000 });
      const url = page.url();
      await page.goto("about:blank");
      // Read the worker database while no web client is running.
      const home = readSavedEnv(E2E_HOST_ENV).env["HOME"];
      if (!home || !home.endsWith("/home")) throw Error("Expected the test core's private home");
      await expect
        .poll(
          () =>
            execFileSync(
              "python3",
              [
                "-I",
                "-c",
                "import json,sqlite3,sys; d=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True); print(json.loads(d.execute('select data from runs order by seq desc limit 1').fetchone()[0])['entries'][-1]['body'])",
                home + "/.dori-teams/teams.sqlite",
              ],
              { encoding: "utf8" },
            ).trim(),
          { timeout: 30000 },
        )
        .toBe("Both reviews complete");
      await page.goto(url);
      await expect(page.getByRole("button", { name: "Launch", exact: true })).toBeVisible();
      await teams.click();
      await page.getByRole("button", { name: "Launch", exact: true }).click();
      if (socket) {
        const seen = () => socket.sent().filter((f) => f.includes("cp-dt-")).length;
        const before = seen();
        const failRead = socket.hold("doc.get");
        await expect.poll(seen).toBeGreaterThan(before);
        failRead(true);
        await expect(page.getByRole("status").filter({ hasText: "Reconnecting to channel" })).toBeVisible();
        const captain = page.getByLabel("Message captain", { exact: true });
        await captain.fill("Keep this draft");
        const send = page.getByRole("button", { name: "Send to captain" });
        await expect(send).toBeDisabled();
        await expect(send).toBeEnabled({ timeout: 12000 });
        await expect(captain).toHaveValue("Keep this draft");
      }
      await page.locator(".map-toggle").click();
    } else await expect(page.locator(".handoff").first()).toBeVisible({ timeout: 17000 });

    await expect(page.getByRole("log")).toContainText("Both reviews complete", { timeout: 30000 });
    await expect(page.locator('.team-feed [data-kind="review"]')).toHaveCount(2);
    await atRest(page);
    await page.screenshot({ path: info.outputPath("review.png"), scale: "css" });
    const handoff = page.locator(".handoff").last();
    await handoff.click();
    await expect(page.locator('.team-feed [data-focused="true"]')).toHaveCount(1);
    await page.getByLabel("Message team").fill("Cancel this run");
    await page.getByRole("button", { name: "Send to team" }).click();
    await page.getByRole("button", { name: "Stop future handoffs" }).click();
    await expect(page.locator(".team-core")).toHaveText("Stopped");
    if (service) {
      await page.getByRole("button", { name: "Earlier request" }).click();
      await expect(page.getByRole("log")).toContainText("Both reviews complete");
      await expect(page.getByRole("log")).toContainText("Cancel this run");
      const graphRequest = page.getByRole("combobox", { name: "Request shown in graph" });
      await expect(graphRequest.locator("option:checked")).toHaveText("Check the app");
      await page.locator(".handoff").last().click();
      await expect(page.locator('.team-feed [data-focused="true"]')).toHaveCount(1);
      await graphRequest.selectOption({ label: "Cancel this run" });
      await expect(page.locator('.team-feed [data-focused="true"]')).toContainText("Cancel this run");
    }
    await page.getByRole("button", { name: "Edit team" }).click();
    await page.locator(".team-list input").first().uncheck();
    await page.getByRole("button", { name: "Save team" }).click();
    await expect(nodes).toHaveCount(1);
    const title = await nodes.first().locator("strong").innerText();
    await nodes.first().click();
    await expect(page.locator(".inbox-chat h2").first()).toHaveText(title);
  } finally {
    worker?.kill();
    endAgent("host", a);
    endAgent("machine", b);
  }
});
