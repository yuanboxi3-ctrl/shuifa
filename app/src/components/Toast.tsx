import React from 'react';

interface Props {
  message: string | null;
}

export const Toast: React.FC<Props> = ({ message }) => {
  if (!message) return null;
  return (
    <div className="pointer-events-none fixed left-1/2 bottom-24 z-50 -translate-x-1/2 px-4">
      <div
        className="rounded-full px-4 py-2 text-xs font-medium shadow-lg whitespace-nowrap"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.9)', color: '#FFFFFF' }}
      >
        {message}
      </div>
    </div>
  );
};
