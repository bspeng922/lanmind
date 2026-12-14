import { UiGlassButton } from '../ui/UiGlassButton';
/**
 * AIComposer — Isolated AI input bar owning draft text, attachments, file extraction, and mode/skills/mcp/roots menus.
 *
 * CALLING SPEC:
 *   <AIComposer
 *     ref={composerRef} // exposes setDraft(text), clear()
 *     ...
 *   />
 */

import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Boxes,
  Check,
  ChevronDown,
  FileText,
  Folder,
  FolderLock,
  FolderPlus,
  MessageSquare,
  Paperclip,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { tr } from '../../i18n';
import { useFileProgress } from '../../hooks/useFileProgress';
import { blobToDataUrl } from '../../utils/fileTransfer';
import { getWorkspaceContext, sameWorkspace } from '../../utils/workspaceContext';
import { FileOperationProgress } from '../common/FileOperationProgress';
import { isComposingKeyboardEvent } from '../../utils/keyboard';
import { AIChatScrollBottomButton } from './AIChatScrollBottomButton';
import { GroupedModelSelect } from './GroupedModelSelect';
import { AI, aiError, type Bootstrap, type Run } from './aiClient';

export interface AIAttachment {
  id: string;
  name: string;
  text: string;
}

export interface AIComposerHandle {
  setDraft: (value: string) => void;
  clear: () => void;
}

interface AIComposerProps {
  data: Bootstrap;
  mode: string;
  model: string;
  skills: string[];
  mcp: string[];
  roots: string[];
  allowCreate: boolean;
  busy: boolean;
  submitting: boolean;
  currentRun?: Run;
  error: string;
  needsToolTest: boolean;
  needsRootGrant: boolean;
  hasPendingRetry: boolean;
  showScrollBottom: boolean;
  onScrollBottom: () => void;
  onChangeMode: (nextMode: string) => void;
  onChangeModel: (nextModel: string) => void;
  onChangeSkills: (updater: (prev: string[]) => string[]) => void;
  onChangeMcp: (updater: (prev: string[]) => string[]) => void;
  onChangeRoots: (updater: (prev: string[]) => string[]) => void;
  onChangeAllowCreate: (checked: boolean) => void;
  onGrantRoot: () => Promise<void>;
  onRevokeRoot: (rootId: string) => Promise<void>;
  onCancelRun: (run: Run) => Promise<void>;
  onSubmitDraft: (draft: string, attachments: AIAttachment[]) => Promise<boolean>;
  onRetryPending: () => Promise<void>;
  onDismissError: () => void;
  onOpenModelSettings: () => void;
  onSetError: (msg: string) => void;
}

const toggleId = (list: string[], id: string, checked: boolean) =>
  checked ? [...list, id] : list.filter((value) => value !== id);

