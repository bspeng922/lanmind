import { UiGlassButton } from '../ui/UiGlassButton';
/**
 * ModelTestModal — 模型供应商连接与模型可用性测试弹窗（参考 Image 3）。
 *
 * CALLING SPEC:
 *   <ModelTestModal
 *     isOpen={boolean}
 *     onClose={() => void}
 *     connection={Connection}
 *     onTested?: () => void | Promise<void>
 *     onRemoveModels={(modelIds) => Promise<void>}
 *   />
 */

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Gauge,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { tr, useLocale } from "../../i18n";
import { isComposingKeyboardEvent } from "../../utils/keyboard";
import { AI, aiError, type Connection, type Model } from "./aiClient";
import { ThemeSelect, ThemeSelectOption } from "../ThemeSelect";

export interface ModelTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  connection: Connection;
  onTested?: () => void | Promise<void>;
  onRemoveModels: (modelIds: string[]) => Promise<void>;
}

interface TestItemResult {
  status: "idle" | "testing" | "success" | "error";
  latencyMs?: number;
  error?: string;
  streamed?: boolean;
}

export const ModelTestModal: React.FC<ModelTestModalProps> = ({
  isOpen,
  onClose,
  connection,
  onTested,
  onRemoveModels,
}) => {
  const { locale } = useLocale();
  const titleId = useId();
  const confirmationDialog = useRef<HTMLDialogElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const [endpointType, setEndpointType] = useState("auto");
  const [streamMode, setStreamMode] = useState(true);
  const [verifyTools, setVerifyTools] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [testResults, setTestResults] = useState<Record<string, TestItemResult>>({});
  const [isBatchTesting, setIsBatchTesting] = useState(false);
  const [confirmation, setConfirmation] = useState<{ models: Model[]; description: string } | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const [removalNotice, setRemovalNotice] = useState("");

  const models = useMemo(() => connection.models.filter((model) => model.enabled), [connection.models]);
  const failedModels = models.filter((model) => testResults[model.id]?.status === "error");
  const isTesting = models.some((model) => testResults[model.id]?.status === "testing");
  const actionsBusy = isBatchTesting || isTesting || isRemoving;

  const filteredModels = useMemo(() => {
    if (!searchQuery.trim()) return models;
    const q = searchQuery.trim().toLowerCase();
    return models.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.remoteModelId.toLowerCase().includes(q)
    );
  }, [models, searchQuery]);

  const endpointOptions: ThemeSelectOption[] = useMemo(
    () => [
      { value: "auto", label: tr("ai:testModal.endpointAuto"), tone: "blue" },
      { value: "chat", label: tr("ai:testModal.endpointChat"), tone: "slate" },
    ],
    [locale]
  );

  // 单个模型测试
  const runSingleTest = async (model: Model) => {
    const key = model.id || model.remoteModelId;
    setTestResults((prev) => ({
      ...prev,
      [key]: { status: "testing" },
    }));

    try {
      const res = await AI.call<{
        success: boolean;
        latencyMs: number;
        toolsVerified: boolean;
      }>("model.test", {
        modelRef: {
          connectionId: connection.id,
          modelEntryId: model.id || model.remoteModelId,
        },
        tools: verifyTools,
      });
      if (!res.success) throw new Error(tr("ai:testModal.requestFailed"));
      await onTested?.();

      setTestResults((prev) => ({
        ...prev,
        [key]: {
          status: "success",
          latencyMs: res.latencyMs,
          streamed: streamMode,
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [key]: {
          status: "error",
          error: aiError(err),
        },
      }));
    }
  };

  // 批量运行全部模型测试
  const runBatchTest = async () => {
    if (actionsBusy || filteredModels.length === 0) return;
    setIsBatchTesting(true);

    for (const m of filteredModels) {
      await runSingleTest(m);
    }

    setIsBatchTesting(false);
  };

  const removeModels = async (items: Model[]) => {
    if (actionsBusy || items.length === 0) return;
    setIsRemoving(true);
    setRemovalError("");
    setRemovalNotice("");
    try {
      await onRemoveModels(items.map((model) => model.id));
      setRemovalNotice(tr("ai:testModal.modelsRemoved", { count: items.length }));
      filterInput.current?.focus();
    } catch (error) {
      setRemovalError(aiError(error));
    } finally {
      setIsRemoving(false);
    }
  };

  const confirmRemoval = (items: Model[], description: string) => {
    if (actionsBusy || items.length === 0) return;
    if (typeof confirmationDialog.current?.showModal === "function") {
      setConfirmation({ models: items, description });
    } else if (window.confirm(description)) {
      void removeModels(items);
    }
  };

  useEffect(() => {
    const dialog = confirmationDialog.current;
    if (confirmation && dialog && !dialog.open) {
      dialog.returnValue = "";
      dialog.showModal();
    }
  }, [confirmation]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isComposingKeyboardEvent(event)) return;
      event.stopPropagation();
      if (confirmationDialog.current?.open) return;
      event.preventDefault();
      if (!isBatchTesting && !isRemoving) onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, isBatchTesting, isRemoving, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-60 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 animate-in fade-in duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      <div data-glass-surface="dialog" className="ui-dialog-fit relative flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-strong animate-in zoom-in-95 duration-200">
        {/* 顶部标题栏 */}
        <div className="flex shrink-0 items-center justify-between border-b border-edge px-6 py-4 bg-canvas/40">
          <div>
            <h3 id={titleId} className="text-sm font-bold text-main flex items-center gap-2">
              <Activity className="w-4 h-4 text-accent" />
              <span>{tr("ai:testModal.title", { name: connection.name })}</span>
            </h3>
            <p className="text-xs text-quiet mt-0.5 font-mono">{connection.baseUrl}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBatchTesting || isRemoving}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-sub hover:bg-hover hover:text-main transition-colors disabled:opacity-50"
            title={tr("ai:testModal.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="ui-dialog-body">
          {/* 测试配置表单区 */}
          <div className="border-b border-edge p-5 bg-canvas/20 space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="font-semibold text-sub block mb-1.5">{tr("ai:testModal.endpointType")}</label>
                <ThemeSelect
                  portal
                  value={endpointType}
                  options={endpointOptions}
                  onChange={(val) => setEndpointType(val)}
                  ariaLabel={tr("ai:testModal.endpointType")}
                />
                <span className="text-caption text-quiet mt-1 block">{tr("ai:testModal.endpointDesc")}</span>
              </div>

              <div>
                <label className="font-semibold text-sub block mb-1.5">{tr("ai:testModal.streamMode")}</label>
                <div className="flex items-center gap-2.5 h-8">
                  <input
                    type="checkbox"
                    id="streamModeToggle"
                    checked={streamMode}
                    onChange={(e) => setStreamMode(e.target.checked)}
                    className="h-4 w-4 rounded border-edge text-accent focus:ring-accent cursor-pointer"
                  />
                  <label htmlFor="streamModeToggle" className="cursor-pointer text-main font-medium select-none">
                    {streamMode ? tr("ai:testModal.streamEnabled") : tr("ai:testModal.streamDisabled")}
                  </label>
                </div>
                <span className="text-caption text-quiet block">{tr("ai:testModal.streamDesc")}</span>
              </div>

              <div>
                <label className="font-semibold text-sub block mb-1.5">{tr("ai:testModal.toolCalling")}</label>
                <div className="flex items-center gap-2.5 h-8">
                  <input
                    type="checkbox"
                    id="verifyToolsToggle"
                    checked={verifyTools}
                    onChange={(e) => setVerifyTools(e.target.checked)}
                    className="h-4 w-4 rounded border-edge text-accent focus:ring-accent cursor-pointer"
                  />
                  <label htmlFor="verifyToolsToggle" className="cursor-pointer text-main font-medium select-none">
                    {verifyTools ? tr("ai:testModal.toolVerifyFunctionCalling") : tr("ai:testModal.toolTextOnly")}
                  </label>
                </div>
                <span className="text-caption text-quiet block">{tr("ai:testModal.toolDesc")}</span>
              </div>
            </div>
          </div>

          {/* 渠道模型操作栏 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge px-5 py-3 bg-canvas/10">
            <div className="flex flex-wrap items-center gap-3">
              <UiGlassButton
                type="button"
                disabled={actionsBusy || filteredModels.length === 0}
                onClick={runBatchTest}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent/90 transition-colors disabled:opacity-50 shadow-soft"
              >
                {isBatchTesting ? (
                  <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                ) : (
                  <Gauge className="w-3.5 h-3.5" />
                )}
                <span>{isBatchTesting ? tr("ai:testModal.statusTesting") : tr("ai:testModal.testAll", { count: filteredModels.length })}</span>
              </UiGlassButton>
              {failedModels.length > 0 && (
                <button
                  type="button"
                  disabled={actionsBusy}
                  onClick={() => confirmRemoval(failedModels, tr("ai:testModal.removeFailedConfirm", { count: failedModels.length }))}
                  className="ui-button border border-danger/30 bg-danger/5 font-semibold text-danger hover:bg-danger/10 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {tr("ai:testModal.removeFailed", { count: failedModels.length })}
                </button>
              )}
              <span className="text-xs text-quiet">
                {tr("ai:testModal.passedRatio", {
                  passed: models.filter((model) => testResults[model.id]?.status === "success").length,
                  total: models.length,
                })}
              </span>
            </div>

            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-quiet" />
              <input
                ref={filterInput}
                type="text"
                aria-label={tr("ai:testModal.filterPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr("ai:testModal.filterPlaceholder")}
                className="w-full bg-canvas border border-edge rounded-xl pl-8 pr-3 py-1.5 text-xs text-main focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {removalError && <p role="alert" className="ai-v2-error mx-5 mt-3">{removalError}</p>}
          <div role="status" className={isRemoving || removalNotice ? "px-5 pt-2 text-xs text-sub" : "sr-only"}>
            {isRemoving ? tr("ai:v2.working") : removalNotice}
          </div>

          {/* 模型测试表格 */}
          <div className="p-4">
            <div className="rounded-xl border border-edge overflow-hidden bg-canvas/30">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-edge bg-canvas/60 text-quiet font-semibold">
                  <tr>
                    <th className="py-2.5 px-4 w-52">{tr("ai:testModal.colModel")}</th>
                    <th className="py-2.5 px-4 w-28">{tr("ai:testModal.colStatus")}</th>
                    <th className="py-2.5 px-4">{tr("ai:testModal.colResult")}</th>
                    <th className="py-2.5 px-4 text-right w-20">{tr("ai:testModal.colActions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge">
                  {filteredModels.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-quiet">
                        {tr("ai:testModal.noModels")}
                      </td>
                    </tr>
                  ) : (
                    filteredModels.map((m) => {
                      const key = m.id || m.remoteModelId;
                      const res = testResults[key] || { status: "idle" };
                      const name = m.displayName || m.remoteModelId;
                      const removeLabel = tr("ai:testModal.removeModel", { name });

                      return (
                        <tr key={key} className="hover:bg-hover/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-main truncate font-mono text-meta" title={m.remoteModelId}>
                              {name}
                            </div>
                            {m.displayName !== m.remoteModelId && (
                              <div className="text-caption text-quiet truncate font-mono">{m.remoteModelId}</div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {res.status === "idle" && (
                              <span className="text-quiet text-meta">{tr("ai:testModal.statusUntested")}</span>
                            )}
                            {res.status === "testing" && (
                              <span className="inline-flex items-center gap-1 text-info text-meta font-medium">
                                <Loader2 className="w-3 h-3 motion-safe:animate-spin" /> {tr("ai:testModal.statusTesting")}
                              </span>
                            )}
                            {res.status === "success" && (
                              <span className="inline-flex items-center gap-1 text-success text-meta font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> {tr("ai:testModal.statusSuccess")}
                              </span>
                            )}
                            {res.status === "error" && (
                              <span className="inline-flex items-center gap-1 text-danger text-meta font-semibold">
                                <AlertCircle className="w-3.5 h-3.5" /> {tr("ai:testModal.statusError")}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {res.status === "idle" && <span className="text-quiet">-</span>}
                            {res.status === "testing" && (
                              <span className="text-info text-meta">{tr("ai:testModal.testingProgress")}</span>
                            )}
                            {res.status === "success" && (
                              <div className="flex items-center gap-2 text-success font-mono text-meta">
                                <span>{tr("ai:testModal.latency", { latencyMs: res.latencyMs })}</span>
                                {res.streamed && (
                                  <span className="rounded bg-success/15 px-1.5 py-0.5 text-caption font-semibold">
                                    SSE
                                  </span>
                                )}
                              </div>
                            )}
                            {res.status === "error" && (
                              <span className="text-danger text-meta font-mono break-all line-clamp-2" title={res.error}>
                                {res.error || tr("ai:testModal.requestFailed")}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                disabled={res.status === "testing" || isBatchTesting || isRemoving}
                                onClick={() => runSingleTest(m)}
                                className="ui-icon-button rounded-lg border border-edge bg-surface text-sub hover:bg-hover hover:text-main disabled:opacity-40"
                                title={tr("ai:testModal.testSingle")}
                              >
                                {res.status === "testing" ? (
                                  <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
                                ) : res.status !== "idle" ? (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={actionsBusy}
                                onClick={() => confirmRemoval([m], tr("ai:testModal.removeModelConfirm", { name }))}
                                className="ui-icon-button rounded-lg border border-edge bg-surface text-danger hover:border-danger/30 hover:bg-danger/10 disabled:opacity-40"
                                title={removeLabel}
                                aria-label={removeLabel}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 底部信息与关闭栏 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-edge bg-canvas/40 px-6 py-3">
          <div className="text-xs text-quiet">
            {tr("ai:testModal.totalModels", { count: filteredModels.length })}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBatchTesting || isRemoving}
            className="glass-action rounded-xl border border-edge bg-surface px-5 py-2 text-xs font-semibold text-sub hover:bg-hover hover:text-main transition-colors disabled:opacity-50"
          >
            {tr("ai:testModal.close")}
          </button>
        </div>
      </div>
      <dialog data-glass-surface="dialog"
        ref={confirmationDialog}
        aria-labelledby={`${titleId}-remove`}
        aria-describedby={`${titleId}-remove-description`}
        onClose={(event) => {
          const remove = event.currentTarget.returnValue === "remove";
          setConfirmation(null);
          if (remove && confirmation) void removeModels(confirmation.models);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-edge bg-surface p-5 text-main shadow-strong overscroll-contain backdrop:bg-overlay backdrop:backdrop-blur-sm backdrop:overflow-hidden backdrop:overscroll-contain"
      >
        <h1 id={`${titleId}-remove`} className="text-sm font-semibold">{tr("ai:testModal.removeModelsTitle")}</h1>
        <p id={`${titleId}-remove-description`} className="mt-2 break-words text-xs leading-relaxed text-sub">{confirmation?.description}</p>
        <form method="dialog" className="mt-4 flex justify-end gap-2">
          <button type="submit" value="cancel" autoFocus className="ui-button border border-edge bg-surface text-main hover:bg-hover">{tr("ai:v2.cancel")}</button>
          <UiGlassButton type="submit" value="remove" className="ui-button bg-danger-solid font-semibold text-on-solid hover:brightness-110">{tr("ai:v2.confirmDelete")}</UiGlassButton>
        </form>
      </dialog>
    </div>,
    document.body
  );
};
