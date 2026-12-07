import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DomainError } from "./errors.js";
import { assertCanGenerate, canView, isPubliclyListed, PLANS, resolveVisibility, startOfUtcDay } from "./rules.js";

const free = { plan: "free" as const, bannedAt: null };
const pro = { plan: "pro" as const, bannedAt: null };

describe("quotas", () => {
  test("allows up to the plan's daily limit", () => {
    assert.doesNotThrow(() => assertCanGenerate(free, PLANS.free.dailyLimit - 1));
    assert.throws(() => assertCanGenerate(free, PLANS.free.dailyLimit),
      (e: DomainError) => e.code === "quota_exceeded" && e.details?.upgrade === true);
    assert.doesNotThrow(() => assertCanGenerate(pro, PLANS.free.dailyLimit));
  });
  test("banned users can't generate", () => {
    assert.throws(() => assertCanGenerate({ plan: "pro", bannedAt: new Date() }, 0), (e: DomainError) => e.code === "banned");
  });
  test("days start at midnight UTC", () => {
    assert.equal(startOfUtcDay(new Date("2026-12-07T23:59:59+02:00")).toISOString(), "2026-12-07T00:00:00.000Z");
  });
});

describe("visibility", () => {
  test("free images are always public", () => {
    assert.equal(resolveVisibility("free"), "public");
    assert.equal(resolveVisibility("free", "public"), "public");
    assert.throws(() => resolveVisibility("free", "private"), (e: DomainError) => e.code === "forbidden");
  });
  test("pro images are private unless shared", () => {
    assert.equal(resolveVisibility("pro"), "private");
    assert.equal(resolveVisibility("pro", "public"), "public");
  });
});

describe("who sees what", () => {
  const owner = { bannedAt: null };
  const img = (visibility: "public" | "private", moderation: "pending" | "approved" | "flagged" | "removed") =>
    ({ userId: "u1", visibility, moderation });
  test("the gallery only shows public, approved images from active accounts", () => {
    assert.equal(isPubliclyListed(img("public", "approved"), owner), true);
    assert.equal(isPubliclyListed(img("public", "pending"), owner), false);
    assert.equal(isPubliclyListed(img("public", "flagged"), owner), false);
    assert.equal(isPubliclyListed(img("private", "approved"), owner), false);
    assert.equal(isPubliclyListed(img("public", "approved"), { bannedAt: new Date() }), false);
  });
  test("owners see their own images except removed ones; admins see everything", () => {
    const me = { id: "u1", role: "user" as const };
    const stranger = { id: "u2", role: "user" as const };
    const admin = { id: "a", role: "admin" as const };
    assert.equal(canView(img("private", "pending"), owner, me), true);
    assert.equal(canView(img("private", "approved"), owner, stranger), false);
    assert.equal(canView(img("public", "approved"), owner, null), true);
    assert.equal(canView(img("public", "removed"), owner, me), false);
    assert.equal(canView(img("public", "removed"), owner, admin), true);
  });
});
