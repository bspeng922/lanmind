import { UiGlassButton } from './ui/UiGlassButton';
/**
 * ProjectSettingsModal — Dedicated Plane-style Project Management View.
 *
 * CALLING SPEC:
 *   <ProjectSettingsModal
 *     isOpen={boolean}
 *     onClose={() => void}
 *     project={Project}
 *     users={User[]}
 *     currentUser={User}
 *     localDirectory?: LocalDirectory
 *     onProjectSaved: () => void | Promise<void>
 *     onProjectDeleted?: (projectId: string) => void | Promise<void>
 *     onStatesChanged?: (states: WorkItemState[]) => void
 *   />
 *
 * Provides comprehensive project administration:
 * - Tab 'General': Cover banner with dynamic theme accent, project name,
 *   immutable identifier, description, visibility, leader, timezone, and project color.
 * - Tab 'Members': Default assignee (ThemeSelect), guest access toggle, searchable member list
 *   with role switching (Admin / Member / Viewer via ThemeSelect), add member dialog.
 * - Fixed Modal Footer: Standardized "取消" (Cancel) & "保存更改" (Save Changes) actions.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Settings,
  Users,
  Folder,
  Check,
  Pipette,
  Loader2,
  AlertCircle,
  Calendar,
  Target,
  Layers,
} from 'lucide-react';
import { Project, User, LocalDirectory, WorkItemState } from '../types';
import { ApiService } from '../services/api';
import { tr, useLocale } from '../i18n';
import { ThemeSelect, ThemeSelectOption } from './ThemeSelect';
import { WorkspaceTimezoneSelect } from './workspace/WorkspaceTimezoneSelect';
import { ThemeDatePicker } from './ThemeDatePicker';
import { ProjectMembersPanel } from './ProjectMembersPanel';
import { ProjectStatesPanel } from './ProjectStatesPanel';

const PRESET_PROJECT_COLORS = ['#3b82f6', '#8b5cf6', '#ec4899', '#10b981', '#f59e0b', '#6366f1', '#06b6d4'];


const isValidHex = (hex: string) => /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(hex);

export type ProjectSettingsTab = 'general' | 'members' | 'states';

interface ProjectSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  users: User[];
  currentUser: User;
  localDirectory?: LocalDirectory;
  initialTab?: ProjectSettingsTab;
  onProjectSaved: () => void | Promise<void>;
  onProjectDeleted?: (projectId: string) => void | Promise<void>;
  onStatesChanged?: (states: WorkItemState[]) => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  isOpen,
  onClose,
  project,
  users,
  currentUser,
  localDirectory,
  initialTab = 'general',
  onProjectSaved,
  onStatesChanged,
}) => {
  useLocale();
  const [activeTab, setActiveTab] = useState<ProjectSettingsTab>(initialTab);

  // General fields
  const [name, setName] = useState(project.name);
  const [identifier] = useState(project.identifier || '');
  const [description, setDescription] = useState(project.description || '');
  const [color, setColor] = useState(project.color || '#3b82f6');
  const [visibility, setVisibility] = useState<'public' | 'private'>(project.visibility || 'public');
  const [leaderId, setLeaderId] = useState(project.leadId || project.createdBy);
  const [timezone, setTimezone] = useState(project.timezone || 'Asia/Shanghai');
  const [startDate, setStartDate] = useState(project.startDate || '');
  const [targetDate, setTargetDate] = useState(project.targetDate || '');
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Members fields
  const [members, setMembers] = useState<string[]>(project.members || []);
  const [admins, setAdmins] = useState<string[]>(project.admins || []);
  const [defaultAssignee, setDefaultAssignee] = useState<string>('');
  const [guestAccess, setGuestAccess] = useState(false);

  // Sync state when project changes
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab || 'general');
    setName(project.name);
    setDescription(project.description || '');
    setColor(project.color || '#3b82f6');
    setVisibility(project.visibility || 'public');
    setLeaderId(project.leadId || project.createdBy);
    setTimezone(project.timezone || 'Asia/Shanghai');
    setStartDate(project.startDate || '');
    setTargetDate(project.targetDate || '');
    setMembers(project.members || []);
    setAdmins(project.admins || []);
    setIsSaving(false);
    setStatusMessage(null);
  }, [project, isOpen]);

  const visibilityOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: 'public', label: `🌐 ${tr('projects:projectModal.visibilityPublic')}` },
      { value: 'private', label: `🔒 ${tr('projects:projectModal.visibilityPrivate')}` },
    ],
    []
  );

  const leaderOptions: ThemeSelectOption[] = useMemo(
    () =>
      users.map((u) => ({
        value: u.id,
        label: `${u.nickname || u.username} (${u.id === currentUser.id ? tr('projects:projectModal.me') : u.username})`,
      })),
    [users, currentUser.id]
  );


  if (!isOpen) return null;

  const isProjectAdmin = project.admins.includes(currentUser.id) || project.createdBy === currentUser.id;

  const handleUpdateProject = async () => {
    if (!isProjectAdmin) return;
    setIsSaving(true);
    setStatusMessage(null);

    try {
      await ApiService.updateProject(
        project.id,
        {
          name: name.trim(),
          description: description.trim(),
          color,
          visibility,
          leadId: leaderId || undefined,
          timezone: timezone || undefined,
          startDate: startDate ? startDate : null,
          targetDate: targetDate ? targetDate : null,
          members,
          admins,
        },
        currentUser.id
      );

      setStatusMessage({ text: tr('projects:projectSettings.savedSuccess'), type: 'success' });
      await onProjectSaved();
      onClose();
    } catch (err: any) {
      setStatusMessage({ text: err.message || tr('projects:projectSettings.savedFailed'), type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const bannerBackground = `linear-gradient(135deg, color-mix(in srgb, ${color} 14%, var(--bg-card)) 0%, var(--bg-card) 68%, color-mix(in srgb, ${color} 7%, var(--bg-surface)) 100%)`;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 animate-in fade-in duration-200 font-sans"
      onClick={(event) => event.stopPropagation()}
    >
      <div data-glass-surface="dialog" className="ui-dialog-fit relative flex w-full max-w-[1140px] flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-strong animate-in zoom-in-95 duration-200">
        {/* Top Breadcrumb & Close Bar */}
        <div className="flex shrink-0 items-center justify-between border-b border-edge bg-surface px-6 py-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-sub">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: color }}
            />
            <span className="text-main font-bold">{project.name}</span>
            <span className="text-quiet">/</span>
            <h2 className="text-main font-bold inline">{tr('projects:projectToolbar.projectSettings')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-sub transition-colors hover:bg-hover hover:text-main"
            title={tr('common:header.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main Body: Responsive Navigation Tabs + Right Content */}
        <div className="flex flex-[1_1_auto] min-h-0 flex-col md:flex-row overflow-hidden">
          {/* Navigation */}
          <div className="flex md:w-48 shrink-0 flex-row md:flex-col gap-1 overflow-x-auto border-b md:border-b-0 md:border-r border-edge bg-surface/80 p-2.5 md:p-3">
            <div className="hidden md:block px-3 py-1.5 text-caption font-bold uppercase tracking-wider text-quiet">
              {tr('projects:projectSettings.projectConfiguration')}
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('general')}
              className={`flex shrink-0 md:w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'general'
                  ? 'bg-accent/12 text-accent-text'
                  : 'text-sub hover:bg-hover hover:text-main'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>{tr('projects:projectSettings.basicSettings')}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className={`flex shrink-0 md:w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'members'
                  ? 'bg-accent/12 text-accent-text'
                  : 'text-sub hover:bg-hover hover:text-main'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>{tr('projects:projectSettings.membersAndPermissions')}</span>
              <span className="ml-auto rounded-full bg-muted px-1.5 py-0.5 text-caption font-mono tabular-nums text-sub">
                {members.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('states')}
              className={`flex shrink-0 md:w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'states'
                  ? 'bg-accent/12 text-accent-text'
                  : 'text-sub hover:bg-hover hover:text-main'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>{tr('tasks:stateEditor.title')}</span>
            </button>
          </div>

          {/* Right Scrollable Content Pane */}
          <div className={`ui-dialog-body min-w-0 bg-canvas/50 ${activeTab === 'members' ? 'p-4' : 'p-6'}`}>
            {statusMessage && (
              <div
                className={`mb-5 flex items-center gap-2 rounded-xl border p-3 text-xs ${
                  statusMessage.type === 'success'
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-danger/30 bg-danger/10 text-danger'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{statusMessage.text}</span>
              </div>
            )}

            {/* TAB 1: GENERAL */}
            {activeTab === 'general' && (
              <div className="space-y-5 w-full">
                {/* Project Header Banner — theme-aware surface card with subtle project color tint */}
                <div
                  className="relative w-full rounded-xl overflow-hidden flex items-center justify-between px-5 py-4 transition-all border border-edge shadow-soft"
                  style={{ background: bannerBackground }}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-panel text-on-solid font-bold"
                      style={{ backgroundColor: color }}
                    >
                      <Folder className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-main truncate">{name || tr('projects:projectSettings.untitledProject')}</h2>
                        <span className="font-mono bg-muted px-1.5 py-0.5 rounded border border-subtle text-caption font-semibold text-sub shrink-0">
                          {identifier || 'PRJ'}
                        </span>
                        <span className="text-caption font-semibold uppercase px-1.5 py-0.5 rounded bg-muted text-sub shrink-0">
                          {visibility === 'public' ? 'Public' : 'Private'}
                        </span>
                      </div>
                      {(startDate || targetDate) && (
                        <div className="flex items-center gap-1 font-mono tabular-nums text-meta text-sub mt-1">
                          <Calendar className="w-3 h-3 text-quiet shrink-0" />
                          <span>{startDate || '—'} ~ {targetDate || '—'}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Form fields */}
                <div className="space-y-4 text-xs">
                  {/* Project Name */}
                  <div>
                    <label className="mb-1.5 block font-semibold text-sub">{tr('projects:projectSettings.projectName')}</label>
                    <input
                      type="text"
                      value={name}
                      disabled={!isProjectAdmin}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full bg-canvas border border-edge rounded-xl px-3.5 py-2.5 text-xs text-main focus:outline-none focus:border-accent disabled:opacity-50"
                      placeholder={tr('projects:projectModal.eGQ22026MarketingReview')}
                    />
                  </div>

                  {/* Description */}
                  <div>
                    <label className="mb-1.5 block font-semibold text-sub">{tr('projects:projectSettings.projectDescription')}</label>
                    <textarea
                      value={description}
                      disabled={!isProjectAdmin}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={3}
                      className="w-full bg-canvas border border-edge rounded-xl p-3 text-xs text-main focus:outline-none focus:border-accent resize-none disabled:opacity-50"
                      placeholder={tr('projects:projectSettings.projectDescriptionPlaceholder')}
                    />
                  </div>

                  {/* ID & Visibility Grid */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 flex items-center justify-between font-semibold text-sub">
                        <span>{tr('projects:projectSettings.projectIdentifier')}</span>
                        <span className="text-caption text-quiet">{tr('projects:projectSettings.cannotChangeAfterCreation')}</span>
                      </label>
                      <input
                        type="text"
                        value={identifier}
                        disabled={true}
                        readOnly={true}
                        title={tr('projects:projectSettings.identifierTooltip')}
                        className="w-full bg-canvas/50 border border-edge rounded-xl px-3.5 py-2.5 font-mono uppercase text-xs text-sub cursor-not-allowed select-none opacity-80"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block font-semibold text-sub">{tr('projects:projectModal.visibility')}</label>
                      <ThemeSelect
                        portal
                        disabled={!isProjectAdmin}
                        value={visibility}
                        options={visibilityOptions}
                        onChange={(val) => setVisibility(val as 'public' | 'private')}
                        ariaLabel={tr('projects:projectModal.visibility')}
                      />
                    </div>
                  </div>

                  {/* Leader & Timezone Grid */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 block font-semibold text-sub">{tr('projects:projectModal.projectLead')}</label>
                      <ThemeSelect
                        portal
                        disabled={!isProjectAdmin}
                        value={leaderId}
                        options={leaderOptions}
                        onChange={(val) => setLeaderId(val)}
                        ariaLabel={tr('projects:projectModal.projectLead')}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block font-semibold text-sub">{tr('projects:projectModal.timezone')}</label>
                      <WorkspaceTimezoneSelect
                        value={timezone}
                        disabled={!isProjectAdmin}
                        onChange={(val) => setTimezone(val)}
                        showTimePreview={false}
                      />
                    </div>
                  </div>

                  {/* Project Date Range (Start Date ~ Target Date) */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1.5 flex items-center gap-1.5 font-semibold text-sub">
                        <Calendar className="h-3.5 w-3.5 text-accent" />
                        <span>{tr('projects:projectModal.targetStartDate')}</span>
                      </label>
                      <ThemeDatePicker
                        value={startDate}
                        disabled={!isProjectAdmin}
                        onChange={(val) => setStartDate(val || '')}
                        placeholder={tr('projects:projectModal.selectStartDatePlaceholder')}
                        ariaLabel={tr('projects:projectModal.targetStartDate')}
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 flex items-center gap-1.5 font-semibold text-sub">
                        <Target className="h-3.5 w-3.5 text-feature" />
                        <span>{tr('projects:projectModal.targetDeliveryDate')}</span>
                      </label>
                      <ThemeDatePicker
                        value={targetDate}
                        disabled={!isProjectAdmin}
                        onChange={(val) => setTargetDate(val || '')}
                        placeholder={tr('projects:projectModal.selectTargetDatePlaceholder')}
                        ariaLabel={tr('projects:projectModal.targetDeliveryDate')}
                      />
                    </div>
                  </div>

                  {/* Color Picker */}
                  <div>
                    <label className="mb-1.5 block font-semibold text-sub">{tr('projects:projectSettings.projectColor')}</label>
                    <div className="flex flex-wrap items-center gap-2">
                      {PRESET_PROJECT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setColor(c);
                            setIsCustomMode(false);
                          }}
                          className="h-7 w-7 rounded-lg transition-transform hover:scale-105 flex items-center justify-center"
                          style={{ backgroundColor: c }}
                        >
                          {color.toLowerCase() === c.toLowerCase() && (
                            <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />
                          )}
                        </button>
                      ))}
                      <label className="flex min-h-7 items-center gap-1.5 rounded-lg border border-edge bg-canvas px-2.5 py-1 text-meta font-semibold cursor-pointer">
                        <Pipette className="w-3.5 h-3.5 text-accent" />
                        <span>{tr('projects:projectSettings.custom')}</span>
                        <input
                          type="color"
                          value={isValidHex(color) ? color : '#3b82f6'}
                          onChange={(e) => {
                            setColor(e.target.value);
                            setIsCustomMode(true);
                          }}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: MEMBERS */}
            {activeTab === 'members' && (
              <ProjectMembersPanel
                project={project}
                users={users}
                currentUser={currentUser}
                localDirectory={localDirectory}
                isProjectAdmin={isProjectAdmin}
                members={members}
                admins={admins}
                defaultAssignee={defaultAssignee}
                guestAccess={guestAccess}
                onMembersChange={(newMembers) => setMembers(newMembers)}
                onAdminsChange={(newAdmins) => setAdmins(newAdmins)}
                onDefaultAssigneeChange={(val) => setDefaultAssignee(val)}
                onGuestAccessChange={(val) => setGuestAccess(val)}
              />
            )}

            {/* TAB 3: WORKFLOW STATES */}
            {activeTab === 'states' && (
              <div className="w-full">
                <ProjectStatesPanel
                  projectId={project.id}
                  currentUser={currentUser}
                  onStatesChanged={onStatesChanged}
                />
              </div>
            )}
          </div>
        </div>

        {/* Modal Bottom Footer — Unified with other modals */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-edge bg-canvas/40 px-6 py-3.5">
          <div className="text-xs text-quiet">
            {isProjectAdmin ? tr('projects:projectSettings.archiveOrDeleteHint') : tr('projects:projectSettings.readOnlyPermission')}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="glass-action rounded-xl border border-edge bg-surface px-4 py-2 text-xs font-semibold text-sub hover:bg-hover hover:text-main transition-colors disabled:opacity-50"
            >
              {tr('projects:projectSettings.cancel')}
            </button>
            {isProjectAdmin && (
              <UiGlassButton
                type="button"
                onClick={handleUpdateProject}
                disabled={isSaving}
                className="flex items-center gap-2 rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-on-accent transition-colors hover:bg-accent/90 disabled:opacity-50 shadow-soft"
                aria-label={tr('projects:projectModal.saveProjectSettings')}
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />}
                <span>{tr('projects:projectModal.saveProjectSettings')}</span>
              </UiGlassButton>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
