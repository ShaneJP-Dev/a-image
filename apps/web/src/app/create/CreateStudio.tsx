"use client";
/*
 * The Create screen: write a prompt, pick a shape, press the big button, watch it being made.
 * One state machine drives the preview side: ready → making → done, or one of the other outcomes.
 */
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  Check, Clock, Crown, Download, Globe, ImageIcon, Lock, RectangleHorizontal, RectangleVertical,
  RotateCcw, ShieldCheck, ShieldX, Sparkles, Square, TriangleAlert,
} from "lucide-react";
import { Button, ButtonAnchor, ButtonLink } from "@/components/Button";
import { Body, Outcome } from "@/components/Outcome";
import { QuotaMeter, StatusBadge } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { downloadHref, imagesLeft, SHAPES, shapeBySlug, type Shape } from "@/lib/format";
import { useLocalTime } from "@/lib/hooks";
import type { GenerationStatus, GenerationView, ImageView, Me, Quota } from "@/lib/types";
import styles from "./create.module.css";

const PROMPT_MIN = 3;
const PROMPT_MAX = 1000;
const POLL_MS = 1500;
const GIVE_UP_MS = 120_000;
const SHAPE_ICONS = { square: Square, wide: RectangleHorizontal, tall: RectangleVertical } as const;

type Phase =
  | { kind: "ready" }
  | { kind: "making"; shape: Shape; startedAt: number; status?: GenerationStatus }
  | { kind: "done"; image: ImageView; seconds: number }
  | { kind: "held" }
  | { kind: "blocked"; message: string }
  | { kind: "failed"; message?: string }
  | { kind: "slow" }
  | { kind: "limit" };

