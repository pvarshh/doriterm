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
        await page
          .getByRole("button", { name: /Actions for agent/ })
          .first()
          .click();
        await page.getByRole("menuitem", { name: "Rename agent" }).click();
        await page.getByLabel("Name", { exact: true }).fill("Atlas");
        await page.getByRole("button", { name: "Rename", exact: true }).click();
        await page.locator(".thread-link").filter({ hasText: "Atlas" }).click();
        await expect(page.getByRole("button", { name: "Conversation details for Atlas", exact: true })).toBeVisible();
        const title = page.locator(".agent-name-menu > span");
        expect(await title.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true);
        if (!phone) {
          const row = page.locator(".thread-link").filter({ hasText: "Atlas" });
          const before = await row.locator("strong").boundingBox();
          await page.getByRole("button", { name: "Move conversation" }).click();
          await page.getByRole("menuitemcheckbox", { name: "Starred" }).click();
          await expect(row.locator(".pinned-agent")).toBeVisible();
          expect((await row.locator("strong").boundingBox())?.x).toBe(before?.x);
          const starred = page.getByRole("region", { name: "Starred conversations" });
          const conversations = page.getByRole("navigation", { name: "Conversations" });
          await expect(starred.locator(".thread-link")).toHaveText(/Atlas/);
          await expect(conversations.locator(".thread-link")).toHaveCount(0);
          await starred.getByRole("button", { name: "Starred", exact: true }).click();
          await expect(starred.locator(".thread-link")).toHaveCount(0);
          await starred.getByRole("button", { name: "Starred", exact: true }).click();
          await page.getByRole("button", { name: "Move conversation" }).click();
          await page.getByRole("menuitemcheckbox", { name: "Starred" }).click();
          await expect(page.getByRole("menu")).toHaveCount(0);
          const picker = page.getByRole("button", { name: "Move conversation" });
          await picker.click();
          await page.getByRole("menuitem", { name: "Create your first section" }).click();
          await page.getByLabel("Section name").fill("Release");
          await page.getByRole("button", { name: "Create", exact: true }).click();
          const section = page.getByRole("region", { name: "Release", exact: true });
          await expect(section.locator(".thread-link")).toHaveText(/Atlas/);
          await expect(conversations.locator(".thread-link")).toHaveCount(0);
          await section.locator(".thread-link").dragTo(starred);
          await expect(section.locator(".thread-link")).toHaveCount(0);
          await expect(starred.locator(".thread-link")).toHaveText(/Atlas/);
          await page.reload();
          await expect(starred.locator(".thread-link")).toHaveText(/Atlas/);
        }
        if (phone) await page.getByRole("button", { name: "Back to chats" }).click();
        await page.getByRole("button", { name: "Create channel", exact: true }).click();
        await page.getByLabel("Team name").fill("Delivery");
        await page.locator(".team-list input").first().check();
        await page.getByRole("button", { name: "Save team" }).click();
        if (phone) await page.getByRole("button", { name: "Close teams" }).click();
        if (!phone) {
          const channels = page.getByRole("button", { name: "Channels", exact: true });
          const delivery = page.getByRole("button", { name: "Delivery", exact: true });
          await channels.click();
          await expect(delivery).toBeHidden();
          await expect(page.getByRole("button", { name: "Create channel", exact: true })).toBeVisible();
          await channels.click();
          await expect(delivery).toBeVisible();
          const peer = startChat("host");
          const worker = startChat("machine", ["factory.role=Reviewer", "dori.team.fixture=Other team"]);
          try {
            await delivery.click();
            await page.getByRole("button", { name: "View 1 team member", exact: true }).click();
            const addAgents = page.getByRole("button", { name: "Add agents", exact: true });
            await addAgents.click();
            const candidate = page.getByRole("list", { name: "Available agents" }).getByRole("checkbox").first();
            await expect(page.getByRole("list", { name: "Available agents" }).getByRole("checkbox")).toHaveCount(1);
            await candidate.check();
            await page.getByRole("button", { name: "Cancel", exact: true }).click();
            await expect(page.getByRole("tab", { name: "Members 1" })).toHaveAttribute("aria-selected", "true");
            await addAgents.click();
            await expect(candidate).not.toBeChecked();
            await candidate.check();
            await page.getByRole("button", { name: "Add to channel" }).click();
            await expect(page.getByRole("list", { name: "Channel members" }).getByRole("listitem")).toHaveCount(2);
            await page.getByRole("button", { name: "Close channel details" }).click();
          } finally {
            endAgent("machine", worker);
            endAgent("host", peer);
          }
        }
        await page.getByRole("button", { name: "Actions for team Delivery" }).click();
        await expect(page.getByRole("menuitem", { name: "Delete team…" })).toBeVisible();
        await page.getByRole("button", { name: "Delivery", exact: true }).dispatchEvent("click");
        await expect(page.getByRole("menu")).toHaveCount(0);
        if (phone) await page.getByRole("button", { name: "Close teams" }).click();
        await page.getByRole("button", { name: "Actions for team Delivery" }).click();
        await page.getByRole("menuitem", { name: "Rename team" }).click();
        await page.getByLabel("Team name").fill("Review");
        await page.getByRole("button", { name: "Rename", exact: true }).click();
        await page.getByRole("button", { name: "Actions for team Review" }).click();
        await page.getByRole("menuitem", { name: /Delete team/ }).click();
        await page.getByRole("button", { name: "Delete team", exact: true }).click();
        await page.getByRole("button", { name: "Actions for agent Atlas" }).click();
        await page.getByRole("menuitem", { name: /Delete agent/ }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Delete agent", exact: true }).click();
        await expect(page.getByRole("button", { name: "Actions for agent Atlas" })).toHaveCount(0);
        ended = true;
      } finally {
        if (!ended) endAgent("machine", address);
      }
    });
  });
