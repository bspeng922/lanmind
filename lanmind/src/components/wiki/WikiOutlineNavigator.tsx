/**
 * WikiOutlineNavigator — Right-edge prompt-timeline style article outline navigator.
 *
 * CALLING SPEC:
 *   <WikiOutlineNavigator
 *     canvasRef={React.RefObject<HTMLDivElement | null>}
 *     content={string}
 *     className?: string
 *   />
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListTree, X } from 'lucide-react';
import { tr } from '../../i18n';
import { preferredScrollBehavior } from '../../utils/motion';

export interface WikiHeadingItem {
  id: string;
  level: number;
  text: string;
  lineIndex: number;
}

export function extractMarkdownHeadings(content: string): WikiHeadingItem[] {
  if (!content) return [];
  const lines = content.split('\n');
  const headings: WikiHeadingItem[] = [];
  let inCodeBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match) {
      const level = match[1].length;
      const text = match[2].replace(/[*_`~]/g, '').trim();
      if (text) {
        headings.push({
          id: `heading-${i}-${text.slice(0, 20).replace(/\s+/g, '-')}`,
          level,
          text,
          lineIndex: i,
        });
      }
    }
  }

  return headings;
}

interface WikiOutlineNavigatorProps {
  canvasRef: React.RefObject<HTMLDivElement | null>;
  content: string;
  className?: string;
}

export const WikiOutlineNavigator: React.FC<WikiOutlineNavigatorProps> = ({
  canvasRef,
  content,
  className = '',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);

  const headings = useMemo(() => extractMarkdownHeadings(content), [content]);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => clearHideTimer, []);

  useEffect(() => {
    if (!isExpanded) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isExpanded]);

  const updateActiveHeading = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || headings.length === 0) {
      setActiveHeadingId(null);
      return;
    }

    const headingElements = canvas.querySelectorAll('h1, h2, h3, h4, h5, h6');
    if (headingElements.length > 0) {
      const canvasRect = canvas.getBoundingClientRect();
      let matchedId: string | null = null;
      for (let i = 0; i < headings.length; i++) {
        const item = headings[i];
        for (const el of headingElements) {
          if (el.textContent && el.textContent.includes(item.text)) {
            const rect = el.getBoundingClientRect();
            if (rect.top <= canvasRect.top + 160) {
              matchedId = item.id;
            }
          }
        }
      }
      if (matchedId) {
        setActiveHeadingId(matchedId);
        return;
      }
    }

    const totalLines = Math.max(1, content.split('\n').length);
    const maxScroll = Math.max(1, canvas.scrollHeight - canvas.clientHeight);
    const currentLineEstimate = (canvas.scrollTop / maxScroll) * totalLines;

    let closest = headings[0];
    for (const h of headings) {
      if (h.lineIndex <= currentLineEstimate + 5) {
        closest = h;
      }
    }
    setActiveHeadingId(closest ? closest.id : headings[0].id);
  }, [canvasRef, content, headings]);

  useEffect(() => {
    updateActiveHeading();
  }, [updateActiveHeading]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener('scroll', updateActiveHeading, { passive: true });
    return () => canvas.removeEventListener('scroll', updateActiveHeading);
  }, [canvasRef, updateActiveHeading]);

  const scrollToHeading = (heading: WikiHeadingItem) => {
    setActiveHeadingId(heading.id);
    const canvas = canvasRef.current;
    if (!canvas) return;

    const elements = canvas.querySelectorAll('h1, h2, h3, h4, h5, h6');
    for (const el of elements) {
      if (el.textContent && el.textContent.includes(heading.text)) {
        el.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
        setIsExpanded(false);
        return;
      }
    }

    const totalLines = Math.max(1, content.split('\n').length);
    const scrollMax = canvas.scrollHeight - canvas.clientHeight;
    const targetScrollTop = (heading.lineIndex / totalLines) * scrollMax;
    canvas.scrollTo({ top: Math.max(0, targetScrollTop), behavior: preferredScrollBehavior() });
    setIsExpanded(false);
  };

  if (headings.length === 0) return null;

  const effectiveActiveId = activeHeadingId || headings[0].id;

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => {
        clearHideTimer();
        setIsExpanded(true);
      }}
      onMouseLeave={() => {
        clearHideTimer();
        hideTimerRef.current = window.setTimeout(() => setIsExpanded(false), 250);
      }}
      className={`absolute right-3.5 top-1/2 -translate-y-1/2 z-20 flex flex-col items-end select-none ${className}`}
    >
      {isExpanded ? (
        <div data-glass-surface="popover"
          role="dialog"
          aria-label={tr('wiki:navigator.outline')}
          className="wiki-outline-card flex w-64 max-h-[60vh] flex-col rounded-2xl border border-edge/80 bg-surface/95 backdrop-blur-md shadow-xl p-2.5 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="mb-2 flex items-center justify-between border-b border-edge/40 pb-1.5 px-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-main">
              <ListTree className="h-3.5 w-3.5 text-accent" />
              <span>{tr('wiki:navigator.outline')}</span>
              <span className="rounded-full bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent">
                {headings.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="rounded p-0.5 text-quiet hover:bg-hover hover:text-main transition-colors"
              aria-label={tr('wiki:navigator.closeOutline')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5 pr-1 custom-scrollbar">
            {headings.map((h, idx) => {
              const isActive = h.id === effectiveActiveId;
              const paddingLeft = (h.level - 1) * 10 + 8;
              return (
                <button
                  key={`${h.id}-${idx}`}
                  type="button"
                  title={h.text}
                  onClick={() => scrollToHeading(h)}
                  style={{ paddingLeft: `${paddingLeft}px` }}
                  className={`group flex w-full items-center justify-between gap-2 rounded-lg pr-2.5 py-1.5 text-left text-xs transition-colors ${
                    isActive
                      ? 'bg-accent/10 text-accent font-medium'
                      : 'text-sub hover:bg-hover hover:text-main'
                  }`}
                >
                  <span className="truncate flex-1">
                    <span className="text-[10px] font-mono text-quiet/70 mr-1.5">
                      {'#'.repeat(Math.min(h.level, 3))}
                    </span>
                    {h.text}
                  </span>
                  <span
                    className={`shrink-0 rounded-full transition-all ${
                      isActive
                        ? 'h-1 w-3.5 bg-accent'
                        : 'h-0.5 w-2 bg-quiet/30 group-hover:bg-sub/60'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          aria-label={tr('wiki:navigator.outline')}
          title={`${tr('wiki:navigator.outline')} (${tr('wiki:navigator.headingsCount', { count: headings.length })})`}
          className="wiki-outline-pill group flex flex-col items-end gap-1.5 rounded-full bg-surface/70 backdrop-blur-sm border border-edge/40 px-1.5 py-2.5 shadow-xs transition-all hover:bg-surface hover:shadow-md hover:border-edge cursor-pointer"
        >
          {headings.map((h, idx) => {
            const isActive = h.id === effectiveActiveId;
            const inactiveWidth = h.level === 1 ? 'w-3.5' : h.level === 2 ? 'w-2.5' : 'w-2';
            return (
              <span
                key={`${h.id}-${idx}`}
                className={`block rounded-full transition-all duration-200 ${
                  isActive
                    ? 'h-1 w-4 bg-accent shadow-2xs'
                    : `h-0.5 ${inactiveWidth} bg-quiet/40 group-hover:bg-sub`
                }`}
              />
            );
          })}
        </button>
      )}
    </div>
  );
};