export function CreateStudio({ me, initialPrompt, initialShape }: { me: Me; initialPrompt: string; initialShape: string }) {
  const router = useRouter();
  const pro = me.user.plan === "pro";
  const [prompt, setPrompt] = useState(initialPrompt);
  const [shape, setShape] = useState<Shape>(shapeBySlug(initialShape) ?? SHAPES[0]);
  const [quota, setQuota] = useState<Quota>(me.quota);
  const [phase, setPhase] = useState<Phase>(imagesLeft(me.quota) === 0 ? { kind: "limit" } : { kind: "ready" });
  const [fieldError, setFieldError] = useState<string | null>(null);

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const outcomeRef = useRef<HTMLHeadingElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const abort = useRef<AbortController>(undefined);
  const acted = useRef(false); // only move focus after the person has done something
  const ids = { heading: useId(), hint: useId(), count: useId(), error: useId() };

  // Stop polling if the person leaves the page.
  useEffect(() => () => { clearTimeout(timer.current); abort.current?.abort(); }, []);

  // When an outcome replaces the preview, move focus to it so keyboard and screen reader users land there.
  useEffect(() => {
    if (!acted.current || phase.kind === "ready" || phase.kind === "making") return;
    outcomeRef.current?.focus();
  }, [phase.kind]);

  const making = phase.kind === "making";

  function backToPrompt() {
    setPhase({ kind: "ready" });
    requestAnimationFrame(() => promptRef.current?.focus());
  }

  function finish(g: GenerationView): boolean {
    if (g.status === "queued" || g.status === "running") return false;
    router.refresh(); // the top bar's "left today" (failed and blocked images are given back)
    if (g.status === "succeeded") {
      const img = g.image;
      if (!img || (img.moderation && img.moderation.status !== "approved")) setPhase({ kind: "held" });
      else {
        const ms = Date.parse(g.finishedAt ?? new Date().toISOString()) - Date.parse(g.createdAt);
        setPhase({ kind: "done", image: img, seconds: Math.max(1, Math.round(ms / 1000)) });
      }
    } else if (g.status === "blocked") {
      setPhase({ kind: "blocked", message: "Our image maker turned this one down for safety reasons. Try describing it differently." });
    } else {
      setPhase({ kind: "failed" });
    }
    return true;
  }

  function track(id: string, startedAt: number, signal: AbortSignal) {
    let misses = 0;
    const tick = async () => {
      if (signal.aborted) return;
      try {
        const { generation } = await api<{ generation: GenerationView }>(`/generations/${id}`, { signal });
        misses = 0;
        if (finish(generation)) return;
        setPhase((p) => (p.kind === "making" ? { ...p, status: generation.status } : p));
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        if (e instanceof ApiError && e.status === 401) { router.push("/sign-in?next=/create"); return; }
        if (++misses >= 5) {
          setPhase({ kind: "failed", message: "We lost touch with A-Image while making your image. It may still turn up in My images." });
          return;
        }
      }
      if (Date.now() - startedAt > GIVE_UP_MS) { setPhase({ kind: "slow" }); return; }
      timer.current = setTimeout(tick, POLL_MS);
    };
    timer.current = setTimeout(tick, 800);
  }

  async function make() {
    if (making) return;
    acted.current = true;
    const text = prompt.trim();
    if (text.length < PROMPT_MIN) {
      setFieldError(`Describe your image in at least ${PROMPT_MIN} characters.`);
      promptRef.current?.focus();
      return;
    }
    setFieldError(null);
    clearTimeout(timer.current);
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    const startedAt = Date.now();
    setPhase({ kind: "making", shape, startedAt });
    // On phones the form gives way to the preview, so start the preview at the top.
    if (window.matchMedia("(max-width: 899px)").matches) window.scrollTo({ top: 0 });
    try {
      const res = await api<{ generation: GenerationView; quota: Quota }>("/generations", {
        method: "POST", body: { prompt: text, aspect: shape.aspect }, signal: ac.signal,
      });
      setQuota(res.quota);
      router.refresh();
      if (!finish(res.generation)) {
        setPhase((p) => (p.kind === "making" ? { ...p, status: res.generation.status } : p));
        track(res.generation.id, startedAt, ac.signal);
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      const err = e instanceof ApiError ? e : new ApiError(0, "error", "Something went wrong. Please try again.");
      if (err.status === 401) { router.push("/sign-in?next=/create"); return; }
      if (err.status === 400) { setFieldError(err.message); setPhase({ kind: "ready" }); promptRef.current?.focus(); return; }
      if (err.code === "prompt_blocked") { setPhase({ kind: "blocked", message: err.message }); return; }
      if (err.code === "quota_exceeded") {
        const d = err.details ?? {};
        setQuota((q) => ({ ...q, limit: Number(d.limit ?? q.limit), used: Number(d.used ?? q.limit) }));
        setPhase({ kind: "limit" });
        return;
      }
      setPhase({ kind: "failed", message: err.code === "network" || err.status === 403 ? err.message : undefined });
    }
  }

  return (
    <div className={`page ${styles.studio}`} data-phase={phase.kind}>
      <form className={`panel ${styles.form}`} onSubmit={(e) => { e.preventDefault(); void make(); }} noValidate>
        <h1 id={ids.heading} className="t-heading-m">What do you want to see?</h1>

        <div className={styles.promptBox} data-invalid={fieldError ? true : undefined}>
          <textarea
            ref={promptRef}
            name="prompt"
            value={prompt}
            onChange={(e) => { setPrompt(e.target.value); if (fieldError) setFieldError(null); }}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void make(); } }}
            maxLength={PROMPT_MAX}
            rows={4}
            placeholder="A lighthouse on a rocky cliff at sunset, warm golden light"
            aria-labelledby={ids.heading}
            aria-describedby={[ids.hint, ids.count, fieldError && ids.error].filter(Boolean).join(" ")}
            aria-invalid={fieldError ? true : undefined}
            className="t-body-l"
          />
          <div className={styles.promptFoot}>
            <span id={ids.hint} className="t-caption c-muted">Tip: say the subject, the setting, the light and the style</span>
            <span id={ids.count} className="t-caption c-muted" aria-label={`${prompt.length} of ${PROMPT_MAX} characters`}>{prompt.length} / {PROMPT_MAX}</span>
          </div>
        </div>
        {fieldError && <p id={ids.error} className="t-label c-danger" role="alert">{fieldError}</p>}

        <fieldset className={styles.shapes}>
          <legend className="t-label">Shape</legend>
          <div className={styles.shapeRow}>
            {SHAPES.map((s) => {
              const Icon = SHAPE_ICONS[s.slug];
              return (
                <label key={s.slug} className={styles.shape}>
                  <input type="radio" name="shape" value={s.slug} checked={shape.slug === s.slug} onChange={() => setShape(s)} className="visually-hidden" />
                  <Icon aria-hidden strokeWidth={2} />
                  <span className={styles.shapeName}>{s.name}</span>
                  <span className="t-caption c-muted">{s.aspect}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <p className={styles.note}>
          {pro ? <Lock aria-hidden strokeWidth={2.25} /> : <Globe aria-hidden strokeWidth={2.25} />}
          <span>
            {pro
              ? "Private: only you can see it. You can share it to the gallery later."
              : "Public: free images join the gallery once they pass our safety checks."}
          </span>
        </p>

        <QuotaMeter quota={quota} resetNote="More at midnight UTC" />

        <Button type="submit" size="xl" full icon={making ? Clock : Sparkles} pressed={making}>
          {making ? "Making your image…" : "Make my image"}
        </Button>
      </form>

      <section className={`panel ${styles.preview}`} aria-label="Your image">
        <Preview
          phase={phase} shape={shape} quota={quota} pro={pro} outcomeRef={outcomeRef}
          onAgain={backToPrompt} onRetry={() => void make()}
          onShared={(image) => setPhase((p) => (p.kind === "done" ? { ...p, image } : p))}
        />
      </section>

      <p className="visually-hidden" aria-live="polite">{making ? "Making your image. This usually takes about 10 seconds." : ""}</p>
    </div>
  );
}

function Preview({ phase, shape, quota, pro, outcomeRef, onAgain, onRetry, onShared }: {
  phase: Phase; shape: Shape; quota: Quota; pro: boolean; outcomeRef: RefObject<HTMLHeadingElement | null>;
  onAgain: () => void; onRetry: () => void; onShared: (image: ImageView) => void;
}) {
  switch (phase.kind) {
    case "ready":
      return (
        <Stage ratio={shape.w / shape.h}>
          <div className={`${styles.frame} ${styles.empty}`}>
            <span className="tile" style={{ "--size": "56px" } as CSSProperties} aria-hidden><ImageIcon size={26} strokeWidth={2} /></span>
            <p className="t-heading-s">Your image will appear here</p>
            <p className="t-body-m c-secondary">{shape.name} shape. Usually ready in about 10 seconds.</p>
          </div>
        </Stage>
      );
    case "making":
      return <Making phase={phase} />;
    case "done":
      return <Done image={phase.image} seconds={phase.seconds} pro={pro} headingRef={outcomeRef} onAgain={onAgain} onShared={onShared} />;
    case "held":
      return (
        <Outcome tone="review" icon={Clock} title="We're double-checking this one" headingRef={outcomeRef}
          actions={<>
            <Button variant="secondary" icon={Sparkles} onClick={onAgain}>Make another</Button>
            <ButtonLink variant="secondary" icon={ImageIcon} href="/my-images">See my images</ButtonLink>
          </>}>
          <Body>A moderator will look at it, usually within a day. Until then it&apos;s in My images marked In review, and nobody else can see it.</Body>
          <StatusBadge status="In review" />
        </Outcome>
      );
    case "blocked":
      return (
        <Outcome tone="danger" icon={ShieldX} title="That prompt isn't allowed" headingRef={outcomeRef}
          actions={<>
            <Button icon={Sparkles} onClick={onAgain}>Edit my prompt</Button>
            <ButtonLink variant="secondary" icon={ShieldCheck} href="/rules">Read the rules</ButtonLink>
          </>}>
          <Body>{phase.message}</Body>
          <NotCounted />
        </Outcome>
      );
    case "failed":
      return (
        <Outcome tone="neutral" icon={TriangleAlert} title="Something went wrong" headingRef={outcomeRef}
          actions={<Button icon={RotateCcw} onClick={onRetry}>Try again</Button>}>
          <Body>{phase.message ?? "We couldn't make this image. It's not you: please try again in a moment."}</Body>
          <NotCounted />
        </Outcome>
      );
    case "slow":
      return (
        <Outcome tone="review" icon={Clock} title="This one is taking longer than usual" headingRef={outcomeRef}
          actions={<>
            <ButtonLink icon={ImageIcon} href="/my-images">See my images</ButtonLink>
            <Button variant="secondary" icon={Sparkles} onClick={onAgain}>Make another</Button>
          </>}>
          <Body>We&apos;re still working on it. It will show up in My images when it&apos;s ready, and it won&apos;t count if it fails.</Body>
        </Outcome>
      );
    case "limit":
      return <Limit quota={quota} pro={pro} headingRef={outcomeRef} />;
  }
}

function Stage({ ratio, children }: { ratio: number; children: ReactNode }) {
  return <div className={styles.stage} style={{ "--ratio": ratio } as CSSProperties}>{children}</div>;
}

const STEPS = ["Got your request", "Painting it", "Safety check"] as const;
const FRAME_TEXT = ["Sending your request…", "Painting your image…", "Checking it's safe…"] as const;

function Making({ phase }: { phase: Extract<Phase, { kind: "making" }> }) {
  const [now, setNow] = useState(phase.startedAt);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const elapsed = now - phase.startedAt;
  // An estimate, not a measurement: it eases towards 92% and the image finishes it.
  const pct = Math.min(92, 6 + (elapsed / 10_000) * 80);
  const step = !phase.status ? 0 : phase.status === "running" && elapsed > 7500 ? 2 : 1;
  const Icons = [Check, Sparkles, ShieldCheck] as const;
  return (
    <Stage ratio={phase.shape.w / phase.shape.h}>
      <div className={`${styles.frame} ${styles.making}`}>
        <span className="tile accent" style={{ "--size": "56px" } as CSSProperties} aria-hidden><Sparkles size={26} strokeWidth={2.25} /></span>
        <p className="t-heading-s">{FRAME_TEXT[step]}</p>
      </div>
      <div className={styles.progressHead}>
        <span className="t-heading-s">Making your image</span>
        <span className="t-caption c-secondary">Usually about 10 seconds</span>
      </div>
      <div className={styles.bar} role="progressbar" aria-label="Making your image" aria-valuetext={FRAME_TEXT[step]}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <ol className={styles.steps}>
        {STEPS.map((label, i) => {
          const Icon = i < step ? Check : Icons[i]!;
          const state = i < step ? "done" : i === step ? "active" : "todo";
          return (
            <li key={label} data-state={state}>
              <Icon aria-hidden strokeWidth={2.25} />
              {label}
              <span className="visually-hidden">{state === "done" ? " (done)" : state === "active" ? " (now)" : ""}</span>
            </li>
          );
        })}
      </ol>
    </Stage>
  );
}

function Done({ image, seconds, pro, headingRef, onAgain, onShared }: {
  image: ImageView; seconds: number; pro: boolean; headingRef: RefObject<HTMLHeadingElement | null>;
  onAgain: () => void; onShared: (image: ImageView) => void;
}) {
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const isPublic = image.visibility === "public";

  async function share() {
    setSharing(true);
    setShareError(null);
    try {
      const res = await api<{ image: ImageView }>(`/images/${image.id}`, { method: "PATCH", body: { visibility: "public" } });
      onShared({ ...image, ...res.image, url: image.url, prompt: image.prompt });
    } catch (e) {
      setShareError(e instanceof ApiError ? e.message : "We couldn't share it. Please try again.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <Stage ratio={image.width / image.height}>
      <h2 ref={headingRef} tabIndex={-1} className="visually-hidden">Your image is ready</h2>
      <div className={styles.frame}>
        <img src={image.url} alt={image.prompt ?? "Your new image"} width={image.width} height={image.height} />
      </div>
      <div className={styles.meta}>
        <StatusBadge status={isPublic ? "Public" : "Private"} />
        <span className="t-body-m c-secondary grow">{isPublic ? "It's in the public gallery" : "Only you can see it"}</span>
        <span className="t-caption c-muted">Made in {seconds} {seconds === 1 ? "second" : "seconds"}</span>
      </div>
      <div className={styles.doneActions}>
        <ButtonAnchor href={downloadHref(image)} download icon={Download}>Download</ButtonAnchor>
        {pro && !isPublic && <Button variant="secondary" icon={Globe} onClick={share} pressed={sharing}>Share to gallery</Button>}
        <Button variant="secondary" icon={Sparkles} onClick={onAgain}>Make another</Button>
      </div>
      {shareError && <p className="t-label c-danger" role="alert">{shareError}</p>}
    </Stage>
  );
}

function Limit({ quota, pro, headingRef }: { quota: Quota; pro: boolean; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const at = useLocalTime(quota.resetsAt);
  const when = at ? `More at ${at} your time (midnight UTC).` : "More at midnight UTC.";
  return (
    <Outcome tone="pro" icon={Crown} title={`You've made ${quota.limit} images today`} headingRef={headingRef}
      actions={<>
        {!pro && <ButtonLink variant="pro" icon={Crown} href="/billing">Go Pro</ButtonLink>}
        <ButtonLink variant="secondary" icon={ImageIcon} href="/my-images">See my images</ButtonLink>
      </>}>
      <Body>{pro ? when : `${when} Or go Pro for 200 images a day, kept private.`}</Body>
      <div className={styles.limitMeter}><QuotaMeter quota={quota} resetNote="More at midnight UTC" /></div>
    </Outcome>
  );
}

function NotCounted() {
  return <span className="chip"><Check size={16} strokeWidth={2.5} color="var(--color-status-approved)" aria-hidden />This didn&apos;t count towards your limit</span>;
}
