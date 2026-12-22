// 在被测页面内执行的计算样式采集脚本（作为异步函数体运行，结果通过 return 返回）。
const cs = (el) => getComputedStyle(el);
const vis = (el) => { const r = el.getBoundingClientRect(); const s = cs(el); return r.width > 2 && r.height > 2 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
const fam = (el) => (el ? cs(el).fontFamily : "");
const headings = [...document.querySelectorAll("h1,h2,h3")].filter(vis).slice(0, 16).map(fam);
const paras = [...document.querySelectorAll("p,li,td")].filter((e) => vis(e) && (e.textContent || "").trim().length > 20).slice(0, 40).map(fam);
const headerCands = [...document.querySelectorAll("header,[role=banner],[class*=header],[id*=header],[class*=navbar],[class*=Header]")]
  .filter((e) => vis(e) && e.getBoundingClientRect().top < 120 && e.getBoundingClientRect().width > innerWidth * 0.6 && e.getBoundingClientRect().height < 260);
const header = headerCands[0] || null;
const opaqueBg = (el) => { for (let n = el; n && n !== document.documentElement; n = n.parentElement) { const b = cs(n).backgroundColor; if (b && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(b)) return b; } return null; };
const bgs = {}; const texts = {};
for (const el of [...document.querySelectorAll("a,button,[class*=btn],[class*=button],[role=button]")].filter(vis).slice(0, 500)) {
  const s = cs(el); const r = el.getBoundingClientRect(); const area = Math.min(r.width * r.height, 60000);
  if (s.backgroundColor && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(s.backgroundColor)) bgs[s.backgroundColor] = (bgs[s.backgroundColor] || 0) + area;
  texts[s.color] = (texts[s.color] || 0) + 1;
}
const areaBgs = {};
for (const el of [...document.querySelectorAll("body *")].slice(0, 6000)) {
  const s = cs(el);
  if (!s.backgroundColor || /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(s.backgroundColor)) continue;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4 || s.visibility === "hidden" || s.display === "none") continue;
  areaBgs[s.backgroundColor] = (areaBgs[s.backgroundColor] || 0) + Math.min(r.width * r.height, innerWidth * 900);
}
const navEl = header || document.querySelector("nav");
const nav = navEl ? [...navEl.querySelectorAll("a,button")].filter(vis).map((a) => (a.textContent || "").trim().replace(/\s+/g, " ")).filter((t) => t && t.length < 40).slice(0, 40) : [];
const docH = document.documentElement.scrollHeight;
const sections = [];
const walk = (root, depth) => {
  for (const el of root.children) {
    if (!vis(el) || /^(SCRIPT|STYLE|NOSCRIPT|HEADER|FOOTER|NAV)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < innerWidth * 0.6) continue;
    if (r.height > docH * 0.5 && depth < 8) { walk(el, depth + 1); continue; }
    if (r.height >= 120) sections.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 80), id: el.id || "", top: Math.round(r.top + scrollY), h: Math.round(r.height), headline: (el.querySelector("h1,h2,h3")?.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80), bg: cs(el).backgroundColor, img: !!el.querySelector("img,picture,video,[style*=background-image]") });
  }
};
walk(document.body, 0);
const radii = (sel) => [...document.querySelectorAll(sel)].filter(vis).slice(0, 200).map((e) => { const v = cs(e).borderTopLeftRadius; const h = e.getBoundingClientRect().height; return v.endsWith("%") ? (parseFloat(v) >= 50 ? h / 2 : 0) : parseFloat(v) || 0; });
const cards = [...document.querySelectorAll("[class*=card],[class*=Card],[class*=item],[class*=tile]")].filter((e) => vis(e) && e.getBoundingClientRect().width > 160 && e.getBoundingClientRect().width < innerWidth * 0.6 && e.getBoundingClientRect().height > 120).slice(0, 80);
const cardStyles = cards.map((e) => { const s = cs(e); return { shadow: s.boxShadow !== "none", border: parseFloat(s.borderTopWidth) > 0 && !/rgba\(\d+, \d+, \d+, 0\)/.test(s.borderTopColor), radius: parseFloat(s.borderTopLeftRadius) || 0 }; });
const first = sections[0] ? [...document.querySelectorAll("body *")].find((e) => e.getBoundingClientRect().top + scrollY === sections[0].top && e.getBoundingClientRect().height === sections[0].h) : null;
let hero = null;
if (sections[0]) {
  const top = sections[0].top, bottom = top + sections[0].h;
  const h1 = [...document.querySelectorAll("h1,h2")].filter(vis).find((e) => { const r = e.getBoundingClientRect(); return r.top + scrollY >= top && r.top + scrollY < bottom; });
  const media = [...document.querySelectorAll("img,video,picture,[style*=background-image]")].filter(vis).map((e) => e.getBoundingClientRect()).filter((r) => r.top + scrollY < bottom && r.bottom + scrollY > top);
  const wide = media.some((r) => r.width > innerWidth * 0.8 && r.height > 240);
  const hr = h1 ? h1.getBoundingClientRect() : null;
  const centered = hr ? Math.abs(hr.left + hr.width / 2 - innerWidth / 2) < innerWidth * 0.08 && cs(h1).textAlign === "center" : false;
  const sideMedia = media.some((r) => r.width < innerWidth * 0.65 && r.width > innerWidth * 0.2 && r.height > 160);
  hero = { hasHeadline: !!h1, headlineAlign: h1 ? cs(h1).textAlign : null, wideMedia: wide, sideMedia, centered, bgImage: sections[0].img };
}
return {
  url: location.href, title: document.title, lang: document.documentElement.lang,
  bodyColor: cs(document.body).color, bodyBg: cs(document.body).backgroundColor, bodyFont: fam(document.body),
  headings, paras,
  header: header ? { bg: cs(header).backgroundColor, effectiveBg: opaqueBg(header), color: cs(header).color, linkColor: header.querySelector("a") ? cs(header.querySelector("a")).color : null, h: Math.round(header.getBoundingClientRect().height), position: cs(header).position } : null,
  ctaBgs: Object.entries(bgs).sort((a, b) => b[1] - a[1]).slice(0, 10),
  areaBgs: Object.entries(areaBgs).sort((a, b) => b[1] - a[1]).slice(0, 16),
  linkColors: Object.entries(texts).sort((a, b) => b[1] - a[1]).slice(0, 10),
  nav, sections: sections.slice(0, 40),
  buttonRadii: radii("button,[class*=btn],[class*=button],input[type=submit]"),
  cardStyles, hero, docH, vw: innerWidth,
};
