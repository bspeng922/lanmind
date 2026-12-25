import { UiGlassButton } from './ui/UiGlassButton';
import { tr, useLocale } from "../i18n";
import React, { useState, useEffect, useRef } from 'react';
import { User } from '../types';
import { ApiService } from '../services/api';
import { useFileProgress } from '../hooks/useFileProgress';
import { blobToDataUrl } from '../utils/fileTransfer';
import { FileOperationProgress } from './common/FileOperationProgress';
import { X, UserCheck, Sparkles, Check, Smile, HardDrive, Upload, Image as ImageIcon, UserRound } from 'lucide-react';

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  onUserUpdated: (user: User) => void;
}

const AVATAR_PRESETS = [
  '👨‍💻', '👩‍💻', '🛡️', '🧠', '🎨', '🚀', '⚡', '⚙️',
  '🦉', '🦊', '🐯', '🐼', '🦁', '🐬', '💼', '🎯'
];

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUserUpdated,
}) => {
  useLocale();
  const [nickname, setNickname] = useState(currentUser.nickname);
  const [avatar, setAvatar] = useState(currentUser.avatar || '👨‍💻');
  const [customAvatarInput, setCustomAvatarInput] = useState('');
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const { progress: imageProgress, run: runImageRead } = useFileProgress(`${isOpen}:${currentUser.id}`);
  const [imageError, setImageError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setNickname(currentUser.nickname);
      setAvatar(currentUser.avatar || '👨‍💻');
      setCustomAvatarInput('');
      setUploadedImage(currentUser.avatar && currentUser.avatar.startsWith('data:image') ? currentUser.avatar : null);
      setSuccess(false);
      setImageError(false);
    }
  }, [isOpen, currentUser.id]);

  if (!isOpen) return null;

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      alert(tr("chat:userProfileModal.imageMustBe2MbOrSmaller"));
      return;
    }

    void runImageRead(async (report, isCurrent) => {
      setImageError(false);
      report({ name: file.name, loaded: 0, total: file.size });
      try {
        const result = await blobToDataUrl(file, (loaded, total) => report({ name: file.name, loaded, total }));
        if (result && isCurrent()) {
          setUploadedImage(result);
          setAvatar(result);
          setCustomAvatarInput('');
        }
      } catch {
        if (isCurrent()) setImageError(true);
      }
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim() || imageProgress || loading) return;

    setLoading(true);
    try {
      const finalAvatar = uploadedImage || customAvatarInput.trim() || avatar;
      const updatedUser = await ApiService.setIdentity({
        id: currentUser.id,
        nickname: nickname.trim(),
        avatar: finalAvatar,
      });
      setSuccess(true);
      onUserUpdated(updatedUser);
      setTimeout(() => {
        setSuccess(false);
        onClose();
      }, 800);
    } catch (err) {
      console.error('Failed to update user profile', err);
    } finally {
      setLoading(false);
    }
  };

  const currentDisplayAvatar = uploadedImage || customAvatarInput.trim() || avatar;
  const isImageAvatar = currentDisplayAvatar.startsWith('data:image') || currentDisplayAvatar.startsWith('http');

  return (
    <div className="fixed inset-0 bg-overlay backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div data-glass-surface="dialog" className="ui-dialog-fit bg-surface border border-edge rounded-2xl max-w-md w-full overflow-y-auto p-6 space-y-5 shadow-popover animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-edge">
          <div className="flex items-center space-x-2 text-info">
            <UserCheck className="w-5 h-5" />
            <h2 className="text-sm font-bold text-main">{tr("chat:userProfileModal.profile")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-modal-close-btn"
            title={tr("chat:userProfileModal.closeEsc")}
            aria-label={tr("chat:userProfileModal.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* User Card Preview */}
        <div className="settings-card bg-canvas border border-edge p-4 rounded-xl flex items-center space-x-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600/30 to-indigo-600/30 border border-blue-500/40 flex items-center justify-center text-3xl shadow-inner flex-shrink-0 overflow-hidden">
            {isImageAvatar ? (
              <img src={currentDisplayAvatar} alt="Avatar Preview" className="w-full h-full object-cover" />
            ) : (
              currentDisplayAvatar || '👤'
            )}
          </div>
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-bold text-main text-sm truncate">{nickname || currentUser.nickname}</div>
            <div className="text-sub font-mono mt-0.5 truncate">{currentUser.id}</div>
            <div className="flex items-center space-x-2 mt-1 text-[10px] text-quiet">
              <span className="bg-card px-1.5 py-0.5 rounded text-success font-mono">IP: {currentUser.ip}</span>
              <span className="bg-indigo-500/20 text-feature px-1.5 py-0.5 rounded font-mono uppercase">
                {currentUser.role}
              </span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Avatar Selector */}
          <div>
            <label className="block text-sub font-semibold mb-2 flex items-center gap-1.5">
              <Smile className="w-4 h-4 text-warning" /> <span>{tr("chat:userProfileModal.avatarEmojiOrImage")}</span>
            </label>

            {/* Upload Local Image Button */}
            <div className="mb-3 flex items-center space-x-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(imageProgress) || loading}
                className="theme-btn-secondary flex-1 border px-3 py-2 rounded-xl flex items-center justify-center gap-2 font-medium transition-colors"
              >
                <Upload className="w-4 h-4 text-info" />
                <span>{uploadedImage ? tr("chat:userProfileModal.chooseAnotherAvatarImage") : tr("chat:userProfileModal.uploadAvatarImage")}</span>
              </button>

              {uploadedImage && (
                <button
                  type="button"
                  onClick={() => {
                    setUploadedImage(null);
                    setAvatar('👨‍💻');
                  }}
                  className="glass-action px-2.5 py-2 bg-danger/10 text-danger border border-rose-500/30 rounded-xl hover:bg-danger/10"
                  title={tr("chat:userProfileModal.clearAvatarImage")}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {imageProgress && <div className="mb-3"><FileOperationProgress progress={imageProgress} label={tr('common:fileTransfer.preparing')} /></div>}
            {imageError && <p role="alert" className="mb-3 text-danger">{tr('common:fileTransfer.readFailed')}</p>}
            <div className="settings-card grid grid-cols-8 gap-2 bg-canvas p-2.5 rounded-xl border border-edge">
              {AVATAR_PRESETS.map((emoji) => (
                <button
                  type="button"
                  key={emoji}
                  onClick={() => {
                    setAvatar(emoji);
                    setCustomAvatarInput('');
                    setUploadedImage(null);
                  }}
                  aria-pressed={avatar === emoji && !customAvatarInput && !uploadedImage}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-lg transition-all ${
                    avatar === emoji && !customAvatarInput && !uploadedImage
                      ? 'bg-accent text-on-accent scale-110 shadow-panel ring-2 ring-accent/45'
                      : 'bg-hover/40 hover:bg-hover text-sub'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>

            {/* Custom Avatar Input */}
            <div className="mt-2">
              <input
                type="text"
                value={customAvatarInput}
                onChange={(e) => {
                  setCustomAvatarInput(e.target.value);
                  setUploadedImage(null);
                }}
                placeholder={tr("chat:userProfileModal.orPasteAnImageUrlEmoji")}
                className="w-full bg-canvas border border-subtle rounded-xl px-3 py-1.5 text-main placeholder-quiet focus:outline-none focus:border-accent/50 text-xs"
              />
            </div>
          </div>

          {/* Nickname Input */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 font-semibold text-sub">
              <UserRound className="h-3.5 w-3.5 text-info" />
              <span>{tr("chat:userProfileModal.lanDisplayName")}<span className="text-danger">*</span></span>
            </label>
            <input
              type="text"
              required
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={tr("chat:userProfileModal.enterDisplayName")}
              className="w-full bg-canvas border border-subtle rounded-xl px-3 py-2 text-main font-medium focus:outline-none focus:border-accent/50"
            />
          </div>

          {success && (
            <div className="p-2.5 bg-success/10 border border-emerald-500/40 text-success rounded-xl flex items-center gap-2 font-medium">
              <Check className="w-4 h-4 text-success" />
              <span>{tr("chat:userProfileModal.profileUpdated")}</span>
            </div>
          )}

          <div className="flex items-center justify-end space-x-2 pt-2 border-t border-edge">
            <button
              type="button"
              onClick={onClose}
              className="ui-cancel-button px-4 py-2 rounded-full font-semibold"
            >
              {tr("chat:userProfileModal.cancel")}</button>
            <UiGlassButton
              type="submit"
              disabled={loading || Boolean(imageProgress)}
              className="theme-btn-primary px-5 py-2 font-bold rounded-xl shadow-panel flex items-center gap-1.5"
            >
              {loading ? (
                <span>{tr("chat:userProfileModal.saving")}</span>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{tr("chat:userProfileModal.saveProfile")}</span>
                </>
              )}
            </UiGlassButton>
          </div>
        </form>
      </div>
    </div>
  );
};
