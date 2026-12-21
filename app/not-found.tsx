import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="signin">
      <div>
        <h1>Not found in your organisation</h1>
        <p>This page does not exist, or it belongs to another organisation.</p>
        <p><Link href="/projects">Go to your projects</Link></p>
      </div>
    </main>
  );
}
