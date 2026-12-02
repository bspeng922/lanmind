import React from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { AgentWorkspace } from "../../src/components/ai/AgentWorkspace";
import { ModelSettingsPanel } from "../../src/components/ai/ModelSettingsPanel";
import { TaskModal } from "../../src/components/TaskModal";
import {
  AI,
  type Bootstrap,
  type AIEvent,
  type Conversation,
  type Message,
  type Run,
  type RunRequest,
  type View,
  type Connection,
  type Model,
  type ModelRef,
  type Extension,
  type Schedule,
} from "../../src/components/ai/aiClient";
import type { Task, TaskAttachment, User } from "../../src/types";
import { getWorkspaceContext, setWorkspaceContext, type WorkspaceContext } from "../../src/utils/workspaceContext";

// Browser UI fixture only. Protocol, files and SQLite are tested in Rust.
let initialized = false;
export const state = {
  data: null as Bootstrap | null,
  views: new Map<string, View>(),
  all: new Map<string, Message[]>(),
  requests: [] as RunRequest[],
  conversions: [] as { type: 'task' | 'wiki'; title: string | undefined; content: string | undefined }[],
  convertedTask: null as Pick<Task, 'title' | 'description' | 'attachments'> | null,
  failImageRead: false,
  connectionRequests: [] as { action: string; payload: Record<string, unknown> }[],
  modelTestFailures: [] as string[],
  deferConnectionAction: null as "connection.save" | "connection.discover" | null,
  releaseConnectionAction: null as ((error?: string) => void) | null,
  decisions: [] as { answer: string }[],
  failDecision: false,
  writes: 0,
  serial: 0,
};
const id = (prefix: string) => `${prefix}-${++state.serial}`;
const now = () => new Date().toISOString();
function connection(id: string, name: string, baseUrl: string): Connection {
  return {
    id,
    name,
    providerType: id === "local" ? "ollama" : "vllm",
    baseUrl,
    enabled: true,
    bound: true,
    revision: 1,
    configRevision: 1,
    hasCredential: false,
    referenceCount: 1,
    parameters: {},
    models: [
      {
        id: `${id}-model`,
        remoteModelId: "same-model",
        displayName: "Same model",
        enabled: true,
        missing: false,
        parameters: {},
        capabilities: { tools: true, streaming: true, configRevision: 1 },
      },
    ],
  };
}
export function initializeAIFixture(isolationUser?: string) {
  if (initialized) return;
  initialized = true;
  const connections = [
    connection("local", "Local Ollama", "http://127.0.0.1:11434/v1"),
    connection("gpu", "GPU vLLM", "http://127.0.0.1:8000/v1"),
  ];
  state.data = {
    schemaVersion: 2,
    catalog: {
      schemaVersion: 2,
      connections,
      defaults: {
        chat: { connectionId: "local", modelEntryId: "local-model" },
        agent: { connectionId: "gpu", modelEntryId: "gpu-model" },
      },
    },
    conversations: [],
    extensions: [
      {
        id: "planner",
        name: "Workspace planner",
        description: "Offline planning skill",
        kind: "skill",
        enabled: true,
        revision: 1,
        hasCredential: false,
        config: {
          body: "Read tasks and cite their IDs.",
          version: "version-one",
          files: {},
          builtin: true,
        },
      },
    ],
    schedules: [],
    roots: [],
  };
  const data = state.data;
  const extensionSecrets = new Map<string, { token?: string; env?: Record<string, string> }>();
  const sync = (view: View) => {
    view.conversation.messageCount = view.messages.length;
    data.conversations = [
      view.conversation,
      ...data.conversations.filter((c) => c.id !== view.conversation.id),
    ];
  };
  const chain = (view: View) => {
    const all = state.all.get(view.conversation.id)!;
    const messages: Message[] = [];
    let head = view.conversation.headMessageId;
    while (head) {
      const message = all.find((m) => m.id === head);
      if (!message) break;
      messages.unshift(message);
      head = message.parentMessageId;
    }
    view.messages = messages;
    view.alternatives = all.filter((m) => m.role === "assistant");
    sync(view);
  };
  const finish = (view: View, run: Run, text: string, status = "completed") => {
    if (!["running", "waiting_approval", "waiting_input"].includes(run.status)) return;
    run.status = status;
    run.seq++;
    const message = state.all
      .get(run.conversationId)!
      .find((m) => m.id === run.assistantMessageId)!;
    message.content = text;
    message.status = status;
    chain(view);
  };
  const requireModel = (reference: ModelRef) => {
    const connection = data.catalog.connections.find((item) => item.id === reference.connectionId);
    if (!connection?.enabled || !connection.bound) {
      throw Error("连接已停用或未绑定当前工作区，请重新选择");
    }
    if (!connection.models.some((model) => model.id === reference.modelEntryId && model.enabled)) {
      throw Error("模型已停用或未绑定当前工作区，请重新选择");
    }
  };
  const handleAction = async <T,>(action: string, payload: unknown = {}): Promise<T> => {
    const p = payload as Record<string, any>;
    if (action.startsWith("connection.")) {
      state.connectionRequests.push({ action, payload: structuredClone(p) });
      if (action === state.deferConnectionAction) {
        await new Promise<void>((resolve, reject) => {
          state.releaseConnectionAction = (error) => {
            state.deferConnectionAction = null;
            state.releaseConnectionAction = null;
            if (error) reject(Error(error));
            else resolve();
          };
        });
      }
    }
    let result: unknown;
    switch (action) {
      case "bootstrap":
        result = data;
        break;
      case "catalog":
        result = data.catalog;
        break;
      case "conversations":
        result = data.conversations;
        break;
      case "extensions":
        result = data.extensions;
        break;
      case "schedules":
        result = data.schedules;
        break;
      case "roots":
        result = data.roots;
        break;
      case "root.grant": {
        const root = { id: id("root"), path: p.path, allowCreate: p.allowCreate, expires: "app_exit" };
        data.roots.push(root);
        result = root;
        break;
      }
      case "conversation.create": {
        const conv: Conversation = {
          id: id("conv"),
          title: "",
          titleLocked: false,
          pinned: false,
          createdAt: now(),
          updatedAt: now(),
          messageCount: 0,
          revision: 1,
          branchId: id("branch"),
          headMessageId: null,
          models: {},
        };
        const view: View = {
          conversation: conv,
          messages: [],
          alternatives: [],
          runs: [],
        };
        state.views.set(conv.id, view);
        state.all.set(conv.id, []);
        sync(view);
        result = conv;
        break;
      }
      case "conversation.view":
        result = state.views.get(p.id);
        break;
      case "image.read":
        if (state.failImageRead || p.id !== "image-fixture") throw Error("Image not found");
        result = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        break;
      case "conversation.poll": {
        const v = state.views.get(p.id)!;
        const last = v.runs[0];
        result =
          v.conversation.revision === p.knownRevision &&
          (last?.id ?? null) === p.knownRunId &&
          (last?.seq ?? null) === p.knownRunSeq
            ? null
            : v;
        break;
      }
      case "conversations.search":
        result = data.conversations
          .filter(
            (c) =>
              c.title.toLowerCase().includes(p.query.toLowerCase()) ||
              state.all
                .get(c.id)
                ?.some((m) =>
                  m.content.toLowerCase().includes(p.query.toLowerCase()),
                ),
          )
          .map((conversation) => ({
            conversation,
            scope: "title",
            snippet: "",
          }));
        break;
      case "conversation.patch": {
        const view = state.views.get(p.id)!;
        Object.assign(view.conversation, p.patch);
        if (p.patch.headMessageId) {
          view.conversation.branchId = state.all
            .get(p.id)!
            .find((m) => m.id === p.patch.headMessageId)!.branchId;
          chain(view);
        }
        view.conversation.revision++;
        sync(view);
        result = view.conversation;
        break;
      }
      case "conversation.delete":
        data.conversations = data.conversations.filter((c) => c.id !== p.id);
        state.views.delete(p.id);
        state.all.delete(p.id);
        result = null;
        break;
      case "run.start": {
        const request = payload as RunRequest;
        const old = state.requests.find(
          (r) => r.clientRequestId === request.clientRequestId,
        );
        const view = state.views.get(request.conversationId)!;
        if (old) {
          result = view.runs.find(
            (r) =>
              (r as Run & { clientRequestId: string }).clientRequestId ===
              request.clientRequestId,
          );
          break;
        }
        if (request.mode !== "chat" && request.modelRef) {
          const connection = data.catalog.connections.find(item => item.id === request.modelRef?.connectionId);
          const model = connection?.models.find(item => item.id === request.modelRef?.modelEntryId);
          if (!model?.capabilities.tools || model.capabilities.configRevision !== connection?.configRevision) {
            throw { code: "CAPABILITY_REQUIRED", message: "请先在模型设置中通过工具调用测试" };
          }
        }
        if (request.rootIds.some((id) => !data.roots.some((root) => root.id === id))) {
          throw { code: "ROOT_NOT_AUTHORIZED", message: "The folder grant has expired" };
        }
        state.requests.push(request);
        const all = state.all.get(request.conversationId)!;
        const runId = id("run");
        let user: Message;
        if (request.input.kind === "retry") {
          const userId = request.input.userMessageId;
          user = all.find((m) => m.id === userId)!;
          view.conversation.branchId = id("branch");
        } else {
          const text =
            request.input.kind === "new_message"
              ? request.input.text
              : "Continue";
          user = {
            id: id("message"),
            role: "user",
            content: text,
            createdAt: now(),
            branchId: view.conversation.branchId,
            parentMessageId: view.conversation.headMessageId,
            runId,
            userMessageId: null,
            status: "completed",
          };
          all.push(user);
        }
        const ref = request.modelRef || data.catalog.defaults.chat;
        const c = data.catalog.connections.find(
          (c) => c.id === ref.connectionId,
        )!;
        const message: Message = {
          id: id("message"),
          role: "assistant",
          content: "",
          createdAt: now(),
          branchId: view.conversation.branchId,
          parentMessageId: user.id,
          runId,
          userMessageId: user.id,
          status: "running",
          modelLabel: `Same model · ${c.name}`,
        };
        all.push(message);
        const run: Run & { clientRequestId: string } = {
          id: runId,
          clientRequestId: request.clientRequestId,
          conversationId: request.conversationId,
          userMessageId: user.id,
          assistantMessageId: message.id,
          branchId: view.conversation.branchId,
          modelRef: ref,
          modelLabel: message.modelLabel!,
          mode: request.mode,
          status: "running",
          seq: 1,
          toolCalls: [],
          artifacts: [],
          finishReason: "stop",
          usage: user.content.includes('report token usage') ? { inputTokens: 1234, outputTokens: 57, cachedInputTokens: 0 } : undefined,
        };
        view.runs.unshift(run);
        view.conversation.headMessageId = message.id;
        view.conversation.revision++;
        view.conversation.title ||= user.content.slice(0, 40);
        view.conversation.models[request.mode === "chat" ? "chat" : "agent"] =
          ref;
        chain(view);
        result = run;
        const requestedWrite = workspaceWrites.find(f => user.content.toLowerCase().includes(f.prompt));
        const requestedRead = workspaceReads.find(f => user.content.toLowerCase().includes(f.prompt));
        if (user.content === "Draw a mountain" && request.input.kind === "new_message") {
          window.setTimeout(() => {
            message.images = [{ id: "image-fixture", mimeType: "image/png", width: 1, height: 1, description: "Mountain" }];
            finish(view, run, "");
          }, 100);
        } else if ((user.content.startsWith('clarify ') || user.content.includes('请排查') || user.content.includes('排期调整建议')) && request.input.kind === 'new_message') {
          const legacy = user.content === 'clarify legacy';
          const inline = user.content === 'clarify dsml';
          const multipleInline = user.content === 'clarify dsml multiple';
          const both = user.content === 'clarify both';
          const question = legacy ? legacyQuestion : choiceQuestion.question;
          const dsml = `请先确认要修改的内容。\n\n<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="ask_user">\n<｜｜DSML｜｜ parameter name="question" string="true">${legacyQuestion}</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>`;
          if (multipleInline) {
            const secondCall = '<｜｜DSML｜｜ invoke name="ask_user">\n<｜｜DSML｜｜ parameter name="question" string="true">交付日期希望安排在哪一天？</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>';
            window.setTimeout(() => finish(view, run, dsml.replace('</｜｜DSML｜｜ calls>', `${secondCall}\n</｜｜DSML｜｜ calls>`)), 100);
          } else if (inline) window.setTimeout(() => finish(view, run, dsml), 100);
          else {
            run.status = 'waiting_input';
            run.toolCalls = [{ id: 'question-call', name: 'ask_user', arguments: legacy || both ? { question: legacyQuestion } : choiceQuestion, status: 'waiting_input', approvalId: 'question-approval', summary: 'Ask user', result: { question: both ? legacyQuestion : question } }];
            if (both) message.content = dsml;
          }
        } else if (request.mode !== 'chat' && request.input.kind === 'new_message' && requestedWrite) {
          run.status = 'waiting_approval';
          run.toolCalls = [{ id: 'business-call', name: requestedWrite.name, arguments: {}, status: 'waiting_approval', approvalId: 'business-approval', summary: requestedWrite.name, preview: requestedWrite.preview, result: requestedWrite.preview }];
        } else if (request.mode !== 'chat' && requestedRead) {
          run.toolCalls = [{ id: 'business-read', name: requestedRead.name, arguments: {}, status: 'completed', approvalId: null, summary: requestedRead.name, result: requestedRead.result }];
          window.setTimeout(() => finish(view, run, 'Workspace result.'), 100);
        } else if (
          user.content.toLowerCase().includes("create task") &&
          request.mode !== "chat" &&
          request.input.kind === "new_message"
        ) {
          run.status = "waiting_approval";
          run.toolCalls = [
            {
              id: "call1",
              name: "create_task",
              arguments: { title: "Review plan" },
              status: "waiting_approval",
              approvalId: "approval1",
              summary: "Create task",
              preview: { before: null, after: { title: 'Review plan', projectId: null, assigneeId: 'fixture-user', stateName: 'Todo', priority: 'P4', dueDate: '2026-10-19' }, labels: { users: [{ id: 'fixture-user', name: 'Alex' }] } },
              result: {
                tool: "create_task",
                arguments: { title: "Review plan" },
              },
            },
          ];
        } else if (!user.content.toLowerCase().includes("wait"))
          window.setTimeout(
            () =>
              finish(
                view,
                run,
                `Answer ${view.runs.length}: code 42. ${user.content}`,
              ),
            100,
          );
        break;
      }
      case "run.cancel": {
        const view = [...state.views.values()].find((v) =>
          v.runs.some((r) => r.id === p.id),
        )!;
        const run = view.runs.find((r) => r.id === p.id)!;
        finish(view, run, "", "cancelled");
        result = null;
        break;
      }
      case "run.decide": {
        const view = [...state.views.values()].find((v) =>
          v.runs.some((r) => r.id === p.id),
        )!;
        const run = view.runs.find((r) => r.id === p.id)!;
        if (run.status === 'waiting_input') {
          if (state.failDecision) throw Error('Fixture answer failed');
          state.decisions.push(p.decision);
          run.toolCalls[0].status = 'completed';
          run.toolCalls[0].result = { answer: p.decision.answer };
          finish(view, run, '已收到你的选择，接下来会生成变更预览。');
          result = null;
          break;
        }
        if (run.status !== "waiting_approval") throw Error("Approval expired");
        const approved = p.decision.approved === true;
        if (approved) state.writes++;
        run.toolCalls[0].status = approved ? "completed" : "failed";
        const fixture = workspaceWrites.find(f => f.name === run.toolCalls[0].name);
        run.toolCalls[0].result = approved ? fixture?.result ?? { task: fixtureTask } : { error: 'Operation rejected.' };
        finish(view, run, approved ? "Task created." : "Operation rejected.");
        result = null;
        break;
      }
      case "connection.save": {
        const c = data.catalog.connections.find((c) => c.id === p.id);
        if (c && c.revision !== p.expectedRevision)
          throw Error("CONFIG_CONFLICT");
        const models = (p.models as Model[]).map((model) => ({
          ...model,
          id: c?.models.find((item) => item.remoteModelId === model.remoteModelId)?.id ?? id("model"),
        }));
        const submitted = new Set(models.map((model) => model.remoteModelId));
        const removed = c?.models.filter((model) => !submitted.has(model.remoteModelId)) ?? [];
        const saved = {
          ...p,
          id: p.id || id("connection"),
          models: [...models, ...removed.map((model) => ({ ...model, enabled: false }))],
          revision: (c?.revision || 0) + 1,
          configRevision: (c?.configRevision || 0) + 1,
          hasCredential:
            p.credentialChange.action === "replace" ||
            (p.credentialChange.action === "keep" && !!c?.hasCredential),
          referenceCount: 1,
        } as Connection;
        delete (saved as any).credentialChange;
        data.catalog.connections = [
          ...data.catalog.connections.filter((c) => c.id !== saved.id),
          saved,
        ];
        result = saved;
        break;
      }
      case "connection.discover":
        result = ["same-model", "another-model"];
        break;
      case "connection.delete":
        data.catalog.connections = data.catalog.connections.filter(
          (c) => c.id !== p.id,
        );
        result = null;
        break;
      case "default.set":
        data.catalog.defaults[p.purpose] = p.modelRef;
        result = null;
        break;
      case "model.test":
        requireModel(p.modelRef);
        if (state.modelTestFailures.includes(p.modelRef.modelEntryId)) throw Error("Test endpoint failed");
        result = { success: true, latencyMs: 12 };
        break;
      case "extension.save": {
        const extensionId = p.id || id("mcp");
        const secret = { ...extensionSecrets.get(extensionId) };
        const { env, ...config } = p.config;
        if (p.credentialChange?.action === "replace") secret.token = p.credentialChange.value;
        if (p.credentialChange?.action === "clear") delete secret.token;
        if (env !== undefined) {
          secret.env = env;
          config.environmentKeys = Object.keys(env);
        }
        extensionSecrets.set(extensionId, secret);
        const saved: Extension = {
          id: extensionId,
          name: p.name,
          kind: p.kind,
          description: p.description,
          config,
          enabled: p.enabled,
          revision: (p.expectedRevision || 0) + 1,
          hasCredential: !!secret.token || secret.env !== undefined,
        };
        data.extensions = [
          ...data.extensions.filter((e) => e.id !== saved.id),
          saved,
        ];
        result = saved;
        break;
      }
      case "extension.delete":
        data.extensions = data.extensions.filter((e) => e.id !== p.id);
        result = null;
        break;
      case "mcp.discover":
        result = [
          {
            name: "echo",
            description: "Read back supplied text",
            inputSchema: { type: "object" },
          },
        ];
        break;
      case "schedule.save": {
        if (p.enabled) requireModel(p.modelRef);
        const saved: Schedule = {
          ...p,
          id: p.id || id("schedule"),
          revision: (p.revision || 0) + 1,
        } as Schedule;
        data.schedules = [
          ...data.schedules.filter((s) => s.id !== saved.id),
          saved,
        ];
        result = saved;
        break;
      }
      case "schedule.delete":
        data.schedules = data.schedules.filter((s) => s.id !== p.id);
        result = null;
        break;
      case "document.extract":
        result = atob(p.data);
        break;
      default:
        throw Error(`Unhandled AI fixture action: ${action}`);
    }
    return structuredClone(result) as T;
  };
  if (isolationUser) {
    mockIPC((command, args) => {
      if (command === "get_workspace_context") return getWorkspaceContext();
      if (command !== "ai_api") return null;
      const { action, payload, workspaceContext } = args as {
        action: string;
        payload: unknown;
        workspaceContext: WorkspaceContext;
      };
      if (workspaceContext.workspaceId === "A" && workspaceContext.userId === isolationUser) {
        return handleAction(action, payload);
      }
      if (action === "bootstrap") return structuredClone({ ...data, conversations: [] });
      if (action === "conversations") return [];
      throw Error("Unexpected AI request outside the original workspace and user");
    }, { shouldMockEvents: true });
    Object.defineProperty(window, "isTauri", { value: true, configurable: true });
  } else {
    AI.call = handleAction;
    AI.bootstrap = () => handleAction("bootstrap");
  }
  (window as any).__aiFixture = state;
}