export const AIComposer = forwardRef<AIComposerHandle, AIComposerProps>(({
  data,
  mode,
  model,
  skills,
  mcp,
  roots,
  allowCreate,
  busy,
  submitting,
  currentRun,
  error,
  needsToolTest,
  needsRootGrant,
  hasPendingRetry,
  showScrollBottom,
  onScrollBottom,
  onChangeMode,
  onChangeModel,
  onChangeSkills,
  onChangeMcp,
  onChangeRoots,
  onChangeAllowCreate,
  onGrantRoot,
  onRevokeRoot,
  onCancelRun,
  onSubmitDraft,
  onRetryPending,
  onDismissError,
  onOpenModelSettings,
  onSetError,
}, ref) => {
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<AIAttachment[]>([]);
  const { progress: attachmentProgress, run: runExtraction, reset: resetExtraction } = useFileProgress();
  const extracting = Boolean(attachmentProgress);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [skillsMenuOpen, setSkillsMenuOpen] = useState(false);
  const [mcpMenuOpen, setMcpMenuOpen] = useState(false);
  const [rootsMenuOpen, setRootsMenuOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const skillsMenuRef = useRef<HTMLDivElement>(null);
  const mcpMenuRef = useRef<HTMLDivElement>(null);
  const rootsMenuRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    setDraft: (value: string) => setDraft(value),
    clear: () => {
      resetExtraction();
      setDraft('');
      setAttachments([]);
    },
  }), [resetExtraction]);

  useEffect(() => {
    if (!skillsMenuOpen && !mcpMenuOpen && !rootsMenuOpen && !modeMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (skillsMenuRef.current && !skillsMenuRef.current.contains(target)) setSkillsMenuOpen(false);
      if (mcpMenuRef.current && !mcpMenuRef.current.contains(target)) setMcpMenuOpen(false);
      if (rootsMenuRef.current && !rootsMenuRef.current.contains(target)) setRootsMenuOpen(false);
      if (modeMenuRef.current && !modeMenuRef.current.contains(target)) setModeMenuOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSkillsMenuOpen(false);
        setMcpMenuOpen(false);
        setRootsMenuOpen(false);
        setModeMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [skillsMenuOpen, mcpMenuOpen, rootsMenuOpen, modeMenuOpen]);

  const enabledSkills = useMemo(
    () => data.extensions.filter((e) => e.kind === 'skill' && e.enabled),
    [data.extensions],
  );
  const enabledMcps = useMemo(
    () => data.extensions.filter((e) => e.kind === 'mcp' && e.enabled),
    [data.extensions],
  );

  const extractFiles = async (files: FileList | null) => {
    const selected = Array.from(files || []);
    if (inputRef.current) inputRef.current.value = '';
    if (!selected.length) return;
    const scope = getWorkspaceContext();
    await runExtraction(async (report, isCurrent) => {
      const canContinue = () => isCurrent() && (!scope || sameWorkspace(scope));
      onSetError('');
      try {
        if (selected.length + attachments.length > 5) throw Error(tr('ai:v2.attachmentLimit'));
        const added: AIAttachment[] = [];
        for (const [index, file] of selected.entries()) {
          if (!canContinue()) return;
          if (file.size > 20_000_000) throw Error(tr('ai:v2.attachmentLimit'));
          const position = { name: file.name, index: index + 1, count: selected.length };
          report({ ...position, loaded: 0, total: file.size });
          const dataUrl = await blobToDataUrl(file, (loaded, total) => report({ ...position, loaded, total }));
          if (!canContinue()) return;
          report(position);
          const text = await AI.call<string>('document.extract', {
            name: file.name,
            data: dataUrl.slice(dataUrl.indexOf(',') + 1),
          });
          added.push({ id: crypto.randomUUID(), name: file.name, text });
        }
        if (!canContinue()) return;
        if ([...attachments, ...added].reduce((n, a) => n + a.text.length, 0) > 800_000) {
          throw Error(tr('ai:v2.attachmentLimit'));
        }
        setAttachments((a) => [...a, ...added]);
      } catch (e) {
        if (canContinue()) onSetError(aiError(e));
      }
    });
  };

  const triggerSubmit = async () => {
    if (busy || extracting || needsToolTest || needsRootGrant || (!draft.trim() && !attachments.length) || !model) return;
    const sent = await onSubmitDraft(draft, attachments);
    if (sent) {
      setDraft('');
      setAttachments([]);
    }
  };

  return (
    <div className="ai-composer relative z-30 mx-auto pt-2">
      <AIChatScrollBottomButton visible={showScrollBottom} onClick={onScrollBottom} />
      {error && (
        <div className="ai-v2-error mb-2" role="alert">
          {error}
          {hasPendingRetry && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="ai-v2-btn"
                disabled={busy}
                onClick={() => void onRetryPending()}
              >
                {tr('ai:v2.recoverRequest')}
              </button>
              <button type="button" className="ai-v2-btn" onClick={onDismissError}>
                {tr('ai:v2.dismiss')}
              </button>
            </div>
          )}
        </div>
      )}
      {needsRootGrant && (
        <div className="ai-composer-banner mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-edge bg-surface px-3 py-2 text-xs text-sub">
          <p role="status">{tr('ai:v2.rootGrantExpired')}</p>
          <button type="button" className="ai-v2-btn" disabled={busy} onClick={() => void onGrantRoot()}>
            {tr('ai:v2.reauthorizeRoot')}
          </button>
        </div>
      )}
      {needsToolTest && (
        <div className="ai-composer-banner mb-2 rounded-xl border border-edge bg-surface px-3 py-2 text-xs text-sub">
          <p role="status">{tr('ai:v2.agentNeedsToolTest')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="ai-v2-btn" onClick={onOpenModelSettings}>
              {tr('ai:v2.openModelSettingsToTestTools')}
            </button>
            <button type="button" className="ai-v2-btn" disabled={busy} onClick={() => onChangeMode('chat')}>
              {tr('ai:v2.switchToChat')}
            </button>
          </div>
        </div>
      )}

      <div className="ai-composer-card rounded-2xl border border-edge bg-card p-3 shadow-soft focus-within:border-accent/80 focus-within:ring-1 focus-within:ring-accent/20 transition-all">
        <FileOperationProgress progress={attachmentProgress} label={tr('common:fileTransfer.preparing')} />
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5 px-0.5">
            {attachments.map((a) => (
              <span
                key={a.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-surface/90 px-2 py-1 text-xs text-sub shadow-2xs"
              >
                <FileText size={13} className="text-accent shrink-0" />
                <span className="max-w-[200px] truncate">{a.name}</span>
                <button
                  type="button"
                  aria-label={tr('ai:v2.removeAttachment')}
                  className="ml-0.5 rounded p-0.5 text-quiet hover:bg-hover hover:text-danger transition-colors"
                  onClick={() => setAttachments((list) => list.filter((item) => item.id !== a.id))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          aria-label={tr('ai:v2.prompt')}
          className="w-full resize-none bg-transparent px-1 pt-1 pb-1 text-xs leading-6 text-main outline-none placeholder:text-quiet min-h-[46px] max-h-48 overflow-y-auto"
          rows={2}
          value={draft}
          disabled={submitting}
          placeholder={tr('ai:v2.composerHint')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (isComposingKeyboardEvent(e.nativeEvent)) return;
            if (e.key === 'Enter') {
              if (e.shiftKey) return;
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const target = e.currentTarget;
                const start = target.selectionStart;
                const end = target.selectionEnd;
                const nextVal = draft.slice(0, start) + '\n' + draft.slice(end);
                setDraft(nextVal);
                requestAnimationFrame(() => {
                  target.selectionStart = target.selectionEnd = start + 1;
                });
                return;
              }
              e.preventDefault();
              void triggerSubmit();
            }
          }}
        />

        <div className="ai-composer-actions mt-1 flex items-center justify-between gap-2 border-t border-edge/30 pt-2 px-0.5">
          <div className="ai-composer-options flex items-center gap-1.5 min-w-0">
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              accept=".txt,.md,.csv,.json,.pdf,.docx,.xlsx,.xls,.ods,.ts,.tsx,.js,.py,.rs,.yaml,.yml,.toml,.log"
              onChange={(e) => void extractFiles(e.target.files)}
            />
            <button
              type="button"
              className="chat-tool-btn flex h-7 w-7 items-center justify-center rounded-lg text-sub hover:bg-hover hover:text-accent transition-colors disabled:cursor-not-allowed disabled:opacity-40 shrink-0"
              aria-label={tr('ai:v2.attach')}
              title={tr('ai:v2.attach')}
              disabled={extracting || busy}
              onClick={() => inputRef.current?.click()}
            >
              <Paperclip size={14} />
            </button>

            <div className="relative" ref={modeMenuRef}>
              <button
                type="button"
                disabled={busy}
                aria-label={
                  mode === 'chat'
                    ? tr('ai:v2.mode_chat')
                    : mode === 'workspace'
                      ? tr('ai:v2.mode_workspace')
                      : tr('ai:v2.mode_files')
                }
                onClick={() => setModeMenuOpen((o) => !o)}
                className="inline-flex items-center justify-center gap-1 h-7 px-2 rounded-lg border border-edge/60 bg-surface/80 hover:bg-hover text-sub hover:text-main text-xs font-medium transition-colors disabled:opacity-40 shrink-0"
                title={
                  mode === 'chat'
                    ? tr('ai:v2.mode_chat')
                    : mode === 'workspace'
                      ? tr('ai:v2.mode_workspace')
                      : tr('ai:v2.mode_files')
                }
              >
                {mode === 'chat' && <MessageSquare size={13} className="text-feature" />}
                {mode === 'workspace' && <Bot size={13} className="text-accent" />}
                {mode === 'files' && <Folder size={13} className="text-warning" />}
                <ChevronDown size={10} className="text-quiet" />
              </button>

              {modeMenuOpen && (
                <div data-glass-surface="popover" className="glass-popover absolute bottom-full mb-1.5 left-0 z-50 w-64 rounded-xl border border-edge bg-surface p-1.5 shadow-xl">
                  <div className="px-2 py-1 text-meta font-semibold text-quiet">{tr('ai:v2.mode')}</div>
                  {[
                    {
                      key: 'chat',
                      icon: MessageSquare,
                      iconColor: 'text-feature',
                      label: tr('ai:v2.mode_chat'),
                      desc: tr('ai:v2.mode_chat_desc'),
                    },
                    {
                      key: 'workspace',
                      icon: Bot,
                      iconColor: 'text-accent',
                      label: tr('ai:v2.mode_workspace'),
                      desc: tr('ai:v2.mode_workspace_desc'),
                    },
                    {
                      key: 'files',
                      icon: Folder,
                      iconColor: 'text-warning',
                      label: tr('ai:v2.mode_files'),
                      desc: tr('ai:v2.mode_files_desc'),
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = mode === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="option"
                        aria-label={opt.label}
                        aria-selected={active}
                        className={`w-full flex items-start gap-2.5 rounded-lg p-2 text-left transition-colors ${
                          active ? 'bg-accent/10 text-accent font-semibold' : 'hover:bg-hover text-main'
                        }`}
                        onClick={() => {
                          onChangeMode(opt.key);
                          setModeMenuOpen(false);
                        }}
                      >
                        <Icon size={15} className={`mt-0.5 shrink-0 ${opt.iconColor}`} />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs flex items-center justify-between">
                            <span>{opt.label}</span>
                            {active && <Check size={12} className="text-accent" />}
                          </div>
                          <div className="text-meta text-quiet leading-tight mt-0.5">{opt.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <GroupedModelSelect
              catalog={data.catalog}
              value={model}
              onChange={onChangeModel}
              agent={mode !== 'chat'}
              disabled={busy}
              iconOnly={true}
            />

            {mode !== 'chat' && (
              <div className="relative" ref={skillsMenuRef}>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={tr('ai:v2.skills')}
                  onClick={() => setSkillsMenuOpen((o) => !o)}
                  className={`inline-flex items-center justify-center gap-1 h-7 px-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 shrink-0 ${
                    skills.length > 0
                      ? 'border-accent/40 bg-accent/10 text-accent font-semibold'
                      : 'border-edge/60 bg-surface/80 hover:bg-hover text-sub hover:text-main'
                  }`}
                  title={skills.length > 0 ? `Skills (${skills.length})` : tr('ai:v2.skills')}
                >
                  <Wrench size={13} className={skills.length > 0 ? 'text-accent' : 'text-sub'} />
                  {skills.length > 0 && <span className="text-caption font-bold text-accent">{skills.length}</span>}
                  <ChevronDown size={10} className="text-quiet" />
                </button>

                {skillsMenuOpen && (
                  <div data-glass-surface="popover" className="glass-popover absolute bottom-full mb-1.5 left-0 z-50 w-72 max-h-80 overflow-y-auto rounded-xl border border-edge bg-surface p-2.5 shadow-xl">
                    <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-edge/40">
                      <span className="text-xs font-semibold text-main">{tr('ai:v2.skills')}</span>
                      <span className="text-meta text-quiet">
                        {tr('ai:v2.selectedRatio', { count: skills.length, total: enabledSkills.length })}
                      </span>
                    </div>
                    {enabledSkills.length === 0 ? (
                      <div className="py-4 text-center text-xs text-quiet">{tr('ai:v2.noSkillsHint')}</div>
                    ) : (
                      <div className="space-y-1">
                        {enabledSkills.map((skill) => {
                          const checked = skills.includes(skill.id);
                          return (
                            <label
                              key={skill.id}
                              className={`flex items-start gap-2 rounded-lg p-2 cursor-pointer transition-colors ${
                                checked ? 'bg-accent/10 text-main' : 'hover:bg-hover text-sub'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 rounded border-edge text-accent focus:ring-accent"
                                checked={checked}
                                onChange={(e) => onChangeSkills((s) => toggleId(s, skill.id, e.target.checked))}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="text-xs font-medium text-main truncate">{skill.name}</div>
                                {skill.description && (
                                  <div className="text-meta text-quiet line-clamp-2 mt-0.5">{skill.description}</div>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {mode !== 'chat' && (
              <div className="relative" ref={mcpMenuRef}>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="MCP"
                  onClick={() => setMcpMenuOpen((o) => !o)}
                  className={`inline-flex items-center justify-center gap-1 h-7 px-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 shrink-0 ${
                    mcp.length > 0
                      ? 'border-accent/40 bg-accent/10 text-accent font-semibold'
                      : 'border-edge/60 bg-surface/80 hover:bg-hover text-sub hover:text-main'
                  }`}
                  title={mcp.length > 0 ? `MCP (${mcp.length})` : tr('ai:v2.mcp')}
                >
                  <Boxes size={13} className={mcp.length > 0 ? 'text-accent' : 'text-sub'} />
                  {mcp.length > 0 && <span className="text-caption font-bold text-accent">{mcp.length}</span>}
                  <ChevronDown size={10} className="text-quiet" />
                </button>

                {mcpMenuOpen && (
                  <div data-glass-surface="popover" className="glass-popover absolute bottom-full mb-1.5 left-0 z-50 w-80 max-h-96 overflow-y-auto rounded-xl border border-edge bg-surface p-2.5 shadow-xl">
                    <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-edge/40">
                      <span className="text-xs font-semibold text-main">{tr('ai:v2.mcp')}</span>
                      <span className="text-meta text-quiet">
                        {tr('ai:v2.selectedRatio', { count: mcp.length, total: enabledMcps.length })}
                      </span>
                    </div>
                    {enabledMcps.length === 0 ? (
                      <div className="py-4 text-center text-xs text-quiet">{tr('ai:v2.noMcpHint')}</div>
                    ) : (
                      <div className="space-y-1.5">
                        {enabledMcps.map((item) => {
                          const checked = mcp.includes(item.id);
                          const enabledTools = Array.isArray(item.config?.enabledTools)
                            ? (item.config.enabledTools as string[])
                            : [];
                          return (
                            <label
                              key={item.id}
                              className={`glass-choice flex items-start gap-2 rounded-lg p-2.5 cursor-pointer transition-colors border ${
                                checked ? 'bg-accent/10 border-accent/30 text-main' : 'hover:bg-hover border-transparent text-sub'
                              }`}
                            >
                              <input
                                type="checkbox"
                                aria-label={`${item.name} MCP`}
                                className="mt-0.5 rounded border-edge text-accent focus:ring-accent"
                                checked={checked}
                                onChange={(e) => onChangeMcp((m) => toggleId(m, item.id, e.target.checked))}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-semibold text-main truncate">{item.name}</span>
                                  {enabledTools.length > 0 && (
                                    <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[9px] font-mono text-quiet shrink-0">
                                      {tr('ai:v2.toolsCount', { count: enabledTools.length })}
                                    </span>
                                  )}
                                </div>
                                {item.description && (
                                  <div className="text-meta text-quiet line-clamp-2 mt-0.5">{item.description}</div>
                                )}
                                {enabledTools.length > 0 ? (
                                  <div className="mt-1.5 flex flex-wrap gap-1">
                                    {enabledTools.map((toolName) => (
                                      <span
                                        key={toolName}
                                        className="inline-flex items-center gap-1 rounded bg-surface/80 border border-subtle px-1.5 py-0.5 text-caption font-mono text-sub shadow-2xs"
                                        title={`工具: ${toolName}`}
                                      >
                                        <Wrench size={8} className="text-accent shrink-0" />
                                        <span className="truncate max-w-[130px]">{toolName}</span>
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="mt-1 text-caption text-quiet italic">{tr('ai:v2.allToolsProvidedHint')}</div>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {mode === 'files' && (
              <div className="relative" ref={rootsMenuRef}>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={tr('ai:v2.authorizeRoot')}
                  onClick={() => setRootsMenuOpen((o) => !o)}
                  className={`inline-flex items-center justify-center gap-1 h-7 px-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 shrink-0 ${
                    roots.length > 0
                      ? 'border-warning/40 bg-warning/10 text-warning font-semibold'
                      : 'border-edge/60 bg-surface/80 hover:bg-hover text-sub hover:text-main'
                  }`}
                  title={roots.length > 0 ? `目录授权 (${roots.length})` : tr('ai:v2.authorizeRoot')}
                >
                  <FolderLock size={13} className={roots.length > 0 ? 'text-warning' : 'text-sub'} />
                  {roots.length > 0 && <span className="text-caption font-bold text-warning">{roots.length}</span>}
                  <ChevronDown size={10} className="text-quiet" />
                </button>

                {rootsMenuOpen && (
                  <div data-glass-surface="popover" className="glass-popover absolute bottom-full mb-1.5 left-0 z-50 w-80 max-h-80 overflow-y-auto rounded-xl border border-edge bg-surface p-2.5 shadow-xl">
                    <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-edge/40">
                      <span className="text-xs font-semibold text-main">{tr('ai:v2.authorizeRoot')}</span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-meta text-accent hover:underline font-medium"
                        onClick={() => void onGrantRoot()}
                      >
                        <FolderPlus size={12} />
                        <span>{tr('ai:v2.addAuthorization')}</span>
                      </button>
                    </div>
                    <label className="flex items-center gap-2 px-1 py-1 text-meta text-sub select-none cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded border-edge text-accent focus:ring-accent"
                        checked={allowCreate}
                        onChange={(e) => onChangeAllowCreate(e.target.checked)}
                      />
                      <span>{tr('ai:v2.allowCreate')}</span>
                    </label>
                    {data.roots.length === 0 ? (
                      <div className="py-4 text-center text-xs text-quiet">{tr('ai:v2.noRootsAuthorizedHint')}</div>
                    ) : (
                      <div className="mt-2 space-y-1">
                        {data.roots.map((root) => {
                          const checked = roots.includes(root.id);
                          return (
                            <div
                              key={root.id}
                              className={`flex items-center justify-between gap-2 rounded-lg p-2 text-xs transition-colors ${
                                checked ? 'bg-accent/10' : 'hover:bg-hover'
                              }`}
                            >
                              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="rounded border-edge text-accent focus:ring-accent"
                                  checked={checked}
                                  onChange={(e) => onChangeRoots((list) => toggleId(list, root.id, e.target.checked))}
                                />
                                <span className="truncate font-mono text-meta text-main" title={root.path}>
                                  {root.path}
                                </span>
                              </label>
                              <button
                                type="button"
                                className="text-meta text-quiet hover:text-danger p-1 rounded transition-colors"
                                title={tr('ai:v2.revoke')}
                                onClick={() => void onRevokeRoot(root.id)}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-meta font-mono text-quiet hidden sm:inline select-none">
              {extracting ? tr('ai:v2.extracting') : tr('ai:v2.sendHint')}
            </span>
            {currentRun ? (
              <button
                type="button"
                className="glass-action flex items-center gap-1.5 rounded-full border border-danger/30 bg-danger/10 px-3.5 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20 transition-colors shadow-2xs"
                onClick={() => void onCancelRun(currentRun)}
              >
                <Square size={13} />
                <span>{tr('ai:v2.stop')}</span>
              </button>
            ) : (
              <UiGlassButton
                type="button"
                className="theme-btn-primary px-4 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shadow-soft transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label={tr('ai:v2.send')}
                disabled={busy || extracting || needsToolTest || needsRootGrant || (!draft.trim() && !attachments.length) || !model}
                onClick={() => void triggerSubmit()}
              >
                <ArrowUp size={14} />
                <span>{tr('ai:v2.send')}</span>
              </UiGlassButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
