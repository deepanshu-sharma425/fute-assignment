'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="signin">
      <div>
        <h1>This page could not load</h1>
        <p>Your saved work is safe. Try again, and tell your administrator if it keeps happening.</p>
        <button onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