export function AIWorkspaceIsolationFixture({ user }: { user: User }) {
  const [scope, setScope] = React.useState(() => {
    initializeAIFixture(user.id);
    const initial = { workspaceId: "A", userId: user.id, revision: 1 };
    setWorkspaceContext(initial);
    return initial;
  });
  const firstScope = React.useRef(scope);
  const switchTo = (workspaceId: string, userId = user.id) => {
    const next = { workspaceId, userId, revision: scope.revision + 1 };
    setWorkspaceContext(next);
    setScope(next);
  };
  const sendDelta = async (eventScope: WorkspaceContext, text: string) => {
    const run = [...state.views.values()].find(view => view.runs.length)?.runs[0];
    if (!run) throw Error("Expected a running conversation");
    await emit<AIEvent>("ai://event", {
      schemaVersion: 2,
      workspaceId: eventScope.workspaceId,
      userId: eventScope.userId,
      contextRevision: eventScope.revision,
      conversationId: run.conversationId,
      runId: run.id,
      seq: run.seq + 1,
      type: "text.delta",
      payload: { text },
    });
  };
  return (
    <div className="flex h-screen flex-col">
      <nav>
        <button onClick={() => switchTo("A")}>Workspace A</button>
        <button onClick={() => switchTo("B")}>Workspace B</button>
        <button onClick={() => switchTo("A", "bob")}>User Bob in A</button>
        <button onClick={() => void sendDelta(firstScope.current, "Late reply from A")}>Finish old stream</button>
        <button onClick={() => void sendDelta(scope, "Current reply from A")}>Send current delta</button>
      </nav>
      <div className="min-h-0 flex-1">
        <AgentWorkspace
          key={`${scope.workspaceId}:${scope.userId}`}
          workspaceId={scope.workspaceId}
          currentUser={{ ...user, id: scope.userId }}
          tasks={[]}
          projects={[]}
        />
      </div>
    </div>
  );
}
export const AIFixture: React.FC<{ user: User }> = ({ user }) => {
  initializeAIFixture();
  if (!getWorkspaceContext()) setWorkspaceContext({ workspaceId: 'fixture-ai', userId: user.id, revision: 1 });
  const [taskDraft, setTaskDraft] = React.useState<{ title: string; content: string; attachments: TaskAttachment[] } | null>(null);
  return (
    <div className="h-screen relative">
      <AgentWorkspace
        tasks={[]}
        projects={[]}
        currentUser={user}
        workspaceId="fixture-ai"
        onOpenCreateTask={(title, content, attachments) => {
          state.conversions.push({ type: 'task', title, content });
          if (attachments.length) setTaskDraft({ title, content, attachments });
        }}
        onOpenCreateWiki={(content, title) => { state.conversions.push({ type: 'wiki', title, content }); }}
      />
      {taskDraft && <TaskModal
        isOpen projects={[]} users={[user]} tasks={[]} currentUser={user}
        initialTitle={taskDraft.title} initialDescription={taskDraft.content} initialAttachments={taskDraft.attachments}
        onClose={() => setTaskDraft(null)} onSaveTask={async (task) => { state.convertedTask = task; }}
      />}
      {/* Test helper button for automated test suites */}
      <button
        type="button"
        className="fixed bottom-2 right-2 z-50 text-xs px-2 py-1 bg-surface border border-edge rounded opacity-10 hover:opacity-100"
        aria-label="Models and Agent settings"
        onClick={() => window.dispatchEvent(new CustomEvent("lanmind-open-ai-settings"))}
      >
        Models and Agent settings
      </button>
    </div>
  );
};

