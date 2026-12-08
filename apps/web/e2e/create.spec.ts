import { expect, test } from "@playwright/test";
import { expectAccessible, makeImage, newEmail, promptBox, signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page, newEmail("maker"));
});

test("make an image: ready, then done with a download", async ({ page }) => {
  await expect(page.getByText("10 left today").first()).toBeVisible();
  await expect(page.getByText("Public: free images join the gallery")).toBeVisible();
  await expectAccessible(page);

  await makeImage(page, "A lighthouse on a rocky cliff at sunset", "Wide");

  await expect(page.getByRole("heading", { name: "Your image is ready" })).toBeFocused();
  await expect(page.getByRole("img", { name: "A lighthouse on a rocky cliff at sunset" })).toBeVisible();
  await expect(page.getByText("It's in the public gallery")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("href", /\/api\/v1\/images\/[0-9a-f-]+\/file\?.*download=1/);
  await expect(page.getByText("9 left today").first()).toBeVisible();
  await expectAccessible(page);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toMatch(/^a-image-[0-9a-f-]+\.\w+$/);

  await page.getByRole("button", { name: "Make another" }).click();
  await expect(promptBox(page)).toBeFocused();
});

test("a prompt that breaks the rules is explained and not counted", async ({ page }) => {
  await makeImage(page, "a gory battle scene");
  await expect(page.getByRole("heading", { name: "That prompt isn't allowed" })).toBeFocused();
  await expect(page.getByText("Graphic violence and gore aren't allowed")).toBeVisible();
  await expect(page.getByText("This didn't count towards your limit")).toBeVisible();
  await expect(page.getByText("10 left today").first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Edit my prompt" }).click();
  await expect(promptBox(page)).toBeFocused();
  await expect(promptBox(page)).toHaveValue("a gory battle scene");
});

test("an image the safety check isn't sure about is held for review", async ({ page }) => {
  await makeImage(page, "A paper boat on a pond FLAG-ME");
  await expect(page.getByRole("heading", { name: "We're double-checking this one" })).toBeVisible();
  await expect(page.getByText("In review").first()).toBeVisible();
  await page.getByRole("link", { name: "See my images" }).click();
  await expect(page.getByRole("list", { name: "Your images" }).getByText("In review")).toBeVisible();
});

test("too short a prompt is caught on the form", async ({ page }) => {
  await promptBox(page).fill("ab");
  await page.getByRole("button", { name: "Make my image" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Describe your image" })).toHaveText("Describe your image in at least 3 characters.");
  await expect(promptBox(page)).toHaveAttribute("aria-invalid", "true");
  await expect(promptBox(page)).toBeFocused();
});

test("'Use this prompt' fills in the form", async ({ page }) => {
  await page.goto("/create?prompt=A%20gold%20origami%20fox&shape=tall");
  await expect(promptBox(page)).toHaveValue("A gold origami fox");
  await expect(page.getByRole("radio", { name: /Tall/ })).toBeChecked();
});
