export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-sm px-4 py-10">
      <p className="mb-6 text-center text-3xl font-bold text-teal-800">KaamSetu</p>
      {children}
    </main>
  );
}