const fixtureTask = { id: 'business-task', identifier: 'LAN-42', title: 'Review plan', stateName: 'In Progress', priority: 'P2', dueDate: '2026-10-19', assigneeId: 'fixture-user' };
const legacyQuestion = '你指的是下面哪一项改动？（可多选）\n\n调整优先级\n建议：把「wiki导出功能异常」从 P4 提到 P1，图片粘贴任务提到 P2。\n\n把「wiki导出功能异常」并入 LanMind 项目\n该任务目前是个人任务，并入后与项目内 6 项统一管理。\n\n处理逾期子任务\n选择「顺延截止日期」还是「关闭/归档」？\n\n另外确认：P1 是最紧急的优先级吗？';
const choiceQuestion = {
  question: '「改一下」涉及以下几项调整，请选择你希望修改的内容。',
  questions: [
    { question: '你希望进行哪些改动？', multiple: true, options: [
      { label: '调整优先级', description: '「wiki导出功能异常」从 P4 提到 P1，图片粘贴任务提到 P2，其余保持 P4。' },
      { label: '并入 LanMind 项目', description: '把个人任务「wiki导出功能异常」并入项目，与现有 6 项统一管理。' },
      { label: '处理逾期子任务', description: '处理截止 2026-10-10、父任务已完成的窗口截图子任务。' },
    ] },
    { question: '逾期子任务如何处理？', multiple: false, options: [{ label: '顺延截止日期', description: '在补充说明中填写新的截止日期。' }, { label: '关闭 / 归档' }, { label: '暂不处理' }] },
    { question: '确认优先级方向', multiple: false, options: [{ label: 'P1 最紧急', description: 'P1 高于 P4。' }, { label: 'P4 最紧急' }] },
  ],
};
const fixtureWiki = { id: 'runbook', title: 'Release runbook', content: '## Release checklist\nVerify the package.' };
const workspaceReads = [
  { prompt: 'show today', name: 'list_today_tasks', result: { items: [fixtureTask], total: 1 } },
  { prompt: 'show members', name: 'list_project_members', result: { items: [{ userId: 'fixture-user', user: { nickname: 'Alex' }, role: 'admin', isLead: true }], total: 1 } },
  { prompt: 'find wiki', name: 'search_wiki', result: { items: [{ ...fixtureWiki, content: undefined, snippet: 'Verify the package.' }], total: 1 } },
  { prompt: 'project progress', name: 'get_project_summary', result: { project: { name: 'LanMind' }, total: 10, completed: 7, overdue: 1, riskCount: 2, completionRate: .7 } },
];
const workspaceWrites = [
  { prompt: 'edit task', name: 'update_task', preview: { before: { title: 'Old title' }, after: { title: 'Review plan' } }, result: { task: fixtureTask } },
  { prompt: 'assign task', name: 'update_task', preview: { before: { assigneeId: 'old' }, after: { assigneeId: 'fixture-user' }, labels: { users: [{ id: 'old', name: 'Sam' }, { id: 'fixture-user', name: 'Alex' }] } }, result: { task: fixtureTask } },
  { prompt: 'set task state', name: 'update_task', preview: { before: { stateName: 'Todo' }, after: { stateName: 'In Progress' } }, result: { task: fixtureTask } },
  { prompt: 'add comment', name: 'create_task_comment', preview: { before: null, after: { content: 'Ready for review' } }, result: { comment: { id: 'comment', content: 'Ready for review', authorId: 'Alex' } } },
  { prompt: 'edit comment', name: 'update_task_comment', preview: { before: { content: 'Draft' }, after: { content: 'Ready for review' } }, result: { comment: { id: 'comment', content: 'Ready for review', authorId: 'Alex' } } },
  { prompt: 'create wiki', name: 'create_wiki_page', preview: { before: null, after: { title: fixtureWiki.title, content: fixtureWiki.content } }, result: { page: fixtureWiki } },
  { prompt: 'edit wiki', name: 'update_wiki_page', preview: { before: { content: 'Draft' }, after: { content: fixtureWiki.content } }, result: { page: fixtureWiki } },
];
