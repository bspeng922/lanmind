import React from 'react';
import { tr, useLocale } from '../i18n';

export const MacTitleBar: React.FC = () => {
  useLocale();
  return (
    <div
      className="app-shell-native-titlebar flex h-8 shrink-0 items-center justify-center border-b border-edge bg-surface"
      data-tauri-drag-region="deep"
    >
      <h1 className="truncate px-20 text-[13px] font-semibold tracking-tight text-main">
        {tr('common:header.lanmind')}
      </h1>
    </div>
  );
};
