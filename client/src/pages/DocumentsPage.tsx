interface DocumentsPageProps {
  scope: 'owned' | 'shared';
}

const COPY = {
  owned: { title: 'My Documents', empty: 'Documents you create or upload will appear here.' },
  shared: { title: 'Shared with Me', empty: 'Documents other people share with you will appear here.' },
};

/** Dashboard view. The document list is implemented in milestone M3 (owned) and M4 (shared). */
export function DocumentsPage({ scope }: DocumentsPageProps) {
  const copy = COPY[scope];
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title" className="mb-6 text-2xl font-semibold tracking-tight text-slate-900">
        {copy.title}
      </h1>
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <p className="text-sm text-slate-600">{copy.empty}</p>
      </div>
    </section>
  );
}
