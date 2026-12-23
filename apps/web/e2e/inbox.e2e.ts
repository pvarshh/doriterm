import { test, expect } from "./fixtures.ts";
import { PHONE } from "./phone-key-bar.ts";
import { startChat } from "./start-chat.ts";
import { endAgent, startShell } from "./agents.ts";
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
      test.skip(process.env["VITE_DORI_CHAT"] !== "1", "Installed Dori Chat build");
      const speech = await stubSpeech(page);
      const addr = startChat("machine");
      const shell = startShell("host", "forward-hidden");
      try {
        await page.goto("/");
        const threads = page.getByRole("navigation", { name: "Conversations" });
        await expect(threads.locator(".thread-link")).toHaveCount(1, { timeout: 12000 });
        await expect(page.getByText("forward-hidden")).toHaveCount(0);
        await expect(page.locator(".inbox")).not.toContainText("build-box");
        await page.getByRole("button", { name: "Teams", exact: true }).click();
        await page.getByRole("button", { name: "New team" }).click();
        await page.getByLabel("Team name").fill("Orbit lab");
        await page.locator(".team-list input").first().check();
        await page.getByRole("button", { name: "Save team" }).click();
        await expect(page.getByRole("button", { name: "Orbit lab" })).toHaveAttribute("aria-pressed", "true");
        await atRest(page);
        await page.screenshot({ path: info.outputPath("teams.png"), scale: "css" });
        await page.locator(".constellation button").first().click();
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
        await page.locator(".inbox-return").click();
        await expect(box).toHaveValue("Voice check");
        if (phone) await page.getByRole("button", { name: "Back to chats" }).click();
        await expect(threads).toContainText("Studio");
        await page.getByRole("button", { name: "Add device" }).click();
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
  test.skip(process.env["VITE_DORI_CHAT"] !== "1", "Installed Dori Chat build");
  const a = startChat("host"),
    b = startChat("machine");
  try {
    await page.goto("/");
    const teams = page.getByRole("button", { name: "Teams", exact: true });
    await expect(page.locator(".thread-link")).toHaveCount(2, { timeout: 12000 });
    await teams.click();
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Team name").fill("Launch");
    await page.locator(".team-list input").first().check();
    await page.locator(".team-list input").last().check();
    await page.getByRole("button", { name: "Save team" }).click();
    await expect(page.locator(".constellation button")).toHaveCount(2);
    await page.reload();
    await expect(page.locator(".thread-link")).toHaveCount(2, { timeout: 12000 });
    await teams.click();
    await page.getByRole("button", { name: "Launch", exact: true }).click();
    const nodes = page.locator(".constellation button");
    await expect(nodes).toHaveCount(2);
    await expect(page.getByLabel("Message team")).toBeEnabled({ timeout: 3000 });
    await page.getByLabel("Message team").fill("Check the app");
    await page.getByRole("button", { name: "Send to team" }).click();
    await expect(page.locator(".constellation > svg > path").first()).toBeVisible({ timeout: 17000 });
    await page.screenshot({ path: info.outputPath("review.png"), scale: "css" });
    await expect(page.getByRole("log")).toContainText("Both reviews complete", { timeout: 30000 });
    await expect(page.locator('.team-feed [data-kind="review"]')).toHaveCount(2);
    await page.getByLabel("Message team").fill("Cancel this run");
    await page.getByRole("button", { name: "Send to team" }).click();
    await page.getByRole("button", { name: "Stop future handoffs" }).click();
    await expect(page.locator(".team-core")).toHaveText("Stopped");
    await page.getByRole("button", { name: "Edit team" }).click();
    await page.locator(".team-list input").first().uncheck();
    await page.getByRole("button", { name: "Save team" }).click();
    await expect(nodes).toHaveCount(1);
    const title = await nodes.first().locator("strong").innerText();
    await nodes.first().click();
    await expect(page.locator(".inbox-chat h2").first()).toHaveText(title);
  } finally {
    endAgent("host", a);
    endAgent("machine", b);
  }
});
