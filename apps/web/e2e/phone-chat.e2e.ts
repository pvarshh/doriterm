import { stubSpeech } from "./speech-stub.ts";
import { join } from "node:path";
import { test, expect } from "./fixtures.ts";
import { PHONE } from "./phone-key-bar.ts";
import { hcOn } from "./machine-switch.ts";
import { endAgent, startShell } from "./agents.ts";
import { startAskingAgent } from "./approval-agent.ts";
import { atRest } from "./at-rest.ts";

test.use({ ...PHONE, serviceWorkers: "block" });

test("Codex phone chat renders history, code and patches, sends to the same session and keeps the draft in raw mode", async ({
  page,
}, info) => {
  const speech = await stubSpeech(page);
  const address = startChat("host");
  const shell = startShell("machine", "another-shell");
  try {
    await page.goto("/");
    await expect(page.locator("[data-card-tile] .bot-face").first()).toBeVisible({ timeout: 12000 });
    await page.getByRole("button", { name: /All terminals/ }).click();
    await page
      .locator(".phone-directory")
      .getByRole("button", { name: /mobile-layout|Mobile layout/i })
      .click();
    const box = page.getByRole("textbox", { name: "Message Codex" });
    await expect(box).toBeVisible();
    await expect(page.getByText("one column on phones")).toBeVisible({ timeout: 14000 });
    await expect(page.getByText("fixture-private-context")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
    await page.locator(".chat-patch summary").click();
    await expect(page.locator(".chat-patch pre")).toBeVisible();
    await atRest(page);
    await page.screenshot({ path: info.outputPath("conversation.png"), scale: "css" });
    await page.getByRole("button", { name: /Change persona/ }).click();
    await page.getByRole("button", { name: "Mochi", exact: true }).click();
    await expect(box).toHaveAttribute("placeholder", "Message Mochi…");
    await page.getByRole("button", { name: "Find a terminal" }).click();
    await expect(page.locator(".phone-directory").getByRole("button", { name: /Mochi/ })).toBeVisible();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.locator(".chat-by .face-name").first()).toHaveText("Mochi");
    const voice = page.getByRole("button", { name: /^Dictate into/ });
    await expect(voice).toHaveText("Voice");
    await voice.click();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(page.getByText(/Listening ·/).first()).toBeVisible();
    await speech.say(["Could you check this screenshot?", false]);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await speech.say(["Could you check this screenshot?", true]);
    await speech.end();
    await page.getByRole("button", { name: /^Type into/ }).click();
    await expect(box).toHaveValue("Could you check this screenshot?");
    await page.locator(".chat-compose input").setInputFiles(join(import.meta.dirname, "../public/icon-192.png"));
    await expect(page.locator(".chat-attachments img")).toBeVisible();
    await page.screenshot({ path: info.outputPath("attachment.png"), scale: "css" });
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Received", { exact: true }).last()).toBeVisible({ timeout: 18000 });
    await box.fill("Draft for this conversation");
    await page.getByRole("button", { name: "Open raw terminal" }).click();
    await expect(page.locator('[data-terminal="' + address + '"]')).toBeVisible();
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(box).toHaveValue("Draft for this conversation");
    await expect(box).toHaveAttribute("placeholder", "Message Mochi…");
    await page.reload();
    await expect(page.getByRole("button", { name: "Change persona, Mochi" })).toBeVisible();
  } finally {
    endAgent("host", address);
    endAgent("machine", shell);
  }
});

test("a blocked Codex chat shows the real approval and accepts one answer", async ({ page }, info) => {
  const agent = startAskingAgent("review-access", "codex");
  try {
    await page.goto("/");
    await page.getByRole("button", { name: /All terminals/ }).click();
    await page.locator(".phone-directory button").filter({ hasText: "review-access" }).click();
    const card = page.locator("[data-approval]");
    await expect(card).toBeVisible();
    await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
    await atRest(page);
    await page.screenshot({ path: info.outputPath("approval.png"), scale: "css" });
    await card.locator('[data-option="1"]').click();
    await expect.poll(agent.keys).toEqual(["y"]);
  } finally {
    agent.end();
  }
});

function startChat(core: "host" | "machine") {
  const out: unknown = JSON.parse(
    hcOn(core, [
      "run",
      "--bg",
      "--name",
      "mobile-layout",
      "--",
      "python3",
      join(import.meta.dirname, "chat-fixture.py"),
    ]),
  );
  if (!out || typeof out !== "object" || !("address" in out)) throw Error("No terminal");
  return String(out.address);
}
test("remote Codex loads chat, replies and project images on the selected machine", async ({ page }, info) => {
  const address = startChat("machine");
  try {
    await page.goto("/");
    await page.getByRole("button", { name: /All terminals/ }).click();
    await page
      .locator(".phone-directory")
      .getByRole("button", { name: /mobile-layout|Mobile layout/i })
      .click();
    await expect(page.getByText("one column on phones")).toBeVisible({ timeout: 14000 });
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Show the app icon");
    await page.getByRole("button", { name: "Send message" }).click();
    const img = page.locator('.chat-other img[alt="App icon"]');
    await expect(img).toBeVisible({ timeout: 17000 });
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await atRest(page);
    await page.screenshot({ path: info.outputPath("inline.png"), scale: "css" });
  } finally {
    endAgent("machine", address);
  }
});

test.describe("desktop chat", () => {
  test.use({ viewport: { width: 1330, height: 870 }, isMobile: false, hasTouch: false });
  test("desktop uses the Codex session for chat and raw terminal", async ({ page }, info) => {
    const address = startChat("host");
    try {
      await page.goto("/");
      await page
        .getByRole("region", { name: "Agents", exact: true })
        .getByRole("button", { name: /mobile-layout|Mobile layout/i })
        .first()
        .click({ timeout: 12000 });
      const box = page.getByRole("textbox", { name: "Message Codex" });
      await expect(page.getByText("one column on phones")).toBeVisible({ timeout: 14000 });
      await expect(page.locator(".voice-pill")).toBeVisible();
      await box.fill("A desktop draft");
      await page.screenshot({ path: info.outputPath("mac-chat.png") });
      await page.locator(".desk-chat-top").getByRole("button", { name: "Terminal", exact: true }).click();
      await expect(page.locator('[data-terminal="' + address + '"]')).toBeVisible();
      await page.locator(".desk-chat-top").getByRole("button", { name: "Chat", exact: true }).click();
      await expect(box).toHaveValue("A desktop draft");
    } finally {
      endAgent("host", address);
    }
  });
});
