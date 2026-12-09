export default function Home() {
  return (
    <main className="wrap flex min-h-screen flex-col items-center justify-center text-center">
      <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">Synell</h1>
      <p className="mt-4 max-w-xl text-lg text-muted">
        The measurement layer for the brain, starting with ADHD medication.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <a
          href="#waitlist"
          className="rounded-md bg-brand px-5 py-3 font-medium text-white hover:bg-brand-hover active:bg-brand-pressed"
        >
          Join the waitlist
        </a>
        <a
          href="#interview"
          className="rounded-md border border-brand px-5 py-3 font-medium text-brand hover:bg-brand-soft"
        >
          Sign up for an interview
        </a>
      </div>
    </main>
  );
}
