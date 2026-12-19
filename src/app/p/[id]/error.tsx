"use client";

export default function SharedError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#FAFAF8] p-8 text-center">
      <h1 className="text-2xl font-semibold text-zinc-900">Couldn&apos;t load this canvas</h1>
      <p className="max-w-sm text-zinc-600">The server didn&apos;t respond. Check your connection and try again.</p>
      <button
        type="button"
        onClick={() => retry()}
        className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700"
      >
        Try again
      </button>
    </main>
  );
}
