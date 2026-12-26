import Link from "next/link";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-canvas p-8 text-center">
      <h1 className="text-brand text-ink">StackPlanner</h1>
      <p className="max-w-md text-muted">
        Design your app architecture, simulate user growth, and see your monthly cloud + AI cost.
      </p>
      <Link href="/app" className="button-primary mt-2">
        Start designing
      </Link>
    </main>
  );
}
