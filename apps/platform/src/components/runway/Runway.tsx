"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import styles from "./Runway.module.css";

type Look = { name: string; color: string; price: string; model: string; product: string };
type Props = { brand: string; title: string; introduction: string; looks: Look[] };
type Panel = "collection" | "saved" | number;

const number = (index: number) => String(index + 1).padStart(2, "0");

/** 统一秀场线性图标的尺寸和笔触。 */
function Icon({ name }: { name: "heart" | "left" | "right" | "pause" | "play" | "plus" | "close" }) {
  const paths = {
    heart: "M12 21 3.5 12.5C-3 5.5 6-1 12 6.2 18-1 27 5.5 20.5 12.5Z",
    left: "M21 12H3m7-7-7 7 7 7",
    right: "M3 12h18m-7-7 7 7-7 7",
    pause: "M9 5v14M15 5v14",
    play: "M7 4v16l12-8Z",
    plus: "M3 12h18M12 3v18",
    close: "M5 5l14 14M5 19 19 5",
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

/** 共用同一条连续序列，让模特、单品和编号在首尾循环时保持同步。 */
export function Runway({ brand, title, introduction, looks }: Props) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [saved, setSaved] = useState<number[]>([]);
  const [dragging, setDragging] = useState(false);
  const stage = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const count = looks.length;
  const indexOf = (position: number) => ((position % count) + count) % count;
  const current = indexOf(step);
  const selected = typeof panel === "number" ? looks[panel] : undefined;

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPlaying(!motion.matches);
    sync();
    motion.addEventListener("change", sync);
    return () => motion.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!playing || panel !== null || dragging) return;
    let timer: number;
    const restart = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => setStep(value => value + 1), 5200);
    };
    restart();
    document.addEventListener("visibilitychange", restart);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", restart);
    };
  }, [step, playing, panel, dragging]);

  useEffect(() => {
    if (panel !== null) return;
    /** 独立秀场打开后无需先点击按钮即可用方向键切换。 */
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        setStep(value => value + (event.key === "ArrowRight" ? 1 : -1));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panel]);

  useEffect(() => {
    const runway = stage.current;
    if (!runway) return;
    let lastWheel = 0;
    let distance = 0;
    let locked = false;
    /** 合并触控板的惯性滚动，让一次手势只切换一套造型。 */
    function onWheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (event.timeStamp - lastWheel > 170) {
        locked = false;
        distance = 0;
      }
      lastWheel = event.timeStamp;
      if (locked) return;
      distance += delta * (event.deltaMode === 0 ? 1 : 32);
      if (Math.abs(distance) < 24) return;
      locked = true;
      const direction = Math.sign(distance);
      setStep(value => value + direction);
    }
    runway.addEventListener("wheel", onWheel, { passive: true });
    return () => runway.removeEventListener("wheel", onWheel);
  }, []);

  /** 将拖动锁定在舞台，松开时按主方向翻页。 */
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setDragging(true);
  }

  /** 向左或向上滑动进入下一套，轻触保留当前造型。 */
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.type !== "pointerup") return;
    const dx = origin.x - event.clientX;
    const dy = origin.y - event.clientY;
    const distance = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.abs(distance) >= 32) setStep(value => value + Math.sign(distance));
  }

  /** 查看单品或整季目录时暂停轮播，关闭后恢复原播放状态。 */
  function openPanel(next: Panel) {
    setPanel(next);
    dialog.current?.showModal();
  }

  /** 在本次预览中收藏或移除款式。 */
  function toggleSaved(index: number) {
    setSaved(items => items.includes(index) ? items.filter(i => i !== index) : [...items, index]);
  }

  /** 从目录沿较短的方向回到对应的秀场位置。 */
  function goTo(index: number) {
    const offset = indexOf(index - current);
    setStep(step + (offset > count / 2 ? offset - count : offset));
    dialog.current?.close();
  }

  // 视口两端保留过渡位置，React 按绝对序号复用正在移动的节点。
  const slots = Array.from({ length: 10 }, (_, i) => {
    const depth = i - 2;
    const key = step + depth;
    const index = indexOf(key);
    return { depth, key, index, look: looks[index] };
  });

  return <main lang="en" className={styles.page}>
    <header className={styles.header}>
      <span className={styles.brand}>{brand}</span>
      <nav aria-label="Main">
        <button aria-current="page" onClick={() => goTo(0)}>Runway</button>
        <button onClick={() => openPanel("collection")}>Collection</button>
      </nav>
      <button className={styles.saved} onClick={() => openPanel("saved")} aria-label={`Saved looks (${saved.length})`}>
        <Icon name="heart" /><span>Saved</span> ({saved.length})
      </button>
    </header>
    <section ref={stage} className={styles.carousel} aria-roledescription="carousel" aria-label={title}>
      <div className={styles.stage} onPointerDown={startDrag} onPointerUp={endDrag} onLostPointerCapture={endDrag}>
        <div className={styles.intro}><h1>{title}</h1><p>{introduction}</p></div>
        <div className={styles.lineup} aria-hidden="true">
          {slots.map(({ key, depth, look }) =>
            <div key={key} className={styles.figure} data-depth={depth}>
              <Image src={look.model} alt="" width={448} height={1344} draggable={false}
                unoptimized loading="eager" fetchPriority={depth === 0 ? "high" : "auto"} />
            </div>)}
        </div>
        <div className={styles.caption}>
          <div className={styles.counter} aria-hidden="true">Look
            <span>{slots.filter(s => Math.abs(s.depth) <= 2).map(({ key, depth, index }) =>
              <span key={key} style={{ transform: `translateY(${depth * 100}%)` }}>{number(index)}</span>)}</span>
          </div>
          <button onClick={() => openPanel(current)}>View look <Icon name="right" /></button>
        </div>
        <div className={styles.controls}>
          <button aria-label="Previous look" onClick={() => setStep(step - 1)}><Icon name="left" /></button>
          <button aria-label={playing ? "Pause runway" : "Play runway"} onClick={() => setPlaying(!playing)}>
            <Icon name={playing ? "pause" : "play"} />
          </button>
          <button aria-label="Next look" onClick={() => setStep(step + 1)}><Icon name="right" /></button>
        </div>
        <span className={styles.sr} aria-live={playing ? "off" : "polite"}>Look {current + 1} of {count}, {looks[current].name}</span>
      </div>
      <aside className={styles.rail} aria-label="Runway pieces">
        {slots.filter(s => s.depth <= 4).map(({ key, depth, look, index }) =>
          <article key={key} data-row={depth} data-alt={index % 2} inert={depth < 0 || depth > 2}
            style={{ transform: `translateY(${depth * 100}%)` }}>
            <button className={styles.product} onClick={() => openPanel(index)}>
              <Image src={look.product} width={512} height={512} alt="" unoptimized draggable={false} />
              <span>{look.name}<small>{look.price}</small></span><Icon name="plus" />
            </button>
            <button className={styles.heart} aria-pressed={saved.includes(index)}
              aria-label={`Save ${look.name}`} onClick={() => toggleSaved(index)}><Icon name="heart" /></button>
          </article>)}
      </aside>
    </section>
    <dialog className={styles.dialog} ref={dialog} onClose={() => setPanel(null)}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
      aria-label={selected?.name ?? (panel === "saved" ? "Saved looks" : "Collection")}>
      <div>
        <button className={styles.close} aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        {selected && typeof panel === "number" ?
          <div className={styles.detail}>
            <Image src={selected.product} alt={selected.name} width={512} height={512} unoptimized />
            <p>Look {number(panel)} / {selected.color}</p>
            <h2>{selected.name}</h2><p>{selected.price}</p>
            <button onClick={() => toggleSaved(panel)} aria-pressed={saved.includes(panel)}>
              <Icon name="heart" />{saved.includes(panel) ? "Saved" : "Save look"}
            </button>
            <button onClick={() => goTo(panel)}>On runway <Icon name="right" /></button>
          </div> :
          <>
            <h2>{panel === "saved" ? "Saved looks" : title}</h2>
            {panel === "saved" && !saved.length && <p>Select the heart beside a piece to save it here.</p>}
            <div className={styles.grid}>
              {looks.map((look, index) => (panel !== "saved" || saved.includes(index)) &&
                <button key={look.model} onClick={() => goTo(index)}>
                  <Image src={look.model} alt={look.name} width={448} height={1344} unoptimized />
                  Look {number(index)}
                </button>)}
            </div>
          </>}
      </div>
    </dialog>
  </main>;
}
