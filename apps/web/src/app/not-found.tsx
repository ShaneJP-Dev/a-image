import { LayoutGrid, SearchX, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Body, Outcome } from "@/components/Outcome";

export default function NotFound() {
  return (
    <div className="page narrow" style={{ maxWidth: 600 }}>
      <div className="panel">
        <Outcome as="h1" tone="neutral" icon={SearchX} title="We couldn't find that"
          actions={<>
            <ButtonLink href="/gallery" icon={LayoutGrid}>Browse the gallery</ButtonLink>
            <ButtonLink href="/create" variant="secondary" icon={Sparkles}>Make an image</ButtonLink>
          </>}>
          <Body>The page or image may have been deleted, made private, or taken down for breaking the rules.</Body>
        </Outcome>
      </div>
    </div>
  );
}
