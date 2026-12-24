import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronRight,
  DatabaseBackup,
  Download,
  EyeOff,
  FileSpreadsheet,
  NotebookPen,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppSettings,
  FontSizeMode,
  LineHeightMode,
  LlmConfig,
  ThemeMode,
} from '../types';
import { db } from '../db/database';
import {
  downloadQuestionTemplate,
  exportFullBackup,
  importFullBackup,
  parseCustomDocFile,
  parseQuestionFile,
} from '../services/importExport';
import { LLM_PRESETS, testLlmConnection } from '../services/llmService';
import {
  getOfflineCacheStatus,
  isIosDevice,
  isStandalonePwa,
  isWebPwaEnvironment,
  precacheAllOfflineAssets,
  type OfflineCacheStatus,
} from '../services/pwa';

interface Props {
  settings: AppSettings;
  stats: {
    bookmarks: number;
    notes: number;
    wrongCount: number;
    blockedCount: number;
    exams: number;
    customQs: number;
    masteredCards: number;
  };
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenBookmarks: (tab: 'bookmarks' | 'notes') => void;
  onOpenBlocked: () => void;
  onDataChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const ProfilePage: React.FC<Props> = ({
  settings,
  stats,
  onUpdateSettings,
  onOpenBookmarks,
  onOpenBlocked,
  onDataChanged,
  onToast,
}) => {
  const [llmDraft, setLlmDraft] = useState<LlmConfig>(settings.llmConfig);
  const [testingLlm, setTestingLlm] = useState(false);
  const [showLlmPanel, setShowLlmPanel] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<OfflineCacheStatus | null>(null);
  const [cachingAll, setCachingAll] = useState(false);
  const [cacheProgressText, setCacheProgressText] = useState<string>('');
  const qFileRef = useRef<HTMLInputElement>(null);
  const docFileRef = useRef<HTMLInputElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  const showPwaCard = isWebPwaEnvironment();

  useEffect(() => {
    if (!showPwaCard) return;
    getOfflineCacheStatus().then(setCacheStatus).catch(() => {});
  }, [showPwaCard]);

  const handlePrecacheAll = async () => {
    setCachingAll(true);
    setCacheProgressText('准备中…');
    try {
      const res = await precacheAllOfflineAssets((done, total) => {
        setCacheProgressText(`已缓存 ${done} / ${total}`);
      });
      setCacheStatus({ supported: true, cachedCount: res.cached, totalExpected: res.total });
      onToast('全部 44 部法规与题库已离线缓存，断网可用！');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '离线缓存失败');
    } finally {
      setCachingAll(false);
      setCacheProgressText('');
    }
  };

  const handleImportQuestions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { questions, skipped, bankName } = await parseQuestionFile(file);
      if (questions.length === 0) {
        onToast('未识别到有效题目，请对照标准模板检查表头');
        return;
      }
      await db.customQuestions.bulkPut(questions);
      await onDataChanged();
      onToast(`成功导入《${bankName}》${questions.length} 题${skipped ? `（跳过${skipped}条）` : ''}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '题库解析失败');
    }
  };

  const handleImportDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const doc = await parseCustomDocFile(file);
      await db.customDocs.put(doc);
      await onDataChanged();
      onToast(`已导入《${doc.title}》（${doc.sections.length}节）`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '资料导入失败');
    }
  };

  const handleClearCustomQs = async () => {
    if (stats.customQs === 0) return;
    if (!window.confirm(`确定清空全部 ${stats.customQs} 道外部导入/AI题目吗？`)) return;
    await db.customQuestions.clear();
    await onDataChanged();
    onToast('已清空外部与 AI 题库');
  };

  const handleExportBackup = async () => {
    try {
      const name = await exportFullBackup();
      onToast(`已导出备份：${name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导出备份失败');
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { items } = await importFullBackup(file);
      await onDataChanged();
      onToast(`备份恢复成功（共合并 ${items} 条记录）`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '恢复备份失败');
    }
  };

