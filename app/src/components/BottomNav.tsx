import React from 'react';
import { BookOpen, ClipboardCheck, Layers, User } from 'lucide-react';

export type RootTab = 'laws' | 'quiz' | 'memorize' | 'profile';

interface Props {
  active: RootTab;
  onChange: (tab: RootTab) => void;
  wrongCount?: number;
  dueCount?: number;
}

const ITEMS: Array<{ id: RootTab; label: string; Icon: React.FC<{ className?: string }> }> = [
  { id: 'laws', label: '法库', Icon: BookOpen },
  { id: 'quiz', label: '刷题', Icon: ClipboardCheck },
  { id: 'memorize', label: '背诵', Icon: Layers },
  { id: 'profile', label: '我的', Icon: User },
];

export const BottomNav: React.FC<Props> = ({ active, onChange, wrongCount = 0, dueCount = 0 }) => {
  return (
    <div className="pointer-events-none fixed bottom-0 left-0 right-0 z-40 px-4 safe-bottom">
      <nav className="glass-nav pointer-events-auto mx-auto flex max-w-md items-center justify-around rounded-2xl px-2 py-1.5">
        {ITEMS.map(({ id, label, Icon }) => {
          const isActive = active === id;
          const badge = id === 'quiz' ? wrongCount : id === 'memorize' ? dueCount : 0;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className="relative flex flex-1 flex-col items-center justify-center rounded-xl py-1.5 transition-all active:scale-95"
              style={{
                backgroundColor: isActive ? 'var(--primary-light)' : 'transparent',
                color: isActive ? 'var(--primary)' : 'var(--text-muted)',
              }}
            >
              <div className="relative">
                <Icon className={isActive ? 'h-[19px] w-[19px] stroke-[2.35]' : 'h-[19px] w-[19px] stroke-[1.8]'} />
                {badge > 0 && (
                  <span
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] rounded-full px-1 text-center text-[10px] font-bold leading-4 text-white shadow-sm"
                    style={{ backgroundColor: id === 'quiz' ? 'var(--danger)' : 'var(--accent)' }}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </div>
              <span className={`mt-0.5 text-[10.5px] leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                {label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
