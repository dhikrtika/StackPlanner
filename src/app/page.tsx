import Link from "next/link";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#FAFAF8] p-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-900">StackPlanner</h1>
      <p className="max-w-md text-zinc-600">
        Design your app architecture, simulate user growth, and see your monthly cloud + AI cost.
      </p>
      <Link
        href="/app"
        className="mt-2 rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700"
      >
        Start designing
      </Link>
    </main>
  );
}
