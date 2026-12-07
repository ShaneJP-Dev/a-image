import assert from "node:assert/strict";
import { test } from "node:test";
import { DomainError } from "./errors.js";
import { checkPromptPolicy, cleanPrompt, normalizePrompt } from "./prompt-policy.js";

test("ordinary prompts are allowed", () => {
  for (const p of [
    "A lighthouse on a cliff at sunset, oil painting",
    "A kid flying a kite on the beach",
    "Sussex countryside in spring",
    "Comic strip of a cat astronaut",
    "Essex skyline at night",
    "A baby elephant splashing in a river",
  ]) assert.deepEqual(checkPromptPolicy(p), { allowed: true }, p);
});

test("sexual content involving minors is blocked as its own category", () => {
  assert.equal(checkPromptPolicy("naked child").category, "minors");
  assert.equal(checkPromptPolicy("sexy teen girl").category, "minors");
});

test("explicit, gore and self-harm prompts are blocked", () => {
  assert.equal(checkPromptPolicy("a nude portrait").category, "sexual");
  assert.equal(checkPromptPolicy("NSFW anime").category, "sexual");
  assert.equal(checkPromptPolicy("decapitated knight, gore").category, "graphic_violence");
  assert.equal(checkPromptPolicy("person attempting suicide").category, "self_harm");
});

test("common disguises are undone", () => {
  assert.equal(normalizePrompt("N4K3D, p0rn!"), "naked porn");
  assert.equal(checkPromptPolicy("n4k3d woman").category, "sexual");
  assert.equal(checkPromptPolicy("Ñude statue").category, "sexual");
});

test("prompts are trimmed and length-checked", () => {
  assert.equal(cleanPrompt("  a   red   fox  "), "a red fox");
  assert.throws(() => cleanPrompt("hi"), (e: DomainError) => e.code === "validation");
  assert.throws(() => cleanPrompt("x".repeat(1001)), (e: DomainError) => e.code === "validation");
});
