export function ComingSoon({ title, stage }: { title: string; stage: string }) {
  return (
    <section className="stack">
      <h1>{title}</h1>
      <p className="muted">Bu ekran {stage} kapsamında eklenecek.</p>
    </section>
  );
}
