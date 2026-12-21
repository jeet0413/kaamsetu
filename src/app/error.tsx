"use client";

export default function Error({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-sm p-6 text-center">
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="mt-2 text-slate-600">Check your connection and try again.</p>
      <button onClick={reset} className="mt-4 min-h-12 rounded-lg bg-teal-700 px-6 font-semibold text-white">Try again</button>
    </main>
  );
}
