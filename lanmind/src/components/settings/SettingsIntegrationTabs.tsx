/**
 * SettingsIntegrationTabs — Web Access server and LAN MCP Server configuration tabs.
 *
 * CALLING SPEC:
 *   <SettingsWebTab ... />
 *   <SettingsMcpServerTab ... />
 */

import React from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Key,
  Loader2,
  RefreshCw,
  Server,
  Shuffle,
} from 'lucide-react';
import { tr } from '../../i18n';
import { localizeMessage } from '../../i18n/messages';
import type { McpStatus, WebStatus } from '../../services/api';
import { generateAccessPassword } from '../../utils/accessPassword';
import { ThemeSelect } from '../ThemeSelect';
import { UiSwitch } from '../ui/UiSwitch';
import { McpHelpTooltip } from './McpHelpTooltip';
import { McpServerToolsList } from './McpServerToolsList';

interface SettingsWebTabProps {
  webStatus: WebStatus | null;
  webEnabled: boolean;
  webBindAddress: '0.0.0.0' | '127.0.0.1';
  webPort: number;
  webPassword: string;
  webReadOnly: boolean;
  webPasswordVisible: boolean;
  webPasswordLoading: boolean;
  webPasswordCopied: boolean;
  webSaving: boolean;
  webError: string;
  webSaved: boolean;
  onMarkChanged: () => void;
  onSetWebEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  onSetWebBindAddress: (addr: '0.0.0.0' | '127.0.0.1') => void;
  onSetWebPort: (port: number) => void;
  onSetWebPassword: (pwd: string) => void;
  onSetWebReadOnly: (readOnly: boolean) => void;
  onSetWebPasswordVisible: (visible: boolean) => void;
  onToggleWebPassword: () => void;
  onCopyWebPassword: () => void;
  onSaveWeb: () => void;
  onCopyText: (value: string) => void;
}

