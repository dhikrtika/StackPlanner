import type { Metadata } from "next";
import { Builder } from "@/ui/Builder";
import { shareProject } from "./actions";

export const metadata: Metadata = { title: "Builder — StackPlanner" };

export default function BuilderPage() {
  return <Builder onShare={shareProject} />;
}
