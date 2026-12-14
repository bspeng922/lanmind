import React from 'react';
import { BookOpen, Bot, CheckSquare2, MessageSquare, QrCode, Settings, LockKeyhole } from 'lucide-react';
import type { User } from '../types';
import { features, featureTranslationKey } from '../modules/registry';
import { useFeatures } from '../modules/state';
import { tr, useLocale } from '../i18n';
import { PluginRail } from '../plugins/PluginRail';

export type AppSection = 'work' | 'wiki' | 'ai' | 'chat' | 'transfer' | 'vault' | 'settings';

interface AppRailProps {
  activeSection: AppSection;
  onWork: () => void;
  onWiki: () => void;
  onAI: () => void;
  onChat: () => void;
  onTransfer: () => void;
  onVault?: () => void;
  onSettings: () => void;
  unreadCount?: number;
  riskCount?: number;
  currentUser?: User;
  onOpenProfileModal?: () => void;
}

const featureIcons = { wiki: BookOpen, ai: Bot, chat: MessageSquare, optical: QrCode, vault: LockKeyhole };

/** 48px global navigation rail. Keep labels in tooltips so the canvas remains dense. */
export const AppRail: React.FC<AppRailProps> = ({
  activeSection,
  onWork,
  onWiki,
  onAI,
  onChat,
  onTransfer,
  onVault,
  onSettings,
  unreadCount = 0,
  riskCount = 0,
  currentUser,
  onOpenProfileModal,
}) => {
  useLocale();
  const enabled = useFeatures();
  const railItems = [
    { id: 'work' as const, label: tr("common:app.allTasks"), icon: CheckSquare2 },
    ...features.filter(item => enabled[item.id]).map(item => ({ id: item.section, label: tr(featureTranslationKey(item.nameKey)), icon: featureIcons[item.id] })),
  ];
  const handlers = {
    work: onWork,
    wiki: onWiki,
    ai: onAI,
    chat: onChat,
    transfer: onTransfer,
    vault: onVault,
  };

  const isSelfImg =
    currentUser?.avatar &&
    (currentUser.avatar.startsWith('data:image') || currentUser.avatar.startsWith('http'));

  return (
    <aside className="app-rail z-30 flex w-12 shrink-0 flex-col items-center border-r border-edge bg-surface py-2 text-sub">
      <nav className="flex min-h-0 w-full flex-1 flex-col items-center gap-1" aria-label="Primary navigation">
        <div className="flex shrink-0 flex-col items-center gap-1">
        {railItems.map(({ id, label, icon: Icon }) => {
          const active = activeSection === id;
          const count = id === 'chat' ? unreadCount : 0;
          return (
            <button
              key={id}
              type="button"
              onClick={handlers[id]}
              className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
                active
                  ? 'bg-accent/12 text-accent-text'
                  : 'text-sub hover:bg-hover hover:text-main'
              }`}
              title={label}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute -left-1.5 top-2 bottom-2 w-[3px] rounded-full bg-accent"
                />
              )}
              <Icon className="h-[18px] w-[18px]" />
              {count > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-solid px-1 text-[10px] font-bold tabular-nums text-on-solid">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
          );
        })}
        </div>
        <PluginRail />
      </nav>

      <div className="mt-auto flex shrink-0 flex-col items-center gap-2 border-t border-subtle pt-2.5">
        <button
          type="button"
          onClick={onSettings}
          className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
            activeSection === 'settings'
              ? 'bg-accent/12 text-accent-text'
              : 'text-sub hover:bg-hover hover:text-main'
          }`}
          title={tr("common:header.settings")}
          aria-label={tr("common:header.settings")}
          aria-current={activeSection === 'settings' ? 'page' : undefined}
        >
          {activeSection === 'settings' && (
            <span
              aria-hidden="true"
              className="absolute -left-1.5 top-2 bottom-2 w-[3px] rounded-full bg-accent"
            />
          )}
          <Settings className="h-[18px] w-[18px]" />
        </button>

        {currentUser && (
          <button
            type="button"
            onClick={onOpenProfileModal}
            className="group relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-edge bg-card text-xs font-semibold text-accent-text transition-colors hover:border-accent shadow-soft"
            title={`${currentUser.nickname} (${tr("common:labels.online")})`}
            aria-label={currentUser.nickname}
          >
            {isSelfImg ? (
              <img
                src={currentUser.avatar}
                alt={currentUser.nickname}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{currentUser.avatar || currentUser.nickname.charAt(0)}</span>
            )}
            <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-success ring-2 ring-surface" />
          </button>
        )}
      </div>
    </aside>
  );
};
