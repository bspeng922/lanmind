/**
 * commandTypes.ts — Shared CommandPalette item contract & lightweight default icons.
 */
import type React from 'react';
import { Bot, CheckSquare2, MessageSquare, Plus, Settings } from 'lucide-react';

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  detail?: string;
  keywords?: readonly (string | null | undefined)[];
  searchOnly?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export const defaultCommandIcons = {
  work: CheckSquare2,
  ai: Bot,
  chat: MessageSquare,
  settings: Settings,
  add: Plus,
};
