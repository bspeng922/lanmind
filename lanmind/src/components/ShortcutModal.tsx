import { UiGlassButton } from './ui/UiGlassButton';
import { localizeMessage } from '../i18n/messages';
import { tr, useLocale } from "../i18n";
import React, { useState, useEffect } from 'react';
import { X, Keyboard, RotateCcw, Check, Command, Sparkles, AlertCircle, Loader2 } from 'lucide-react';
import { formatShortcutKey, isMacOS } from '../utils/platform';

import { DEFAULT_SHORTCUTS, recordShortcut, type ShortcutItem } from '../app/shortcuts';
export { DEFAULT_SHORTCUTS, type ShortcutItem };

interface ShortcutModalProps {
  isOpen: boolean;
  onClose: () => void;
  shortcuts: ShortcutItem[];
  onSaveShortcuts: (newShortcuts: ShortcutItem[]) => Promise<void>;
}

export const ShortcutModal: React.FC<ShortcutModalProps> = ({
  isOpen,
  onClose,
  shortcuts,
  onSaveShortcuts,
}) => {
  useLocale();
  const [localList, setLocalList] = useState<ShortcutItem[]>(shortcuts);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const isMac = isMacOS();

  useEffect(() => {
    setLocalList(shortcuts);
    setRecordingId(null);
    setSaveError('');
  }, [isOpen, shortcuts]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent, id: string) => {
    const recorded = recordShortcut(e.nativeEvent);
    if (!recorded) return;
    e.preventDefault();
    e.stopPropagation();
    setLocalList((prev) => prev.map((item) => item.id === id ? { ...item, ...recorded } : item));
    setRecordingId(null);
  };

  const handleResetDefaults = () => {
    setLocalList(DEFAULT_SHORTCUTS);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await onSaveShortcuts(localList);
      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        onClose();
      }, 600);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-overlay backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bg-surface border border-edge rounded-2xl max-w-lg max-h-[85vh] w-full p-6 flex flex-col gap-4 shadow-popover animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between pb-3 border-b border-edge">
          <div className="flex items-center space-x-2 text-warning">
            <Keyboard className="w-5 h-5" />
            <h2 className="text-sm font-bold text-main">{tr("settings:shortcutModal.keyboardShortcuts")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-modal-close-btn"
            title={tr("settings:shortcutModal.closeEsc")}
            aria-label={tr("settings:shortcutModal.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="shrink-0 text-xs text-sub">
          {tr("settings:shortcutModal.selectAShortcutAndPressYourPreferred", { value0: isMac ? '⌘ / ⌥ / ⇧' : 'Ctrl / Alt / Shift' })}
        </p>

        {/* Shortcut Items List */}
        <div className="min-h-0 flex-1 overflow-y-auto space-y-2.5 pr-1">
          {localList.map((item) => {
            const isRecording = recordingId === item.id;
            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-xl border flex items-center justify-between transition-all ${
                  isRecording
                    ? 'bg-warning/10 border-warning/60 ring-1 ring-warning'
                    : 'bg-card border-edge hover:bg-hover/60'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-main flex items-center gap-2">
                    <span>{DEFAULT_SHORTCUTS.find((shortcut) => shortcut.id === item.id)?.name || item.name}</span>
                  </div>
                  <div className="text-[11px] text-sub">{DEFAULT_SHORTCUTS.find((shortcut) => shortcut.id === item.id)?.description || item.description}</div>
                </div>

                {/* Recorder Button */}
                <button
                  type="button"
                  data-shortcut-recording={isRecording ? 'true' : undefined}
                  disabled={saving}
                  onClick={(e) => {
                    e.currentTarget.focus();
                    setRecordingId(item.id);
                  }}
                  onKeyDown={isRecording ? (e) => handleKeyDown(e, item.id) : undefined}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-all min-w-[100px] text-center ${
                    isRecording
                      ? 'bg-warning-solid text-on-warning border-warning motion-safe:animate-pulse shadow-panel'
                      : 'glass-action bg-muted hover:bg-hover text-main border-subtle hover:border-warning/40'
                  }`}
                >
                  {isRecording ? tr("settings:shortcutModal.pressANewShortcut") : formatShortcutKey(item.keyLabel, isMac)}
                </button>
              </div>
            );
          })}
        </div>

        {savedSuccess && (
          <div className="shrink-0 p-2.5 bg-success/10 border border-success/40 text-success rounded-xl flex items-center gap-2 font-medium text-xs">
            <Check className="w-4 h-4 text-success" />
            <span>{tr("settings:shortcutModal.shortcutsSavedAndApplied")}</span>
          </div>
        )}
        {saveError && (
          <div className="shrink-0 p-2.5 bg-danger/10 border border-danger/40 text-danger rounded-xl flex items-start gap-2 font-medium text-xs">
            <AlertCircle className="w-4 h-4 text-danger flex-shrink-0" />
            <span>{localizeMessage(saveError)}</span>
          </div>
        )}

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between pt-3 border-t border-edge text-xs">
          <UiGlassButton
            type="button"
            onClick={handleResetDefaults}
            className="glass-action flex items-center gap-1.5 text-sub hover:text-main px-3 py-1.5 rounded-lg hover:bg-hover transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr("settings:shortcutModal.restoreDefaultShortcuts")}</span>
          </UiGlassButton>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="ui-cancel-button px-3.5 py-1.5 rounded-xl font-medium"
            >
              {tr("settings:shortcutModal.cancel")}</button>
            <UiGlassButton
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-1.5 bg-accent hover:bg-accent/90 disabled:opacity-60 text-on-accent font-bold rounded-xl shadow-panel transition-all flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />}
              <span>{saving ? tr("settings:shortcutModal.applying") : tr("settings:shortcutModal.saveShortcuts")}</span>
            </UiGlassButton>
          </div>
        </div>
      </div>
    </div>
  );
};
