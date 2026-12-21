import React from 'react';
import { splitHighlightSegments } from '../services/highlighter';

interface Props {
  text: string;
  enabled?: boolean;
  query?: string;
}

function renderWithQuery(text: string, query?: string): React.ReactNode {
  if (!query || !query.trim()) return text;
  const q = query.trim();
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded px-0.5 font-semibold" style={{ backgroundColor: '#FDE68A', color: '#78350F' }}>
        {text.slice(idx, idx + q.length)}
      </mark>
      {renderWithQuery(text.slice(idx + q.length), q)}
    </>
  );
}

export const HighlightedText: React.FC<Props> = ({ text, enabled = true, query }) => {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, li) => (
        <React.Fragment key={li}>
          {li > 0 && <br />}
          {enabled
            ? splitHighlightSegments(line).map((seg, si) => {
                if (seg.kind === 'deadline_fine') {
                  return (
                    <span key={si} className="hl-deadline">
                      {renderWithQuery(seg.text, query)}
                    </span>
                  );
                }
                if (seg.kind === 'modality') {
                  return (
                    <span key={si} className="hl-modality">
                      {renderWithQuery(seg.text, query)}
                    </span>
                  );
                }
                if (seg.kind === 'authority') {
                  return (
                    <span key={si} className="hl-authority">
                      {renderWithQuery(seg.text, query)}
                    </span>
                  );
                }
                return <React.Fragment key={si}>{renderWithQuery(seg.text, query)}</React.Fragment>;
              })
            : renderWithQuery(line, query)}
        </React.Fragment>
      ))}
    </>
  );
};
