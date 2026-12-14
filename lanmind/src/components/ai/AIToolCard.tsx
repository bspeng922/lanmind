import { UiGlassButton } from '../ui/UiGlassButton';
/**
 * AIToolCard — Collapsible tool execution/approval card and markdown title extractor for AgentWorkspace.
 *
 * CALLING SPEC:
 *   <AIToolCard call={ToolCall} run={Run} onDecision={(run, call, decision) => Promise<void>} />
 *   extractTitleFromMarkdown(content, fallback) -> string
 */

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Wrench } from 'lucide-react';
import { tr } from '../../i18n';
import { preferredScrollBehavior } from '../../utils/motion';
import { activeRun, aiError, type Run, type ToolCall } from './aiClient';
import { AskUserCard } from './AskUserCard';
import { readAskUser } from './askUser';
import { BusinessPreview, BusinessToolResult, businessTools } from './BusinessToolResult';

export function extractTitleFromMarkdown(content: string, fallback: string = tr('ai:v2.unnamedDoc')): string {
  const lines = content
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return fallback;
  for (const line of lines) {
    const cleanHeading = line.replace(/^#+\s*/, '').replace(/[*_`]/g, '').trim();
    if (cleanHeading && cleanHeading.length > 0) {
      return cleanHeading.slice(0, 50);
    }
  }
  return lines[0].replace(/[*_`]/g, '').trim().slice(0, 50) || fallback;
}

interface AIToolCardProps {
  call: ToolCall;
  run: Run;
  onDecision: (run: Run, call: ToolCall, decision: unknown) => Promise<void>;
}

export const AIToolCard: React.FC<AIToolCardProps> = React.memo(({ call, run, onDecision }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cardRef = useRef<HTMLDivElement>(null);
  const waiting = ['waiting_approval', 'waiting_input'].includes(call.status) && activeRun(run);
  const [isExpanded, setIsExpanded] = useState(waiting);

  useEffect(() => {
    if (waiting) {
      setIsExpanded(true);
      cardRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'nearest' });
    }
  }, [waiting]);

  const result = call.result as {
    before?: string;
    after?: string;
    question?: string;
    answer?: string;
    path?: string;
    action?: string;
  } | null;

  const askUserAnswer =
    call.name === 'ask_user'
      ? (result?.answer || (typeof call.result === 'string' ? call.result : '') || '').trim()
      : '';

  const decide = async (decision: unknown) => {
    setBusy(true);
    setError('');
    try {
      await onDecision(run, call, decision);
    } catch (e) {
      setError(aiError(e));
      setBusy(false);
    }
  };

  const toolDisplayName = call.name === 'generate_image' ? tr('ai:image.generate')
    : businessTools.has(call.name)
    ? tr(`ai:business.tool_${call.name}`)
    : call.name;

  if (call.name === 'ask_user') {
    const request = readAskUser(call.arguments);
    if (!request.question && result?.question) request.question = result.question;
    return (
      <div ref={cardRef}>
        <AskUserCard
          request={request}
          answer={askUserAnswer}
          onAnswer={
            waiting && call.status === 'waiting_input'
              ? async (answer) => {
                  await onDecision(run, call, { answer });
                }
              : undefined
          }
        />
      </div>
    );
  }

  return (
    <div ref={cardRef} className="ai-v2-tool" data-status={call.status}>
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-hover/60 transition-colors cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="h-3.5 w-3.5 text-quiet shrink-0" />
          <strong className="text-xs text-main truncate">{toolDisplayName}</strong>
          <span
            className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-caption font-medium shrink-0 ${
              call.status === 'completed'
                ? 'bg-success/10 text-success border border-success/25'
                : call.status === 'running'
                  ? 'bg-accent/10 text-accent border border-accent/20'
                  : call.status === 'outcome_unknown'
                    ? 'bg-warning/10 text-warning border border-warning/20'
                    : waiting
                      ? 'bg-accent/15 text-accent font-semibold border border-accent/30 motion-safe:animate-pulse'
                      : 'bg-surface text-quiet border border-edge'
            }`}
          >
            {tr(`ai:v2.status_${call.status}`)}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0 text-quiet">
          <span className="text-meta text-quiet/70">
            {isExpanded ? tr('common:labels.collapse') : tr('common:labels.expand')}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              isExpanded ? 'rotate-180 text-main' : ''
            }`}
          />
        </div>
      </button>

      {isExpanded && (
        <div className="border-t border-edge/60 px-3 py-2.5 space-y-2 bg-canvas/30 text-xs">
          <details className="mt-1">
            <summary className="cursor-pointer text-meta text-sub select-none hover:text-main font-medium">
              {tr('ai:v2.arguments')}
            </summary>
            <pre className="mt-1 max-h-48 overflow-auto rounded bg-canvas p-2 font-mono text-meta text-sub border border-edge/50">
              {JSON.stringify(call.arguments, null, 2)}
            </pre>
          </details>

          {call.status === 'running' && (
            <div className="flex items-center gap-2 py-2 px-1 text-xs text-accent">
              <Loader2 size={13} className="motion-safe:animate-spin shrink-0" />
              <span>{call.name === 'generate_image' ? tr('ai:image.generating') : tr('ai:v2.writingSystemChanges')}</span>
            </div>
          )}

          {waiting && call.status === 'waiting_approval' && (
            <div className="mt-2 space-y-2 rounded-lg bg-surface p-2.5 border border-edge/60">
              <p className="text-xs text-sub">{tr('ai:v2.approvalHint')}</p>
              {call.preview && <BusinessPreview value={call.preview} />}
              {result?.path && (
                <p className="font-mono text-xs">
                  {result.action} · {result.path}
                </p>
              )}
              {typeof result?.before === 'string' && (
                <details open className="mt-1">
                  <summary className="text-xs text-sub select-none">{tr('ai:v2.before')}</summary>
                  <pre className="mt-1 max-h-40 overflow-auto rounded bg-canvas p-2 font-mono text-xs border border-edge/40">
                    {result.before}
                  </pre>
                </details>
              )}
              {typeof result?.after === 'string' && (
                <details open className="mt-1">
                  <summary className="text-xs text-sub select-none">{tr('ai:v2.after')}</summary>
                  <pre className="mt-1 max-h-40 overflow-auto rounded bg-canvas p-2 font-mono text-xs border border-edge/40">
                    {result.after}
                  </pre>
                </details>
              )}
              <div className="flex gap-2 pt-1">
                <UiGlassButton
                  type="button"
                  className="ai-v2-btn primary inline-flex items-center gap-1.5"
                  disabled={busy}
                  onClick={() => void decide({ approved: true })}
                >
                  {busy ? <Loader2 size={12} className="motion-safe:animate-spin" /> : null}
                  <span>{busy ? tr('ai:v2.applyingChanges') : tr('ai:v2.approve')}</span>
                </UiGlassButton>
                <button
                  type="button"
                  className="ai-v2-btn"
                  disabled={busy}
                  onClick={() => void decide({ approved: false })}
                >
                  {tr('ai:v2.reject')}
                </button>
              </div>
            </div>
          )}

          {!waiting && call.status === 'completed' && businessTools.has(call.name) && (
            <BusinessToolResult name={call.name} value={call.result} labels={call.preview?.labels} />
          )}

          {!waiting && call.name !== 'ask_user' && call.result != null && (
            <details className="mt-1">
              <summary className="cursor-pointer text-meta text-sub select-none hover:text-main font-medium">
                {tr('ai:v2.result')}
              </summary>
              <pre className="mt-1 max-h-48 overflow-auto rounded bg-canvas p-2 font-mono text-meta text-sub border border-edge/50">
                {JSON.stringify(call.result, null, 2)}
              </pre>
            </details>
          )}

          {call.status === 'outcome_unknown' && (
            <p className="mt-1 text-xs text-warning">{tr('ai:v2.outcomeUnknown')}</p>
          )}

          {error && (
            <p role="alert" className="ai-v2-error">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
});
