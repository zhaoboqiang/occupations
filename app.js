/* 职业演化时间轴 · 渲染与交互(无依赖,中英双语)
 * 架构:图表为自带滚动的容器,内含三块 1:1 像素映射的 SVG:
 *  - 表头(吸顶):时代带与时代名;主体:职业条;年份轴(吸底):刻度与游标。
 *  - 每块 SVG 内:缩放层(时代带/连线/职业条)随视图变换;静态层(文字/刻度)按 k/tx 换算落点,字号恒定。
 *  - 窗口尺寸变化时整体重建并保留视图;语言切换写入 localStorage 后整页重载。
 *  - 视图动画统一走 animateTo;滚轮/拖拽等直接操作会先取消进行中的动画。
 */
(function () {
  "use strict";
  const D = window.OCC;
  const NOW = 2026;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const ERA_H = 64, AXIS_H = 26, ROW_H = 26, BAR_H = 18, LANE_PAD = 10;
  const LABEL_FS = 11.5, ERA_FS = 13.5, K_MAX = 14;
  const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000]; // 升序:取满足间距的最小步长
  const REDUCE = !!window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* 配色(与 styles.css 保持一致) */
  const C = {
    bandA: "#f9f5ee", bandB: "#f1ebe0", boundary: "#dcd4c6", grid: "#e8e1d4",
    rule: "#cfc6b6", tick: "#d6cdbd", ink: "#1c1915", ink2: "#4b443b", muted: "#857b6e", faint: "#a99f90",
    edge: "#a89d8d", halo: "#fbf9f5", accent: "#1f6f68", darkText: "#2b2620"
  };

  /* ---- 语言 ---- */
  let lang;
  try { lang = localStorage.getItem("occ-lang"); } catch (e) { /* 存储不可用时退回浏览器语言 */ }
  if (lang !== "zh" && lang !== "en") lang = /^zh/i.test(navigator.language) ? "zh" : "en";
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = D.i18n[lang].docTitle;
  document.querySelector("meta[name=description]").content = D.i18n[lang].metaDesc;
  const L = () => D.i18n[lang];
  const zh = () => lang === "zh";
  const nm = it => (zh() ? it.n : it.en);
  /* 副名:只在另一语言正是该职业的本名时出现——中文界面给非中国职业配英文名,英文界面给中国职业配中文名 */
  const altNm = it => (zh() ? (it.g === "CN" ? "" : it.en) : it.g === "CN" ? it.n : "");
  const ds = it => (zh() ? it.desc : it.dEn);
  const eraNm = e => (zh() ? e.name : e.nameEn);
  const eraNote = e => (zh() ? e.note : e.noteEn);
  const catNm = c => (zh() ? c.name : c.nameEn);
  const catShort = c => (zh() ? c.short : c.shortEn);
  const srcLabel = s => (zh() ? s.l : s.lEn || s.l);
  function refLabel(r) {
    if (zh()) return r.l || r.wz || r.w || r.b || r.lEn || "来源";
    return r.lEn || r.w || r.wz || r.l || "source";
  }
  function fmtYear(t) { return t < 0 ? L().bce(t) : String(t); }
  function fmtSpan(it) {
    const p = f => (f ? L().approx : "");
    return it.d == null
      ? p(it.bd) + fmtYear(it.b) + " — " + L().present
      : p(it.bd) + fmtYear(it.b) + " — " + p(it.dd) + fmtYear(it.d);
  }

  const $ = (s, el) => (el || document).querySelector(s);
  const scroller = $("#chartScroller"), svgHeader = $("#svgHeader"), svg = $("#svg"), svgAxis = $("#svgAxis");
  const tip = $("#tooltip");
  const itemById = new Map(D.items.map(i => [i.id, i]));
  const catById = new Map(D.cats.map(c => [c.id, c]));
  const regionById = new Map(D.regions.map(r => [r.id, r]));
  const regionNm = g => {
    const r = regionById.get(g);
    return r ? (zh() ? r.zh : r.en) : g;
  };
  const endOf = it => (it.d == null ? NOW : it.d);

  /* ---- 工具 ---- */
  function el(tag, attrs, parent) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent.appendChild(n);
    return n;
  }
  function refHref(r) {
    if (r.u) return r.u;
    const wiki = zh() ? ["wz", "w"] : ["w", "wz"]; // 维基链接优先用界面语言的版本
    const k = wiki.find(key => r[key]);
    if (k) return (k === "w" ? "https://en.wikipedia.org/wiki/" : "https://zh.wikipedia.org/wiki/") + encodeURIComponent(r[k].replace(/ /g, "_"));
    if (r.b) return "https://www.britannica.com/topic/" + r.b.replace(/ /g, "-");
    return "#";
  }
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(n >> 16 & 255) + 0.7152 * f(n >> 8 & 255) + 0.0722 * f(n & 255);
  }
  /* 条形底色上用白字还是深字:取对比度更高者 */
  function onColor(hex) {
    const l = luminance(hex) + 0.05;
    return 1.05 / l >= l / (luminance(C.darkText) + 0.05) ? "#fff" : C.darkText;
  }

  /* ---- 可重建的布局状态(随容器宽度重建) ---- */
  const S = { GUT: 0, VW: 0, WT: 0, HT: 0, eras: [], lanes: [], hits: [], edges: [], eraTexts: [], gViews: [] };
  const view = { k: 1, tx: 0 };
  let selected = null; // 当前在详情面板中打开的职业
  const hooks = []; // 筛选状态变化时的回调(扩展视图据此同步变暗)
  let savedView = null; // 离开时间轴视图时保存的视图

  function xOf(t) {
    if (t <= S.eras[0].from) return 0;
    for (const e of S.eras)
      if (t >= e.from && t <= e.to)
        return e.x1 + (t - e.from) / (e.to - e.from) * (e.x2 - e.x1);
    return S.WT;
  }
  function tOf(x) {
    for (const e of S.eras)
      if (x >= e.x1 && x <= e.x2)
        return Math.round(e.from + (x - e.x1) / (e.x2 - e.x1) * (e.to - e.from));
    return x < 0 ? S.eras[0].from : S.eras[S.eras.length - 1].to;
  }

  /* ---- 布局与绘制(整体重建) ---- */
  function build() {
    const GUT = parseFloat(getComputedStyle(scroller).getPropertyValue("--gut")) || 150;
    const plotW = Math.max(120, scroller.clientWidth - GUT); // 窄屏也不强制最小宽度,保证 1:1 映射
    const VW = GUT + plotW;
    for (const s of [svgHeader, svg, svgAxis]) s.replaceChildren();
    $("#laneNames").replaceChildren();

    const tw = D.eras.reduce((s, e) => s + e.w, 0);
    let acc = 0;
    S.eras = D.eras.map(e => {
      const o = Object.assign({}, e, { x1: acc, x2: acc + plotW * e.w / tw });
      acc = o.x2; return o;
    });
    Object.assign(S, { GUT, VW, WT: acc });

    /* 分行布局:每个分类一条泳道,泳道内按时间冲突分行 */
    const lanes = [];
    for (const c of D.cats) {
      const its = D.items.filter(i => i.c === c.id).sort((a, b) => a.b - b.b || endOf(b) - endOf(a));
      const rowEnd = [], rows = [];
      for (const it of its) {
        let r = rowEnd.findIndex(e => e < it.b);
        if (r < 0) { rowEnd.push(0); rows.push([]); r = rowEnd.length - 1; }
        rowEnd[r] = endOf(it); rows[r].push(it);
      }
      lanes.push({ cat: c, items: its, rows, laneH: rows.length * ROW_H + LANE_PAD });
    }
    let laneTop = ERA_H;
    for (const ln of lanes) {
      let ry = laneTop;
      for (const row of ln.rows) {
        for (const it of row) {
          it.x1 = xOf(it.b); it.x2 = xOf(endOf(it));
          it.y1 = ry + (ROW_H - BAR_H) / 2; it.y2 = it.y1 + BAR_H;
        }
        ry += ROW_H;
      }
      ln.y1 = laneTop; ln.y2 = laneTop + ln.laneH; laneTop += ln.laneH;
    }
    const HT = laneTop + AXIS_H, BODY_H = HT - ERA_H - AXIS_H;
    S.HT = HT; S.lanes = lanes;
    scroller.style.height = Math.round(Math.min(HT, Math.max(340, window.innerHeight * 0.76))) + "px";

    svgHeader.setAttribute("viewBox", `0 0 ${VW} ${ERA_H}`);
    svg.setAttribute("viewBox", `0 0 ${VW} ${BODY_H}`);
    svgAxis.setAttribute("viewBox", `0 0 ${VW} ${AXIS_H}`);
    const offs = [
      el("g", { transform: `translate(${GUT} 0)` }, svgHeader),
      el("g", { transform: `translate(${GUT} ${-ERA_H})` }, svg),
      el("g", { transform: `translate(${GUT} ${-(HT - AXIS_H)})` }, svgAxis)
    ];
    /* 绘图区裁剪:起点早于视图的长条只画到图表左缘,不侵入泳道名留白(裁剪坐标随各偏移组的局部坐标系) */
    [svgHeader, svg, svgAxis].forEach((svgEl, i) => {
      const id = "occClip" + i;
      el("rect", { x: 0, y: [0, ERA_H, HT - AXIS_H][i], width: plotW, height: [ERA_H, BODY_H, AXIS_H][i] }, el("clipPath", { id }, el("defs", {}, svgEl)));
      offs[i].setAttribute("clip-path", `url(#${id})`);
    });
    const hView = el("g", {}, offs[0]), gView = el("g", {}, offs[1]), aView = el("g", {}, offs[2]);
    S.gViews = [hView, gView, aView];
    const bandFill = i => (i % 2 ? C.bandB : C.bandA);
    const bandsOf = (g, y, h) => {
      S.eras.forEach((e, i) => {
        el("rect", { x: e.x1, y, width: e.x2 - e.x1, height: h, fill: bandFill(i) }, g);
        el("line", { x1: e.x1, y1: y, x2: e.x1, y2: y + h, stroke: C.boundary }, g);
      });
      el("line", { x1: acc, y1: y, x2: acc, y2: y + h, stroke: C.boundary }, g);
    };
    bandsOf(hView, 0, ERA_H);
    bandsOf(gView, ERA_H, BODY_H);
    bandsOf(aView, HT - AXIS_H, AXIS_H);
    el("line", { x1: 0, y1: ERA_H - 0.5, x2: acc, y2: ERA_H - 0.5, stroke: C.rule }, offs[0]);
    el("line", { x1: 0, y1: HT - AXIS_H + 0.5, x2: acc, y2: HT - AXIS_H + 0.5, stroke: C.rule }, offs[2]);

    /* 时代名:静态层,按可见部分宽度自适应字号 */
    const hLabels = el("g", { "pointer-events": "none" }, offs[0]);
    S.eraTexts = S.eras.map(e => {
      const cx = (e.x1 + e.x2) / 2;
      const g = el("g", {}, hLabels);
      const mk = (y, fs) => el("text", { class: "era-name", x: cx, y, "text-anchor": "middle", "font-size": fs, fill: C.ink2 }, g);
      const name = mk(21, ERA_FS);
      const note = el("text", { class: "era-note", x: cx, y: 36, "text-anchor": "middle", "font-size": 9.5, fill: C.faint }, g);
      const yr = el("text", { class: "era-year", x: cx, y: 50, "text-anchor": "middle", "font-size": 9.5, fill: C.muted }, g);
      name.textContent = eraNm(e); note.textContent = eraNote(e);
      yr.textContent = fmtYear(e.from) + " — " + fmtYear(e.to);
      // 单行放不下时折成两行:在最接近中点的空格处断开(无空格的语言不折行)
      const words = eraNm(e).split(" ");
      let cut = -1, best = Infinity;
      for (let i = 1; i < words.length; i++) {
        const d = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
        if (d < best) { best = d; cut = i; }
      }
      const name2 = cut > 0 ? [mk(25, 10.5), mk(40, 10.5)] : null;
      if (name2) { name2[0].textContent = words.slice(0, cut).join(" "); name2[1].textContent = words.slice(cut).join(" "); }
      return { x1: e.x1, x2: e.x2, g, name, name2, note, yr, natName: 1, nat2: 1, natNote: 1, natYr: 1 };
    });

    /* 泳道名(随主体滚动)与分隔线 */
    const names = $("#laneNames");
    names.style.width = (GUT - 12) + "px";
    for (const ln of lanes) {
      const lab = document.createElement("div");
      lab.className = "lane-name";
      lab.textContent = catNm(ln.cat);
      lab.style.setProperty("--c", ln.cat.color);
      lab.style.top = ((ln.y1 - ERA_H + ln.laneH / 2) / BODY_H * 100) + "%";
      names.appendChild(lab);
      el("line", { x1: 0, y1: ln.y2, x2: acc, y2: ln.y2, stroke: C.grid }, gView);
    }

    /* 派生连线 */
    const gEdges = el("g", {}, gView), gBars = el("g", {}, gView);
    const bLabels = el("g", { "pointer-events": "none" }, offs[1]);
    S.edges = [];
    for (const it of D.items) {
      if (!it.p || !itemById.has(it.p)) continue;
      const par = itemById.get(it.p);
      const cx = it.x1, cy = (it.y1 + it.y2) / 2;
      const px = par.x2 - par.x1 < 4 ? (par.x1 + par.x2) / 2 : Math.min(Math.max(cx, par.x1 + 2), par.x2 - 2);
      const py = (par.y1 + par.y2) / 2;
      const sag = Math.max(12, Math.abs(cy - py) * 0.45);
      S.edges.push({ it, par, path: el("path", {
        d: `M ${px} ${py} C ${px} ${py + (cy > py ? sag : -sag)}, ${cx} ${cy + (cy > py ? -sag : sag)}, ${cx} ${cy}`,
        fill: "none", stroke: C.edge, "stroke-width": 1.1, "stroke-dasharray": "4 3",
        "vector-effect": "non-scaling-stroke"
      }, gEdges) });
    }

    /* 职业条 + 文字 + 消亡叉 */
    S.hits = [];
    for (const it of D.items) {
      const c = catById.get(it.c);
      const alive = it.d == null;
      const g = el("g", { class: "item", "data-id": it.id }, gBars);
      el("rect", {
        x: it.x1, y: it.y1, width: Math.max(2, it.x2 - it.x1), height: BAR_H, rx: 3.5,
        fill: c.color, "fill-opacity": alive ? 1 : 0.2,
        stroke: c.color, "stroke-opacity": alive ? 0 : 0.75, "stroke-dasharray": "2 2.5",
        "vector-effect": "non-scaling-stroke"
      }, g);
      const cy = (it.y1 + it.y2) / 2;
      const label = el("text", {
        class: "bar-label", y: cy, "font-size": LABEL_FS, "dominant-baseline": "central",
        fill: alive ? onColor(c.color) : C.ink2
      }, bLabels);
      label.textContent = nm(it);
      let cross = null;
      if (!alive) {
        cross = el("path", {
          d: "M -3 -3 L 3 3 M 3 -3 L -3 3",
          stroke: c.color, "stroke-width": 1.4, "stroke-linecap": "round", fill: "none"
        }, bLabels);
      }
      it.gEl = g; it._label = label; it._cross = cross; it._cy = cy; it.hidden = false;
      it._fill = alive ? onColor(c.color) : C.ink2; it._fs = LABEL_FS; it._inside = null; // 条内文字色;后两项随标签重建复位
      S.hits.push(it);
    }
    if (selected) selected.gEl.classList.add("sel"); // 重建后保留选中态

    /* 量测文字宽度后放置标签:条内放得下则条内;否则放右侧,右侧无干净空间则放左侧 */
    for (const it of S.hits) it._natW = Math.ceil(it._label.getComputedTextLength()) || nm(it).length * LABEL_FS;
    for (const ln of lanes) {
      for (const row of ln.rows) {
        let cursor = 0; // 本行标签已占用的最右位置
        row.forEach((it, i) => {
          const next = row[i + 1], w = it._natW, barW = it.x2 - it.x1, lab = it._label;
          let mode, x, anchor = "start", halo = false;
          if (barW >= w + 14) { mode = "in"; x = it.x1 + 7; }
          else if (it.x2 + 7 + w <= (next ? next.x1 : acc) - 2) {
            mode = "right"; x = it.x2 + 7; halo = true; cursor = Math.max(cursor, x + w);
          } else if (it.x1 - 7 - w >= cursor + 4 && it.x1 - 7 - w >= 0) {
            mode = "left"; x = it.x1 - 7; anchor = "end"; halo = true;
          } else { mode = "right"; x = it.x2 + 7; halo = true; cursor = Math.max(cursor, x + w); }
          cursor = Math.max(cursor, it.x2);
          lab.setAttribute("x", x);
          lab.setAttribute("text-anchor", anchor);
          if (halo) { lab.setAttribute("paint-order", "stroke"); lab.setAttribute("stroke", C.halo); lab.setAttribute("stroke-width", 3); lab.setAttribute("fill", C.ink2); }
          it._mode = mode; it._prev = row[i - 1] || null; it._next = next || null;
        });
      }
    }

    S.rows = lanes.flatMap(ln => ln.rows); // 标签按行摆放:同一行内从左到右协调位置
    for (const e of S.eraTexts) {
      e.natName = e.name.getComputedTextLength() || 1;
      e.natNote = e.note.getComputedTextLength() || 1;
      e.natYr = e.yr.getComputedTextLength() || 1;
      if (e.name2) { // 先量测再隐藏
        e.nat2 = Math.max(e.name2[0].getComputedTextLength(), e.name2[1].getComputedTextLength()) || 1;
        for (const t of e.name2) t.setAttribute("display", "none");
      }
    }

    /* 年份轴(吸底):刻度与游标 */
    const aLabels = el("g", { transform: `translate(${GUT} 0)` }, svgAxis); // 轴内局部坐标:仅做 GUT 平移
    S.tickW = new Map();
    S.tickProbe = el("text", { class: "tick", "font-size": 10, visibility: "hidden" }, aLabels); // 量测刻度文字的实际宽度用
    S.gTicks = el("g", {}, aLabels);
    S.cursor = el("g", { opacity: 0 }, aLabels);
    S.cursorLine = el("line", { y1: 0, y2: AXIS_H, stroke: C.accent, "stroke-width": 1, "stroke-opacity": 0.55 }, S.cursor);
    S.cursorBg = el("rect", { y: AXIS_H - 21, height: 17, rx: 8.5, fill: C.halo, stroke: C.boundary }, S.cursor);
    S.cursorText = el("text", { class: "cursor-year", y: AXIS_H - 9, "text-anchor": "middle", "font-size": 11, fill: C.accent }, S.cursor);
    updateScrollState();
  }

  /* ---- 年份轴刻度:按时代分别取步长(压缩时代内不拥挤) ---- */
  function drawTicks(u0, u1) {
    const g = S.gTicks;
    while (g.firstChild) g.removeChild(g.firstChild);
    let lastRight = -Infinity; // 上一个刻度文字的右端:相邻刻度文字之间至少留 6px
    const labelW = y => { // 实测字宽并缓存:按字符数估算偏小时,相邻刻度会贴在一起
      const s = fmtYear(y);
      let w = S.tickW.get(s);
      if (w == null) { S.tickProbe.textContent = s; w = S.tickProbe.getComputedTextLength(); S.tickW.set(s, w); }
      return w;
    };
    const room = (fx, y) => { const half = labelW(y) / 2; return (fx - half < 2 ? fx - 3 : fx - half) >= lastRight + 6; }; // 按对齐边缘后的实际左端判断
    const tick = (fx, y) => {
      const w = labelW(y), half = w / 2;
      let anchor = "middle", x = fx;
      if (fx - half < 2) { anchor = "start"; x = fx - 3; } // 贴左右边缘的刻度改为对齐边缘,不被卡片裁切
      else if (fx + half > S.WT - 2) { anchor = "end"; x = fx - 1; }
      el("line", { x1: fx, y1: 0, x2: fx, y2: 5, stroke: C.tick }, g);
      el("text", { class: "tick", x, y: AXIS_H - 9, "text-anchor": anchor, "font-size": 10, fill: C.muted }, g).textContent = fmtYear(y);
      lastRight = anchor === "start" ? x + w : anchor === "end" ? x : x + half;
    };
    for (const e of S.eras) {
      const a = Math.max(u0, e.x1), b = Math.min(u1, e.x2);
      if (b - a < 0.5) continue;
      const visW = (b - a) * view.k;
      const pxPerYear = (e.x2 - e.x1) / (e.to - e.from) * view.k;
      const step = TICK_STEPS.find(s => s * pxPerYear >= 64) || TICK_STEPS[TICK_STEPS.length - 1];
      const ya = e.from + (a - e.x1) / (e.x2 - e.x1) * (e.to - e.from);
      const yb = e.from + (b - e.x1) / (e.x2 - e.x1) * (e.to - e.from);
      let n = 0;
      for (let y = Math.ceil(ya / step - 1e-9) * step; y <= yb + 1e-9; y += step) {
        const fx = xOf(y) * view.k + view.tx;
        if (!room(fx, y)) continue;
        n++;
        tick(fx, y);
      }
      if (!n && visW >= 44) { // 被压缩到放不下整步长的时代:只标一个中点年份
        const ym = Math.round((ya + yb) / 2), fx = xOf(ym) * view.k + view.tx;
        if (room(fx, ym)) tick(fx, ym);
      }
    }
  }

  /* ---- 视口变换 ---- */
  function apply() {
    const { WT } = S;
    const tf = `translate(${view.tx} 0) scale(${view.k} 1)`; // 三个偏移组已含 GUT 平移
    for (const g of S.gViews) g.setAttribute("transform", tf);
    const u0 = Math.max(0, -view.tx / view.k), u1 = Math.min(WT, (WT - view.tx) / view.k);
    drawTicks(u0, u1);
    for (const e of S.eraTexts) {
      const a = Math.max(u0, e.x1), b = Math.min(u1, e.x2);
      const visW = (b - a) * view.k;
      if (b <= a || visW < 28) { e.g.setAttribute("display", "none"); continue; }
      e.g.removeAttribute("display");
      const cx = (a + b) / 2 * view.k + view.tx;
      const fs = Math.min(ERA_FS, ERA_FS * visW * 0.92 / e.natName);
      const two = !!e.name2 && fs < 9.5; // 单行放不下:折两行
      e.name.setAttribute("display", !two && fs >= 8.5 ? "inline" : "none");
      e.name.setAttribute("font-size", fs.toFixed(2));
      e.name.setAttribute("x", cx);
      if (e.name2) {
        const fs2 = Math.min(10.5, 10.5 * visW * 0.92 / e.nat2);
        for (const t of e.name2) { t.setAttribute("display", two && fs2 >= 8 ? "inline" : "none"); t.setAttribute("font-size", fs2.toFixed(2)); t.setAttribute("x", cx); }
      }
      let sub = !two && visW >= Math.max(e.natNote, e.natYr) + 12, sx = cx;
      const half = Math.max(e.natNote, e.natYr) / 2;
      if (sub && (cx - half < 0 || cx + half > WT)) { // 贴边的时代:副标签平移进图内,放不下则不显示
        if (half * 2 <= visW) sx = Math.min(WT - half, Math.max(half, cx)); else sub = false;
      }
      for (const t of [e.note, e.yr]) { t.setAttribute("display", sub ? "inline" : "none"); t.setAttribute("x", sx); }
    }
    const style = (it, inside) => { // 标签在条内与条外之间换位时同步换样式:条内按底色取对比色,条外用墨色加浅色描边
      if (it._inside === inside) return;
      it._inside = inside;
      const lab = it._label;
      if (inside) for (const a of ["paint-order", "stroke", "stroke-width"]) lab.removeAttribute(a);
      else { lab.setAttribute("paint-order", "stroke"); lab.setAttribute("stroke", C.halo); lab.setAttribute("stroke-width", 3); }
      lab.setAttribute("fill", inside ? it._fill : C.ink2);
    };
    for (const it of S.hits) {
      const bl = it.x1 * view.k + view.tx, br = it.x2 * view.k + view.tx;
      if (it._cross) it._cross.setAttribute("transform", `translate(${br} ${it._cy})`);
      it._label.setAttribute("display", "none");
      const left = Math.max(bl, 0), right = Math.min(br, WT), pad = Math.max(7, 0.82 * view.k), avail = right - left - pad * 2; // 条内两侧留白:随圆角的横向拉伸略增;被视图边缘截断的条只算可见部分
      // 条内:可见部分放得下就放在条内(建图时太短、放大后够长的条同样适用);建图时放在条内的,可见部分变短后先缩字号
      const fs = avail >= it._natW + 14 ? LABEL_FS : it._mode === "in" ? Math.min(LABEL_FS, Math.max(8.5, LABEL_FS * avail / it._natW)) : 0;
      it._in = br >= 6 && bl <= WT && !!fs && it._natW * fs / LABEL_FS <= avail;
      if (it._in) {
        style(it, true);
        it._label.setAttribute("display", "inline");
        it._label.setAttribute("text-anchor", "start");
        it._label.setAttribute("x", left + pad); // 起点早于视图的长条,标签钳到可见左缘
        if (it._fs !== fs) { it._fs = fs; it._label.setAttribute("font-size", fs.toFixed(2)); }
      }
    }
    // 外置标签:先放在 build() 选定的一侧;该侧在当前缩放下放不下(压到相邻条或超出绘图区)就换到另一侧,两侧都不行则隐藏
    for (const row of S.rows) {
      let taken = -Infinity; // 前一条右侧标签的右端:同一间隙里的左侧标签要让开
      for (const it of row) {
        if (it._in) { taken = -Infinity; continue; }
        const w = it._natW, bl = it.x1 * view.k + view.tx, br = it.x2 * view.k + view.tx, p = it._prev, n = it._next;
        const r0 = br + 7 + w, l0 = bl - 7 - w;
        const okR = br + 7 >= 0 && r0 <= WT - 2 && (!n || r0 <= n.x1 * view.k + view.tx - 1);
        const okL = l0 >= 0 && l0 >= taken && bl - 7 <= WT - 2 && (!p || l0 >= p.x2 * view.k + view.tx + 1);
        const right = it._mode === "left" ? !okL && okR : okR;
        it._label.setAttribute("display", okR || okL ? "inline" : "none");
        if (!okR && !okL) { taken = -Infinity; continue; }
        it._label.setAttribute("text-anchor", right ? "start" : "end");
        it._label.setAttribute("x", right ? br + 7 : bl - 7);
        style(it, false);
        taken = right ? r0 + 4 : -Infinity;
      }
    }
    $("#kLabel").textContent = Math.round(view.k * 10) / 10 + "×";
    // 预设按钮的选中态
    const y0 = tOf(u0), y1 = tOf(u1), near = (a, b, tol) => Math.abs(a - b) <= tol;
    $("#btnFit").classList.toggle("on", view.k <= 1.0001);
    $("#btn1700").classList.toggle("on", view.k > 1.0001 && near(y0, 1700, 2) && near(y1, NOW, 1));
    $("#btn2000").classList.toggle("on", view.k > 1.0001 && near(y0, 2000, 1) && near(y1, NOW, 1));
  }
  function clampKT(k, tx) {
    k = Math.min(K_MAX, Math.max(1, k));
    return [k, Math.min(0, Math.max(S.WT * (1 - k), tx))];
  }
  function clampView() { [view.k, view.tx] = clampKT(view.k, view.tx); apply(); }

  /* ---- 视图动画 ---- */
  let anim = 0;
  function cancelAnim() { if (anim) { cancelAnimationFrame(anim); anim = 0; } }
  function animateTo(k1, tx1) {
    cancelAnim();
    const k0 = view.k, t0 = view.tx, dur = REDUCE ? 0 : 380, start = performance.now();
    const ease = p => 1 - Math.pow(1 - p, 3);
    const step = now => {
      const p = dur ? Math.min(1, (now - start) / dur) : 1, e = ease(p);
      view.k = k0 + (k1 - k0) * e; view.tx = t0 + (tx1 - t0) * e; apply();
      anim = p < 1 ? requestAnimationFrame(step) : 0;
    };
    anim = requestAnimationFrame(step);
  }
  function targetOf(fromY, toY) {
    const x1 = xOf(fromY), x2 = xOf(toY), k = x2 > x1 ? S.WT / (x2 - x1) : K_MAX;
    return clampKT(k, -x1 * k);
  }
  function zoomTo(fromY, toY) { cancelAnim(); [view.k, view.tx] = targetOf(fromY, toY); apply(); }
  const flyTo = (fromY, toY) => animateTo(...targetOf(fromY, toY));
  function zoomAt(ux, factor) {
    cancelAnim();
    const k0 = view.k;
    [view.k, view.tx] = clampKT(k0 * factor, view.tx + ux * (k0 - k0 * factor));
    apply();
  }
  function flyZoom(factor) { // 以视图中心为锚点缩放
    const c = S.WT / 2, k0 = view.k, k1 = k0 * factor;
    animateTo(...clampKT(k1, c - ((c - view.tx) / k0) * k1));
  }
  function rebuild(keepView) {
    cancelAnim();
    let keep = null;
    if (keepView && S.WT) {
      keep = view.k <= 1.0001 ? { overview: true }
        : { y0: tOf(-view.tx / view.k), y1: tOf((S.WT - view.tx) / view.k) };
    }
    build();
    if (!keep) zoomTo(1700, NOW); // 初始聚焦工业革命以后;“复位全览”看朝代式全景
    else if (keep.overview) { view.k = 1; view.tx = 0; apply(); }
    else zoomTo(keep.y0, keep.y1);
  }

  /* ---- 交互 ---- */
  let drag = null, moved = false;
  function toUser(ev) {
    const r = svg.getBoundingClientRect();
    const sx = (ev.clientX - r.left) / r.width * S.VW - S.GUT;
    const sy = (ev.clientY - r.top) / r.height * (S.HT - ERA_H - AXIS_H) + ERA_H;
    return { ux: (sx - view.tx) / view.k, sy };
  }
  function hitTest(ux, sy) {
    for (const it of S.hits)
      if (!it.hidden && ux >= it.x1 - 2 && ux <= it.x2 + 2 && sy >= it.y1 - 1 && sy <= it.y2 + 1) return it;
    return null;
  }
  function setHover(it) { for (const h of S.hits) h.gEl.classList.toggle("hover", h === it); }
  function setSelect(it) {
    if (selected) selected.gEl.classList.remove("sel");
    selected = it;
    if (it) it.gEl.classList.add("sel");
  }
  function hideTip() { tip.classList.remove("show"); }

  // Ctrl/⌘+滚轮(含触控板双指捏合)缩放;触控板横向滑动平移;普通纵向滚轮留给图表/页面滚动
  scroller.addEventListener("wheel", ev => {
    const zoom = ev.ctrlKey || ev.metaKey;
    const horiz = Math.abs(ev.deltaX) > Math.abs(ev.deltaY);
    if (!zoom && !horiz) return;
    ev.preventDefault();
    if (zoom) zoomAt(toUser(ev).ux, Math.exp(-Math.sign(ev.deltaY) * Math.min(0.4, Math.abs(ev.deltaY) * 0.012)));
    else { cancelAnim(); view.tx -= ev.deltaX * (S.WT / svg.getBoundingClientRect().width); clampView(); }
  }, { passive: false });

  svg.addEventListener("pointerdown", ev => {
    cancelAnim();
    drag = { x: ev.clientX, tx: view.tx }; moved = false;
    try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* 合成事件无活动指针时忽略 */ }
  });
  svg.addEventListener("pointermove", ev => {
    const { ux, sy } = toUser(ev);
    if (drag) {
      if (Math.abs(ev.clientX - drag.x) > 4) moved = true;
      view.tx = drag.tx + (ev.clientX - drag.x) / svg.getBoundingClientRect().width * S.VW;
      clampView();
    }
    const it = moved ? null : hitTest(ux, sy);
    setHover(it);
    if (it) {
      const c = catById.get(it.c);
      tip.innerHTML = `<div class="tip-head"><i class="dot" style="background:${c.color}"></i><b>${nm(it)}</b>${altNm(it) ? `<span>${altNm(it)}</span>` : ""}</div>` +
        `<div class="tip-meta">${fmtSpan(it)} · ${regionNm(it.g)} · ${catNm(c)}</div><div class="tip-desc">${ds(it)}</div>`;
      tip.classList.add("show");
      const x0 = scroller.clientLeft + ev.clientX - scroller.getBoundingClientRect().left;
      const y0 = scroller.clientTop + ev.clientY - scroller.getBoundingClientRect().top + scroller.scrollTop;
      let tx = x0 + 16, ty = y0 + 16;
      if (tx + tip.offsetWidth > scroller.clientWidth - 8) tx = x0 - tip.offsetWidth - 12;
      const top = scroller.scrollTop;
      if (ty + tip.offsetHeight > top + scroller.clientHeight - 8) ty = y0 - tip.offsetHeight - 12;
      tip.style.left = Math.max(4, tx) + "px"; tip.style.top = Math.max(top + 4, ty) + "px";
    } else hideTip();
    if (sy > ERA_H && sy < S.HT - AXIS_H) {
      S.cursor.setAttribute("opacity", 1);
      const x = ux * view.k + view.tx;
      S.cursorLine.setAttribute("x1", x); S.cursorLine.setAttribute("x2", x);
      S.cursorText.textContent = fmtYear(tOf(ux));
      const w = Math.ceil(S.cursorText.getComputedTextLength()), pad = 7;
      const cx = Math.min(S.WT - w / 2 - pad - 2, Math.max(w / 2 + pad + 2, x)); // 年份标签始终留在图内
      S.cursorText.setAttribute("x", cx);
      S.cursorBg.setAttribute("x", cx - w / 2 - pad); S.cursorBg.setAttribute("width", w + pad * 2);
    } else S.cursor.setAttribute("opacity", 0);
  });
  svg.addEventListener("pointerup", ev => {
    const click = drag && !moved; drag = null;
    if (!click) return;
    const { ux, sy } = toUser(ev);
    const it = hitTest(ux, sy);
    if (it) openPanel(it); else setSelect(null); // 点空白处取消选中
  });
  svg.addEventListener("pointercancel", () => { drag = null; });
  svg.addEventListener("pointerleave", () => { hideTip(); S.cursor.setAttribute("opacity", 0); setHover(null); });

  // 滚动时给吸顶表头/吸底年份轴加投影,提示上下还有内容
  function updateScrollState() {
    scroller.classList.toggle("at-top", scroller.scrollTop < 4);
    scroller.classList.toggle("at-bottom", scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 4);
  }
  scroller.addEventListener("scroll", updateScrollState, { passive: true });

  /* ---- 详情面板 ---- */
  function chain(it) {
    const out = []; let cur = it;
    while (cur && cur.p && itemById.has(cur.p)) { cur = itemById.get(cur.p); out.unshift(cur); }
    return out;
  }
  const childrenOf = it => D.items.filter(i => i.p === it.id);
  function openPanel(it) {
    const c = catById.get(it.c), t = L(), alive = it.d == null;
    const refs = (it.r || []).map(r => `<li><a href="${refHref(r)}" target="_blank" rel="noopener">${refLabel(r)}<span class="ext">↗</span></a></li>`).join("");
    const pill = x => `<button class="pill" data-id="${x.id}" type="button">${nm(x)}</button>`;
    const anc = chain(it).map(pill).join('<span class="ar">→</span>');
    const kids = childrenOf(it).map(pill).join("");
    const body = $("#panelBody");
    body.innerHTML = `
      <p class="overline">${t.occupationLabel}</p>
      <h2>${nm(it)}${altNm(it) ? ` <small>${altNm(it)}</small>` : ""}</h2>
      <p class="meta"><span class="tag" style="--c:${c.color}">${catNm(c)}</span><span class="region">${regionNm(it.g)}</span>
      <span class="status ${alive ? "alive" : "extinct"}">${fmtSpan(it)} · ${alive ? t.aliveWord : t.extinctWord}</span></p>
      <p class="desc">${ds(it)}</p>
      ${anc ? `<div class="block"><p class="overline">${t.chainFrom}</p><p class="chain">${anc}</p></div>` : ""}
      ${kids ? `<div class="block"><p class="overline">${t.chainKids}</p><p class="chain">${kids}</p></div>` : ""}
      ${refs ? `<div class="block"><p class="overline">${t.refsH}</p><ul class="refs">${refs}</ul></div>` : ""}`;
    body.querySelectorAll(".pill").forEach(b => b.addEventListener("click", () => openPanel(itemById.get(b.dataset.id))));
    body.classList.remove("enter"); void body.offsetWidth; body.classList.add("enter"); // 重新触发入场动画
    setSelect(it);
  }

  /* ---- 筛选与搜索 ---- */
  const catOn = new Set(D.cats.map(c => c.id));
  let mode = "all", q = "", region = "all";
  function matches(it) {
    if (!catOn.has(it.c)) return false;
    if (region !== "all" && it.g !== region) return false;
    if (mode === "extinct" && it.d == null) return false;
    if (mode === "alive" && it.d != null) return false;
    if (mode === "new2000" && it.b < 2000) return false;
    if (q && !(it.n + " " + it.en + " " + it.desc + " " + it.dEn).toLowerCase().includes(q)) return false;
    return true;
  }
  function refresh() {
    for (const it of S.hits) {
      it.hidden = !matches(it);
      it.gEl.style.opacity = it.hidden ? 0.06 : "";
      it._label.style.opacity = it.hidden ? 0.1 : "";
      if (it._cross) it._cross.style.opacity = it.hidden ? 0.1 : "";
    }
    for (const e of S.edges) e.path.style.opacity = (e.it.hidden || e.par.hidden) ? 0.05 : "";
    for (const h of hooks) h();
  }

  /* ---- 界面文案与控件 ---- */
  function setChrome() {
    const t = L(), num = n => n.toLocaleString(lang === "zh" ? "zh-CN" : "en-US");
    $("#overline").textContent = t.overline;
    $("#title").textContent = t.title;
    $("#sub").innerHTML = t.subtitle;
    const span = Math.round((NOW - D.eras[0].from) / 1000) * 1000;
    $("#stats").innerHTML = [
      [num(D.items.length), t.statOccupations],
      [num(new Set(D.items.map(i => i.g)).size), t.statRegions],
      [num(D.items.filter(i => i.d != null).length), t.statExtinct],
      [t.statSpan.replace("{Y}", num(span)), t.statYears]
    ].map(([v, l]) => `<div class="stat"><dt>${l}</dt><dd>${v}</dd></div>`).join("");

    $("#catLabel").textContent = t.catLabel;
    $("#regionLabel").textContent = t.regionLabel;
    for (const lab of document.querySelectorAll("#modeSeg label")) $("span", lab).textContent = t["mode_" + lab.querySelector("input").value];
    $("#q").placeholder = t.searchPh; $("#q").setAttribute("aria-label", t.searchPh);
    $("#reg").setAttribute("aria-label", t.regionLabel);
    $("#viewTimeline").setAttribute("aria-label", t.view_timeline); $("#viewCanvas").setAttribute("aria-label", t.view_tour); $("#treeSvg").setAttribute("aria-label", t.view_tree); $("#viewTax").setAttribute("aria-label", t.view_tax); $("#viewCatalog").setAttribute("aria-label", t.view_catalog);
    $("#btnFit").textContent = t.btnFit;
    $("#btn1700").textContent = t.btn1700;
    $("#btn2000").textContent = t.btn2000;
    $("#btnIn").textContent = "+"; $("#btnOut").textContent = "−";
    $("#btnIn").setAttribute("aria-label", t.zoomIn); $("#btnOut").setAttribute("aria-label", t.zoomOut);
    $("#hint").textContent = t.hint;
    $("#legend").innerHTML = t.legend;
    $("#notesH").textContent = t.notesH;
    $("#notesBody").innerHTML = t.notesBody + t.scopeNote;
    $("#sourcesH").textContent = t.sourcesH;
    $("#srcList").innerHTML = D.sources.map(s => `<li><a href="${s.u}" target="_blank" rel="noopener">${srcLabel(s)}<span class="ext">↗</span></a></li>`).join("");

    const chips = $("#catChips");
    chips.replaceChildren();
    for (const c of D.cats) {
      const lab = document.createElement("label");
      lab.className = "cat-chip";
      lab.title = catNm(c);
      const inp = document.createElement("input");
      inp.type = "checkbox"; inp.checked = true; inp.dataset.cat = c.id;
      inp.style.setProperty("--c", c.color);
      inp.setAttribute("aria-label", catNm(c));
      lab.append(inp, document.createTextNode(catShort(c)));
      chips.appendChild(lab);
      inp.addEventListener("change", () => { inp.checked ? catOn.add(c.id) : catOn.delete(c.id); refresh(); });
    }
    const sel = $("#reg");
    sel.replaceChildren();
    sel.add(new Option(t.regionAll, "all"));
    const used = new Set(D.items.map(i => i.g));
    for (const r of D.regions) if (used.has(r.id)) sel.add(new Option(zh() ? r.zh : r.en, r.id));
    sel.addEventListener("change", () => { region = sel.value; refresh(); });

    for (const b of document.querySelectorAll(".lang-btn")) {
      b.classList.toggle("active", b.dataset.lang === lang);
      b.onclick = () => {
        if (b.dataset.lang === lang) return;
        try { localStorage.setItem("occ-lang", b.dataset.lang); } catch (e) { /* ignore */ }
        location.reload();
      };
    }
  }

  document.querySelectorAll("input[name=mode]").forEach(r => r.addEventListener("change", () => { mode = r.value; refresh(); }));
  $("#q").addEventListener("input", ev => { q = ev.target.value.trim().toLowerCase(); refresh(); });
  $("#btnFit").addEventListener("click", () => animateTo(1, 0));
  $("#btn1700").addEventListener("click", () => flyTo(1700, NOW));
  $("#btn2000").addEventListener("click", () => flyTo(2000, NOW));
  $("#btnIn").addEventListener("click", () => flyZoom(1.5));
  $("#btnOut").addEventListener("click", () => flyZoom(1 / 1.5));

  let rt;
  window.addEventListener("resize", () => { // 时间轴隐藏时其宽度为 0,不重建;回到该视图时会整体重建
    if ($("#viewTimeline").hidden) return;
    clearTimeout(rt); rt = setTimeout(() => rebuild(true), 120);
  });

  /* ---- 初始化 ---- */
  setChrome();
  rebuild(false);
  refresh();

  /* ---- 对外接口:扩展视图(views.js)使用 ---- */
  function saveView() {
    savedView = view.k <= 1.0001 ? { overview: true }
      : { y0: tOf(-view.tx / view.k), y1: tOf((S.WT - view.tx) / view.k) };
  }
  function showFull(restore) { // 重建完整时间轴;restore 为真时回到离开前的视图(需在可见状态下调用)
    cancelAnim(); hideTip(); build();
    if (restore && savedView) {
      if (savedView.overview) { view.k = 1; view.tx = 0; apply(); } else zoomTo(savedView.y0, savedView.y1);
    } else zoomTo(1700, NOW);
    refresh();
  }
  window.OCCApp = {
    D, L, zh, nm, altNm, ds, catNm, regionNm, fmtSpan, fmtYear, onColor, catById, itemById,
    openPanel, setSelect, hideTip, matches, refresh,
    onChange: fn => hooks.push(fn),
    timeline: { save: saveView, showFull }
  };
})();
