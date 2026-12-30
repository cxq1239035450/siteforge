"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowUp, ChevronDown, ChevronUp, History, Send, Square, Trash2, X } from "lucide-react";
import type { OperationsWallChatResponse, OperationsWallOrder } from "@siteforge/contracts";
import { askOperationsWall, dispatchOperationsWallBatch, dispatchOperationsWallOrder, fetchWallOrderProgress } from "../../api";
import { isWallOrderActive, pendingWallOrders, WALL_MODULE_NAMES, WALL_TASKS } from "../../../lib/wall-tasks";
import { WallDispatch, WallReceipt, type OrderActions } from "./WallDispatch";
import { exampleOrder, issueReview, routeWallMessage, wallDialogCommand, type WallPlan } from "./wall-routing";
import type { TodayIssueItem } from "./MissionControlTypes";

interface WallChatProps {
  slug: string;
  demo: boolean;
  online: boolean;
  focus?: TodayIssueItem;
  admin: boolean;
  intent?: WallPlan;
  candidate?: string;
  actions: OrderActions;
  onRecords: () => void;
  onTasks: () => void;
  orders: OperationsWallOrder[];
  progressError: boolean;
  onReceipts: (receipts: OperationsWallOrder[]) => void;
  onBusy: (busy: boolean) => void;
  onFinish: () => Promise<void>;
}

type Turn = { question: string } & (OperationsWallChatResponse | { orders: OperationsWallOrder[] });

const MODES = {
  ai: "AI 助手",
  unconfigured: "本站摘要 · 未配置 AI",
  unavailable: "本站摘要 · AI 暂不可用",
};

/** 用相同图形标识悬浮球和展开后的对话栏。 */
function Spark() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M10 2c0 7-2 10-8 10 6 0 8 3 8 10 0-7 2-10 8-10-6 0-8-3-8-10zm9 0v6m-3-3h6"/>
  </svg>;
}

