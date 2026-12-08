"use client";
import { useRelativeDay } from "@/lib/hooks";

export function RelativeDay({ iso }: { iso: string }) {
  return <time dateTime={iso} suppressHydrationWarning>{useRelativeDay(iso)}</time>;
}
