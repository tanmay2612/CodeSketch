import Link from "next/link";

export default function ErrorPage() {
  return (
    <main className="grid min-h-screen place-content-center gap-4 text-center">
      <h1 className="text-xl font-semibold">Sign in to open this canvas</h1>
      <Link href="/signin" className="text-blue-600 underline">Sign in</Link>
    </main>
  );
}
