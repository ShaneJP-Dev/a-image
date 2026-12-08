"use client";
/* Small browser-only hooks. */
import { useEffect, useState } from "react";
import { localTime, madeOn, relativeDay } from "./format";

/** "02:00" in the viewer's time zone; null during the server render so the HTML matches. */
export function useLocalTime(iso: string | undefined): string | null {
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => { setTime(iso ? localTime(iso) : null); }, [iso]);
  return time;
}

/** A date that reads naturally once the browser knows its time zone; the UTC date before that. */
export function useRelativeDay(iso: string): string {
  const [text, setText] = useState(() => madeOn(iso));
  useEffect(() => { setText(relativeDay(iso)); }, [iso]);
  return text;
}
