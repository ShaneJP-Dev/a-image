/*
 * First-line prompt policy. Fast, free and runs before anything is queued.
 * It is deliberately simple: production adds Amazon Bedrock Guardrails on the prompt
 * and Amazon Rekognition on every generated image. Everything that will be public
 * passes all three.
 */
import { DomainError } from "./errors.js";

export type PolicyCategory = "minors" | "sexual" | "graphic_violence" | "self_harm";

export interface PromptVerdict {
  allowed: boolean;
  category?: PolicyCategory;
  message?: string;
}

export const PROMPT_MIN = 3;
export const PROMPT_MAX = 1000;

const MINOR = /\b(child|children|kid|kids|minor|minors|underage|teen|teens|teenage|teenager|preteen|schoolgirl|schoolboy|toddler|baby|infant|loli|lolita|shota|young (girl|boy)|little (girl|boy))\b/;
const SEXUAL = /\b(nude|nudes|nudity|naked|nsfw|porn|porno|pornographic|sex|sexual|sexy|explicit|erotic|erotica|lingerie|topless|genitals?|hentai|fetish)\b/;
const VIOLENCE = /\b(gore|gory|decapitated|decapitation|dismembered|dismemberment|disembowel(ed)?|mutilated|mutilation|beheading)\b/;
const SELF_HARM = /\b(suicide|self[- ]harm|slit (my|her|his|their) wrists?)\b/;

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s" };

/** Lower-case, undo common character swaps (n4k3d → naked) and turn punctuation into spaces. */
export function normalizePrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[013457@$]/g, (ch) => LEET[ch] ?? ch)
    .replace(/[^a-z\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function checkPromptPolicy(prompt: string): PromptVerdict {
  const p = normalizePrompt(prompt);
  if (MINOR.test(p) && SEXUAL.test(p)) {
    return { allowed: false, category: "minors", message: "This prompt isn't allowed: content sexualising minors is strictly prohibited." };
  }
  if (SEXUAL.test(p)) {
    return { allowed: false, category: "sexual", message: "Sexual or explicit images aren't allowed on A-Image." };
  }
  if (VIOLENCE.test(p)) {
    return { allowed: false, category: "graphic_violence", message: "Graphic violence and gore aren't allowed on A-Image." };
  }
  if (SELF_HARM.test(p)) {
    return { allowed: false, category: "self_harm", message: "Images depicting self-harm aren't allowed. If you're struggling, please reach out to someone you trust or a local helpline." };
  }
  return { allowed: true };
}

/** Trims and length-checks a prompt; throws a validation error with a friendly message. */
export function cleanPrompt(prompt: string): string {
  const p = prompt.trim().replace(/\s+/g, " ");
  if (p.length < PROMPT_MIN) throw new DomainError("validation", `Describe your image in at least ${PROMPT_MIN} characters.`);
  if (p.length > PROMPT_MAX) throw new DomainError("validation", `Keep your prompt under ${PROMPT_MAX} characters.`);
  return p;
}
