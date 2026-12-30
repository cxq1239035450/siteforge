"use client";

import { useEffect, useRef, useState } from "react";
import type { OperationsWallReview } from "@siteforge/contracts";
import { authorizePreview } from "../../api";
import { loadReviewItems, type ReviewAction, type ReviewItem } from "./wall-review";

interface WallReviewProps {
  slug: string;
  admin: boolean;
  initialId?: string;
  forgeId?: string;
  dispatching: boolean;
  review: OperationsWallReview;
  onBusy: (busy: boolean) => void;
  onFinish: () => Promise<void>;
  close: () => void;
}

/** 在大屏的原生对话框内核对单项记录，确认前重新读取以避免误处理已经变更的对象。 */
export function WallReview({ slug, admin, review, initialId, forgeId: currentForge, dispatching, onBusy, onFinish, close }: WallReviewProps) {
  const [forgeId] = useState(currentForge);
  const [items, setItems] = useState<ReviewItem[]>();
  const [selected, setSelected] = useState(initialId ?? "");
  const [decision, setDecision] = useState<ReviewAction>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);
  const [working, setWorking] = useState(false);
  const [preview, setPreview] = useState("");
  const [language, setLanguage] = useState("zh");
  const lock = useRef(false);
  const onEmpty = useRef(onFinish);
  const current = items?.find(item => item.id === selected) ?? items?.[0];
  const languages = Object.keys(current?.copy ?? {});
  const locale = languages.includes(language) ? language : languages[0];

  useEffect(() => {
    let active = true;
    setItems(undefined);
    setError("");
    setDecision(undefined);
    setPreview("");
    loadReviewItems(slug, review, admin, forgeId).then(data => {
      if (!active) return;
      setItems(data);
      if (!version && !data.length) void onEmpty.current();
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "读取失败，请重试。");
    });
    return () => { active = false; };
  }, [slug, admin, review, version, forgeId]);

  /** 候选预览的临时凭据仅在主动查看时签发。 */
  async function showPreview(id: string) {
    try {
      setError("");
      const result = await authorizePreview(slug, id);
      setPreview(result.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "候选预览暂不可用。");
    }
  }

  /** 单次仅处理当前选项，拒绝重复提交和跨版本确认。 */
  async function confirm() {
    if (!decision || !current || lock.current || dispatching) return;
    lock.current = true;
    setWorking(true);
    onBusy(true);
    setMessage("");
    setError("");
    try {
      const latest = (await loadReviewItems(slug, review, admin, forgeId)).find(item => item.id === current.id);
      const action = latest?.actions.find(a => a.label === decision.label);
      if (!action || JSON.stringify(latest) !== JSON.stringify(current)) {
        setMessage("该项已变化或已处理，本次没有提交。请重新核对。");
      } else {
        setMessage(await action.execute());
      }
      await onFinish();
      setVersion(v => v + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "未确认执行结果，请重新读取后核对。");
    } finally {
      setDecision(undefined);
      lock.current = false;
      setWorking(false);
      onBusy(false);
    }
  }

  return <div className="sf-review">
    {message && <p role="status">{message}</p>}
    {dispatching && <p role="note">本站还有任务在执行。可先核对内容，完成后即可确认处理。</p>}
    {error && <p role="alert">{error} <button type="button" onClick={() => setVersion(v => v + 1)}>重新读取</button></p>}
    {!items && !error && <p role="status">正在读取最新记录…</p>}
    {items && !items.length && !message && <p>当前没有可处理的记录，可能已完成或失效。</p>}
    {current && <>
      {items && items.length > 1 && <select aria-label="选择待处理记录" value={current.id} disabled={!!decision || working}
        onChange={event => { setSelected(event.currentTarget.value); setMessage(""); }}>
        {items.map((item, index) => <option key={item.id} value={item.id}>{index + 1} / {items.length}　{item.title}</option>)}
      </select>}
      <h3>{current.title}</h3>
      {current.copy && <div className="sf-wall-filters" role="group" aria-label="核对语言版本">
        {languages.map(lang => <button key={lang} type="button" aria-pressed={locale === lang}
          onClick={() => setLanguage(lang)}>{lang.toUpperCase()}</button>)}
      </div>}
      <div className="sf-review-copy" key={current.id + locale} tabIndex={0}>
        {current.lines.map((line, index) => <p key={index}>{line}</p>)}
        {current.copy?.[locale].map(({ heading, text }, index) => <section lang={locale} key={index}>
          <h4>{heading}</h4>
          {text.map((line, j) => <p key={j}>{line}</p>)}
        </section>)}
      </div>
      {current.preview && !decision && (preview
        ? <iframe title="候选稿预览" src={preview} sandbox="allow-scripts" />
        : <button type="button" onClick={() => void showPreview(current.id)}>在大屏预览候选稿</button>)}
      {!current.actions.length && <p role="note">{admin ? "当前版本不满足直接发布条件。" : "此项需由管理员操作。"}</p>}
    </>}
    {decision ? <div className="sf-confirm">
      <h4>确认{decision.label}？</h4>
      <p>{decision.impact}</p>
      <footer>
        <button type="button" disabled={working} onClick={() => setDecision(undefined)}>取消</button>
        <button type="button" className="sf-wall-present" disabled={working || dispatching} onClick={() => void confirm()}>
          {working ? "正在处理…" : "确认" + decision.label}
        </button>
      </footer>
    </div> : <footer>
      <button type="button" onClick={close}>返回大屏</button>
      {current?.actions.slice().reverse().map(action => <button type="button" key={action.label}
        className={action === current.actions[0] ? "sf-wall-present" : ""}
        onClick={() => { setDecision(action); setMessage(""); }}>{action.label}</button>)}
    </footer>}
  </div>;
}
