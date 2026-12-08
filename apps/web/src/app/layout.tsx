/* The frame around every page: fonts, tokens and navigation for the signed-in user. */
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/Nav";
import { getMe } from "@/lib/server";

export const metadata: Metadata = {
  title: { default: "A-Image: type it, see it", template: "%s · A-Image" },
  description: "Describe anything and get an image in about 10 seconds. Free images join the public gallery; Pro keeps yours private.",
};

export const viewport: Viewport = { themeColor: "#07070a", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  return (
    <html lang="en">
      <body>
        <Shell me={me}>{children}</Shell>
      </body>
    </html>
  );
}
