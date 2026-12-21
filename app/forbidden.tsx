import Link from 'next/link';

export default function Forbidden() {
  return (
    <main className="signin">
      <div>
        <h1>Your role cannot open this page</h1>
        <p>Drafts and pending changes are open to designers and reviewers. You can see everything that has been approved.</p>
        <p><Link href="/changes">See approved changes</Link></p>
      </div>
    </main>
  );
}
