import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, ChevronRight, NotebookPen, Trash2 } from 'lucide-react';
import { db } from '../db/database';
import type { BookmarkRecord, NoteRecord } from '../types';

interface Props {
  initialTab: 'bookmarks' | 'notes';
  onBack: () => void;
  onOpenLaw: (lawId: string, articleId: string) => void;
  onToast: (msg: string) => void;
}

export const BookmarksNotesPage: React.FC<Props> = ({ initialTab, onBack, onOpenLaw, onToast }) => {
  const [tab, setTab] = useState<'bookmarks' | 'notes'>(initialTab);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [notes, setNotes] = useState<NoteRecord[]>([]);

  const load = async () => {
    const [b, n] = await Promise.all([
      db.bookmarks.orderBy('createdAt').reverse().toArray(),
      db.notes.orderBy('updatedAt').reverse().toArray(),
    ]);
    setBookmarks(b);
    setNotes(n);
  };

  useEffect(() => {
    load();
  }, []);

  const removeBookmark = async (id?: number) => {
    if (!id) return;
    await db.bookmarks.delete(id);
    await load();
    onToast('已移除收藏');
  };

  const removeNote = async (id?: number) => {
    if (!id) return;
    await db.notes.delete(id);
    await load();
    onToast('已删除笔记');
  };

  return (
    <div className="min-h-screen pb-16" style={{ backgroundColor: 'var(--bg)' }}>
      <header
        className="safe-top sticky top-0 z-30 flex items-center gap-2 border-b px-3 py-2.5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <button type="button" onClick={onBack} className="rounded-xl p-2" style={{ color: 'var(--text)' }}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>
          收藏与笔记
        </h1>
      </header>

      <div className="mx-auto max-w-lg px-4 pt-3 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTab('bookmarks')}
            className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
            style={{
              backgroundColor: tab === 'bookmarks' ? 'var(--primary)' : 'var(--surface)',
              color: tab === 'bookmarks' ? 'var(--primary-text)' : 'var(--text-secondary)',
              border: `1px solid ${tab === 'bookmarks' ? 'var(--primary)' : 'var(--border)'}`,
            }}
          >
            <Bookmark className="h-3.5 w-3.5" />
            法条收藏 ({bookmarks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('notes')}
            className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
            style={{
              backgroundColor: tab === 'notes' ? 'var(--primary)' : 'var(--surface)',
              color: tab === 'notes' ? 'var(--primary-text)' : 'var(--text-secondary)',
              border: `1px solid ${tab === 'notes' ? 'var(--primary)' : 'var(--border)'}`,
            }}
          >
            <NotebookPen className="h-3.5 w-3.5" />
            学习笔记 ({notes.length})
          </button>
        </div>

        {tab === 'bookmarks' ? (
          bookmarks.length === 0 ? (
            <div className="card rounded-2xl p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              还没有收藏法条，在精读法条时点“收藏”即可加入
            </div>
          ) : (
            bookmarks.map((bm) => (
              <div
                key={bm.id}
                onClick={() => onOpenLaw(bm.lawId, bm.articleId)}
                className="card cursor-pointer rounded-2xl p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold" style={{ color: 'var(--primary)' }}>
                    《{bm.lawTitle}》{bm.articleNum}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeBookmark(bm.id);
                      }}
                      className="p-1"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                  </div>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {bm.excerpt}…
                </p>
              </div>
            ))
          )
        ) : notes.length === 0 ? (
          <div className="card rounded-2xl p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            还没有法条笔记，在精读法条时点“笔记”即可记录
          </div>
        ) : (
          notes.map((nt) => (
            <div
              key={nt.id}
              onClick={() => onOpenLaw(nt.lawId, nt.articleId)}
              className="card cursor-pointer rounded-2xl p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold" style={{ color: 'var(--primary)' }}>
                  《{nt.lawTitle}》{nt.articleNum}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeNote(nt.id);
                  }}
                  className="p-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed" style={{ color: 'var(--text)' }}>
                {nt.content}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
