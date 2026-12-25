import { UiGlassButton } from './ui/UiGlassButton';
import { handleGlassTabKeyDown, UiGlassLens } from './ui/UiGlassLens';
import { localizeMessage } from '../i18n/messages';
import { tr, useLocale } from "../i18n";
/**
 * LLMReportStudio — AI-assisted report generation and PPT plan studio.
 *
 * CALLING SPEC:
 *   <LLMReportStudio
 *     projects={projects}
 *     currentUser={currentUser}
 *     allTasks={tasks} // optional; falls back to ApiService.getTasks(currentUser.id)
 *   />
 */

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { selectNativePath } from '../utils/nativeSelection';
import { defaultPptPrompt } from '../utils/reportDateRange';
import { serializePeriodTasks, type PeriodTaskExportFormat } from '../utils/reportTaskExport';
import { saveExportFile } from '../utils/saveExportFile';
import { useTaskToday } from '../utils/taskLayout';
import { getWorkspaceContext, sameWorkspace } from '../utils/workspaceContext';
import {
  GeneratedPresentation,
  GeneratedReport,
  PPTTemplate,
  Project,
  ReportType,
  Task,
  User,
} from '../types';
import { ApiService } from '../services/api';
import { exportPresentationToPPTX } from '../services/pptExport';
import { beginExportNotice, clearExportNotice } from '../utils/toast';
import { ThemeSelect } from './ThemeSelect';
import { ThemeDatePicker } from './ThemeDatePicker';
import { ReportTaskList } from './ReportTaskList';
import { PPTPresentationView } from './PPTPresentationView';
import { PPTPreviewModal, PPTUploadModal } from './PPTTemplateModals';
import {
  BUILTIN_PPT_TEMPLATES,
  filterTasksForPeriod,
  getReportDateRange,
  periodTaskRelevance,
  renderReportMarkdown,
  REPORT_TYPES,
  ReportPeriodPreset,
  reportPromptFor,
} from '../utils/reportDateRange';
import {
  Activity,
  AlertCircle,
  CalendarDays,
  Check,
  ClipboardCopy,
  Clock3,
  Download,
  Eye,
  FileText,
  FolderKanban,
  ListChecks,
  LoaderCircle,
  Presentation,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

export { getReportDateRange };

export interface LLMReportStudioProps {
  projects: Project[];
  currentUser: User;
  allTasks?: Task[];
}

type StudioTab = 'report' | 'ppt';
type ReportResultView = 'markdown' | 'tasks';

export const LLMReportStudio: React.FC<LLMReportStudioProps> = ({
  projects,
  currentUser,
  allTasks,
}) => {
  const { locale } = useLocale();
  const [internalTasks, setInternalTasks] = useState<Task[]>([]);
  const [activeTab, setActiveTab] = useState<StudioTab>('report');
  useLayoutEffect(() => { clearExportNotice(); }, [activeTab]);
  const [reportType, setReportType] = useState<ReportType>('daily');
  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset | null>('current');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [startDate, setStartDate] = useState(() => getReportDateRange('daily').startDate);
  const [endDate, setEndDate] = useState(() => getReportDateRange('daily').endDate);
  const [customReportPrompt, setCustomReportPrompt] = useState<string | null>(null);
  const [customPptPrompt, setCustomPptPrompt] = useState<string | null>(null);
  const reportPrompt = customReportPrompt ?? reportPromptFor(reportType);
  const pptPrompt = customPptPrompt ?? defaultPptPrompt();
  const promptId = useId();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [loading, setLoading] = useState(false);
  const [exportingTasks, setExportingTasks] = useState(false);
  const [exportFormat, setExportFormat] = useState<PeriodTaskExportFormat>('csv');
  const [generatedReport, setGeneratedReport] = useState<GeneratedReport | null>(null);
  const [reportResultView, setReportResultView] = useState<ReportResultView>('markdown');
  const [presentationPlan, setPresentationPlan] = useState<GeneratedPresentation | null>(null);
  const [reportError, setReportError] = useState('');
  const [copiedSuccess, setCopiedSuccess] = useState(false);

  const [pptTemplates, setPptTemplates] = useState<PPTTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('tpl-executive');
  const [previewTemplate, setPreviewTemplate] = useState<PPTTemplate | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [customJsonInput, setCustomJsonInput] = useState('');
  const [uploadError, setUploadError] = useState('');

  // Fallback to ApiService.getTasks if allTasks is not provided
  useEffect(() => {
    if (allTasks) return;
    ApiService.getTasks(currentUser.id)
      .then((tasks) => setInternalTasks(tasks))
      .catch((err) => console.error('Failed to load tasks for report studio', err));
  }, [allTasks, currentUser.id]);

  const activeTasks = allTasks || internalTasks;

  const archivedProjectIds = useMemo(
    () => new Set(projects.filter((p) => p.isArchived).map((p) => p.id)),
    [projects]
  );

  // Real-time matched tasks for the selected period and project scope
  const periodTasks = useMemo(() => {
    const candidateTasks = selectedProjectId
      ? activeTasks
      : activeTasks.filter((task) => !task.projectId || !archivedProjectIds.has(task.projectId));
    return filterTasksForPeriod(candidateTasks, {
      currentUserId: currentUser.id,
      startDate,
      endDate,
      selectedProjectId: selectedProjectId || undefined,
    });
  }, [activeTasks, currentUser.id, startDate, endDate, selectedProjectId, archivedProjectIds]);
  const today = useTaskToday();
  const asOf = today < endDate ? today : endDate;
  const periodRelevance = useMemo(() => new Map(periodTasks.map((task) => [
    task.id, periodTaskRelevance(task, startDate, endDate, [], asOf),
  ])), [periodTasks, startDate, endDate, asOf]);

  useEffect(() => {
    ApiService.getPPTTemplates()
      .then((templates) => {
        const availableTemplates = templates.length ? templates : BUILTIN_PPT_TEMPLATES;
        setPptTemplates(availableTemplates);
        if (!availableTemplates.some((template) => template.id === selectedTemplateId) && availableTemplates[0]) {
          setSelectedTemplateId(availableTemplates[0].id);
        }
      })
      .catch((error) => {
        console.error('Failed to load PPT templates', error);
        setPptTemplates(BUILTIN_PPT_TEMPLATES);
      });
  }, []);

  const selectedTemplate = useMemo(
    () => {
      const template = pptTemplates.find((item) => item.id === selectedTemplateId) || pptTemplates[0];
      const builtin = BUILTIN_PPT_TEMPLATES.find((item) => item.id === template?.id);
      return template && builtin ? { ...template, name: builtin.name, description: builtin.description } : template;
    },
    [pptTemplates, selectedTemplateId, locale],
  );

  const reportMarkdownHtml = useMemo(
    () => renderReportMarkdown(generatedReport?.rawMarkdown || ''),
    [generatedReport?.rawMarkdown],
  );

  const activePrompt = activeTab === 'report' ? reportPrompt : pptPrompt;
  const updateActivePrompt = (value: string | null) => {
    if (activeTab === 'report') {
      setCustomReportPrompt(value);
      setGeneratedReport(null);
    } else {
      setCustomPptPrompt(value);
      setPresentationPlan(null);
    }
    setReportError('');
  };

  useLayoutEffect(() => {
    const field = promptRef.current;
    if (!field || CSS.supports('field-sizing', 'content')) return;
    const fit = () => {
      field.style.height = 'auto';
      field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (field.parentElement) observer.observe(field.parentElement);
    return () => observer.disconnect();
  }, [activePrompt]);

  const requestReport = () =>
    ApiService.generateReport({
      type: reportType,
      projectId: selectedProjectId || undefined,
      dateRange: { startDate, endDate },
      promptOverride: reportPrompt,
      currentUserId: currentUser.id,
    });

  const requestPresentationPlan = () =>
    ApiService.generatePresentationPlan({
      type: reportType,
      projectId: selectedProjectId || undefined,
      dateRange: { startDate, endDate },
      promptOverride: pptPrompt,
      currentUserId: currentUser.id,
      pptTemplateId: selectedTemplateId || undefined,
    });

  const handleGenerateReport = async () => {
    if (!reportPrompt.trim()) {
      setReportError(tr('reports:lLMReportStudio.promptRequired'));
      promptRef.current?.focus();
      return;
    }
    setLoading(true);
    setReportError('');
    setCopiedSuccess(false);
    try {
      const report = await requestReport();
      setGeneratedReport(report);
      setReportResultView('markdown');
    } catch (error) {
      console.error('Error generating report', error);
      setReportError(error instanceof Error ? error.message : tr("reports:lLMReportStudio.couldNotGenerateTheReportCheckYour"));
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePPT = async () => {
    if (!pptPrompt.trim()) {
      setReportError(tr('reports:lLMReportStudio.promptRequired'));
      promptRef.current?.focus();
      return;
    }
    setLoading(true);
    setReportError('');
    try {
      setPresentationPlan(await requestPresentationPlan());
    } catch (error) {
      console.error('Failed to generate presentation plan', error);
      setReportError(error instanceof Error ? error.message : tr("reports:lLMReportStudio.couldNotGenerateThePresentationPleaseTry"));
    } finally {
      setLoading(false);
    }
  };

  const handleExportPeriodTasks = async () => {
    if (!periodTasks.length || exportingTasks) return;
    const scope = getWorkspaceContext();
    const notify = beginExportNotice();
    setExportingTasks(true);
    setReportError('');
    try {
      const content = serializePeriodTasks({
        format: exportFormat, type: reportType, startDate, endDate, asOf,
        projectId: selectedProjectId, projects, tasks: periodTasks, relevance: periodRelevance,
      });
      const filename = `lanmind-tasks-${startDate}_${endDate}.${exportFormat}`;
      if (isTauri()) {
        const path = await selectNativePath('save_text_file', { defaultPath: filename, filters: [{ name: exportFormat.toUpperCase(), extensions: [exportFormat] }] });
        if (!path || !sameWorkspace(scope)) return;
        await ApiService.saveTextFile(path, content);
        notify(path);
      } else {
        const mime = exportFormat === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
        await saveExportFile(new Blob([content], { type: mime }), filename, mime);
        notify(null, tr('reports:lLMReportStudio.periodTasksDownloadStarted'));
      }
    } catch (error) {
      setReportError(`${tr('reports:lLMReportStudio.periodTasksExportFailed')} ${localizeMessage(String(error))}`);
    } finally {
      setExportingTasks(false);
    }
  };

  const handleExportPPT = async () => {
    if (!selectedTemplate || !presentationPlan) return;
    setLoading(true);
    setReportError('');
    const notifyExport = beginExportNotice();
    try {
      const result = await exportPresentationToPPTX(presentationPlan, selectedTemplate);
      if (!result) return;
      notifyExport(result.savedPath, result.savedPath
        ? tr("reports:lLMReportStudio.pptxSavedTo", { value0: result.savedPath })
        : tr("reports:lLMReportStudio.pptxGeneratedDownloadStarted"));
    } catch (error) {
      console.error('Failed to export PPTX file', error);
      setReportError(error instanceof Error ? error.message : tr("reports:lLMReportStudio.couldNotExportPptxPleaseTryAgain"));
    } finally {
      setLoading(false);
    }
  };

  const handleClearGeneratedReport = () => {
    setGeneratedReport(null);
    setPresentationPlan(null);
    setReportResultView('markdown');
    setCopiedSuccess(false);
    setReportError('');
  };

  const handleCopyReportText = async () => {
    if (!generatedReport) return;
    try {
      await navigator.clipboard.writeText(generatedReport.rawMarkdown);
      setCopiedSuccess(true);
      window.setTimeout(() => setCopiedSuccess(false), 2200);
    } catch {
      setReportError(tr("reports:lLMReportStudio.couldNotCopyCheckClipboardPermissions"));
    }
  };

  const handleUploadCustomTemplate = async () => {
    setUploadError('');
    try {
      const parsed = JSON.parse(customJsonInput);
      if (!parsed.id || !parsed.name || !Array.isArray(parsed.slidesLayout)) {
        throw new Error(tr("reports:lLMReportStudio.templateRequiresIdNameAndSlideslayout"));
      }
      const newTemplate: PPTTemplate = {
        id: parsed.id,
        name: parsed.name,
        description: parsed.description || tr("reports:lLMReportStudio.customImportedPresentationTheme"),
        theme: 'custom',
        primaryColor: parsed.primaryColor || '#111827',
        secondaryColor: parsed.secondaryColor || '#475569',
        backgroundColor: parsed.backgroundColor || '#ffffff',
        textColor: parsed.textColor || '#111827',
        cardBgColor: parsed.cardBgColor || '#f8fafc',
        accentColor: parsed.accentColor || '#ea580c',
        fontFamily: parsed.fontFamily || 'Microsoft YaHei',
        slidesLayout: parsed.slidesLayout,
        isCustom: true,
      };
      await ApiService.addPPTTemplate(newTemplate);
      const templates = await ApiService.getPPTTemplates();
      setPptTemplates(templates);
      setSelectedTemplateId(newTemplate.id);
      setShowUploadModal(false);
      setCustomJsonInput('');
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : tr("reports:lLMReportStudio.invalidJson"));
    }
  };

  const changeReportType = (nextType: ReportType) => {
    const nextPreset = periodPreset || 'current';
    const nextRange = getReportDateRange(nextType, new Date(), nextPreset);
    setReportType(nextType);
    setPeriodPreset(nextPreset);
    setStartDate(nextRange.startDate);
    setEndDate(nextRange.endDate);
    setGeneratedReport(null);
    setPresentationPlan(null);
    setReportError('');
  };

  const changePeriodPreset = (nextPreset: ReportPeriodPreset) => {
    const nextRange = getReportDateRange(reportType, new Date(), nextPreset);
    setPeriodPreset(nextPreset);
    setStartDate(nextRange.startDate);
    setEndDate(nextRange.endDate);
    setGeneratedReport(null);
    setPresentationPlan(null);
    setReportError('');
  };

  return (
    <div className="report-studio flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-canvas lg:overflow-hidden">
      <header className="report-studio-hero flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-edge bg-surface px-5 py-3 lg:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-accent-text" />
            <h1 className="report-studio-title text-base font-semibold tracking-tight text-main">{tr("reports:lLMReportStudio.workReports")}</h1>
          </div>
          <p className="report-studio-desc mt-0.5 line-clamp-1 max-w-2xl text-xs text-sub">
            {tr("reports:lLMReportStudio.chooseAPeriodAndProjectReviewThe")}
          </p>
        </div>
        <div className="report-studio-tabs glass-segments flex shrink-0 items-center rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('report');
              setReportError('');
            }}
            aria-pressed={activeTab === 'report'}
            data-active={activeTab === 'report'}
            className="report-studio-tab flex items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{tr("reports:lLMReportStudio.workReports")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('ppt');
              setReportError('');
            }}
            aria-pressed={activeTab === 'ppt'}
            data-active={activeTab === 'ppt'}
            className="report-studio-tab flex items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors"
          >
            <Presentation className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{tr("reports:lLMReportStudio.presentation")}</span>
          </button>
        </div>
      </header>

      <div className="report-studio-grid grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 bg-canvas lg:grid-cols-[332px_minmax(0,1fr)] lg:gap-3.5 lg:overflow-hidden lg:p-3.5">
        {/* Left Controls Aside */}
        <aside className="report-studio-controls sidebar-scroll space-y-3.5 rounded-xl border border-edge bg-card p-4 shadow-soft lg:min-h-0 lg:overflow-y-auto">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-meta font-semibold text-sub">
              <Clock3 className="h-3.5 w-3.5 text-info" />
              <span className="truncate">{tr("reports:lLMReportStudio.reportPeriod")}</span>
            </label>
            <div className="grid grid-cols-3 gap-1">
              {REPORT_TYPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => changeReportType(item.id)}
                  aria-pressed={reportType === item.id}
                  data-active={reportType === item.id}
                  title={item.label}
                  className="report-studio-period flex min-w-0 items-center justify-center rounded px-1 text-center text-xs font-medium transition-colors"
                >
                  <span className="min-w-0">{item.label}</span>
                </button>
              ))}
            </div>
            <div className="mt-2.5">
              <label className="mb-1.5 flex items-center gap-1.5 text-meta font-semibold text-sub">
                <Activity className="h-3.5 w-3.5 text-info" />
                <span className="truncate">{tr("reports:lLMReportStudio.reportingPeriod")}</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  { id: 'current', label: tr("reports:lLMReportStudio.currentPeriod") },
                  { id: 'previous', label: tr("reports:lLMReportStudio.previousPeriod") },
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => changePeriodPreset(item.id)}
                    aria-pressed={periodPreset === item.id}
                    data-active={periodPreset === item.id}
                    title={item.label}
                    className="report-studio-period flex min-w-0 items-center justify-center rounded px-1.5 text-center text-xs font-medium transition-colors"
                  >
                    <span className="min-w-0">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-meta font-semibold text-sub">
              <FolderKanban className="h-3.5 w-3.5" />
              {tr("reports:lLMReportStudio.projectScope")}</label>
            <ThemeSelect
              ariaLabel={tr("reports:lLMReportStudio.filterReportTasksByProject")}
              value={selectedProjectId}
              onChange={(value) => {
                setSelectedProjectId(value);
                setGeneratedReport(null);
                setPresentationPlan(null);
              }}
              options={[
                { value: '', label: tr("reports:lLMReportStudio.allTasksRelatedToMe") },
                ...projects.filter((p) => !p.isArchived).map((project) => ({ value: project.id, label: project.name, tone: 'blue' as const })),
              ]}
            />
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 flex items-center gap-1 text-meta text-quiet">
                <CalendarDays className="h-3.5 w-3.5 text-info" />
                <span>{tr("reports:lLMReportStudio.startDate")}</span>
              </label>
              <ThemeDatePicker
                ariaLabel={tr("reports:lLMReportStudio.chooseStartDate")}
                value={startDate}
                onChange={(event) => {
                  setStartDate(event);
                  setPeriodPreset(null);
                  setGeneratedReport(null);
                  setPresentationPlan(null);
                }}
                placeholder={tr("reports:lLMReportStudio.startDate")}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-meta text-quiet">
                <CalendarDays className="h-3.5 w-3.5 text-info" />
                <span>{tr("reports:lLMReportStudio.endDate")}</span>
              </label>
              <ThemeDatePicker
                ariaLabel={tr("reports:lLMReportStudio.chooseEndDate")}
                value={endDate}
                onChange={(event) => {
                  setEndDate(event);
                  setPeriodPreset(null);
                  setGeneratedReport(null);
                  setPresentationPlan(null);
                }}
                placeholder={tr("reports:lLMReportStudio.endDate")}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2">
              <ThemeSelect
                ariaLabel={tr('reports:lLMReportStudio.periodTasksExportFormat')}
                value={exportFormat}
                onChange={(value) => setExportFormat(value === 'json' ? 'json' : 'csv')}
                options={[{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }]}
              />
              <button
                type="button"
                onClick={handleExportPeriodTasks}
                disabled={!periodTasks.length || exportingTasks}
                className="glass-action flex h-8 items-center justify-center gap-1.5 rounded border border-edge px-2.5 text-xs font-semibold text-main hover:bg-hover disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {tr('reports:lLMReportStudio.exportPeriodTasks')}
              </button>
            </div>
            <p className="text-caption text-quiet">{tr('reports:lLMReportStudio.periodTasksExportScope')}</p>
          </div>

          <section className="report-prompt-panel rounded-xl border p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <label htmlFor={promptId} className="report-prompt-title flex items-center gap-2 text-xs font-semibold">
                  <SlidersHorizontal className="report-prompt-icon h-3.5 w-3.5" />
                  <span>{activeTab === 'report' ? tr("reports:lLMReportStudio.reportInstructions") : tr("reports:lLMReportStudio.presentationInstructions")}</span>
                </label>
              </div>
              <button type="button" onClick={() => updateActivePrompt(null)} disabled={loading}
                className="report-prompt-reset flex shrink-0 items-center gap-1 text-caption transition-colors">
                <RotateCcw className="h-3 w-3 shrink-0" />
                {tr('reports:lLMReportStudio.restoreDefaultInstructions')}
              </button>
            </div>
            <p className="report-prompt-desc mt-1 text-caption leading-4" id={`${promptId}-help`}>
              {tr('reports:lLMReportStudio.promptSentAsWritten')}
            </p>
            <textarea id={promptId} ref={promptRef} name="prompt" rows={6} required readOnly={loading}
              value={activePrompt} maxLength={12000} onChange={(event) => updateActivePrompt(event.target.value)}
              aria-describedby={`${promptId}-help`}
              className="report-prompt-editor mt-2.5 w-full resize-y rounded-xl p-2.5 text-xs leading-relaxed outline-none transition-colors" />
            <p className="report-prompt-meta mt-1 text-caption tabular-nums">
              {tr('reports:lLMReportStudio.promptLength', { value0: activePrompt.length })}
            </p>
          </section>

          {activeTab === 'ppt' && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-meta font-semibold text-sub">
                  <Presentation className="h-3.5 w-3.5 text-feature" />
                  <span>{tr("reports:lLMReportStudio.presentationTheme")}</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowUploadModal(true)}
                  className="report-studio-accent-action flex items-center gap-1 text-caption"
                >
                  <Upload className="h-3 w-3" />
                  {tr("reports:lLMReportStudio.import")}</button>
              </div>
              <div className="space-y-1.5">
                {pptTemplates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(template.id);
                      setPresentationPlan(null);
                    }}
                    data-active={selectedTemplateId === template.id}
                    className="report-studio-template flex w-full items-center gap-3 rounded border border-edge bg-surface px-2.5 py-2 text-left transition-colors hover:border-subtle"
                  >
                    <span className="flex flex-shrink-0 items-center gap-1">
                      {[template.primaryColor, template.accentColor, template.backgroundColor].map((color) => (
                        <span key={color} className="h-3 w-3 border border-edge" style={{ backgroundColor: color }} />
                      ))}
                    </span>
                    <span className="min-w-0 flex-1 break-words text-xs text-sub">{BUILTIN_PPT_TEMPLATES.find((builtin) => builtin.id === template.id)?.name || template.name}</span>
                    {selectedTemplateId === template.id && <Check className="h-3.5 w-3.5 flex-shrink-0 text-info" />}
                    <span
                      role="button"
                      tabIndex={0}
                      title={tr("reports:lLMReportStudio.previewTheme")}
                      onClick={(event) => {
                        event.stopPropagation();
                        setPreviewTemplate(template);
                      }}
                      className="p-1 text-quiet hover:text-main"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

        </aside>

        {/* Right Canvas Main */}
        <main className="report-studio-canvas flex min-h-[560px] flex-col overflow-hidden rounded-2xl border border-edge/80 bg-canvas lg:min-h-0">
          {reportError && (
            <div className="flex items-start gap-2 border-b border-danger/30 bg-danger/10 px-5 py-2.5 text-xs leading-5 text-danger">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>{localizeMessage(reportError)}</span>
            </div>
          )}
          {activeTab === 'report' ? (
            generatedReport ? (
              /* Report has been generated: Show Markdown & Raw tasks tabs */
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-edge px-4 py-3 sm:px-5">
                  <div className="report-studio-tabs glass-tabs flex h-9 items-center rounded-md p-1" data-glass-host role="tablist" onKeyDown={handleGlassTabKeyDown} aria-label={tr("reports:lLMReportStudio.chooseReportView")}>
                    <UiGlassLens value={reportResultView} />
                    <button
                      type="button"
                      role="tab"
                      aria-selected={reportResultView === 'markdown'}
                      tabIndex={reportResultView === 'markdown' ? 0 : -1}
                      data-active={reportResultView === 'markdown'}
                      onClick={() => setReportResultView('markdown')}
                      className="report-studio-tab flex h-7 items-center gap-1.5 rounded px-3 text-xs font-medium transition-colors"
                    >
                      {reportResultView === 'markdown' && <span className="glass-tab-highlight" data-glass-highlight aria-hidden="true" />}
                      <span className="glass-tab-label flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        {tr("reports:lLMReportStudio.report")}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={reportResultView === 'tasks'}
                      tabIndex={reportResultView === 'tasks' ? 0 : -1}
                      data-active={reportResultView === 'tasks'}
                      onClick={() => setReportResultView('tasks')}
                      className="report-studio-tab flex h-7 items-center gap-1.5 rounded px-3 text-xs font-medium transition-colors"
                    >
                      {reportResultView === 'tasks' && <span className="glass-tab-highlight" data-glass-highlight aria-hidden="true" />}
                      <span className="glass-tab-label flex items-center gap-1.5">
                        <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{tr("reports:lLMReportStudio.sourceTasks")}{generatedReport.sourceTasks?.length ?? periodTasks.length})</span>
                      </span>
                    </button>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    {generatedReport.generationMode === 'fallback' && (
                      <span className="border border-warning/30 px-1.5 py-0.5 text-caption text-warning">{tr("reports:lLMReportStudio.factsMode")}</span>
                    )}
                    <button
                      type="button"
                      onClick={handleGenerateReport}
                      disabled={loading}
                      className="glass-action flex h-8 items-center justify-center gap-1.5 rounded border border-subtle bg-surface px-3 text-xs text-sub transition-colors hover:bg-hover disabled:opacity-50"
                      title={tr("reports:lLMReportStudio.regenerateTheReportFromTasksInThis")}
                    >
                      {loading ? (
                        <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5 text-info" />
                      )}
                      <span>{loading ? tr("reports:lLMReportStudio.generating") : tr("reports:lLMReportStudio.regenerate")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyReportText}
                      className="glass-action flex h-8 items-center justify-center gap-1.5 rounded border border-subtle bg-surface px-3 text-xs text-sub transition-colors hover:bg-hover"
                    >
                      {copiedSuccess ? <Check className="h-3.5 w-3.5 text-success" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                      {copiedSuccess ? tr("reports:lLMReportStudio.copied") : tr("reports:lLMReportStudio.copyMarkdown")}
                    </button>
                    <button
                      type="button"
                      onClick={handleClearGeneratedReport}
                      className="glass-action flex h-8 items-center justify-center gap-1.5 rounded border border-danger/30 bg-danger/10 px-3 text-xs text-danger transition-colors hover:border-danger/60 hover:bg-danger/20"
                      title={tr("reports:lLMReportStudio.clearTheReportAndReturnToThe")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {tr("reports:lLMReportStudio.clearReport")}</button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-visible bg-surface/40 lg:overflow-y-auto">
                  {reportResultView === 'markdown' ? (
                    <article
                      className="report-markdown markdown-body mx-auto max-w-4xl px-6 py-7 text-sm leading-7 text-sub sm:px-10 sm:py-9 [&_h1]:mb-5 [&_h1]:border-b [&_h1]:border-edge [&_h1]:pb-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-main [&_h2]:mb-2 [&_h2]:mt-7 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-main [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:font-semibold [&_h3]:text-main [&_p]:my-2 [&_strong]:font-semibold [&_strong]:text-main [&_blockquote]:my-4 [&_blockquote]:border-l-2 [&_blockquote]:border-info/50 [&_blockquote]:pl-4 [&_blockquote]:text-quiet [&_ul]:my-3 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_a]:text-info [&_a]:underline [&_a]:underline-offset-2"
                      dangerouslySetInnerHTML={{ __html: reportMarkdownHtml }}
                    />
                  ) : (
                    <ReportTaskList
                      tasks={generatedReport.sourceTasks ?? periodTasks}
                      projects={projects}
                      currentUser={currentUser}
                      title={tr("reports:lLMReportStudio.tasksUsedInThisReport")}
                      dateRangeLabel={`${startDate} ~ ${endDate}`}
                    />
                  )}
                </div>
              </div>
            ) : (
              /* Report not yet generated: Directly show real-time period task preview */
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-edge px-4 py-3 sm:px-5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 items-center gap-1.5 rounded-md bg-info/10 px-2 text-xs font-semibold text-info">
                      <ListChecks className="h-3.5 w-3.5" />
                      {tr("reports:lLMReportStudio.periodTaskPreview")}</span>
                    <span className="text-xs text-quiet">
                      {tr("reports:lLMReportStudio.matched")}<strong className="font-semibold text-main">{periodTasks.length}</strong> {tr("reports:lLMReportStudio.tasks")}</span>
                  </div>

                  <UiGlassButton
                    type="button"
                    onClick={handleGenerateReport}
                    disabled={loading || periodTasks.length === 0}
                    className="report-studio-primary flex h-8 items-center gap-1.5 rounded px-3.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loading ? (
                      <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{loading ? tr("reports:lLMReportStudio.analyzing") : tr("reports:lLMReportStudio.generateReport")}</span>
                  </UiGlassButton>
                </div>

                <div className="min-h-0 flex-1 overflow-visible bg-surface/40 lg:overflow-y-auto">
                  <ReportTaskList
                    tasks={periodTasks}
                    relevance={periodRelevance}
                    projects={projects}
                    currentUser={currentUser}
                    title={tr("reports:lLMReportStudio.tasksInThisPeriod")}
                    dateRangeLabel={`${startDate} ~ ${endDate}`}
                    emptyMessage={tr("reports:lLMReportStudio.noTasksInThisPeriod")}
                    emptyHint={tr("reports:lLMReportStudio.adjustThePeriodDatesOrProjectScope")}
                  />
                </div>
              </div>
            )
          ) : presentationPlan ? (
            /* PPT presentation plan generated */
            <PPTPresentationView
              presentationPlan={presentationPlan}
              loading={loading}
              hasSelectedTemplate={Boolean(selectedTemplate)}
              onBackToTasks={() => setPresentationPlan(null)}
              onExportPPT={handleExportPPT}
            />
          ) : (
            /* PPT not yet generated: Show evidence tasks preview directly */
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-edge px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 items-center gap-1.5 rounded-md bg-purple-500/10 px-2 text-xs font-semibold text-feature">
                    <Presentation className="h-3.5 w-3.5" />
                    {tr("reports:lLMReportStudio.presentationSourceTasks")}</span>
                  <span className="text-xs text-quiet">
                    {tr("reports:lLMReportStudio.matched")}<strong className="font-semibold text-main">{periodTasks.length}</strong> {tr("reports:lLMReportStudio.tasks")}</span>
                </div>

                <UiGlassButton
                  type="button"
                  onClick={handleGeneratePPT}
                  disabled={loading || periodTasks.length === 0}
                  className="report-studio-primary flex h-8 items-center gap-1.5 rounded px-3.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? (
                    <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin" />
                  ) : (
                    <Presentation className="h-3.5 w-3.5" />
                  )}
                  <span>{loading ? tr("reports:lLMReportStudio.planningSlides") : tr("reports:lLMReportStudio.generateSlidePlan")}</span>
                </UiGlassButton>
              </div>

              <div className="min-h-0 flex-1 overflow-visible bg-surface/40 lg:overflow-y-auto">
                <ReportTaskList
                  tasks={periodTasks}
                  relevance={periodRelevance}
                  projects={projects}
                  currentUser={currentUser}
                  title={tr("reports:lLMReportStudio.tasksSupportingThePresentation")}
                  dateRangeLabel={`${startDate} ~ ${endDate}`}
                  emptyMessage={tr("reports:lLMReportStudio.noTasksInThisPeriod")}
                  emptyHint={tr("reports:lLMReportStudio.adjustThePeriodDatesOrProjectScope2")}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      <PPTPreviewModal
        template={previewTemplate}
        onClose={() => setPreviewTemplate(null)}
      />

      <PPTUploadModal
        isOpen={showUploadModal}
        customJsonInput={customJsonInput}
        uploadError={uploadError}
        onJsonChange={setCustomJsonInput}
        onClose={() => setShowUploadModal(false)}
        onSubmit={handleUploadCustomTemplate}
      />
    </div>
  );
};
