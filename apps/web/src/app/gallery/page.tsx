import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { ImageIcon, RotateCcw, Sparkles, WifiOff } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Feed } from "@/components/Feed";
import { Body, Outcome } from "@/components/Outcome";
import { getMe, serverApi } from "@/lib/server";
import type { ImageView, Page } from "@/lib/types";

export const metadata: Metadata = { title: "Gallery", description: "Fresh images from the A-Image community." };

export default async function Gallery() {
  const [me, res] = await Promise.all([getMe(), serverApi<Page<ImageView>>("/v1/gallery?limit=24")]);
  const makeHref = me ? "/create" : "/sign-in";
  return (
    <div className="page stack" style={{ "--gap": "20px" } as CSSProperties}>
      <header className="header">
        <div className="stack" style={{ "--gap": "6px" } as CSSProperties}>
          <h1 className="t-display-l">Gallery</h1>
          <p className="t-body-l c-secondary">Fresh images from the community. Every one passed our safety checks.</p>
        </div>
        <ButtonLink href={makeHref} icon={Sparkles}>Make your own</ButtonLink>
      </header>

      {!res.ok ? (
        <div className="panel">
          <Outcome as="h2" tone="neutral" icon={WifiOff} title="We couldn't load the gallery"
            actions={<ButtonLink href="/gallery" icon={RotateCcw}>Try again</ButtonLink>}>
            <Body>Something went wrong on our side. Give it a moment and try again.</Body>
          </Outcome>
        </div>
      ) : res.data.items.length === 0 ? (
        <div className="panel">
          <Outcome as="h2" tone="accent" icon={ImageIcon} title="The gallery is empty for now"
            actions={<ButtonLink href={makeHref} icon={Sparkles}>Make the first image</ButtonLink>}>
            <Body>Images made on the free plan appear here once they pass our safety checks.</Body>
          </Outcome>
        </div>
      ) : (
        <Feed endpoint="/gallery" kind="gallery" first={res.data} label="Gallery images" />
      )}
    </div>
  );
}
