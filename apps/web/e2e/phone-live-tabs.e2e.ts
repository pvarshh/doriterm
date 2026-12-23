import { devices } from "@playwright/test";
import { endAgent, startAgent, startShell } from "./agents.ts";
import { expect, test } from "./fixtures.ts";
import { MACHINE_NAME } from "./machine.ts";

const { defaultBrowserType: _browser, ...phone } = devices["iPhone 14"];
test.use({ ...phone, serviceWorkers: "block" });

test("phone finds shells across machines and switches without starting a replacement", async ({ page }) => {
  const local = startAgent("host", "review", "working");
  const remote = startShell("machine", "console");
  try {
    await page.goto("/");
    await page.getByRole("button", { name: /All terminals/ }).click({ timeout: 20000 });
    const directory = page.locator(".phone-directory");
    await expect(directory.getByRole("button", { name: /console/ })).toBeVisible();
    await directory
      .getByRole("button", { name: new RegExp(MACHINE_NAME) })
      .first()
      .click();
    await expect(directory.getByRole("button", { name: /review/ })).toHaveCount(0);
    await directory.getByRole("button", { name: /^All/ }).click();
    await page.getByLabel("Jump to a terminal").fill("console");
    await expect(directory.getByRole("button", { name: /review/ })).toHaveCount(0);
    await directory.getByRole("button", { name: /console/ }).click();
    const rail = page.getByRole("navigation", { name: "Live terminals" });
    await expect(rail.getByRole("button", { name: /console/ })).toHaveAttribute("aria-current", "page");
    await rail.getByRole("button", { name: /review/ }).click();
    await expect(rail.getByRole("button", { name: /review/ })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    endAgent("host", local);
    endAgent("machine", remote);
  }
});

test("switcher narrows to pending requests and searches across machines", async ({ page }) => {
  const review = startAgent("host", "review-changes", "blocked", "Dashboard");
  const build = startAgent("host", "web-preview", "working", "Dashboard");
  const remote = startShell("machine", "console");
  const jobs = startAgent("machine", "check-logs", "working", "Services");
  const docs = startAgent("machine", "release-notes", "done", "Docs");
  try {
    await page.goto("/");
    await page.getByRole("button", { name: /All terminals 5/ }).click({ timeout: 20000 });
    const directory = page.locator(".phone-directory");
    await expect(directory.getByRole("button", { name: /review-changes/ })).toBeVisible();
    await directory.getByRole("button", { name: /console/ }).click();
    await page.getByRole("button", { name: "Find a terminal" }).click();
    const sheet = page.getByRole("dialog", { name: "Switch terminal" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: /needs? attention/ }).click();
    await expect(sheet.getByRole("button", { name: /review-changes/ })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /web-preview/ })).toHaveCount(0);
    await sheet.getByRole("button", { name: /Show everything/ }).click();
    await sheet.getByLabel("Search live terminals").fill("build-box working");
    await expect(sheet.getByRole("button", { name: /web-preview/ })).toHaveCount(0);
    await sheet.getByRole("button", { name: /check-logs/ }).click();
    await expect(
      page.getByRole("navigation", { name: "Live terminals" }).getByRole("button", { name: /check-logs/ }),
    ).toHaveAttribute("aria-current", "page");
  } finally {
    for (const address of [review, build]) endAgent("host", address);
    for (const address of [remote, jobs, docs]) endAgent("machine", address);
  }
});
