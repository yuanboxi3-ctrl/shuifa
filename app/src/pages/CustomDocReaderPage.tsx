import React, { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { CustomDocRecord } from '../types';

interface Props {
  doc: CustomDocRecord;
  initialSectionId?: string;
  onBack: () => void;
}

export const CustomDocReaderPage: React.FC<Props> = ({ doc, initialSectionId, onBack }) => {
  useEffect(() => {
    if (!initialSectionId) return;
    const t = window.setTimeout(() => {
      document.getElementById(`cdoc-${initialSectionId}`)?.scrollIntoView({ behavior: 'auto', block: 'start' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [initialSectionId]);

  return (
    <div className="min-h-screen pb-16" style={{ backgroundColor: 'var(--bg)' }}>
      <header
        className="safe-top sticky top-0 z-30 flex items-center gap-2 border-b px-3 py-2.5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <button type="button" onClick={onBack} className="rounded-xl p-2" style={{ color: 'var(--text)' }}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-bold" style={{ color: 'var(--text)' }}>
            {doc.title}
          </h1>
          <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            补充资料 · {doc.sections.length} 节
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 pt-4 space-y-3">
        {doc.sections.map((sec) => (
          <section key={sec.id} id={`cdoc-${sec.id}`} className="card rounded-2xl p-4 space-y-2">
            <h2 className="text-sm font-bold" style={{ color: 'var(--primary)' }}>
              {sec.heading}
            </h2>
            <p className="reader-text whitespace-pre-wrap" style={{ color: 'var(--text)' }}>
              {sec.text}
            </p>
          </section>
        ))}
      </main>
    </div>
  );
};
