/**
 * useAgentSession — State, streaming subscriptions, polling, model resolution, and RPC actions for AgentWorkspace.
 *
 * CALLING SPEC:
 *   const session = useAgentSession({ currentUser, workspaceId, initialConversationId, onActiveConversationChange, onClearComposer, settingsOpen });
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { tr } from '../../i18n';
import type { User } from '../../types';
import { coalesceRefresh, visiblePolling } from '../../utils/refresh';
import { getWorkspaceContext, sameWorkspace } from '../../utils/workspaceContext';
import type { AIAttachment } from './AIComposer';
import {
  AI,
  activeRun,
  aiError,
  modelKey,
  isChatConnection,
  parseModelKey,
  type AIEvent,
  type Artifact,
  type Bootstrap,
  type Conversation,
  type Message,
  type Root,
  type Run,
  type RunRequest,
  type View,
} from './aiClient';
import {
  getLastActiveAiConversationId,
  getSavedConversationConfig,
  inferConfigFromView,
  saveConversationConfig,
  saveLastActiveAiConversationId,
} from './aiConversationConfig';

const emptyBootstrap: Bootstrap = {
  schemaVersion: 2,
  catalog: { schemaVersion: 2, connections: [], defaults: {} },
  conversations: [],
  extensions: [],
  schedules: [],
  roots: [],
};

const uid = () => crypto.randomUUID();

interface UseAgentSessionOptions {
  currentUser: User;
  workspaceId?: string | null;
  initialConversationId?: string | null;
  onActiveConversationChange?: (conversationId: string | null) => void;
  onClearComposer: () => void;
  settingsOpen: boolean;
}

export function useAgentSession({
  currentUser,
  workspaceId,
  initialConversationId,
  onActiveConversationChange,
  onClearComposer,
  settingsOpen,
}: UseAgentSessionOptions) {
  const [data, setData] = useState<Bootstrap>(emptyBootstrap);
  const [extensionsLoaded, setExtensionsLoaded] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const [mode, setMode] = useState('chat');
  const [model, setModel] = useState('');
  const manuallySelectedModel = useRef('');
  const [skills, setSkills] = useState<string[]>([]);
  const [mcp, setMcp] = useState<string[]>([]);
  const [selectedRootIds, setRoots] = useState<string[]>([]);
  const [allowCreate, setAllowCreate] = useState(false);

  const [query, setQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<
    { conversation: Conversation; scope: 'title' | 'message'; snippet: string }[]
  >([]);
  const viewRef = useRef<View | null>(null);
  viewRef.current = view;
  const [error, setError] = useState('');
  const [toolTestRejectedModel, setToolTestRejectedModel] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const alive = useRef(true);
  const sending = useRef(false);
  const pending = useRef<RunRequest | null>(null);
  const loadCounter = useRef(0);

  const currentRun = view?.runs.find(activeRun);
  const busy = !!currentRun || submitting;
  const roots = useMemo(
    () => selectedRootIds.filter((id) => data.roots.some((root) => root.id === id)),
    [data.roots, selectedRootIds],
  );
  const needsRootGrant = !loading && mode === 'files' && selectedRootIds.length > 0 && roots.length === 0;

  const refreshList = useMemo(
    () =>
      coalesceRefresh(async () => {
        const conversations = await AI.call<Conversation[]>('conversations');
        if (alive.current) setData((d) => (
          d.conversations.length === conversations.length &&
          d.conversations.every((previous, index) =>
            previous.id === conversations[index].id && previous.revision === conversations[index].revision &&
            previous.updatedAt === conversations[index].updatedAt)
            ? d
            : { ...d, conversations }
        ));
      }),
    [],
  );

  const refreshView = useCallback(async (id: string, poll = false) => {
    const known = viewRef.current;
    const last = known?.runs[0];
    const counter = ++loadCounter.current;
    const next = await AI.call<View | null>(poll ? 'conversation.poll' : 'conversation.view', {
      id,
      ...(poll
        ? {
            knownRevision: known?.conversation.revision,
            knownRunId: last?.id ?? null,
            knownRunSeq: last?.seq ?? null,
          }
        : {}),
    });
    if (!next) return;
    if (!alive.current || counter !== loadCounter.current || activeIdRef.current !== id) return;

    const existingConfig = getSavedConversationConfig(id);
    if (!existingConfig) {
      const inferred = inferConfigFromView(next);
      saveConversationConfig(id, inferred);
      setMode(inferred.mode);
      if (inferred.model) setModel(inferred.model);
      setSkills(inferred.skills);
      setMcp(inferred.mcp);
      setRoots(inferred.roots);
    }

    setView((old) => {
      const running = old?.runs.find(activeRun);
      const incoming = next.runs.find((r) => r.id === running?.id);
      if (old?.conversation.id === id && running && incoming && running.seq > incoming.seq) return old;
      return next;
    });
  }, []);

  const onActiveConversationChangeRef = useRef(onActiveConversationChange);
  useEffect(() => {
    onActiveConversationChangeRef.current = onActiveConversationChange;
  });

  const select = useCallback(
    (id: string | null) => {
      const isSame = activeIdRef.current === id;
      activeIdRef.current = id;
      setActiveId(id);
      if (!isSame) manuallySelectedModel.current = '';
      saveLastActiveAiConversationId(id);
      if (!isSame) onActiveConversationChangeRef.current?.(id);
      setError('');
      if (id) {
        const savedConfig = getSavedConversationConfig(id);
        if (savedConfig) {
          setMode(savedConfig.mode);
          if (savedConfig.model) setModel(savedConfig.model);
          setSkills(savedConfig.skills);
          setMcp(savedConfig.mcp);
          setRoots(savedConfig.roots);
        }
        if (!isSame || !viewRef.current) {
          setView(null);
          void refreshView(id).catch((e) => setError(aiError(e)));
        }
      } else {
        setView(null);
      }
    },
    [refreshView],
  );

  const bootstrap = useCallback(
    async (targetConversationId?: string | null) => {
      const result = await AI.bootstrap();
      if (!alive.current) return;
      setData(result);
      setToolTestRejectedModel('');
      setExtensionsLoaded(true);
      setLoading(false);
      const targetId = targetConversationId ?? initialConversationId ?? getLastActiveAiConversationId();
      if (targetId && result.conversations.some((c) => c.id === targetId)) {
        if (activeIdRef.current !== targetId || !viewRef.current) select(targetId);
      }
    },
    [initialConversationId, select],
  );

  const onClearComposerRef = useRef(onClearComposer);
  onClearComposerRef.current = onClearComposer;

  useEffect(() => {
    alive.current = true;
    setExtensionsLoaded(false);
    setLoading(true);
    const targetId = initialConversationId ?? getLastActiveAiConversationId();
    select(targetId ?? null);
    setData(emptyBootstrap);
    onClearComposerRef.current();
    pending.current = null;
    void bootstrap(targetId ?? null).catch((e) => {
      if (alive.current) {
        setError(aiError(e));
        setLoading(false);
      }
    });
    return () => {
      alive.current = false;
      loadCounter.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, currentUser.id]);

  useEffect(() => {
    if (initialConversationId && initialConversationId !== activeIdRef.current) {
      select(initialConversationId);
    }
  }, [initialConversationId, select]);

  useEffect(() => {
    if (!extensionsLoaded) return;
    const enabledSkills = new Set(data.extensions.filter((e) => e.kind === 'skill' && e.enabled).map((e) => e.id));
    const enabledMcp = new Set(data.extensions.filter((e) => e.kind === 'mcp' && e.enabled).map((e) => e.id));
    setSkills((selected) => (selected.every((id) => enabledSkills.has(id)) ? selected : selected.filter((id) => enabledSkills.has(id))));
    setMcp((selected) => (selected.every((id) => enabledMcp.has(id)) ? selected : selected.filter((id) => enabledMcp.has(id))));
  }, [data.extensions, extensionsLoaded, skills, mcp]);

  const availableModels = useMemo(
    () => data.catalog.connections
      .filter((c) => isChatConnection(c) && c.enabled && c.bound)
      .flatMap((c) =>
        c.models
          .filter((m) => m.enabled && !m.missing)
          .map((m) => ({
            connectionId: c.id,
            modelEntryId: m.id,
            hasTools: m.capabilities.tools === true && m.capabilities.configRevision === c.configRevision,
          })),
      ),
    [data.catalog],
  );
  const selectedModel = availableModels.find(item => modelKey(item) === model);
  const needsToolTest = !loading && mode !== 'chat' && Boolean(
    selectedModel && (!selectedModel.hasTools || toolTestRejectedModel === model),
  );

  const changeMode = (nextMode: string) => {
    if (nextMode !== mode) manuallySelectedModel.current = '';
    setMode(nextMode);
  };
  const changeModel = (nextModel: string) => {
    manuallySelectedModel.current = nextModel;
    setModel(nextModel);
  };

  useEffect(() => {
    const purpose = mode === 'chat' ? 'chat' : 'agent';
    const verified = mode === 'chat' ? [] : availableModels.filter(item => item.hasTools);
    const available = verified.length ? verified : availableModels;
    const targetConvId = activeId ?? activeIdRef.current;
    const savedConfig = targetConvId ? getSavedConversationConfig(targetConvId) : null;
    const savedModelRef = savedConfig?.model ? parseModelKey(savedConfig.model) : null;
    const currentModelRef = model ? parseModelKey(model) : null;
    if (manuallySelectedModel.current === model && selectedModel) return;
    const chosen =
      [
        savedModelRef,
        view?.conversation.models[purpose],
        currentModelRef,
        data.catalog.defaults[purpose],
        data.catalog.defaults.chat,
        available[0],
      ].find((ref) => ref && available.some((item) => modelKey(item) === modelKey(ref))) ?? available[0];
    if (chosen) {
      const nextKey = modelKey(chosen);
      setModel((prev) => (prev === nextKey ? prev : nextKey));
    }
  }, [
    activeId,
    view?.conversation.id,
    view?.conversation.models.chat?.connectionId,
    view?.conversation.models.chat?.modelEntryId,
    view?.conversation.models.agent?.connectionId,
    view?.conversation.models.agent?.modelEntryId,
    mode,
    data.catalog.defaults,
    availableModels,
    selectedModel,
    model,
  ]);

  useEffect(() => {
    let off: (() => void) | undefined;
    let disposed = false;
    let frame: number | undefined;
    let textEvents: AIEvent[] = [];
    const flushText = () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      const events = textEvents;
      textEvents = [];
      const scope = getWorkspaceContext();
      if (!events.length || disposed || !alive.current || !scope) return;
      setView((old) => {
        if (!old || old.conversation.id !== activeIdRef.current) return old;
        const runsById = new Map(old.runs.map(run => [run.id, run]));
        const updates = new Map<string, { seq: number; chunks: string[] }>();
        for (const event of events) {
          if (event.conversationId !== old.conversation.id || event.workspaceId !== scope.workspaceId ||
            event.userId !== scope.userId || event.contextRevision !== scope.revision) continue;
          const run = runsById.get(event.runId);
          if (!run) continue;
          const update = updates.get(run.id);
          if (event.seq <= (update?.seq ?? run.seq)) continue;
          const chunks = update?.chunks ?? [];
          chunks.push(event.payload.text ?? '');
          updates.set(run.id, { seq: event.seq, chunks });
        }
        if (!updates.size) return old;
        const textByMessage = new Map<string, string>();
        const runs = old.runs.map(run => {
          const update = updates.get(run.id);
          if (!update) return run;
          textByMessage.set(run.assistantMessageId, update.chunks.join(''));
          return { ...run, seq: update.seq };
        });
        const messages = old.messages.map(message => {
          const text = textByMessage.get(message.id);
          return text ? { ...message, content: message.content + text } : message;
        });
        return { ...old, runs, messages };
      });
    };
    if (isTauri()) {
      void listen<AIEvent>('ai://event', (event) => {
        const e = event.payload;
        const scope = getWorkspaceContext();
        if (
          disposed || !scope ||
          scope.workspaceId !== e.workspaceId ||
          scope.userId !== e.userId ||
          scope.revision !== e.contextRevision ||
          !alive.current
        )
          return;
        if (e.conversationId === activeIdRef.current) {
          if (e.type === 'text.delta' && !e.payload.run) {
            textEvents.push(e);
            if (textEvents.length >= 128) flushText();
            else if (frame === undefined) frame = window.requestAnimationFrame(flushText);
            return;
          }
          // A run update or terminal snapshot may include the text already.
          flushText();
          setView((old) => {
            if (!old || old.conversation.id !== e.conversationId) return old;
            const existing = old.runs.find((r) => r.id === e.runId);
            if (existing && existing.seq >= e.seq) return old;
            if (e.payload.run && e.payload.message) {
              const run = e.payload.run;
              const message = e.payload.message;
              return {
                ...old,
                runs: [run, ...old.runs.filter((r) => r.id !== run.id)],
                messages: old.messages.some((m) => m.id === message.id)
                  ? old.messages.map((m) => (m.id === message.id ? message : m))
                  : [...old.messages, message],
              };
            }
            return old;
          });
          if (e.type === 'run.finished') void refreshView(e.conversationId).catch(() => {});
        }
        if (e.type === 'run.finished' || e.type === 'run.updated') void refreshList().catch(() => {});
      }).then((f) => {
        if (disposed) f();
        else off = f;
      });
    }
    const stopPolling = visiblePolling(async () => {
      await Promise.all([
        activeIdRef.current ? refreshView(activeIdRef.current, true) : Promise.resolve(),
        refreshList(),
      ]);
    }, 5000);
    return () => {
      disposed = true;
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      textEvents = [];
      off?.();
      stopPolling();
    };
  }, [refreshList, refreshView]);

  const previousSettings = useRef(false);
  useEffect(() => {
    if (previousSettings.current && !settingsOpen) {
      void bootstrap().catch((e) => {
        if (alive.current) setError(aiError(e));
      });
    }
    previousSettings.current = settingsOpen;
  }, [settingsOpen, bootstrap]);

  useEffect(() => {
    let disposed = false;
    if (!query.trim()) {
      setSearchMatches([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void AI.call<typeof searchMatches>('conversations.search', { query })
        .then((matches) => {
          if (!disposed) setSearchMatches(matches);
        })
        .catch((e) => {
          if (!disposed) setError(aiError(e));
        });
    }, 250);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [query, data.conversations]);

  const handle = useCallback(async (fn: () => Promise<void>) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError(aiError(e));
    }
  }, []);

  const create = useCallback(async () => {
    const conversation = await AI.call<Conversation>('conversation.create');
    await refreshList();
    saveConversationConfig(conversation.id, { mode, model, skills, mcp, roots });
    select(conversation.id);
    return conversation;
  }, [mcp, mode, model, refreshList, roots, select, skills]);

  const runSubmit = useCallback(
    async (opts: { inputValue?: RunRequest['input']; draftText?: string; draftAttachments?: AIAttachment[] }) => {
      if (sending.current || viewRef.current?.runs.some(activeRun)) return false;
      const { inputValue, draftText = '', draftAttachments = [] } = opts;
      if (!inputValue && !draftText.trim() && !draftAttachments.length && !pending.current) return false;
      if (needsRootGrant || (needsToolTest && !pending.current)) return false;
      sending.current = true;
      setSubmitting(true);
      setError('');
      const scope = getWorkspaceContext();
      try {
        let request = pending.current;
        if (!request) {
          let conv = viewRef.current?.conversation;
          if (!conv) conv = await create();
          const fresh = await AI.call<View>('conversation.view', { id: conv.id });
          const text = [
            draftText.trim(),
            ...draftAttachments.map((a) => `\n<attached_document name=${JSON.stringify(a.name)}>\n${a.text}\n</attached_document>`),
          ]
            .filter(Boolean)
            .join('\n');
          request = {
            clientRequestId: uid(),
            conversationId: conv.id,
            branchId: fresh.conversation.branchId,
            expectedHeadMessageId: fresh.conversation.headMessageId,
            expectedConversationVersion: fresh.conversation.revision,
            input: inputValue || { kind: 'new_message', clientMessageId: uid(), text },
            modelRef: parseModelKey(model),
            mode,
            skillIds: mode === 'chat' ? [] : skills,
            rootIds: mode === 'files' ? roots : [],
            mcpIds: mode === 'chat' ? [] : mcp,
          };
          pending.current = request;
        }
        const run = await AI.call<Run>('run.start', request);
        if (scope && !sameWorkspace(scope)) return false;
        pending.current = null;
        if (activeIdRef.current) saveConversationConfig(activeIdRef.current, { mode, model, skills, mcp, roots });
        activeIdRef.current = run.conversationId;
        setActiveId(run.conversationId);
        await refreshView(run.conversationId);
        await refreshList();
        return true;
      } catch (e) {
        if (alive.current && (!scope || sameWorkspace(scope))) {
          if (typeof e === 'object' && e && 'code' in e && e.code === 'CAPABILITY_REQUIRED') {
            const rejectedModel = pending.current?.modelRef;
            pending.current = null;
            setToolTestRejectedModel(rejectedModel ? modelKey(rejectedModel) : model);
          } else {
            if (typeof e === 'object' && e && 'code' in e && e.code === 'ROOT_NOT_AUTHORIZED') {
              pending.current = null;
              const currentRoots = await AI.call<Root[]>('roots').catch(() => null);
              if (!alive.current || (scope && !sameWorkspace(scope))) return false;
              if (currentRoots) {
                setData((d) => ({ ...d, roots: currentRoots }));
                return false;
              }
            }
            setError(aiError(e));
          }
        }
        return false;
      } finally {
        sending.current = false;
        if (alive.current) setSubmitting(false);
      }
    },
    [create, mcp, mode, model, needsRootGrant, needsToolTest, refreshList, refreshView, roots, skills],
  );

  const patch = useCallback(
    async (id: string, patchValue: unknown) => {
      const snapshot = await AI.call<View>('conversation.view', { id });
      await AI.call('conversation.patch', { id, revision: snapshot.conversation.revision, patch: patchValue });
      await refreshList();
      if (activeIdRef.current === id) await refreshView(id);
    },
    [refreshList, refreshView],
  );

  const artifactRoot = useCallback(
    async (artifact: Artifact) => {
      const path = await AI.call<string | null>('root.find', { path: artifact.path });
      const root =
        data.roots.find((r) => artifact.path.startsWith(r.path)) ||
        (path ? await AI.call<Root>('root.grant', { path, allowCreate: true }) : undefined);
      if (!root) throw Error(tr('ai:v2.rootRequired'));
      return root;
    },
    [data.roots],
  );

  const handleOpenArtifact = useCallback(
    async (artifact: Artifact) => {
      const root = await artifactRoot(artifact);
      await AI.call('file.open', { rootId: root.id, path: artifact.path });
    },
    [artifactRoot],
  );

  const handleRestoreArtifact = useCallback(
    async (run: Run, artifact: Artifact) => {
      const root = await artifactRoot(artifact);
      await AI.call('file.restore', { runId: run.id, rootId: root.id, artifact });
      setError(tr('ai:v2.restored'));
    },
    [artifactRoot],
  );

  const handleSaveEdit = useCallback(
    async (message: Message, newContent: string) => {
      if (!newContent || busy || needsToolTest) return;
      await handle(async () => {
        await AI.call('message.patch', {
          conversationId: viewRef.current?.conversation.id,
          id: message.id,
          content: newContent,
        });
        const userRun = viewRef.current?.runs.find((r) => r.userMessageId === message.id);
        await runSubmit({
          inputValue: userRun
            ? { kind: 'retry', runId: userRun.id, userMessageId: message.id }
            : { kind: 'new_message', clientMessageId: uid(), text: newContent },
        });
      });
    },
    [busy, handle, needsToolTest, runSubmit],
  );

  const handleGrantRoot = useCallback(
    () =>
      handle(async () => {
        const path = await open({ directory: true, title: tr('ai:v2.authorizeRoot') });
        if (!path || Array.isArray(path)) return;
        const root = await AI.call<Root>('root.grant', { path, allowCreate });
        setData((d) => ({ ...d, roots: [root, ...d.roots.filter((r) => r.id !== root.id)] }));
        setRoots((list) => {
          const next = [...list.filter((id) => id !== root.id && data.roots.some((item) => item.id === id)), root.id];
          if (activeIdRef.current) saveConversationConfig(activeIdRef.current, { roots: next });
          return next;
        });
      }),
    [allowCreate, data.roots, handle],
  );

  const handleRevokeRoot = useCallback(
    (rootId: string) =>
      handle(async () => {
        await AI.call('root.revoke', { id: rootId });
        setData((d) => ({ ...d, roots: d.roots.filter((r) => r.id !== rootId) }));
        setRoots((list) => {
          const next = list.filter((id) => id !== rootId);
          if (activeIdRef.current) saveConversationConfig(activeIdRef.current, { roots: next });
          return next;
        });
      }),
    [handle],
  );

  const handleCancelRun = useCallback(
    (run: Run) =>
      handle(async () => {
        await AI.call('run.cancel', { id: run.id });
        await refreshView(run.conversationId);
      }),
    [handle, refreshView],
  );

  return {
    data,
    view,
    activeId,
    activeIdRef,
    mode,
    changeMode,
    model,
    changeModel,
    skills,
    setSkills,
    mcp,
    setMcp,
    roots,
    setRoots,
    allowCreate,
    setAllowCreate,
    query,
    setQuery,
    searchMatches,
    error,
    needsToolTest,
    needsRootGrant,
    setError,
    loading,
    submitting,
    currentRun,
    busy,
    hasPendingRetry: Boolean(pending.current),
    clearPendingRetry: () => { pending.current = null; },
    refreshList,
    refreshView,
    select,
    handle,
    create,
    runSubmit,
    patch,
    handleOpenArtifact,
    handleRestoreArtifact,
    handleSaveEdit,
    handleGrantRoot,
    handleRevokeRoot,
    handleCancelRun,
  };
}
