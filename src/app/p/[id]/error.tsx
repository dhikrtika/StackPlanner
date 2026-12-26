"use client";

export default function SharedError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-canvas p-8 text-center">
      <h1 className="text-panel text-ink">Couldn&apos;t load this canvas</h1>
      <p className="max-w-sm text-muted">The server didn&apos;t respond. Check your connection and try again.</p>
      <button
        type="button"
        onClick={() => retry()}
        className="button-primary"
      >
        Try again
      </button>
    </main>
  );
}
