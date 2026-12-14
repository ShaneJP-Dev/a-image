import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const API = "http://localhost:4000";

/** A fresh account per test, so tests never share a daily limit. */
export const newEmail = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

export async function signIn(page: Page, email: string, next = "/create") {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Your email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
}

export const promptBox = (page: Page) => page.getByRole("textbox", { name: "What do you want to see?" });

/** Fill in the Create form, press the big button, and wait until the outcome replaces the progress view. */
export async function makeImage(page: Page, prompt: string, shape: "Square" | "Wide" | "Tall" = "Square") {
  if (!page.url().endsWith("/create")) await page.goto("/create");
  await promptBox(page).fill(prompt);
  await page.locator("label", { hasText: shape }).click();
  await page.getByRole("button", { name: "Make my image" }).click();
  await expect(page.locator("button[data-pressed]")).toHaveCount(0, { timeout: 45_000 });
}

/** WCAG 2.1 AA, checked by axe on the page as it is right now. */
export async function expectAccessible(page: Page) {
  // After a page change, Next.js swaps the old <title> for the new one. Wait for it, or axe can catch the gap.
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(summary, summary.join("\n")).toEqual([]);
}

/** Pretend the payment provider confirmed a Pro subscription (the dev API accepts the dev webhook secret). */
export async function upgradeToPro(page: Page) {
  const me = await (await page.request.get("/api/v1/me")).json() as { user: { id: string } };
  const res = await page.request.post(`${API}/v1/billing/webhook`, {
    headers: { "content-type": "application/json", "x-webhook-signature": "dev-webhook-secret" },
    data: { userId: me.user.id, plan: "pro" },
  });
  expect(res.ok()).toBe(true);
}