/** 对话仅驻留在当前站点、当前数据源的组件内，收起保留草稿，切换时取消请求。 */
export function WallChat({ slug, demo, focus, online, admin, intent, candidate, actions, onRecords, onTasks,
  orders, progressError, onReceipts, onBusy, onFinish }: WallChatProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const running = orders.find(order => order.status === "running") ?? orders.find(isWallOrderActive);
  const working = submitting || !!running;
  const [picker, setPicker] = useState(false);
  const [selection, setSelection] = useState<WallPlan>();
  const [questionOnly, setQuestionOnly] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const plan = questionOnly ? undefined : selection ?? routeWallMessage(draft, focus, admin);
  const review = demo ? plan?.issue?.wallReview : plan?.review ?? (plan?.issue && issueReview(plan.issue, candidate));
  const tasks = plan?.tasks ?? [];
  const blocked = !admin && tasks.some(t => WALL_TASKS[t].admin);
  const needsText = tasks.some(t => t === "design_draft" || t === "article_draft");
  const task = tasks.length === 1 ? WALL_TASKS[tasks[0]] : undefined;
  const ready = !blocked && (!!draft.trim() || (!!tasks.length && !needsText));
  const receiptActions: OrderActions = {
    onReview: (target, orderId) => { setHistoryOpen(false); actions.onReview(target, orderId); },
    onReport: id => { setHistoryOpen(false); actions.onReport(id); },
    onIssue: issueId => { setHistoryOpen(false); actions.onIssue(issueId); },
    onPlan: actions.onPlan,
  };

  /** 展开后就地输入，关闭时恢复到悬浮球，不改变页面滚动位置。 */
  function toggle(next: boolean) {
    setOpen(next);
    if (!next) button.current?.focus({ preventScroll: true });
    else input.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || button.current?.closest("[hidden]") || document.querySelector(".sf-wall-detail[open]")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        toggle(true);
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        toggle(false);
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [open]);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!intent) return;
    active.current?.abort();
    active.current = null;
    setPending("");
    setOpen(true);
    setQuestionOnly(false);
    setPicker(true);
    setSelection(intent.tasks.length ? intent : undefined);
    setDraft(intent.instruction ?? "");
    setError("");
    input.current?.focus({ preventScroll: true });
  }, [intent]);
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    const history = log.current;
    if (history?.lastElementChild instanceof HTMLElement) {
      history.scrollTop = history.lastElementChild.offsetTop;
    }
  }, [open, historyOpen, pending, turns, error, picker]);

  /** 只发送有限轮次的文本和已选任务编号，防止重复提交或跨数据源回填。 */
  async function ask(value: string) {
    const question = value.trim();
    if (!question || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPicker(false);
    setSelection(undefined);
    setQuestionOnly(false);
    setHistoryOpen(true);
    setPending(question);
    setDraft("");
    setError("");
    input.current?.focus({ preventScroll: true });
    try {
      const response = await askOperationsWall(slug, {
        question, issueId: demo && focus?.wallOrderId ? undefined : focus?.id, source: demo ? "sample" : "site",
        history: turns.flatMap(turn => "answer" in turn ? [{ question: turn.question, answer: turn.answer }] : []).slice(-4),
      }, controller.signal);
      if (!controller.signal.aborted) setTurns(history => [...history, { question, ...response }]);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "连接失败，请重试。");
      setDraft(question);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending("");
      }
    }
  }

  /** 中断推理后保留下次可以直接编辑的问题。 */
  function cancel() {
    active.current?.abort();
    active.current = null;
    setDraft(pending);
    setPending("");
    input.current?.focus({ preventScroll: true });
  }

  /** 整批提交后让出大屏视野，进度与终态由卡片、底栏和回执共用。 */
  async function send() {
    if (active.current || working || !ready) return;
    const command = !questionOnly && !selection?.tasks.length && wallDialogCommand(draft);
    if (command) {
      setDraft("");
      setSelection(undefined);
      setHistoryOpen(false);
      setPicker(command === "picker");
      if (command === "tasks") onTasks();
      if (command === "records") onRecords();
      return;
    }
    if (!plan || !plan.tasks.length) return ask(draft);
    if (review) {
      setPicker(false);
      setHistoryOpen(false);
      setDraft("");
      setSelection(undefined);
      actions.onReview(review, plan.issue?.wallOrderId);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const question = draft.trim() || tasks.map(t => WALL_TASKS[t].label).join("、");
    const requests = tasks.map(task => ({
      source: "site" as const, requestId: crypto.randomUUID(), task, instruction: draft.trim() || WALL_TASKS[task].label,
      ...(plan.issue && !plan.issue.wallOrderId && tasks.length === 1 ? { issueId: plan.issue.id } : {}),
    }));
    const batch = pendingWallOrders(requests);
    setSubmitting(true);
    onBusy(true);
    setPicker(false);
    setHistoryOpen(false);
    setError("");
    setDraft("");
    setSelection(undefined);
    setQuestionOnly(false);
    const prior = turns.slice(-19);
    setTurns([...prior, { question, orders: [...batch] }]);
    onReceipts([...batch]);
    try {
      let results: OperationsWallOrder[];
      if (demo) {
        for (const [index, request] of requests.entries()) {
          // 模拟耗时仅用于演练，真实任务完全采用服务端状态。
          await new Promise(resolve => window.setTimeout(resolve, 900));
          if (controller.signal.aborted) return;
          batch[index] = exampleOrder(batch[index], plan.issue, request.instruction);
          if (batch[index + 1]) batch[index + 1] = { ...batch[index + 1], status: "running", at: new Date().toISOString() };
          onReceipts(batch.slice(index, index + 2));
        }
        results = batch;
      } else {
        try {
          results = requests.length === 1 ? [await dispatchOperationsWallOrder(slug, requests[0])]
            : await dispatchOperationsWallBatch(slug, { orders: requests });
        } catch (cause) {
          // 请求中断时按原单号核实，绝不自动重派可能已经写入的任务。
          const recovered = await fetchWallOrderProgress(slug, requests[0].requestId, controller.signal).catch(() => []);
          results = recovered.length ? recovered : batch.map(order => ({
            ...order, status: "failed", summary: (cause instanceof Error ? cause.message : "连接中断") + "。请核对派单记录。",
          }));
        }
      }
      if (controller.signal.aborted) return;
      onReceipts(results);
      setTurns([...prior, { question, orders: results }]);
      if (!demo) await onFinish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法更新派单状态，请刷新查看。");
      setHistoryOpen(true);
    } finally {
      active.current = null;
      if (!controller.signal.aborted) {
        setSubmitting(false);
        onBusy(false);
        if (button.current?.getAttribute("aria-expanded") === "true" && !document.querySelector(".sf-wall-detail[open]")) {
          input.current?.focus({ preventScroll: true });
        }
      }
    }
  }

  /** 手选优先于文字识别，切换到提问时不丢失输入。 */
  function choose(next?: WallPlan) {
    setSelection(next);
    setQuestionOnly(!next);
    setPicker(!!next);
    if (next?.instruction) setDraft(next.instruction);
    input.current?.focus({ preventScroll: true });
  }

  /** 处理发送按钮和中文输入法确认选词后的回车。 */
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

  const prompts = [
    online ? (focus ? "对买家有什么影响？" : "今天有哪些变化？") : "上线前先做什么？",
    online ? "近 30 天询盘从哪来？" : "访问数据为何为空？",
  ];
  const hasHistory = !!(turns.length || pending || error);
  const latest = (order: OperationsWallOrder) => orders.find(item => item.id === order.id) ?? order;
  const previous = turns.at(-1);
  const recent = previous && "orders" in previous ? previous.orders.map(latest) : [];
  const batch = running?.batch;
  const waitCount = recent.filter(order => order.review || order.status === "manual").length;
  const failedCount = recent.filter(order => order.status === "failed").length;
  return <>
    <button ref={button} type="button" aria-label={open ? "收起 AI 对话" : "打开 AI 对话"}
      title={open ? "收起对话栏（Esc）" : "问本站或派单（Ctrl / ⌘ + K）"}
      aria-expanded={open} aria-busy={working} aria-controls={open ? id : undefined}
      className="sf-wall-ball" onClick={() => toggle(!open)}>
      {open ? <X aria-hidden /> : working ? <strong>{batch ? batch.index + "/" + batch.total : "执行中"}</strong> : <><Spark /><strong>AI</strong></>}
    </button>
    {open && <section id={id} className="sf-wall-chat" aria-label="站点 AI 助手">
      {picker && <WallDispatch selection={selection ?? plan ?? { tasks: [] }} admin={admin} demo={demo}
        focus={focus} onRecords={onRecords} change={choose} close={() => setPicker(false)} />}
      {!picker && hasHistory && historyOpen && <div className="sf-wall-dialogue">
        <div ref={log} className="sf-wall-history" role="log" aria-label="问答记录">
          {turns.map((turn, index) => <div key={index}>
            <strong>{turn.question}</strong>
            {"orders" in turn ? <div className="sf-orders">
              {turn.orders.map(order => <WallReceipt key={order.id} order={latest(order)} admin={admin} demo={demo} actions={receiptActions} />)}
            </div> : <>
              <small>{MODES[turn.mode]} · {new Date(turn.generatedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small>
              <p>{turn.answer}</p>
            </>}
          </div>)}
          {pending && <div><strong>{pending}</strong><p role="status">正在核对站点数据…</p></div>}
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="sf-history-tools">
          <button type="button" aria-label="隐藏回答" title="隐藏回答，保留输入框"
            onClick={() => { setHistoryOpen(false); input.current?.focus({ preventScroll: true }); }}><ChevronDown aria-hidden /></button>
          {!!turns.length && <button type="button" aria-label="清空对话" title="清空对话，保留派单记录" disabled={!!pending || working}
            onClick={() => { setTurns([]); setError(""); input.current?.focus({ preventScroll: true }); }}><Trash2 aria-hidden /></button>}
        </div>
      </div>}
      <form className="sf-wall-compose" onSubmit={submit}>
        <div className="sf-compose-mode">
          <label htmlFor={id + "-input"} title={focus ? "当前事项 · " + focus.title : "询问站点数据"}><Spark />问本站</label>
          <button type="button" aria-label="选择派单模块" aria-expanded={picker} disabled={!!pending || working}
            onClick={() => { setPicker(!picker); setQuestionOnly(false); }}>派单<ChevronUp aria-hidden /></button>
        </div>
        <textarea id={id + "-input"} ref={input} aria-label="向站点 AI 提问"
          placeholder={working ? (running ? WALL_MODULE_NAMES[running.module] + " · " + running.summary : "正在同步结果…") :
            needsText ? tasks.includes("article_draft") ? "输入文章主题，如《球阀选型指南》" : "输入改版要求，如把主色改为深蓝" :
            tasks.length ? "可补充要求，或直接派单" : demo ? "问数据或模拟派单" : "问数据，或输入任务派单"}
          title="Enter 发送，Shift + Enter 换行" value={draft}
          readOnly={!!pending || working} maxLength={600} rows={1} onChange={event => { setDraft(event.target.value); if (!event.target.value) setQuestionOnly(false); }}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            if (!event.repeat) void send();
          }} />
        {hasHistory && !historyOpen && !picker && <button type="button" className="sf-wall-recall" aria-label="展开问答记录"
          title="展开问答记录" onClick={() => setHistoryOpen(true)}><History aria-hidden /></button>}
        {working ? <div className="sf-wall-prompts sf-run-progress" role="status">
          {batch && <span className="sf-run-steps" aria-hidden>{Array.from({ length: batch.total }, (_, i) =>
            <i key={i} data-step={i + 1 < batch.index ? "done" : i + 1 === batch.index ? "active" : "next"} />)}</span>}
          <b>{progressError ? "进度同步中断，正在重试" : batch ? "执行中 " + batch.index + "/" + batch.total : running ? "执行中" : "正在同步"}</b>
          <button type="button" onClick={onRecords}>查看进度</button>
        </div> : tasks.length ? <div className="sf-wall-prompts sf-dispatch-match">
          <button type="button" onClick={() => choose(plan)} title={task?.effect || "调整派单模块"}>
            {blocked ? "此任务仅限管理员" : task ? WALL_MODULE_NAMES[task.module] + " · " + (review ? "待办复核" : task.label) : tasks.length + " 个模块"}
          </button>
          <button type="button" onClick={() => choose()}>仅提问</button>
        </div> : recent.length && !historyOpen && !draft && !picker ? <div className="sf-wall-prompts sf-run-summary" role="status">
          <button type="button" onClick={() => setHistoryOpen(true)}>查看 {recent.length} 项回执</button>
          {waitCount > 0 && <button type="button" onClick={onTasks}>待处理 {waitCount} 项</button>}
          {failedCount > 0 && <button type="button" onClick={onRecords}>失败 {failedCount} 项</button>}
        </div> : <div className="sf-wall-prompts">
          {prompts.map(question => <button key={question} type="button" disabled={!!pending || working}
            onClick={() => void ask(question)}>{question}</button>)}
        </div>}
        {pending
          ? <button className="sf-wall-submit" key="stop" type="button" aria-label="停止回答" onClick={cancel}><Square aria-hidden size={16} /></button>
          : tasks.length ? <button className="sf-wall-submit sf-send-order" type="submit" aria-label={review ? "核对待办" : demo ? "模拟派单" : "派单执行"}
              disabled={!ready || working}><Send aria-hidden /><span>{review ? "核对待办" : demo ? "模拟派单" : "派单执行"}</span></button>
          : <button className="sf-wall-submit" key="send" type="submit" aria-label="发送问题" disabled={!ready || working}><ArrowUp aria-hidden /></button>}
      </form>
    </section>}
  </>;
}