  const handleSaveLlm = async () => {
    await onUpdateSettings({ llmConfig: llmDraft });
    onToast('AI 配置已保存至手机本地');
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    try {
      await onUpdateSettings({ llmConfig: llmDraft });
      const reply = await testLlmConnection(llmDraft);
      onToast(`连接成功：${reply.slice(0, 20)}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '连接失败');
    } finally {
      setTestingLlm(false);
    }
  };

  const selectPreset = (provider: LlmConfig['provider']) => {
    const p = LLM_PRESETS.find((x) => x.id === provider);
    if (!p) return;
    setLlmDraft((prev) => ({
      ...prev,
      provider,
      baseUrl: provider === 'custom' ? prev.baseUrl : p.baseUrl,
      model: provider === 'custom' ? prev.model : p.defaultModel,
    }));
  };

  return (
    <div className="mx-auto max-w-lg pb-24">
      {/* Header */}
      <header className="hero-header safe-top sticky top-0 z-30 px-4 pt-4 pb-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[19px] font-extrabold tracking-wide">我的学习中心</h1>
            <p className="mt-0.5 text-[11px] text-white/80">100% 本地离线存储 · 数据掌握在自己手机</p>
          </div>
          <span className="rounded-full border border-white/20 bg-white/12 px-2.5 py-0.5 text-[10.5px] font-bold">
            v2.1.0
          </span>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2 rounded-2xl border border-white/15 bg-white/12 p-3 text-center backdrop-blur-sm">
          <div>
            <div className="text-lg font-black">{stats.exams}</div>
            <div className="text-[10px] opacity-85">模拟考</div>
          </div>
          <div>
            <div className="text-lg font-black">{stats.wrongCount}</div>
            <div className="text-[10px] opacity-85">待攻克错题</div>
          </div>
          <div>
            <div className="text-lg font-black">{stats.masteredCards}</div>
            <div className="text-[10px] opacity-85">已巩固卡片</div>
          </div>
          <div>
            <div className="text-lg font-black">{stats.bookmarks + stats.notes}</div>
            <div className="text-[10px] opacity-85">收藏/笔记</div>
          </div>
        </div>
      </header>

      <div className="px-4 pt-3.5 space-y-3.5">
        {/* Bookmarks & Notes Shortcuts */}
        <section className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenBookmarks('bookmarks')}
            className="card flex items-center justify-between rounded-2xl p-3.5 text-left"
          >
            <div className="flex items-center gap-2">
              <Bookmark className="h-4 w-4" style={{ color: 'var(--warning)' }} />
              <div>
                <div className="text-sm font-bold" style={{ color: 'var(--text)' }}>收藏夹</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{stats.bookmarks} 条</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          </button>

          <button
            type="button"
            onClick={() => onOpenBookmarks('notes')}
            className="card flex items-center justify-between rounded-2xl p-3.5 text-left"
          >
            <div className="flex items-center gap-2">
              <NotebookPen className="h-4 w-4" style={{ color: 'var(--primary)' }} />
              <div>
                <div className="text-sm font-bold" style={{ color: 'var(--text)' }}>我的笔记</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{stats.notes} 条</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          </button>

          <button
            type="button"
            onClick={onOpenBlocked}
            className="card col-span-2 flex items-center justify-between rounded-2xl p-3.5 text-left"
          >
            <div className="flex items-center gap-2">
              <EyeOff className="h-4 w-4" style={{ color: 'var(--text-secondary)' }} />
              <div>
                <div className="text-sm font-bold" style={{ color: 'var(--text)' }}>已屏蔽题目管理</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  已屏蔽 {stats.blockedCount} 道 · 点击可恢复重刷
                </div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          </button>
        </section>

        {/* Appearance Settings */}
        <section className="card rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>界面与阅读偏好</h2>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'light' as ThemeMode, label: '日间清蓝' },
                { id: 'sepia' as ThemeMode, label: '护眼米纸' },
                { id: 'dark' as ThemeMode, label: '夜间深色' },
              ]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdateSettings({ theme: t.id })}
                className="rounded-xl py-2 text-xs font-bold"
                style={{
                  backgroundColor: settings.theme === t.id ? 'var(--primary)' : 'var(--surface-alt)',
                  color: settings.theme === t.id ? 'var(--primary-text)' : 'var(--text-secondary)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>字号</span>
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'sm' as FontSizeMode, label: '小' },
                  { id: 'md' as FontSizeMode, label: '标准' },
                  { id: 'lg' as FontSizeMode, label: '大' },
                  { id: 'xl' as FontSizeMode, label: '超大' },
                ]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onUpdateSettings({ fontSize: f.id })}
                  className="rounded-lg px-2.5 py-1 font-semibold"
                  style={{
                    backgroundColor: settings.fontSize === f.id ? 'var(--primary)' : 'var(--surface-alt)',
                    color: settings.fontSize === f.id ? 'var(--primary-text)' : 'var(--text-secondary)',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>行距</span>
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'compact' as LineHeightMode, label: '紧凑' },
                  { id: 'normal' as LineHeightMode, label: '适中' },
                  { id: 'relaxed' as LineHeightMode, label: '宽松' },
                ]
              ).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onUpdateSettings({ lineHeight: l.id })}
                  className="rounded-lg px-2.5 py-1 font-semibold"
                  style={{
                    backgroundColor: settings.lineHeight === l.id ? 'var(--primary)' : 'var(--surface-alt)',
                    color: settings.lineHeight === l.id ? 'var(--primary-text)' : 'var(--text-secondary)',
                  }}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Import Center */}
        <section className="card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4" style={{ color: 'var(--primary)' }} />
              <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>外部题库与资料导入</h2>
            </div>
            <button
              type="button"
              onClick={downloadQuestionTemplate}
              className="text-[11px] font-semibold underline"
              style={{ color: 'var(--primary)' }}
            >
              下载模板
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => qFileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              导入 Excel/CSV/JSON
            </button>
            <button
              type="button"
              onClick={() => docFileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
              style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              导入第45项 TXT/MD
            </button>
          </div>

          {stats.customQs > 0 && (
            <div className="flex items-center justify-between pt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              <span>已存外部/AI题目：{stats.customQs} 道</span>
              <button
                type="button"
                onClick={handleClearCustomQs}
                className="inline-flex items-center gap-1 text-[11px] font-semibold"
                style={{ color: 'var(--danger)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空
              </button>
            </div>
          )}

          <input ref={qFileRef} type="file" accept=".xlsx,.xls,.csv,.json" className="hidden" onChange={handleImportQuestions} />
          <input ref={docFileRef} type="file" accept=".txt,.md" className="hidden" onChange={handleImportDoc} />
        </section>

        {/* Optional LLM API Settings */}
        <section className="card rounded-2xl p-4 space-y-3">
          <button
            type="button"
            onClick={() => setShowLlmPanel((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <div>
                <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>AI 大模型设置（可选）</h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {settings.llmConfig.apiKey ? `已配置 · ${settings.llmConfig.model}` : '未配置（不影响离线使用）'}
                </p>
              </div>
            </div>
            <ChevronRight
              className={`h-4 w-4 transition-transform ${showLlmPanel ? 'rotate-90' : ''}`}
              style={{ color: 'var(--text-muted)' }}
            />
          </button>

          {showLlmPanel && (
            <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
              <div className="flex flex-wrap gap-1.5">
                {LLM_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectPreset(p.id)}
                    className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    style={{
                      backgroundColor: llmDraft.provider === p.id ? 'var(--primary)' : 'var(--surface-alt)',
                      color: llmDraft.provider === p.id ? 'var(--primary-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={llmDraft.baseUrl}
                onChange={(e) => setLlmDraft({ ...llmDraft, baseUrl: e.target.value })}
                placeholder="Base URL（例如 https://api.deepseek.com/v1）"
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)', color: 'var(--text)' }}
              />
              <input
                type="text"
                value={llmDraft.model}
                onChange={(e) => setLlmDraft({ ...llmDraft, model: e.target.value })}
                placeholder="模型名称（例如 deepseek-chat）"
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)', color: 'var(--text)' }}
              />
              <input
                type="password"
                value={llmDraft.apiKey}
                onChange={(e) => setLlmDraft({ ...llmDraft, apiKey: e.target.value })}
                placeholder="API Key（仅保存在手机本地 IndexedDB）"
                className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)', color: 'var(--text)' }}
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleSaveLlm}
                  className="rounded-xl py-2 text-xs font-bold"
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                >
                  保存配置
                </button>
                <button
                  type="button"
                  disabled={testingLlm}
                  onClick={handleTestLlm}
                  className="rounded-xl py-2 text-xs font-bold"
                  style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--primary)' }}
                >
                  {testingLlm ? '测试中…' : '测试连接'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Backup & Restore */}
        <section className="card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <DatabaseBackup className="h-4 w-4" style={{ color: 'var(--success)' }} />
            <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>学习进度备份与恢复</h2>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            换机或重装 APK 前，可导出全部错题、收藏、笔记、背诵进度与导入题库为 JSON 文件。
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleExportBackup}
              className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
              style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
            >
              <Download className="h-3.5 w-3.5" />
              导出备份 JSON
            </button>
            <button
              type="button"
              onClick={() => backupFileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
              style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              导入恢复
            </button>
          </div>
          <input ref={backupFileRef} type="file" accept=".json" className="hidden" onChange={handleRestoreBackup} />
        </section>

        {/* iOS / Web PWA Offline Cache & Install Card */}
        {showPwaCard && (
          <section className="card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4" style={{ color: 'var(--primary)' }} />
                <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                  离线缓存与桌面安装
                </h2>
              </div>
              {cacheStatus && cacheStatus.totalExpected > 0 && cacheStatus.cachedCount >= cacheStatus.totalExpected ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  离线就绪
                </span>
              ) : null}
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {cacheStatus && cacheStatus.totalExpected > 0
                ? `已离线缓存 ${cacheStatus.cachedCount} / ${cacheStatus.totalExpected} 个文件（含 44 部法规与全部题库）。`
                : '点击下方按钮可将全部 44 部法规与题库缓存到本机，地铁/飞行模式均可使用。'}
            </p>
            {isIosDevice() && !isStandalonePwa() && (
              <p
                className="rounded-xl px-3 py-2 text-[11px] leading-relaxed"
                style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
              >
                iPhone 安装提示：在 Safari 点底部「分享」图标 →「添加到主屏幕」，即可像原生 App 一样全屏离线使用。
              </p>
            )}
            <button
              type="button"
              disabled={cachingAll}
              onClick={handlePrecacheAll}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold disabled:opacity-60"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              <Download className="h-3.5 w-3.5" />
              {cachingAll ? cacheProgressText || '缓存中…' : '一键缓存全部离线法库'}
            </button>
          </section>
        )}

        <p className="pt-2 pb-4 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
          水法通 v2.1.0 · 专为水利普法大赛依法行政赛道打造
        </p>
      </div>
    </div>
  );
};
