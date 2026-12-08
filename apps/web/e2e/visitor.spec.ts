import { expect, test } from "@playwright/test";
import { expectAccessible, newEmail, signIn } from "./helpers";

test("the welcome page explains the product and leads to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Type it\.\s*See it\./);
  await expect(page.getByText("Free: 10 images a day")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "Start creating, free" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("private pages send signed-out visitors to sign in, then back", async ({ page }) => {
  await page.goto("/my-images");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fmy-images$/);
  await page.getByLabel("Your email").fill(newEmail("back"));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/my-images$/);
  await expect(page.getByRole("heading", { name: "No images yet" })).toBeVisible();
  await expectAccessible(page);
});

test("sign in explains a bad email instead of failing", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Continue" }).click();
  // (Next adds its own empty route announcer with role="alert", hence the filter.)
  await expect(page.getByRole("alert").filter({ hasText: /Enter your email address/ })).toBeVisible();
  await expect(page.getByLabel("Your email")).toBeFocused();
  await expectAccessible(page);
});

test("signed-in people skip the welcome page", async ({ page }) => {
  await signIn(page, newEmail("skip"));
  await page.goto("/");
  await expect(page).toHaveURL(/\/create$/);
});

test("the rules and a missing image read clearly", async ({ page }) => {
  await page.goto("/rules");
  await expect(page.getByRole("heading", { name: "Three safety checks" })).toBeVisible();
  await expectAccessible(page);
  await page.goto("/images/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "We couldn't find that" })).toBeVisible();
});
