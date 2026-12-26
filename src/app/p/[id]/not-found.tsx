import Link from "next/link";

export default function SharedNotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-canvas p-8 text-center">
      <h1 className="text-panel text-ink">Shared canvas not found</h1>
      <p className="max-w-sm text-muted">
        This link doesn&apos;t point to a saved canvas. It may be mistyped or incomplete.
      </p>
      <Link href="/app" className="button-primary">
        Start a new canvas
      </Link>
    </main>
  );
}
