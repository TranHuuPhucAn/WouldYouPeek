import type { ReactNode } from "react";

export function AuthCard({
  heading,
  intro,
  children,
}: {
  heading: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="product auth-shell">
      <section className="auth-card">
        <h1>{heading}</h1>
        <p className="auth-intro">{intro}</p>
        {children}
      </section>
    </main>
  );
}
