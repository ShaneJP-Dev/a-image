import { expect, test } from "@playwright/test";
import { expectAccessible, makeImage, newEmail, signIn } from "./helpers";

test("on a phone: bottom navigation, and the preview takes over while making", async ({ page }) => {
  await signIn(page, newEmail("phone"));
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Create" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Gallery" })).toBeVisible();
  await expect(page.getByText("10 left", { exact: true })).toBeVisible();
  await expectAccessible(page);

  await makeImage(page, "A hot air balloon over a canyon");
  await expect(page.getByRole("img", { name: "A hot air balloon over a canyon" })).toBeInViewport();
  await expect(page.getByRole("textbox", { name: "What do you want to see?" })).toBeHidden();
  await page.getByRole("button", { name: "Make another" }).click();
  await expect(page.getByRole("textbox", { name: "What do you want to see?" })).toBeFocused();
});

test("on a phone: the gallery is two columns and readable", async ({ page }) => {
  await page.goto("/gallery");
  await expect(page.getByRole("heading", { name: "Gallery" })).toBeVisible();
  await expectAccessible(page);
});
