/* 职业演化时间轴 · 渲染与交互(无依赖,中英双语)
 * 架构:图表为自带滚动的容器,内含三块 1:1 像素映射的 SVG:
 *  - 表头(吸顶):时代带与时代名;主体:职业条;年份轴(吸底):刻度与游标。
 *  - 每块 SVG 内:缩放层(时代带/连线/职业条)随视图变换;静态层(文字/刻度)按 k/tx 换算落点,字号恒定。
 *  - 窗口尺寸变化时整体重建并保留视图;语言切换写入 localStorage 后整页重载。
 */
(function () {
  "use strict";
  const D = window.OCC;
  const NOW = 2026;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const ERA_H = 62, AXIS_H = 24, ROW_H = 24, BAR_H = 17, LANE_PAD = 8;
  const LABEL_FS = 11.5, ERA_FS = 14, K_MAX = 14;
  const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000, 2000, 5000]; // 升序:取满足间距的最小步长
  const DARK_TEXT = "#443d34";

  /* ---- 语言 ---- */
  let lang;
  try { lang = localStorage.getItem("occ-lang"); } catch (e) { /* 存储不可用时退回浏览器语言 */ }
  if (lang !== "zh" && lang !== "en") lang = /^zh/i.test(navigator.language) ? "zh" : "en";
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = D.i18n[lang].docTitle;
  const L = () => D.i18n[lang];
  const zh = () => lang === "zh";
  const nm = it => (zh() ? it.n : it.en);
  const altNm = it => (zh() ? it.en : it.n); // 副标题用另一语言的名称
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
    if (r.w) return "https://en.wikipedia.org/wiki/" + encodeURIComponent(r.w.replace(/ /g, "_"));
    if (r.wz) return "https://zh.wikipedia.org/wiki/" + encodeURIComponent(r.wz);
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
    return 1.05 / l >= l / (luminance(DARK_TEXT) + 0.05) ? "#fff" : DARK_TEXT;
  }

  /* ---- 可重建的布局状态(随容器宽度重建) ---- */
  const S = { GUT: 0, VW: 0, WT: 0, HT: 0, eras: [], lanes: [], hits: [], edges: [], eraTexts: [], gViews: [] };
  const view = { k: 1, tx: 0 };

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
    scroller.style.height = Math.round(Math.min(HT, Math.max(340, window.innerHeight * 0.78))) + "px";

    svgHeader.setAttribute("viewBox", `0 0 ${VW} ${ERA_H}`);
    svg.setAttribute("viewBox", `0 0 ${VW} ${BODY_H}`);
    svgAxis.setAttribute("viewBox", `0 0 ${VW} ${AXIS_H}`);
    const offs = [
      el("g", { transform: `translate(${GUT} 0)` }, svgHeader),
      el("g", { transform: `translate(${GUT} ${-ERA_H})` }, svg),
      el("g", { transform: `translate(${GUT} ${-(HT - AXIS_H)})` }, svgAxis)
    ];
    const hView = el("g", {}, offs[0]), gView = el("g", {}, offs[1]), aView = el("g", {}, offs[2]);
    S.gViews = [hView, gView, aView];
    const bandFill = i => (i % 2 ? "#e9e2d5" : "#f1ebe1");
    const bandsOf = (g, y, h) => {
      S.eras.forEach((e, i) => {
        el("rect", { x: e.x1, y, width: e.x2 - e.x1, height: h, fill: bandFill(i) }, g);
        el("line", { x1: e.x1, y1: y, x2: e.x1, y2: y + h, stroke: "#d5cbbb" }, g);
      });
      el("line", { x1: acc, y1: y, x2: acc, y2: y + h, stroke: "#d5cbbb" }, g);
    };
    bandsOf(hView, 0, ERA_H);
    bandsOf(gView, ERA_H, BODY_H);
    bandsOf(aView, HT - AXIS_H, AXIS_H);
    el("line", { x1: 0, y1: ERA_H - 0.5, x2: acc, y2: ERA_H - 0.5, stroke: "#c9c0af" }, offs[0]);
    el("line", { x1: 0, y1: HT - AXIS_H + 0.5, x2: acc, y2: HT - AXIS_H + 0.5, stroke: "#c9c0af" }, offs[2]);

    /* 时代名:静态层,按可见部分宽度自适应字号 */
    const hLabels = el("g", { "pointer-events": "none" }, offs[0]);
    S.eraTexts = S.eras.map(e => {
      const cx = (e.x1 + e.x2) / 2;
      const g = el("g", {}, hLabels);
      const mk = (y, fs) => el("text", { x: cx, y, "text-anchor": "middle", "font-size": fs, "font-weight": 700, fill: "#6b6156" }, g);
      const name = mk(20, ERA_FS);
      const note = el("text", { x: cx, y: 35, "text-anchor": "middle", "font-size": 10, fill: "#8f8678" }, g);
      const yr = el("text", { x: cx, y: 49, "text-anchor": "middle", "font-size": 10, fill: "#a39a8b" }, g);
      name.textContent = eraNm(e); note.textContent = eraNote(e);
      yr.textContent = fmtYear(e.from) + " — " + fmtYear(e.to);
      // 单行放不下时折成两行:在最接近中点的空格处断开(无空格的语言不折行)
      const words = eraNm(e).split(" ");
      let cut = -1, best = Infinity;
      for (let i = 1; i < words.length; i++) {
        const d = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
        if (d < best) { best = d; cut = i; }
      }
      const name2 = cut > 0 ? [mk(23, 11), mk(37, 11)] : null;
      if (name2) { name2[0].textContent = words.slice(0, cut).join(" "); name2[1].textContent = words.slice(cut).join(" "); }
      return { x1: e.x1, x2: e.x2, g, name, name2, note, yr, natName: 1, nat2: 1, natNote: 1, natYr: 1 };
    });

    /* 泳道名(随主体滚动)与分隔线 */
    const names = $("#laneNames");
    names.style.width = (GUT - 10) + "px";
    for (const ln of lanes) {
      const lab = document.createElement("div");
      lab.className = "lane-name";
      lab.textContent = catNm(ln.cat);
      lab.style.setProperty("--c", ln.cat.color);
      lab.style.top = ((ln.y1 - ERA_H + ln.laneH / 2) / BODY_H * 100) + "%";
      names.appendChild(lab);
      el("line", { x1: 0, y1: ln.y2, x2: acc, y2: ln.y2, stroke: "#ddd4c3" }, gView);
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
        fill: "none", stroke: "#8f8678", "stroke-width": 1.1, "stroke-dasharray": "4 3",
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
        x: it.x1, y: it.y1, width: Math.max(2, it.x2 - it.x1), height: BAR_H, rx: 4,
        fill: c.color, "fill-opacity": alive ? 0.92 : 0.34,
        stroke: c.color, "stroke-opacity": alive ? 0 : 0.85, "stroke-dasharray": "3 2",
        "vector-effect": "non-scaling-stroke"
      }, g);
      const cy = (it.y1 + it.y2) / 2;
      const label = el("text", {
        class: "bar-label", y: cy, "font-size": LABEL_FS, "dominant-baseline": "central",
        fill: alive ? onColor(c.color) : "#5c554b"
      }, bLabels);
      label.textContent = nm(it);
      let cross = null;
      if (!alive) {
        cross = el("path", {
          d: "M -3.2 -3.2 L 3.2 3.2 M 3.2 -3.2 L -3.2 3.2",
          stroke: c.color, "stroke-width": 1.6, "stroke-linecap": "round", fill: "none"
        }, bLabels);
      }
      it.gEl = g; it._label = label; it._cross = cross; it._cy = cy; it.hidden = false;
      S.hits.push(it);
    }

    /* 量测文字宽度后放置标签:条内放得下则条内;否则放右侧,右侧无干净空间则放左侧 */
    for (const it of S.hits) it._natW = Math.ceil(it._label.getComputedTextLength()) || nm(it).length * LABEL_FS;
    for (const ln of lanes) {
      for (const row of ln.rows) {
        let cursor = 0; // 本行标签已占用的最右位置
        row.forEach((it, i) => {
          const next = row[i + 1], w = it._natW, barW = it.x2 - it.x1, lab = it._label;
          let mode, x, anchor = "start", halo = false;
          if (barW >= w + 12) { mode = "in"; x = it.x1 + 6; }
          else if (it.x2 + 6 + w <= (next ? next.x1 : acc) - 2) {
            mode = "right"; x = it.x2 + 6; halo = true; cursor = Math.max(cursor, x + w);
          } else if (it.x1 - 6 - w >= cursor + 4 && it.x1 - 6 - w >= 0) {
            mode = "left"; x = it.x1 - 6; anchor = "end"; halo = true;
          } else { mode = "right"; x = it.x2 + 6; halo = true; cursor = Math.max(cursor, x + w); }
          cursor = Math.max(cursor, it.x2);
          lab.setAttribute("x", x);
          lab.setAttribute("text-anchor", anchor);
          if (halo) { lab.setAttribute("paint-order", "stroke"); lab.setAttribute("stroke", "#f6f3ee"); lab.setAttribute("stroke-width", 3); lab.setAttribute("fill", "#5c554b"); }
          it._lx = x; it._mode = mode; it._prev = row[i - 1] || null; it._next = next || null;
        });
      }
    }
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
    S.gTicks = el("g", {}, aLabels);
    S.cursor = el("g", { opacity: 0 }, aLabels);
    S.cursorLine = el("line", { y1: 0, y2: AXIS_H, stroke: "#8a8172", "stroke-width": 0.8, "stroke-dasharray": "2 2" }, S.cursor);
    S.cursorText = el("text", { y: AXIS_H - 6, "font-size": 11, fill: "#6b6156", "font-weight": 700 }, S.cursor);
  }

  /* ---- 年份轴刻度:按时代分别取步长(压缩时代内不拥挤) ---- */
  function drawTicks(u0, u1) {
    const g = S.gTicks;
    while (g.firstChild) g.removeChild(g.firstChild);
    let lastX = -1e9, lastHalf = 0; // 上一个刻度的位置与半宽:相邻刻度文字不贴合
    const labelW = y => { let w = 0; for (const ch of fmtYear(y)) w += ch.charCodeAt(0) > 0x2e7f ? 10 : 5.6; return w; };
    const room = (fx, half) => fx - lastX >= lastHalf + half + 6;
    const tick = (fx, y) => {
      el("line", { x1: fx, y1: 0, x2: fx, y2: 4, stroke: "#c9c0af" }, g);
      el("text", { x: fx, y: AXIS_H - 6, "text-anchor": "middle", "font-size": 10, fill: "#8f8678" }, g).textContent = fmtYear(y);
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
        const fx = xOf(y) * view.k + view.tx, half = labelW(y) / 2;
        if (!room(fx, half)) continue;
        lastX = fx; lastHalf = half; n++;
        tick(fx, y);
      }
      if (!n && visW >= 44) { // 被压缩到放不下整步长的时代:只标一个中点年份
        const ym = Math.round((ya + yb) / 2), fx = xOf(ym) * view.k + view.tx, half = labelW(ym) / 2;
        if (room(fx, half)) { lastX = fx; lastHalf = half; tick(fx, ym); }
      }
    }
  }

  /* ---- 视口变换 ---- */
  function apply() {
    const { WT, HT } = S;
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
        const fs2 = Math.min(11, 11 * visW * 0.92 / e.nat2);
        for (const t of e.name2) { t.setAttribute("display", two && fs2 >= 8 ? "inline" : "none"); t.setAttribute("font-size", fs2.toFixed(2)); t.setAttribute("x", cx); }
      }
      const sub = !two && visW >= Math.max(e.natNote, e.natYr) + 12;
      for (const t of [e.note, e.yr]) { t.setAttribute("display", sub ? "inline" : "none"); t.setAttribute("x", cx); }
    }
    for (const it of S.hits) {
      const bl = it.x1 * view.k + view.tx, br = it.x2 * view.k + view.tx;
      let L = 0, fs = LABEL_FS, show = true;
      if (it._mode === "in") {
        if (br < 6) show = false; // 条已整体移出视图左侧
        else {
          const left = Math.max(bl, 0);
          L = Math.max(it._lx * view.k + view.tx, left + 6); // 起点早于视图的长条,标签钳到可见左缘
          const avail = br - left - 12; // 可见部分两侧各留 6px
          if (avail < it._natW) { // 放不下标签:按可见宽度缩字号,仍放不下则不显示
            fs = Math.max(8.5, LABEL_FS * avail / it._natW);
            if (it._natW * fs / LABEL_FS > avail) show = false;
          }
        }
      } else {
        L = it._lx * view.k + view.tx;
        const l0 = it._mode === "left" ? L - it._natW : L, r0 = l0 + it._natW;
        show = l0 <= WT - 2 && r0 >= 2;
        // 外置标签压到相邻条上时先隐藏,放大到放得下再显示
        if (show && it._mode === "right" && it._next && r0 > it._next.x1 * view.k + view.tx + 2) show = false;
        if (show && it._mode === "left" && it._prev && l0 < it._prev.x2 * view.k + view.tx - 2) show = false;
      }
      it._label.setAttribute("display", show ? "inline" : "none");
      if (show) {
        it._label.setAttribute("x", L);
        if (it._fs !== fs) { it._fs = fs; it._label.setAttribute("font-size", fs.toFixed(2)); }
      }
      if (it._cross) it._cross.setAttribute("transform", `translate(${br} ${it._cy})`);
    }
    $("#kLabel").textContent = Math.round(view.k * 10) / 10 + "×";
  }
  function clampView() {
    view.k = Math.min(K_MAX, Math.max(1, view.k));
    view.tx = Math.min(0, Math.max(S.WT * (1 - view.k), view.tx));
  }
  function zoomTo(fromY, toY) {
    const x1 = xOf(fromY), x2 = xOf(toY);
    view.k = x2 > x1 ? S.WT / (x2 - x1) : K_MAX;
    view.tx = -x1 * view.k;
    clampView(); apply();
  }
  function zoomAt(ux, factor) {
    const k0 = view.k;
    view.k = k0 * factor;
    view.tx += ux * (k0 - view.k);
    clampView(); apply();
  }
  function rebuild(keepView) {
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

  // Ctrl/⌘+滚轮(含触控板双指捏合)缩放;触控板横向滑动平移;普通纵向滚轮留给图表/页面滚动
  scroller.addEventListener("wheel", ev => {
    const zoom = ev.ctrlKey || ev.metaKey;
    const horiz = Math.abs(ev.deltaX) > Math.abs(ev.deltaY);
    if (!zoom && !horiz) return;
    ev.preventDefault();
    if (zoom) zoomAt(toUser(ev).ux, Math.exp(-Math.sign(ev.deltaY) * Math.min(0.4, Math.abs(ev.deltaY) * 0.012)));
    else { view.tx -= ev.deltaX * (S.WT / svg.getBoundingClientRect().width); clampView(); apply(); }
  }, { passive: false });

  svg.addEventListener("pointerdown", ev => {
    drag = { x: ev.clientX, tx: view.tx }; moved = false;
    try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* 合成事件无活动指针时忽略 */ }
  });
  svg.addEventListener("pointermove", ev => {
    const { ux, sy } = toUser(ev);
    if (drag) {
      if (Math.abs(ev.clientX - drag.x) > 4) moved = true;
      view.tx = drag.tx + (ev.clientX - drag.x) / svg.getBoundingClientRect().width * S.VW;
      clampView(); apply();
    }
    const it = moved ? null : hitTest(ux, sy);
    setHover(it);
    if (it) {
      tip.innerHTML = `<b>${nm(it)}</b> <i>${altNm(it)}</i> · ${regionNm(it.g)}<br>${fmtSpan(it)} · ${catNm(catById.get(it.c))}<br><span>${ds(it).slice(0, 110)}…</span>`;
      tip.style.display = "block";
      const x0 = scroller.clientLeft + ev.clientX - scroller.getBoundingClientRect().left;
      const y0 = scroller.clientTop + ev.clientY - scroller.getBoundingClientRect().top + scroller.scrollTop;
      let tx = x0 + 14, ty = y0 + 14;
      if (tx + tip.offsetWidth > scroller.clientWidth - 8) tx = x0 - tip.offsetWidth - 10;
      const top = scroller.scrollTop;
      if (ty + tip.offsetHeight > top + scroller.clientHeight - 8) ty = y0 - tip.offsetHeight - 10;
      tip.style.left = Math.max(4, tx) + "px"; tip.style.top = Math.max(top + 4, ty) + "px";
    } else tip.style.display = "none";
    if (sy > ERA_H && sy < S.HT - AXIS_H) {
      S.cursor.setAttribute("opacity", 1);
      const x = ux * view.k + view.tx;
      S.cursorLine.setAttribute("x1", x); S.cursorLine.setAttribute("x2", x);
      S.cursorText.setAttribute("x", x); S.cursorText.textContent = fmtYear(tOf(ux));
      S.cursorText.setAttribute("text-anchor", x < 36 ? "start" : x > S.WT - 36 ? "end" : "middle");
    } else S.cursor.setAttribute("opacity", 0);
  });
  svg.addEventListener("pointerup", ev => {
    const click = drag && !moved; drag = null;
    if (!click) return;
    const { ux, sy } = toUser(ev);
    const it = hitTest(ux, sy);
    if (it) openPanel(it);
  });
  svg.addEventListener("pointercancel", () => { drag = null; });
  svg.addEventListener("pointerleave", () => {
    tip.style.display = "none"; S.cursor.setAttribute("opacity", 0); setHover(null);
  });

  /* ---- 详情面板 ---- */
  function chain(it) {
    const out = []; let cur = it;
    while (cur && cur.p && itemById.has(cur.p)) { cur = itemById.get(cur.p); out.unshift(cur); }
    return out;
  }
  const childrenOf = it => D.items.filter(i => i.p === it.id);
  function openPanel(it) {
    const c = catById.get(it.c), t = L();
    const refs = (it.r || []).map(r => `<li><a href="${refHref(r)}" target="_blank" rel="noopener">${refLabel(r)}</a></li>`).join("");
    const anc = chain(it).map(a => `<button class="chain" data-id="${a.id}" type="button">${nm(a)}</button>`).join(" → ");
    const kids = childrenOf(it).map(k => `<button class="chain" data-id="${k.id}" type="button">${nm(k)}</button>`).join(" ");
    $("#panelBody").innerHTML = `
      <h2 style="color:${c.color}">${nm(it)} <small>${altNm(it)}</small></h2>
      <p class="meta"><span class="chip" style="background:${c.color}">${catNm(c)}</span>
      <span class="region">${regionNm(it.g)}</span>
      <span class="${it.d == null ? "alive" : "extinct"}">${fmtSpan(it)} · ${it.d == null ? t.aliveWord : t.extinctWord}</span></p>
      <p class="desc">${ds(it)}</p>
      ${anc ? `<p class="chain-line">${t.chainFrom} ${anc}</p>` : ""}
      ${kids ? `<p class="chain-line">${t.chainKids} ${kids}</p>` : ""}
      ${refs ? `<h3>${t.refsH}</h3><ul class="refs">${refs}</ul>` : ""}`;
    $("#panelBody").querySelectorAll(".chain").forEach(b =>
      b.addEventListener("click", () => openPanel(itemById.get(b.dataset.id))));
  }

  /* ---- 筛选与搜索 ---- */
  const catOn = new Set(D.cats.map(c => c.id));
  let mode = "all", q = "", region = "all";
  function matches(it) {
    if (!catOn.has(it.c)) return false;
    if (region !== "all" && it.g !== region) return false;
    if (mode === "extinct" && it.d != null) return false;
    if (mode === "alive" && it.d == null) return false;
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
  }

  /* ---- 界面文案与控件 ---- */
  function setChrome() {
    const t = L();
    $("h1").textContent = t.title;
    $(".sub").innerHTML = t.subtitle
      .replace("{N}", D.items.length)
      .replace("{R}", new Set(D.items.map(i => i.g)).size);
    $("#catLabel").textContent = t.catLabel;
    $("#regionLabel").textContent = t.regionLabel;
    $("#filterLabel").textContent = t.filterLabel;
    for (const lab of document.querySelectorAll("label.mode")) $("span", lab).textContent = t["mode_" + lab.querySelector("input").value];
    $("#q").placeholder = t.searchPh; $("#q").setAttribute("aria-label", t.searchPh);
    $("#btnFit").textContent = t.btnFit;
    $("#btn1700").textContent = t.btn1700;
    $("#btn2000").textContent = t.btn2000;
    $("#btnIn").textContent = "+"; $("#btnOut").textContent = "−";
    $("#btnIn").setAttribute("aria-label", t.zoomIn); $("#btnOut").setAttribute("aria-label", t.zoomOut);
    $("#hint").textContent = t.hint;
    $("#legend").innerHTML = t.legend;
    $("#notesH").textContent = t.notesH;
    $("#notesBody").innerHTML = t.notesBody;
    $("#sourcesH").textContent = t.sourcesH;
    $("#srcList").innerHTML = D.sources.map(s => `<li><a href="${s.u}" target="_blank" rel="noopener">${srcLabel(s)}</a></li>`).join("");

    const chips = $("#catChips");
    chips.replaceChildren();
    for (const c of D.cats) {
      const lab = document.createElement("label");
      lab.className = "cat-chip";
      const inp = document.createElement("input");
      inp.type = "checkbox"; inp.checked = true; inp.dataset.cat = c.id;
      inp.style.accentColor = c.color;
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
  $("#btnFit").addEventListener("click", () => { view.k = 1; view.tx = 0; apply(); });
  $("#btn1700").addEventListener("click", () => zoomTo(1700, NOW));
  $("#btn2000").addEventListener("click", () => zoomTo(2000, NOW));
  $("#btnIn").addEventListener("click", () => zoomAt(S.WT / 2, 1.5));
  $("#btnOut").addEventListener("click", () => zoomAt(S.WT / 2, 1 / 1.5));

  let rt;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => rebuild(true), 120); });

  /* ---- 初始化 ---- */
  setChrome();
  rebuild(false);
  refresh();
})();
