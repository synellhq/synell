export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">Synell</h1>
      <p className="mt-4 max-w-xl text-lg text-muted">
        The measurement layer for the brain, starting with ADHD medication.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <a
          href="#waitlist"
          className="rounded-md bg-accent px-5 py-3 font-medium text-bg hover:opacity-90"
        >
          Join the waitlist
        </a>
        <a
          href="#interview"
          className="rounded-md border border-accent px-5 py-3 font-medium text-accent hover:bg-accent/5"
        >
          Sign up for an interview
        </a>
      </div>
    </main>
  );
}
