/* 职业演化时间轴 · 渲染与交互(无依赖,中英双语)
 * 架构:SVG viewBox 宽 2200 单位,1:1 映射 CSS 像素。
 *  - gView(缩放层):时代带、网格线、派生连线、职业条 —— 全部时间定位元素随视图变换。
 *  - gLabels/gAxis(静态层):文字与年份刻度,每帧按 k/tx 换算落点,字号恒定不变形。
 *  - 语言切换:写入 localStorage 后整页重载,保证状态一致。
 */
(function () {
  "use strict";
  const D = window.OCC;
  const NOW = 2026;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const W = 2200;
  const ERA_H = 74, AXIS_H = 30, BAR_H = 22, ROW_H = 32, LANE_PAD = 16;

  /* ---- 语言 ---- */
  let lang;
  try { lang = localStorage.getItem("occ-lang"); } catch (e) { /* ignore */ }
  if (lang !== "zh" && lang !== "en")
    lang = /^zh/i.test(navigator.language) ? "zh" : "en";
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = D.i18n[lang].docTitle;
  const L = () => D.i18n[lang];
  const zh = () => lang === "zh";
  const nm = it => (zh() ? it.n : it.en);
  const ds = it => (zh() ? it.desc : it.dEn);
  const eraNm = e => (zh() ? e.name : e.nameEn);
  const eraNote = e => (zh() ? e.note : e.noteEn);
  const catNm = c => (zh() ? c.name : c.nameEn);
  const catShort = c => (zh() ? c.short : c.shortEn);
  const srcLabel = s => (zh() ? s.l : s.lEn);
  function fmtYear(t) {
    return t < 0 ? L().bce(t) : String(t);
  }
  function fmtSpan(it) {
    const p = f => (f ? L().approx : "");
    return it.d == null
      ? p(it.bd) + fmtYear(it.b) + " — " + L().present
      : p(it.bd) + fmtYear(it.b) + " — " + p(it.dd) + fmtYear(it.d);
  }

  const $ = (s, el) => (el || document).querySelector(s);
  const svg = $("#svg");
  const itemById = new Map(D.items.map(i => [i.id, i]));
  const catById = new Map(D.cats.map(c => [c.id, c]));
  const regionById = new Map(D.regions.map(r => [r.id, r]));
  const regionNm = g => {
    const r = regionById.get(g);
    return r ? (zh() ? r.zh : r.en) : g;
  };

  /* ---- 静态界面文案 ---- */
  function setChrome() {
    const t = L();
    $("h1").textContent = t.title;
    $(".sub").innerHTML = t.subtitle
      .replace("{N}", D.items.length)
      .replace("{R}", new Set(D.items.map(i => i.g)).size);
    $("#catLabel").textContent = t.catLabel;
    $("#regionLabel").textContent = t.regionLabel;
    $("#filterLabel").textContent = t.filterLabel;
    document.querySelector("label.mode span[data-i=all]").textContent = t.modeAll;
    document.querySelector("label.mode span[data-i=extinct]").textContent = t.modeExtinct;
    document.querySelector("label.mode span[data-i=alive]").textContent = t.modeAlive;
    document.querySelector("label.mode span[data-i=new]").textContent = t.modeNew;
    $("#q").placeholder = t.searchPh;
    $("#btnFit").textContent = t.btnFit;
    $("#btn1900").textContent = t.btn1900;
    $("#btn2000").textContent = t.btn2000;
    $("#hint").textContent = t.derivedHint;
    $("#legend").innerHTML = t.legend;
    $("#notesH").textContent = t.notesH;
    $("#notesBody").innerHTML = t.notesBody;
    $("#sourcesH").textContent = t.sourcesH;
    // 分类 chips
    const chips = $("#catChips");
    chips.querySelectorAll(".cat-chip").forEach(n => n.remove());
    for (const c of D.cats) {
      const lab = document.createElement("label");
      lab.className = "cat-chip";
      lab.style.color = c.color;
      const inp = document.createElement("input");
      inp.type = "checkbox"; inp.checked = true; inp.dataset.cat = c.id;
      lab.appendChild(inp);
      lab.appendChild(document.createTextNode(catShort(c)));
      chips.appendChild(lab);
      inp.addEventListener("change", () => {
        inp.checked ? catOn.add(c.id) : catOn.delete(c.id);
        refresh();
      });
    }
    // 地区下拉
    const sel = $("#reg");
    sel.innerHTML = "";
    const optAll = document.createElement("option");
    optAll.value = "all"; optAll.textContent = t.regionAll;
    sel.appendChild(optAll);
    const used = new Set(D.items.map(i => i.g));
    for (const r of D.regions) {
      if (!used.has(r.id)) continue;
      const o = document.createElement("option");
      o.value = r.id; o.textContent = zh() ? r.zh : r.en;
      sel.appendChild(o);
    }
    // 语言按钮
    document.querySelectorAll(".lang-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.lang === lang);
      b.onclick = () => {
        if (b.dataset.lang === lang) return;
        try { localStorage.setItem("occ-lang", b.dataset.lang); } catch (e) { /* ignore */ }
        location.reload();
      };
    });
  }

  /* ---- 时间→坐标:按时代分段线性(朝代式压缩) ---- */
  const tw = D.eras.reduce((s, e) => s + e.w, 0);
  let acc = 0;
  const eras = D.eras.map(e => {
    const o = Object.assign({}, e, { x1: acc, x2: acc + W * e.w / tw });
    acc = o.x2; return o;
  });
  const WT = acc;

  function xOf(t) {
    if (t <= eras[0].from) return 0;
    for (const e of eras)
      if (t >= e.from && t <= e.to)
        return e.x1 + (t - e.from) / (e.to - e.from) * (e.x2 - e.x1);
    return t > eras[eras.length - 1].to ? WT : 0;
  }
  function tOf(x) {
    for (const e of eras)
      if (x >= e.x1 && x <= e.x2)
        return Math.round(e.from + (x - e.x1) / (e.x2 - e.x1) * (e.to - e.from));
    return x < 0 ? eras[0].from : eras[eras.length - 1].to;
  }
  const endOf = it => (it.d == null ? NOW : it.d);

  /* ---- 分行布局:每个分类一条泳道,泳道内按时间冲突分行 ---- */
  const lanes = [];
  for (const c of D.cats) {
    const its = D.items.filter(i => i.c === c.id).sort((a, b) => a.b - b.b || endOf(b) - endOf(a));
    const rowEnd = [];
    for (const it of its) {
      let r = rowEnd.findIndex(e => e < it.b);
      if (r < 0) { rowEnd.push(0); r = rowEnd.length - 1; }
      rowEnd[r] = endOf(it);
      it.row = r;
    }
    lanes.push({ cat: c, items: its, laneH: rowEnd.length * ROW_H + LANE_PAD });
  }
  let laneTop = ERA_H;
  for (const ln of lanes) {
    for (const it of ln.items) {
      it.x1 = xOf(it.b); it.x2 = xOf(endOf(it));
      it.y1 = laneTop + it.row * ROW_H + (ROW_H - BAR_H) / 2;
      it.y2 = it.y1 + BAR_H;
    }
    ln.y1 = laneTop; ln.y2 = laneTop + ln.laneH; laneTop += ln.laneH;
  }
  const HT = laneTop + AXIS_H;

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
    if (r.b) return "https://www.britannica.com/topic/" + encodeURIComponent(r.b.replace(/ /g, "-"));
    return "#";
  }
  const refLabel = r => r.l || r.w || r.wz || r.b || "source";

  /* ---- 图层 ---- */
  const gView = el("g", { id: "view" }, svg);      // 缩放层
  const gBands = el("g", {}, gView);
  const gGrid = el("g", {}, gView);
  const gEdges = el("g", {}, gView);
  const gBars = el("g", {}, gView);
  const gLabels = el("g", { "pointer-events": "none" }, svg); // 静态文字
  const gAxis = el("g", {}, svg);                  // 静态年份轴

  eras.forEach((e, i) => {
    el("rect", { x: e.x1, y: 0, width: e.x2 - e.x1, height: HT, fill: i % 2 ? "#e7e0d2" : "#efe9df" }, gBands);
    el("line", { x1: e.x1, y1: 0, x2: e.x1, y2: HT, stroke: "#d5cbbb", "stroke-width": 1 }, gBands);
  });
  el("line", { x1: WT, y1: 0, x2: WT, y2: HT, stroke: "#d5cbbb", "stroke-width": 1 }, gBands);

  /* 时代名(静态层,位置随视图更新) */
  const eraTexts = eras.map(e => {
    const cx = (e.x1 + e.x2) / 2;
    const name = el("text", { x: cx, y: 26, "text-anchor": "middle", "font-size": 14, "font-weight": 700, fill: "#6b6156" }, gLabels);
    const note = el("text", { x: cx, y: 42, "text-anchor": "middle", "font-size": 10, fill: "#989082" }, gLabels);
    const yr = el("text", { x: cx, y: 57, "text-anchor": "middle", "font-size": 10, fill: "#a89f90" }, gLabels);
    name.textContent = eraNm(e); note.textContent = eraNote(e);
    yr.textContent = fmtYear(e.from) + " — " + fmtYear(e.to);
    return { cx, name, note, yr };
  });

  for (const ln of lanes) {
    const lab = document.createElement("div");
    lab.className = "lane-name";
    lab.textContent = catNm(ln.cat);
    lab.style.color = ln.cat.color;
    lab.style.top = ((ln.y1 + ln.y2) / 2 / HT * 100) + "%";
    $("#laneNames").appendChild(lab);
    el("line", { x1: 0, y1: ln.y2, x2: WT, y2: ln.y2, stroke: "#ded6c6", "stroke-width": 1 }, gGrid);
  }

  /* ---- 派生连线(缩放层) ---- */
  const edges = [];
  for (const it of D.items) {
    if (!it.p || !itemById.has(it.p)) continue;
    const par = itemById.get(it.p);
    const cx = it.x1, cy = (it.y1 + it.y2) / 2;
    const px = Math.min(Math.max(cx, par.x1 + 2), par.x2 - 2), py = (par.y1 + par.y2) / 2;
    const sag = Math.max(14, Math.abs(cy - py) * 0.45);
    const path = el("path", {
      d: `M ${px} ${py} C ${px} ${py + (cy > py ? sag : -sag)}, ${cx} ${cy + (cy > py ? -sag : sag)}, ${cx} ${cy}`,
      fill: "none", stroke: "#9a9186", "stroke-width": 1.1, "stroke-dasharray": "4 3",
      opacity: 0.75, "vector-effect": "non-scaling-stroke"
    }, gEdges);
    edges.push({ path, it, par });
  }

  /* ---- 职业条(缩放层)+ 文字/消亡叉(静态层) ---- */
  const hits = [];
  for (const it of D.items) {
    const c = catById.get(it.c);
    const alive = it.d == null;
    const g = el("g", { class: "item", "data-id": it.id }, gBars);
    el("rect", {
      x: it.x1, y: it.y1, width: Math.max(3, it.x2 - it.x1), height: BAR_H, rx: 5,
      fill: c.color, "fill-opacity": alive ? 0.92 : 0.38,
      stroke: c.color, "stroke-opacity": alive ? 0 : 0.8, "stroke-dasharray": "3 2",
      "stroke-width": 1, "vector-effect": "non-scaling-stroke"
    }, g);
    const w = it.x2 - it.x1;
    const inside = w >= 58;
    let lx, anchor, halo = false, mode;
    if (inside) { lx = it.x1 + 7; anchor = "start"; mode = "in"; }
    else if (it.x2 < WT - 110) { lx = it.x2 + 8; anchor = "start"; halo = true; mode = "out"; }
    else { lx = it.x1 - 8; anchor = "end"; halo = true; mode = "left"; }
    const label = el("text", {
      class: "bar-label", x: lx, y: (it.y1 + it.y2) / 2, "text-anchor": anchor,
      "font-size": 12, "dominant-baseline": "central",
      fill: inside && alive ? "#fff" : "#5c554b",
      "paint-order": "stroke", "stroke": halo ? "#f6f3ee" : "none", "stroke-width": 3
    }, gLabels);
    label.textContent = nm(it);

    let cross = null;
    if (!alive) {
      cross = el("path", {
        d: "M -3.4 -3.4 L 3.4 3.4 M 3.4 -3.4 L -3.4 3.4",
        stroke: c.color, "stroke-width": 1.6, "stroke-linecap": "round", fill: "none"
      }, gLabels);
    }
    Object.assign(it, { gEl: g, _label: label, _lx: lx, _cy: (it.y1 + it.y2) / 2, _cross: cross, _mode: mode });
    hits.push(it);
  }

  /* ---- 年份轴(静态层,位置按视图换算) ---- */
  el("line", { x1: 0, y1: HT - AXIS_H, x2: WT, y2: HT - AXIS_H, stroke: "#c9c0af" }, gAxis);
  const gTicks = el("g", {}, gAxis);
  const cursor = el("g", { opacity: 0 }, gAxis);
  const cursorLine = el("line", { y1: ERA_H, y2: HT - AXIS_H, stroke: "#8a8172", "stroke-width": 0.8, "stroke-dasharray": "2 2" }, cursor);
  const cursorText = el("text", { y: HT - 8, "font-size": 12, fill: "#6b6156", "font-weight": 700 }, cursor);

  function drawTicks(u0, u1) {
    while (gTicks.firstChild) gTicks.removeChild(gTicks.firstChild);
    const y0 = tOf(u0), y1 = tOf(u1);
    const pxPerYear = (u1 - u0) / Math.max(1, y1 - y0);
    const steps = [1000, 500, 250, 100, 50, 25, 10, 5, 2, 1];
    const step = steps.find(s => s * pxPerYear >= 72) || 1;
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      const fx = xOf(y) * view.k + view.tx;
      el("line", { x1: fx, y1: HT - AXIS_H, x2: fx, y2: HT - AXIS_H + 5, stroke: "#c9c0af" }, gTicks);
      el("text", { x: fx, y: HT - 8, "text-anchor": "middle", "font-size": 10, fill: "#989082" }, gTicks).textContent = fmtYear(y);
    }
  }

  /* ---- 视口变换 ---- */
  const view = { k: 1, tx: 0 };
  function apply() {
    gView.setAttribute("transform", `translate(${view.tx} 0) scale(${view.k} 1)`);
    const u0 = Math.max(0, -view.tx / view.k), u1 = Math.min(WT, (WT - view.tx) / view.k);
    drawTicks(u0, u1);
    for (const e of eraTexts) {
      const fx = e.cx * view.k + view.tx;
      e.name.setAttribute("x", fx); e.note.setAttribute("x", fx); e.yr.setAttribute("x", fx);
    }
    for (const it of hits) {
      let lx = it._lx;
      if (it._mode === "in") lx = Math.max(lx, u0 + 8); // 起点早于视图的长条,标签钳到左缘
      it._label.setAttribute("x", lx * view.k + view.tx);
      if (it._cross) it._cross.setAttribute("transform", `translate(${it.x2 * view.k + view.tx} ${it._cy})`);
    }
    $("#kLabel").textContent = Math.round(view.k * 10) / 10 + "×";
  }
  function clampView() {
    view.k = Math.min(14, Math.max(1, view.k));
    view.tx = Math.min(0, Math.max(WT * (1 - view.k), view.tx));
  }
  function zoomTo(fromY, toY) {
    const x1 = xOf(fromY), x2 = xOf(toY);
    view.k = WT / (x2 - x1);
    view.tx = -x1 * view.k;
    clampView(); apply();
  }
  const fitTo = years => zoomTo(years[0], years[1]);

  /* ---- 交互:滚轮缩放 / 拖动平移 / 悬停 / 点击 ---- */
  const tip = $("#tooltip"), wrap = $("#chartWrap");
  let drag = null, moved = false;

  function toUser(ev) {
    const r = svg.getBoundingClientRect();
    const sx = (ev.clientX - r.left) / r.width * WT;
    const sy = (ev.clientY - r.top) / r.height * HT;
    return { ux: (sx - view.tx) / view.k, sy };
  }
  function hitTest(ux, sy) {
    for (const it of hits)
      if (!it.hidden && ux >= it.x1 - 2 && ux <= it.x2 + 2 && sy >= it.y1 && sy <= it.y2) return it;
    return null;
  }
  svg.addEventListener("wheel", ev => {
    ev.preventDefault();
    const { ux } = toUser(ev);
    const k0 = view.k;
    view.k = Math.min(14, Math.max(1, view.k * Math.exp(-ev.deltaY * 0.0016)));
    view.tx += ux * (k0 - view.k);
    clampView(); apply();
  }, { passive: false });

  svg.addEventListener("pointerdown", ev => {
    drag = { x: ev.clientX, tx: view.tx }; moved = false;
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener("pointermove", ev => {
    const { ux, sy } = toUser(ev);
    if (drag) {
      const r = svg.getBoundingClientRect();
      const dx = (ev.clientX - drag.x) / r.width * WT;
      if (Math.abs(ev.clientX - drag.x) > 4) moved = true;
      view.tx = drag.tx + dx; clampView(); apply();
    }
    const it = hitTest(ux, sy);
    for (const h of hits) h.gEl.classList.toggle("hover", h === it);
    if (it && !moved) {
      const c = catById.get(it.c);
      tip.innerHTML = `<b>${nm(it)}</b> <i>${it.en}</i> · ${regionNm(it.g)}<br>${fmtSpan(it)} · ${catNm(c)}<br><span>${ds(it).slice(0, 110)}…</span>`;
      tip.style.display = "block";
      const wr = wrap.getBoundingClientRect();
      let tx = ev.clientX - wr.left + 14, ty = ev.clientY - wr.top + 14;
      if (tx + tip.offsetWidth > wr.width - 8) tx = ev.clientX - wr.left - tip.offsetWidth - 10;
      if (ty + tip.offsetHeight > wr.height - 8) ty = ev.clientY - wr.top - tip.offsetHeight - 10;
      tip.style.left = tx + "px"; tip.style.top = ty + "px";
    } else tip.style.display = "none";
    if (sy > ERA_H && sy < HT - AXIS_H) {
      cursor.setAttribute("opacity", 1);
      const x = ux * view.k + view.tx;
      cursorLine.setAttribute("x1", x); cursorLine.setAttribute("x2", x);
      cursorText.setAttribute("x", x); cursorText.textContent = fmtYear(tOf(ux));
      cursorText.setAttribute("text-anchor", x < 40 ? "start" : x > WT - 40 ? "end" : "middle");
    } else cursor.setAttribute("opacity", 0);
  });
  svg.addEventListener("pointerup", ev => {
    const wasDrag = moved; drag = null;
    if (wasDrag) return;
    const { ux, sy } = toUser(ev);
    const it = hitTest(ux, sy);
    if (it) openPanel(it);
  });
  svg.addEventListener("pointerleave", () => { tip.style.display = "none"; cursor.setAttribute("opacity", 0); });

  /* ---- 详情面板 ---- */
  function chain(it) {
    const out = []; let cur = it;
    while (cur && cur.p && itemById.has(cur.p)) { cur = itemById.get(cur.p); out.unshift(cur); }
    return out;
  }
  const childrenOf = it => D.items.filter(i => i.p === it.id);
  function openPanel(it) {
    const c = catById.get(it.c);
    const t = L();
    const refs = (it.r || []).map(r => `<li><a href="${refHref(r)}" target="_blank" rel="noopener">${refLabel(r)}</a></li>`).join("");
    const anc = chain(it).map(a => `<button class="chain" data-id="${a.id}">${nm(a)}</button>`).join(" → ");
    const kids = childrenOf(it).map(k => `<button class="chain kid" data-id="${k.id}">${nm(k)}</button>`).join(" ");
    $("#panelBody").innerHTML = `
      <h2 style="color:${c.color}">${nm(it)} <small>${it.en}</small></h2>
      <p class="meta"><span class="chip" style="background:${c.color}">${catNm(c)}</span>
      <span class="region">${regionNm(it.g)}</span>
      <span class="${it.d == null ? "alive" : "extinct"}">${fmtSpan(it)} · ${it.d == null ? t.aliveWord : t.extinctWord}</span></p>
      <p class="desc">${ds(it)}</p>
      ${anc ? `<p class="chain-line">${t.chainFrom} ${anc}</p>` : ""}
      ${kids ? `<p class="chain-line">${t.chainKids} ${kids}</p>` : ""}
      ${refs ? `<h3>${t.refsH}</h3><ul class="refs">${refs}</ul>` : ""}`;
    $("#panelBody").querySelectorAll(".chain").forEach(b =>
      b.addEventListener("click", () => openPanel(itemById.get(b.dataset.id))));
    $("#panel").classList.add("open");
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
    if (q && !(it.n + it.en + it.desc + it.dEn).toLowerCase().includes(q)) return false;
    return true;
  }
  function refresh() {
    for (const it of hits) {
      it.hidden = !matches(it);
      it.gEl.style.opacity = it.hidden ? 0.06 : "";
      it.gEl.style.pointerEvents = it.hidden ? "none" : "";
    }
    for (const e of edges)
      e.path.style.opacity = (e.it.hidden || e.par.hidden) ? 0.04 : 0.75;
  }
  document.querySelectorAll("input[name=mode]").forEach(r => r.addEventListener("change", () => { mode = r.value; refresh(); }));
  $("#q").addEventListener("input", ev => { q = ev.target.value.trim().toLowerCase(); refresh(); });
  $("#reg").addEventListener("change", ev => { region = ev.target.value; refresh(); });

  /* ---- 缩放按钮 ---- */
  $("#btnFit").addEventListener("click", () => { view.k = 1; view.tx = 0; apply(); });
  $("#btn1900").addEventListener("click", () => fitTo([1750, NOW]));
  $("#btn2000").addEventListener("click", () => fitTo([1990, NOW]));

  /* ---- 初始化 ---- */
  svg.setAttribute("viewBox", `0 0 ${WT} ${HT}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  $("#srcList").innerHTML = D.sources.map(s => `<li><a href="${s.u}" target="_blank" rel="noopener">${srcLabel(s)}</a></li>`).join("");
  setChrome();
  fitTo([1650, NOW]); // 初始聚焦近代保证可读;“复位全览”看朝代式全景
})();
