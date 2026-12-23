import { test, expect } from "./fixtures.ts";
import { startChat } from "./start-chat.ts";
import { endAgent } from "./agents.ts";
import { PHONE } from "./phone-key-bar.ts";

for (const phone of [false, true])
  test.describe(phone ? "phone" : "desktop", () => {
    test.use({ ...(phone ? PHONE : { viewport: { width: 1280, height: 820 } }), serviceWorkers: "block" });
    test("rename and delete a team and an agent", async ({ page }) => {
      test.skip(process.env["VITE_DORI_CHAT"] !== "1", "Factory chat");
      const address = startChat("machine");
      let ended = false;
      try {
        await page.goto("/");
        await page.locator(".thread-link").first().click();
        await page.getByRole("button", { name: /Manage agent/ }).click();
        await page.getByRole("button", { name: "Rename agent", exact: true }).click();
        await page.getByLabel("Name", { exact: true }).fill("Atlas");
        await page.getByRole("button", { name: "Rename", exact: true }).click();
        await expect(page.getByRole("button", { name: "Manage agent Atlas", exact: true })).toBeVisible();
        if (phone) await page.getByRole("button", { name: "Back to chats" }).click();
        await page.getByRole("button", { name: "Teams", exact: true }).click();
        await page.getByRole("button", { name: "New team" }).click();
        await page.getByLabel("Team name").fill("Delivery");
        await page.locator(".team-list input").first().check();
        await page.getByRole("button", { name: "Save team" }).click();
        await page.getByRole("button", { name: "Manage team" }).click();
        await page.getByLabel("Team name").fill("Review");
        await page.getByRole("button", { name: "Save team" }).click();
        await expect(page.getByRole("heading", { name: /Review/ })).toBeVisible();
        await page.getByRole("button", { name: "Manage team" }).click();
        await page.getByRole("button", { name: /Delete team/ }).click();
        await page.getByRole("button", { name: "Confirm deletion" }).click();
        await page.getByRole("button", { name: "Close teams" }).click();
        await page.locator(".thread-link").filter({ hasText: "Atlas" }).click();
        await page.getByRole("button", { name: "Manage agent Atlas" }).click();
        await page.getByRole("button", { name: /Delete agent/ }).click();
        await page.getByRole("button", { name: "End session" }).click();
        await expect(page.getByRole("button", { name: "Manage agent Atlas" })).toHaveCount(0);
        ended = true;
      } finally {
        if (!ended) endAgent("machine", address);
      }
    });
  });
