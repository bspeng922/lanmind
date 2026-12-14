/**
 * McpHelpTooltip — Portal-positioned help tooltip for Settings integration fields.
 *
 * CALLING SPEC:
 *   <McpHelpTooltip content={string} align="center" | "left" />
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';
import { useLocale } from '../../i18n';

export const McpHelpTooltip: React.FC<{ content: string; align?: 'center' | 'left' }> = ({
  content,
  align = 'center',
}) => {
  useLocale();
  const tooltipId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number; theme: string | null } | null>(null);

  const closeTooltip = () => {
    setVisible(false);
    setPosition(null);
  };

  const openTooltip = () => {
    const trigger = triggerRef.current;
    const rect = trigger?.getBoundingClientRect();
    if (!rect || !trigger) return;
    const theme =
      (trigger.closest('[data-theme]') as HTMLElement | null)?.getAttribute('data-theme') ??
      document.documentElement.getAttribute('data-theme');
    setPosition({
      left: align === 'left' ? rect.left : rect.left + rect.width / 2,
      top: rect.top,
      theme,
    });
    setVisible(true);
  };

  useEffect(() => {
    if (!visible) return;
    const handleViewportChange = () => openTooltip();
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  });

  return (
    <span className="mcp-help">
      <button
        ref={triggerRef}
        type="button"
        className="mcp-help-trigger"
        aria-label={content}
        aria-describedby={visible ? tooltipId : undefined}
        onMouseEnter={openTooltip}
        onMouseLeave={closeTooltip}
        onFocus={openTooltip}
        onBlur={closeTooltip}
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {visible &&
        position &&
        createPortal(
          <span
            id={tooltipId}
            role="tooltip"
            data-theme={position.theme ?? undefined}
            data-glass-surface="popover" className={`mcp-help-tooltip mcp-help-tooltip-portal origin-bottom-left ${
              align === 'left' ? 'mcp-help-tooltip-left' : ''
            }`}
            style={{ left: position.left, top: position.top, transition: 'none' }}
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
};
