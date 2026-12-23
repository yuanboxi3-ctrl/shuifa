import React from 'react';
import { ArrowLeft, Eye, RotateCcw } from 'lucide-react';
import type { BlockedQuestionRecord } from '../types';
import { unblockAllQuestions, unblockQuestion } from '../db/database';

interface Props {
  items: BlockedQuestionRecord[];
  onBack: () => void;
  onDataChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

const TYPE_LABEL = {
  single: '单选',
  multiple: '多选',
  judge: '判断',
};

export const BlockedQuestionsPage: React.FC<Props> = ({ items, onBack, onDataChanged, onToast }) => {
  const handleRestoreOne = async (id: string) => {
    await unblockQuestion(id);
    await onDataChanged();
    onToast('已恢复该题，后续练习将重新出现');
  };

  const handleRestoreAll = async () => {
    if (items.length === 0) return;
    if (!window.confirm(`确定恢复全部 ${items.length} 道已屏蔽题目吗？`)) return;
    await unblockAllQuestions();
    await onDataChanged();
    onToast('已恢复全部屏蔽题目');
  };

  return (
    <div className="min-h-screen pb-16" style={{ backgroundColor: 'var(--bg)' }}>
      <header
        className="safe-top sticky top-0 z-30 flex items-center justify-between gap-2 border-b px-3 py-2.5"
        style={{ backgroundColor: 'var(--surface-solid)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onBack} className="rounded-xl p-2" style={{ color: 'var(--text)' }}>
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>
              已屏蔽题目
            </h1>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              共 {items.length} 道 · 练习与模拟考均不再出现
            </p>
          </div>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={handleRestoreAll}
            className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold"
            style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            全部恢复
          </button>
        )}
      </header>

      <main className="mx-auto max-w-lg px-4 pt-4 space-y-2.5">
        {items.length === 0 ? (
          <div className="card rounded-3xl p-10 text-center space-y-2">
            <Eye className="mx-auto h-7 w-7 opacity-40" style={{ color: 'var(--text-muted)' }} />
            <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>
              暂无已屏蔽题目
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              刷题时点击右上角“屏蔽”图标，即可跳过不再想刷的题目
            </p>
          </div>
        ) : (
          items.map((item) => (
            <div key={item.questionId} className="card rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                  >
                    {TYPE_LABEL[item.type]}
                  </span>
                  <span className="truncate text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                    《{item.lawTitle}》
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreOne(item.questionId)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  恢复
                </button>
              </div>
              <p className="text-xs leading-relaxed line-clamp-3" style={{ color: 'var(--text)' }}>
                {item.stem}
              </p>
              <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                屏蔽于 {new Date(item.blockedAt).toLocaleString('zh-CN')}
              </p>
            </div>
          ))
        )}
      </main>
    </div>
  );
};
