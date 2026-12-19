import Link from "next/link";

export default function SharedNotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#FAFAF8] p-8 text-center">
      <h1 className="text-2xl font-semibold text-zinc-900">Shared canvas not found</h1>
      <p className="max-w-sm text-zinc-600">
        This link doesn&apos;t point to a saved canvas. It may be mistyped or incomplete.
      </p>
      <Link href="/app" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700">
        Start a new canvas
      </Link>
    </main>
  );
}