export const SettingsWebTab: React.FC<SettingsWebTabProps> = ({
  webStatus,
  webEnabled,
  webBindAddress,
  webPort,
  webPassword,
  webReadOnly,
  webPasswordVisible,
  webPasswordLoading,
  webPasswordCopied,
  webSaving,
  webError,
  webSaved,
  onMarkChanged,
  onSetWebEnabled,
  onSetWebBindAddress,
  onSetWebPort,
  onSetWebPassword,
  onSetWebReadOnly,
  onSetWebPasswordVisible,
  onToggleWebPassword,
  onCopyWebPassword,
  onSaveWeb,
  onCopyText,
}) => (
  <div className="space-y-4 animate-in fade-in duration-200">
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 text-sm font-bold text-main">
          <Globe className="h-4 w-4 shrink-0 text-success" />
          {tr('settings:settingsModal.webAccess')}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-sub">
          {tr('settings:settingsModal.accessTheLocalUserSTasksAnd')}
        </p>
      </div>
      <div
        className={`flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-meta font-semibold ${
          webStatus?.running ? 'mcp-status-running' : 'mcp-status-off'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${webStatus?.running ? 'bg-success' : 'bg-muted'}`} />
        {webStatus?.running ? tr('settings:settingsModal.running') : tr('settings:settingsModal.stopped')}
      </div>
    </div>

    <div className="mcp-warning rounded-xl p-3 text-meta leading-relaxed">
      {tr('settings:settingsModal.passwordAndSessionProtectedUseOnA')}
    </div>

    <div className="settings-card mcp-panel flex items-center justify-between gap-3 rounded-xl p-3.5">
      <div className="min-w-0">
        <div className="text-xs font-bold text-main">{tr('settings:settingsModal.enableWebAccess')}</div>
        <div className="mt-0.5 text-meta text-sub">{tr('settings:settingsModal.startsWithLanmindAndStopsWhenThe')}</div>
      </div>
      <UiSwitch
        checked={webEnabled}
        label={tr('settings:settingsModal.enableWebAccess')}
        onChange={() => {
          onMarkChanged();
          onSetWebEnabled((value) => !value);
        }}
      />
    </div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className="mb-1 block text-meta font-semibold text-sub">{tr('settings:settingsModal.listenOn')}</label>
        <ThemeSelect
          portal
          ariaLabel={tr('settings:settingsModal.webAccessNetworkScope')}
          value={webBindAddress}
          options={[
            { value: '0.0.0.0', label: tr('settings:settingsModal.lanDevices') },
            { value: '127.0.0.1', label: tr('settings:settingsModal.thisDeviceOnly') },
          ]}
          onChange={(value) => {
            onMarkChanged();
            onSetWebBindAddress(value as '0.0.0.0' | '127.0.0.1');
          }}
        />
      </div>
      <div>
        <label className="mb-1 block text-meta font-semibold text-sub">{tr('settings:settingsModal.port')}</label>
        <input
          type="number"
          min={1024}
          max={65535}
          value={webPort}
          aria-label={tr('settings:settingsModal.webAccessPort')}
          onChange={(event) => {
            onMarkChanged();
            onSetWebPort(Number(event.target.value));
          }}
          className="mcp-field w-full rounded-xl px-3 py-2 font-mono text-xs focus:outline-none"
        />
      </div>
    </div>

    <div>
      <label className="mb-1 flex items-center gap-1.5 text-meta font-semibold text-sub">
        <Key className="h-3.5 w-3.5" /> {tr('settings:settingsModal.accessPassword')}
      </label>
      <div className="flex items-center gap-2">
        <input
          aria-label={tr('settings:settingsModal.webAccessPassword')}
          type={webPasswordVisible ? 'text' : 'password'}
          value={webPassword}
          maxLength={128}
          autoComplete="new-password"
          onChange={(event) => {
            onMarkChanged();
            onSetWebPassword(event.target.value);
          }}
          placeholder={
            webStatus?.passwordConfigured
              ? tr('settings:settingsModal.alreadySetLeaveBlankToKeep')
              : tr('settings:settingsModal.atLeast8Characters')
          }
          className="mcp-field min-w-0 flex-1 rounded-md px-3 py-2 text-xs focus:outline-none"
        />
        <button
          type="button"
          disabled={webPasswordLoading}
          title={webPasswordVisible ? tr('settings:settingsModal.hidePassword') : tr('settings:settingsModal.showPassword')}
          aria-label={webPasswordVisible ? tr('settings:settingsModal.hidePassword') : tr('settings:settingsModal.showPassword')}
          onClick={onToggleWebPassword}
          className="project-toolbar-icon"
        >
          {webPasswordLoading ? (
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
          ) : webPasswordVisible ? (
            <EyeOff className="h-4 w-4" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          disabled={webPasswordLoading || (!webPassword && !webStatus?.passwordConfigured)}
          title={webPasswordCopied ? tr('settings:settingsModal.accessPasswordCopied') : tr('settings:settingsModal.copyAccessPassword')}
          aria-label={tr('settings:settingsModal.copyAccessPassword')}
          onClick={onCopyWebPassword}
          className="project-toolbar-icon"
        >
          {webPasswordCopied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        </button>
        <button
          type="button"
          title={tr('settings:settingsModal.generateA16CharacterPassword')}
          aria-label={tr('settings:settingsModal.generateA16CharacterPassword')}
          onClick={() => {
            onMarkChanged();
            onSetWebPassword(generateAccessPassword());
            onSetWebPasswordVisible(true);
          }}
          className="project-toolbar-icon"
        >
          <Shuffle className="h-4 w-4" />
        </button>
      </div>
      {webPasswordCopied && (
        <p role="status" className="mt-1 text-meta text-success">
          {tr('settings:settingsModal.passwordCopied')}
        </p>
      )}
    </div>

    <div>
      <label className="mb-1 block text-meta font-semibold text-sub">{tr('settings:settingsModal.accessMode')}</label>
      <ThemeSelect
        portal
        ariaLabel={tr('settings:settingsModal.webAccessMode')}
        value={webReadOnly ? 'readOnly' : 'editable'}
        options={[
          { value: 'readOnly', label: tr('settings:settingsModal.readOnly') },
          { value: 'editable', label: tr('settings:settingsModal.editable') },
        ]}
        onChange={(value) => {
          onMarkChanged();
          onSetWebReadOnly(value === 'readOnly');
        }}
      />
    </div>

    <div>
      <label className="mb-1 block text-meta font-semibold text-sub">{tr('settings:settingsModal.accessUrl')}</label>
      <div className="flex min-w-0 gap-2">
        <div className="mcp-field min-w-0 flex-1 truncate rounded-xl px-3 py-2 font-mono text-xs">
          {webStatus?.endpoint || tr('settings:settingsModal.httpLanIp', { value0: webPort })}
        </div>
        <button
          type="button"
          disabled={!webStatus?.endpoint}
          onClick={() => webStatus?.endpoint && onCopyText(webStatus.endpoint)}
          className="mcp-button shrink-0 rounded-xl px-3 disabled:opacity-40"
          title={tr('settings:settingsModal.copyAccessUrl')}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    {webSaving && (
      <div className="flex items-center gap-2 text-xs text-sub" role="status">
        <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
        {tr('settings:settingsModal.saving')}
      </div>
    )}

    {(webError || webStatus?.error) && (
      <div className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger">
        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <span className="flex-1">{localizeMessage(webError || webStatus?.error || '')}</span>
        <button
          type="button"
          disabled={webSaving}
          onClick={() => {
            onMarkChanged();
            onSaveWeb();
          }}
          className="shrink-0 underline"
        >
          {tr('settings:settingsModal.retry')}
        </button>
      </div>
    )}
    {webSaved && (
      <div className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/10 p-2.5 text-xs text-success">
        <Check className="h-4 w-4" /> {tr('settings:settingsModal.webAccessSettingsApplied')}
      </div>
    )}
  </div>
);

interface SettingsMcpServerTabProps {
  mcpStatus: McpStatus | null;
  mcpEnabled: boolean;
  mcpPort: number;
  mcpTokenVisible: boolean;
  mcpSaving: boolean;
  mcpError: string;
  mcpSaved: boolean;
  onToggleMcp: (enabled: boolean, allowLan?: boolean) => void;
  onSetMcpPort: (port: number) => void;
  onPortBlur: () => void;
  onToggleTokenVisible: () => void;
  onRotateMcpToken: () => void;
  onCopyText: (value: string) => void;
}

export const SettingsMcpServerTab: React.FC<SettingsMcpServerTabProps> = ({
  mcpStatus,
  mcpEnabled,
  mcpPort,
  mcpTokenVisible,
  mcpSaving,
  mcpError,
  mcpSaved,
  onToggleMcp,
  onSetMcpPort,
  onPortBlur,
  onToggleTokenVisible,
  onRotateMcpToken,
  onCopyText,
}) => (
  <div className="space-y-4 animate-in fade-in duration-200">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 whitespace-nowrap text-sm font-bold text-main">
          <Server className="h-4 w-4 shrink-0 text-info" />
          <span className="shrink-0">{tr('settings:settingsModal.lanMcpServer')}</span>
          <McpHelpTooltip content={tr('settings:settingsModal.allowTrustedLanModelsAndAgentsTo')} />
        </h3>
        <p className="text-xs text-sub mt-1 leading-relaxed">
          {tr('settings:settingsModal.allowTrustedLanModelsAndAgentsTo2')}
        </p>
      </div>
      <div
        className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-2.5 py-1 text-meta font-semibold ${
          mcpStatus?.running ? 'mcp-status-running' : 'mcp-status-off'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${mcpStatus?.running ? 'bg-success' : 'bg-muted'}`} />
        {mcpStatus?.running ? tr('settings:settingsModal.running') : tr('settings:settingsModal.stopped')}
      </div>
    </div>

    <div className="mcp-warning rounded-xl p-3 text-meta leading-relaxed">
      {tr('settings:settingsModal.usesHttpAndABearerTokenEnable')}
    </div>

    <div className="settings-card mcp-panel flex items-center justify-between gap-3 rounded-xl p-3.5">
      <div className="min-w-0">
        <div className="text-xs font-bold text-main">{tr('settings:settingsModal.enableMcpServer')}</div>
        <div className="mt-0.5 text-meta text-sub">{tr('settings:settingsModal.startsWithLanmindAndStopsWhenThe2')}</div>
      </div>
      <UiSwitch
        checked={mcpEnabled}
        label={tr('settings:settingsModal.enableMcpServer')}
        disabled={mcpSaving || !mcpStatus}
        onChange={() => onToggleMcp(!mcpEnabled)}
      />
    </div>
    <div className="settings-card mcp-panel flex items-center justify-between gap-3 rounded-xl p-3.5">
      <div className="min-w-0">
        <div className="text-xs font-bold text-main">{tr('settings:settingsModal.mcpAllowLan')}</div>
        <div className="mt-0.5 text-meta text-sub">{tr('settings:settingsModal.mcpScopeHelp')}</div>
      </div>
      <UiSwitch
        checked={!!mcpStatus?.allowLan}
        label={tr('settings:settingsModal.mcpAllowLan')}
        disabled={mcpSaving || !mcpStatus}
        onChange={() => onToggleMcp(mcpEnabled, !mcpStatus?.allowLan)}
      />
    </div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(110px,130px)_minmax(0,1fr)]">
      <div className="min-w-0">
        <label className="mb-1 flex items-center gap-1.5 whitespace-nowrap text-meta font-semibold text-sub">
          {tr('settings:settingsModal.port')}
          <McpHelpTooltip content={tr('settings:settingsModal.localPortForMcpBetween1024And')} />
        </label>
        <input
          type="number"
          min={1024}
          max={65535}
          value={mcpPort}
          onChange={(event) => onSetMcpPort(Number(event.target.value))}
          onBlur={onPortBlur}
          className="mcp-field w-full rounded-xl px-3 py-2 font-mono text-xs focus:outline-none"
        />
      </div>
      <div className="min-w-0">
        <label className="mb-1 flex items-center gap-1.5 whitespace-nowrap text-meta font-semibold text-sub">
          {tr('settings:settingsModal.streamableHttpUrl')}
          <McpHelpTooltip content={tr('settings:settingsModal.useThisUrlInAnMcpClient')} />
        </label>
        <div className="flex min-w-0 gap-2">
          <div className="mcp-field min-w-0 flex-1 truncate rounded-xl px-3 py-2 font-mono text-xs">
            {mcpStatus?.endpoint || tr('settings:settingsModal.httpLanIpMcp', { value0: mcpPort })}
          </div>
          <button
            type="button"
            disabled={!mcpStatus?.endpoint}
            onClick={() => mcpStatus?.endpoint && onCopyText(mcpStatus.endpoint)}
            className="mcp-button shrink-0 rounded-xl px-3 disabled:opacity-40"
            title={tr('settings:settingsModal.copyUrl')}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>

    <div>
      <label className="mb-1 flex items-center gap-1.5 whitespace-nowrap text-meta font-semibold text-sub">
        Bearer Token <McpHelpTooltip content={tr('settings:settingsModal.requiredForAllMcpRequestsStoredOn')} align="left" />
      </label>
      <div className="flex min-w-0 flex-wrap gap-2">
        <div className="mcp-field min-w-[180px] flex-1 truncate rounded-xl px-3 py-2 font-mono text-xs">
          {mcpTokenVisible ? mcpStatus?.token || '' : '••••••••••••••••••••••••••••••••'}
        </div>
        <button
          type="button"
          onClick={onToggleTokenVisible}
          className="mcp-button shrink-0 rounded-xl px-3"
          title={mcpTokenVisible ? tr('settings:settingsModal.hideToken') : tr('settings:settingsModal.showToken')}
        >
          {mcpTokenVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          disabled={!mcpStatus?.token}
          onClick={() => mcpStatus?.token && onCopyText(mcpStatus.token)}
          className="mcp-button shrink-0 rounded-xl px-3 disabled:opacity-40"
          title={tr('settings:settingsModal.copyToken')}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={mcpSaving}
          onClick={onRotateMcpToken}
          className="mcp-button flex shrink-0 items-center gap-1.5 rounded-xl px-3 text-meta font-semibold text-warning disabled:opacity-40"
        >
          <RefreshCw className="h-3.5 w-3.5" /> {tr('settings:settingsModal.rotate')}
        </button>
      </div>
    </div>

    {(mcpError || mcpStatus?.error) && (
      <div className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger">
        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <span>{localizeMessage(mcpError || mcpStatus?.error || '')}</span>
      </div>
    )}
    {mcpSaved && (
      <div className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/10 p-2.5 text-xs text-success">
        <Check className="h-4 w-4" /> {tr('settings:settingsModal.mcpSettingsSavedAndApplied')}
      </div>
    )}

    <McpServerToolsList />
  </div>
);
