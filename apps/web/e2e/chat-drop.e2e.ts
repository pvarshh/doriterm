import { test, expect } from "./fixtures.ts";
import { startChat } from "./start-chat.ts";
import { endAgent } from "./agents.ts";

test("dropping a document stages it in the DM until the user sends or removes it", async ({ page }) => {
  test.skip(process.env["VITE_DORI_CHAT"] !== "1", "Factory chat");
  const address = startChat("host");
  try {
    await page.goto("/");
    await page.locator(".thread-link").first().click();
    const box = page.getByRole("textbox", { name: "Message Codex" });
    await expect(box).toBeVisible();
    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(["Project notes"], "notes.txt", { type: "text/plain" }));
      return data;
    });
    await box.dispatchEvent("dragover", { dataTransfer: transfer });
    await expect(page.getByText(/Drop files to attach to/)).toBeVisible();
    await box.dispatchEvent("drop", { dataTransfer: transfer });
    await transfer.dispose();
    await expect(page.getByText(/Drop files to attach to/)).toHaveCount(0);
    const remove = page.getByRole("button", { name: "Remove notes.txt" });
    await expect(remove).toBeVisible();
    await expect(box).toBeFocused();
    await remove.click();
    await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  } finally {
    endAgent("host", address);
  }
});
