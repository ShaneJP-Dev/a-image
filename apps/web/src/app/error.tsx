"use client";
/* Shown when a page fails to load. Next passes `reset` to try rendering it again. */
import { useEffect } from "react";
import { House, RotateCcw, TriangleAlert } from "lucide-react";
import { Button, ButtonLink } from "@/components/Button";
import { Body, Outcome } from "@/components/Outcome";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="page narrow" style={{ maxWidth: 600 }}>
      <div className="panel">
        <Outcome as="h1" tone="neutral" icon={TriangleAlert} title="Something went wrong"
          actions={<>
            <Button icon={RotateCcw} onClick={reset}>Try again</Button>
            <ButtonLink href="/" variant="secondary" icon={House}>Go home</ButtonLink>
          </>}>
          <Body>That page didn&apos;t load. It&apos;s not you: please try again in a moment.</Body>
          {error.digest && <p className="t-caption c-muted">Reference: {error.digest}</p>}
        </Outcome>
      </div>
    </div>
  );
}
