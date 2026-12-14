import { UiGlassButton } from './ui/UiGlassButton';
import { tr, useLocale } from "../i18n";
/**
 * PPTPresentationView — Renders the generated PPT presentation plan and slides cards.
 *
 * CALLING SPEC:
 *   <PPTPresentationView
 *     presentationPlan={presentationPlan}
 *     loading={loading}
 *     hasSelectedTemplate={Boolean(selectedTemplate)}
 *     onBackToTasks={() => setPresentationPlan(null)}
 *     onExportPPT={handleExportPPT}
 *   />
 */

import React from 'react';
import { GeneratedPresentation } from '../types';
import { Presentation, RotateCcw } from 'lucide-react';

export interface PPTPresentationViewProps {
  presentationPlan: GeneratedPresentation;
  loading: boolean;
  hasSelectedTemplate: boolean;
  onBackToTasks: () => void;
  onExportPPT: () => void;
}

export const PPTPresentationView: React.FC<PPTPresentationViewProps> = ({
  presentationPlan,
  loading,
  hasSelectedTemplate,
  onBackToTasks,
  onExportPPT,
}) => {
  useLocale();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-shrink-0 flex-col gap-3 border-b border-edge px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-main">{presentationPlan.title}</h2>
            {presentationPlan.generationMode === 'fallback' && (
              <span className="rounded-md border border-warning/35 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
                {tr("reports:pPTPresentationView.factsMode")}</span>
            )}
          </div>
          <p className="mt-1 text-xs text-quiet">{tr("reports:pPTPresentationView.audience", { value0: presentationPlan.audience })}</p>
          <p className="mt-1 max-w-4xl text-sm font-semibold leading-6 text-main">
            {presentationPlan.keyTakeaway}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToTasks}
            className="glass-action flex h-9 items-center gap-1.5 rounded-lg border border-edge bg-card px-3 text-xs text-sub transition-colors hover:bg-hover hover:text-main"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {tr("reports:pPTPresentationView.backToTasks")}</button>
          <UiGlassButton
            type="button"
            onClick={onExportPPT}
            disabled={loading || !hasSelectedTemplate}
            className="report-studio-primary flex h-9 flex-shrink-0 items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-50"
          >
            <Presentation className="h-4 w-4" />
            {tr("reports:pPTPresentationView.exportPresentation")}</UiGlassButton>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-5xl space-y-3">
          {presentationPlan.slides.map((slide, index) => (
            <article data-glass-surface="card" key={slide.id} className="rounded-xl border border-edge bg-card p-4 shadow-soft">
              <div className="flex items-start gap-3">
                <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-feature/15 text-xs font-semibold tabular-nums text-feature">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-main">{slide.title}</h3>
                    <span className="rounded-md border border-subtle bg-muted px-2 py-0.5 text-[11px] text-sub">
                      {slide.layout}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-feature">{tr("reports:pPTPresentationView.slidePurpose", { value0: slide.purpose })}</p>
                  <p className="mt-2 text-sm leading-6 text-sub">{slide.coreMessage}</p>
                  <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
                    <div className="border-l-2 border-cyan-500/50 pl-3 text-sub">
                      <span className="text-quiet">{tr("reports:pPTPresentationView.transition")}</span>
                      {slide.relationToPrevious.label}
                    </div>
                    <div className="border-l-2 border-amber-500/50 pl-3 text-sub">
                      <span className="text-quiet">{tr("reports:pPTPresentationView.suggestedChart")}</span>
                      {slide.visual.title || tr("reports:pPTPresentationView.none")} · {slide.visual.kind}
                    </div>
                  </div>
                  {slide.supportingPoints.length > 0 && (
                    <ul className="mt-3 grid gap-2 text-xs text-sub md:grid-cols-2">
                      {slide.supportingPoints.map((point, pointIndex) => (
                        <li key={pointIndex} className="bg-canvas/70 p-2">
                          {point.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 border-t border-edge pt-3 text-xs leading-5 text-quiet">
                    <span className="text-sub">{tr("reports:pPTPresentationView.speakerNotes")}</span>
                    {slide.speakerNotes}
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
