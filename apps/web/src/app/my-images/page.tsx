import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { redirect } from "next/navigation";
import { ImageIcon, RotateCcw, Sparkles, WifiOff } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Feed } from "@/components/Feed";
import { Body, Outcome } from "@/components/Outcome";
import { getMe, serverApi } from "@/lib/server";
import type { ImageView, Page } from "@/lib/types";

export const metadata: Metadata = { title: "My images" };

export default async function MyImages() {
  const me = await getMe();
  if (!me) redirect("/sign-in?next=/my-images");
  const res = await serverApi<Page<ImageView>>("/v1/me/images?limit=24");
  const pro = me.user.plan === "pro";
  return (
    <div className="page stack" style={{ "--gap": "32px" } as CSSProperties}>
      <header className="header">
        <div className="stack" style={{ "--gap": "8px" } as CSSProperties}>
          <h1 className="t-display-l">My images</h1>
          <p className="t-body-l c-secondary">
            {pro
              ? "Your images are private until you share them. Open one to download or share it."
              : "Free images go to the public gallery once they pass our safety checks. Open one to download it."}
          </p>
        </div>
        <ButtonLink href="/create" icon={Sparkles}>Make an image</ButtonLink>
      </header>

      {!res.ok ? (
        <div className="panel">
          <Outcome tone="neutral" icon={WifiOff} title="We couldn't load your images"
            actions={<ButtonLink href="/my-images" icon={RotateCcw}>Try again</ButtonLink>}>
            <Body>Something went wrong on our side. Your images are safe: give it a moment and try again.</Body>
          </Outcome>
        </div>
      ) : res.data.items.length === 0 ? (
        <div className="panel" style={{ "--pad": "48px" } as CSSProperties}>
          <Outcome tone="accent" icon={ImageIcon} title="No images yet"
            actions={<ButtonLink href="/create" size="xl" icon={Sparkles}>Make your first image</ButtonLink>}>
            <Body>Describe anything and it&apos;ll appear here in about 10 seconds. You get {me.quota.limit} a day.</Body>
          </Outcome>
        </div>
      ) : (
        <Feed endpoint="/me/images" kind="mine" first={res.data} label="Your images" />
      )}
    </div>
  );
}
