import { expect, test } from "@playwright/test";
import { expectAccessible, makeImage, newEmail, signIn } from "./helpers";

test("a moderator approves a held image and it joins the gallery", async ({ browser, page }) => {
  const prompt = `A lantern festival FLAG-ME ${Date.now()}`;
  const maker = await (await browser.newContext()).newPage();
  await signIn(maker, newEmail("held"));
  await makeImage(maker, prompt);
  await expect(maker.getByRole("heading", { name: "We're double-checking this one" })).toBeVisible();

  await signIn(page, "admin@a-image.local", "/review");
  const item = page.getByRole("listitem").filter({ hasText: prompt });
  await expect(item.getByText(/Image check unsure/)).toBeVisible();
  await expectAccessible(page);
  await item.getByRole("button", { name: "Approve" }).click();
  await expect(item).toHaveCount(0);

  await page.goto("/gallery");
  await expect(page.getByRole("img", { name: prompt })).toBeVisible();
});

test("people who aren't moderators can't open the queue", async ({ page }) => {
  await signIn(page, newEmail("curious"));
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: "We couldn't find that" })).toBeVisible();
});

test("account: plan, upgrade offer, data download and sign out", async ({ page }) => {
  const email = newEmail("account");
  await signIn(page, email, "/account");
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toBeVisible();
  await expectAccessible(page);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download my data" }).click();
  expect((await download).suggestedFilename()).toBe("a-image-export.json");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});
