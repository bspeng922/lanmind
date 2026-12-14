import { tr, useLocale } from "./i18n";
import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { MessageSquare, X } from 'lucide-react';

interface TrayUnreadItem {
  key: string;
  name: string;
  count: number;
  conversation: { kind: 'broadcast' | 'user' | 'group'; targetId?: string };
  iconRgba?: number[];
}

export const TrayUnreadWindow: React.FC = () => {
  useLocale();
  const [items, setItems] = useState<TrayUnreadItem[]>([]);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    listen<TrayUnreadItem[]>('tray://unread_updated', (event) => setItems(event.payload || []))
      .then((unlisten) => { if (active) dispose = unlisten; else unlisten(); });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void invoke('hide_tray_unread_popup');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      dispose?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div
      className="tray-unread-panel flex h-full w-full flex-col overflow-hidden rounded-xl bg-surface"
      onMouseEnter={() => void invoke('keep_tray_unread_popup_open')}
      onMouseLeave={() => void invoke('hide_tray_unread_popup')}
    >
      <div className="flex min-h-11 shrink-0 items-center justify-between border-b border-edge px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-main">
          <MessageSquare className="h-4 w-4 text-info" aria-hidden="true" />
          {tr("common:trayUnreadWindow.unreadMessages")}
        </div>
        <button type="button" onClick={() => void invoke('hide_tray_unread_popup')} className="flex h-6 w-6 items-center justify-center rounded-md text-sub hover:bg-hover hover:text-main" aria-label={tr("common:trayUnreadWindow.close")}>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div role="region" aria-label={tr("common:trayUnreadWindow.unreadMessages")} tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {items.map((item) => (
          <button
            type="button"
            key={item.key}
            onClick={() => void invoke('open_tray_unread_conversation', { conversation: item.conversation })}
            className="flex min-h-12 w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-hover"
          >
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-subtle bg-card text-base">
              {item.conversation.kind === 'broadcast' ? '📣' : item.conversation.kind === 'group' ? '👥' : item.name.slice(0, 1)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-main">{item.name}</div>
              <div className="text-[10px] text-sub">{tr("common:trayUnreadWindow.unreadMessages2", { value0: item.count > 99 ? '99+' : item.count })}</div>
            </div>
            <span aria-hidden="true" className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-on-solid">{item.count > 99 ? '99+' : item.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
