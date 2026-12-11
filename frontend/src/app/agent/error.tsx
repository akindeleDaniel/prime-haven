"use client";

export default function AgentError({ reset }: {
  reset: () => void;
}) {
  return <section className="admin-card" role="alert">
    <h1>Workspace unavailable</h1>
    <p>We could not load this page. Please try again.</p>
    <button className="admin-button" type="button" onClick={reset}>Try again</button>
  </section>;
}
