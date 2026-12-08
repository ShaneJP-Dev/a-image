import { expect, test, type Browser } from "@playwright/test";
import { expectAccessible, makeImage, newEmail, signIn, upgradeToPro } from "./helpers";

async function personWithImage(browser: Browser, prompt: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, newEmail("owner"));
  await makeImage(page, prompt, "Tall");
  await page.goto("/my-images");
  await page.getByRole("list", { name: "Your images" }).getByRole("link").first().click();
  await expect(page.getByText("Passed all three checks")).toBeVisible();
  return { page, url: page.url() };
}

test("someone else's image: download, reuse the prompt, report it", async ({ browser, page }) => {
  const prompt = `A cosy log cabin in the snow ${Date.now()}`;
  const owner = await personWithImage(browser, prompt);

  await signIn(page, newEmail("visitor"));
  await page.goto(owner.url);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(prompt);
  await expect(page.getByRole("button", { name: "Delete image" })).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole("button", { name: "Report this image" }).click();
  const dialog = page.getByRole("dialog", { name: "Report this image" });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose what's wrong with it.");
  await dialog.getByLabel("Spam").check();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("dialog", { name: "Thanks for telling us" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("link", { name: "Use this prompt" }).click();
  await expect(page).toHaveURL(/\/create\?/);
  await expect(page.getByRole("textbox", { name: "What do you want to see?" })).toHaveValue(prompt);
});

test("your own image: delete asks first, and Keep it is the safe choice", async ({ browser }) => {
  const { page } = await personWithImage(browser, "A red kite over green hills");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("A red kite over green hills");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Delete image" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this image?" });
  await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Delete image" }).click();
  await dialog.getByRole("button", { name: "Delete it" }).click();
  await expect(page).toHaveURL(/\/my-images$/);
  await expect(page.getByRole("heading", { name: "No images yet" })).toBeVisible();
});

test("Pro: images start private, can be shared, and come back with a working private link", async ({ page }) => {
  await signIn(page, newEmail("pro"));
  await upgradeToPro(page);
  await page.goto("/create");
  await expect(page.getByText("200 left today").first()).toBeVisible();
  await expect(page.getByText("Private: only you can see it")).toBeVisible();

  await makeImage(page, "A quiet harbour at dawn");
  await expect(page.getByText("Only you can see it", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Share to gallery" }).click();
  await expect(page.getByText("It's in the public gallery")).toBeVisible();

  await page.goto("/my-images");
  await page.getByRole("list", { name: "Your images" }).getByRole("link").first().click();
  await page.getByRole("button", { name: "Make private" }).click();
  await expect(page.getByText("Only you can see this image.")).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy private link" }).click();
  await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect((await page.request.get(link)).status()).toBe(200);
});

test("the gallery shows new public images with their maker", async ({ browser, page }) => {
  const prompt = `A friendly robot watering plants ${Date.now()}`;
  await personWithImage(browser, prompt);
  await page.goto("/gallery");
  await expect(page.getByRole("img", { name: prompt })).toBeVisible();
  await expectAccessible(page);
});
