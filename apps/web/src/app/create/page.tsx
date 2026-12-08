import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { shapeBySlug, SHAPES } from "@/lib/format";
import { getMe } from "@/lib/server";
import { CreateStudio } from "./CreateStudio";

export const metadata: Metadata = { title: "Create" };

export default async function CreatePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await getMe();
  if (!me) redirect("/sign-in?next=/create");
  const q = await searchParams;
  const prompt = typeof q.prompt === "string" ? q.prompt.slice(0, 1000) : "";
  const shape = shapeBySlug(typeof q.shape === "string" ? q.shape : undefined) ?? SHAPES[0];
  // The key resets the studio when "Use this prompt" sends someone here with a new prompt.
  return <CreateStudio key={`${prompt}|${shape.slug}`} me={me} initialPrompt={prompt} initialShape={shape.slug} />;
}
