import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getProject } from "@/db/projects";
import { SharedView } from "@/ui/SharedView";

export const metadata: Metadata = { title: "Shared canvas — StackPlanner" };

async function SharedProject({ params }: { params: PageProps<"/p/[id]">["params"] }) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();
  return <SharedView project={project} />;
}

export default function SharedPage(props: PageProps<"/p/[id]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-500">Loading shared canvas…</p>}>
      <SharedProject params={props.params} />
    </Suspense>
  );
}
