/* 职业演化时间轴 · 扩展视图
 *  - 导览:类 Prezi 的缩放画布。章节画框铺在深色画布上,镜头在"总览"与"单章"之间推拉;
 *    总览时画框是紧凑贴片,推近后展开为"标题 + 解说 + 职业卡片"的一章。
 *    支持滚轮缩放、拖动平移、键盘翻章。
 *  - 演化树:全部派生关系的谱系树,点击节点高亮整条谱系。
 *  - 职业大全:现行职业分类的完整层级,实现在 catalog.js,这里只负责切换。
 * 依赖 app.js 暴露的 window.OCCApp;两个视图与时间轴共用右侧详情面板和筛选。
 */
(function () {
  "use strict";
  const A = window.OCCApp, D = A.D;
  const $ = (s, el) => (el || document).querySelector(s);
  const SVG_NS = "http://www.w3.org/2000/svg";
  const REDUCE = !!window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const INK2 = "#4b443b", MUTED = "#857b6e", EDGE = "#a89d8d";

  function el(tag, attrs, parent) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent.appendChild(n);
    return n;
  }

  /* ================= 视图切换 ================= */
  let mode = "timeline";
  function setView(next) {
    if (next === mode) return;
    A.hideTip(); hideTreeTip(); $("#catTip").classList.remove("show");
    if (mode === "timeline") A.timeline.save();
    mode = next;
    document.body.classList.toggle("view-alt", next !== "timeline"); // 其他视图下刊头收缩,让舞台占满首屏
    $("#viewTimeline").hidden = next !== "timeline";
    $("#viewCanvas").hidden = next !== "tour";
    $("#viewTree").hidden = next !== "tree";
    $("#viewTax").hidden = next !== "tax";
    $("#viewCatalog").hidden = next !== "catalog";
    for (const b of document.querySelectorAll("#viewSeg button")) b.classList.toggle("on", b.dataset.view === next);
    const t = A.L();
    $("#hint").textContent = next === "tour" ? t.tourHint : next === "tree" ? t.treeHint : next === "tax" ? t.taxHint : next === "catalog" ? t.catHint : t.hint;
    A.setSelect(null);
    $("#panelBody").innerHTML = next === "timeline" ? `<div id="legend">${t.legend}</div>` : next === "catalog" ? t.catLegend : t[next + "Legend"];
    if (next === "tax") buildTax();
    if (next === "catalog") window.OCCCatalog.show(); // 需在可见状态下渲染:量字宽、量容器宽度
    if (next === "tour") { // 窄屏上总览贴片过小(看不清也点不中),直接进入第一章,用章节卡翻页
      if (!canvasBuilt) buildCanvas();
      if (window.innerWidth <= 760 && active < 0) go(0, false); else layoutCanvas(false);
    }
    if (next === "tree") { if (!treeBuilt) buildTree(); treeRefresh(); }
    if (next === "timeline") A.timeline.showFull(true); // 回到离开时间轴时的视图
    A.refresh();
  }
  A.setView = setView; // 供“职业大全”的详情面板跳回时间轴

  /* ================= 导览:缩放画布 ================= */
  let canvasBuilt = false, active = -1; // active: 当前推近的章节序号,-1 为总览或自由浏览
  const cam = { k: 1, x: 0, y: 0 };
  const UI = 72; // 舞台底部控制条预留的高度,取景时避开
  const FW = 440, TILE_H = 150, FH = 320, GX = 64, GY = 44, PAD = 40, COLS = 4, ROWS = 5; // FH 需与 styles.css 中 .frame.active 的 height 一致
  const CW = COLS * FW + (COLS - 1) * GX + PAD * 2, CH = ROWS * TILE_H + (ROWS - 1) * GY + PAD * 2;
  const chapters = () => D.tour[A.zh() ? "zh" : "en"];
  /* 画框位置:按阅读顺序排成 4 列网格,序号即章节顺序;推近后高度由 TILE_H 展开为 FH */
  const frameRect = i => ({
    x: PAD + (i % COLS) * (FW + GX), y: PAD + Math.floor(i / COLS) * (TILE_H + GY), w: FW, h: FH
  });
  const cardHtml = id => {
    const it = A.itemById.get(id), cat = A.catById.get(it.c);
    return `<button class="ccard" type="button" data-id="${id}" style="--c:${cat.color}"><i class="dot"></i><b>${A.nm(it)}</b><span>${A.fmtSpan(it)}</span></button>`;
  };
  function buildCanvas() {
    canvasBuilt = true;
    const cv = $("#canvas");
    cv.style.width = CW + "px"; cv.style.height = CH + "px";
    cv.innerHTML = chapters().map((ch, i) => {
      const r = frameRect(i);
      return `<section class="frame" data-i="${i}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px">` +
        `<span class="frame-no">${String(i + 1).padStart(2, "0")}</span><p class="frame-theme">${ch.theme}</p>` +
        `<h3 class="frame-title">${ch.title}</h3><p class="frame-text">${ch.text}</p>` +
        `<div class="frame-cards">${ch.items.map(cardHtml).join("")}</div></section>`;
    }).join("");
    cv.addEventListener("click", ev => {
      const card = ev.target.closest(".ccard");
      if (card) { A.openPanel(A.itemById.get(card.dataset.id)); return; }
      const fr = ev.target.closest(".frame");
      if (fr) go(+fr.dataset.i, true);
    });
  }
  const stageEl = () => $("#canvasStage");
  const stage = () => { const r = stageEl().getBoundingClientRect(); return { w: r.width, h: r.height }; };
  function applyCam(animate) {
    const cv = $("#canvas");
    cv.classList.toggle("animate", !!animate && !REDUCE);
    cv.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`;
  }
  function mark() {
    stageEl().classList.toggle("focused", active >= 0);
    for (const f of document.querySelectorAll("#canvas .frame")) f.classList.toggle("active", +f.dataset.i === active);
    const n = chapters().length;
    $("#cvCount").textContent = (active >= 0 ? active + 1 : "–") + " / " + n;
    // 窄屏上推近后的画框不够大:在画布下方用卡片呈现章节内容
    const sheet = $("#cvSheet");
    if (active >= 0 && window.innerWidth <= 760) {
      const ch = chapters()[active];
      sheet.hidden = false;
      const t = A.L();
      sheet.innerHTML = `<p class="overline">${ch.theme}</p><h2>${ch.title}</h2><p class="desc">${ch.text}</p><div class="chain">${ch.items.map(cardHtml).join("")}</div>` +
        `<div class="sheet-nav"><button class="pill" type="button" data-nav="prev">← ${t.prevChapter}</button><button class="pill" type="button" data-nav="next">${t.nextChapter} →</button></div>`;
    } else sheet.hidden = true;
  }
  function overview(animate) {
    active = -1;
    const s = stage(), k = Math.min(s.w / CW, (s.h - UI) / CH) * 0.96;
    Object.assign(cam, { k, x: (s.w - k * CW) / 2, y: Math.max(8, (s.h - UI - k * CH) / 2) });
    applyCam(animate); mark();
  }
  function go(i, animate) {
    const n = chapters().length;
    active = ((i % n) + n) % n;
    const s = stage(), r = frameRect(active), k = Math.min(s.w / r.w, (s.h - UI) / r.h) * 0.9;
    Object.assign(cam, { k, x: s.w / 2 - k * (r.x + r.w / 2), y: (s.h - UI) / 2 - k * (r.y + r.h / 2) + 6 });
    applyCam(animate); mark();
  }
  const layoutCanvas = animate => { if (active >= 0) go(active, animate); else overview(animate); }; // 舞台尺寸变化后重新取景

  // 自由浏览:滚轮缩放、拖动平移;一旦手动操作就退出"推近章节"状态
  let dragC = null, dragged = false;
  const leaveChapter = () => { if (active >= 0) { active = -1; mark(); } };
  stageEl().addEventListener("wheel", ev => {
    ev.preventDefault();
    const s = stage(), r = stageEl().getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
    const k0 = cam.k, k1 = Math.max(0.12, Math.min(5, k0 * Math.exp(-ev.deltaY * 0.0016)));
    if (k1 === k0) return;
    Object.assign(cam, { k: k1, x: px - (px - cam.x) * k1 / k0, y: py - (py - cam.y) * k1 / k0 });
    leaveChapter(); applyCam(false);
  }, { passive: false });
  stageEl().addEventListener("pointerdown", ev => {
    if (ev.target.closest("button")) return;
    dragC = { x: ev.clientX, y: ev.clientY, cx: cam.x, cy: cam.y }; dragged = false;
  });
  stageEl().addEventListener("pointermove", ev => {
    if (!dragC) return;
    const dx = ev.clientX - dragC.x, dy = ev.clientY - dragC.y;
    if (!dragged && Math.hypot(dx, dy) > 5) {
      dragged = true;
      try { stageEl().setPointerCapture(ev.pointerId); } catch (e) { /* 合成事件无活动指针时忽略 */ } // 拖动开始后才捕获,保证纯点击仍落在画框上
      leaveChapter(); applyCam(false);
    }
    if (dragged) { cam.x = dragC.cx + dx; cam.y = dragC.cy + dy; applyCam(false); }
  });
  const endDrag = () => { dragC = null; };
  stageEl().addEventListener("pointerup", endDrag);
  stageEl().addEventListener("pointercancel", endDrag);
  stageEl().addEventListener("click", ev => { // 拖动后的抬起不当作点击
    if (dragged) { dragged = false; ev.stopPropagation(); ev.preventDefault(); }
  }, true);

  document.addEventListener("keydown", ev => {
    if (mode !== "tour" || ev.target.closest("input, select, textarea")) return; // 单选组与文本框内的方向键保持原生行为
    const n = chapters().length;
    if (ev.key === "ArrowRight") { ev.preventDefault(); go(active < 0 ? 0 : active + 1, true); }
    else if (ev.key === "ArrowLeft") { ev.preventDefault(); go(active < 0 ? n - 1 : active - 1, true); }
    else if (ev.key === "Escape" || ev.key === "0") { ev.preventDefault(); overview(true); }
  });

  function canvasRefresh() { // 随筛选变暗
    if (!canvasBuilt) return;
    for (const c of document.querySelectorAll("#canvas .ccard, #cvSheet .ccard"))
      c.style.opacity = A.matches(A.itemById.get(c.dataset.id)) ? "" : "0.25";
  }

  /* ================= 演化树:派生关系谱系 ================= */
  let treeBuilt = false, treeSel = null;
  const tNodes = new Map(), tLinks = [];
  const kidsOf = it => D.items.filter(k => k.p === it.id), hasPar = it => !!(it.p && A.itemById.has(it.p));
  function buildTree() {
    treeBuilt = true; treeSel = null; tNodes.clear(); tLinks.length = 0;
    const svg = $("#treeSvg");
    svg.replaceChildren();
    const t = A.L();
    $("#treeOverline").textContent = t.treeOverline;
    $("#treeTitle").textContent = t.treeTitle;
    $("#treeIntro").textContent = t.treeIntro;
    const members = D.items.filter(it => hasPar(it) || kidsOf(it).length);
    const meas = el("g", {}, svg); // 标签宽度(需在可见状态下量测)
    for (const it of members) {
      const tx = el("text", { "font-size": 11.5 }, meas); tx.textContent = A.nm(it);
      it._tw = Math.ceil(tx.getComputedTextLength());
    }
    svg.removeChild(meas);
    const NH = 30, LEAF = 46, GAPX = 64, PAD = 28, YEARW = 76, TGAP = 44;
    let maxD = 0;
    for (const it of members) {
      let d = 0;
      for (let c = it; hasPar(c); c = A.itemById.get(c.p)) d++;
      it._d = d; it._w = it._tw + 46; // 右侧留出消亡叉的位置
      if (d > maxD) maxD = d;
    }
    const colW = [], colX = [];
    for (let d = 0; d <= maxD; d++) colW[d] = Math.max(...members.filter(it => it._d === d).map(it => it._w));
    let x = PAD + YEARW;
    for (let d = 0; d <= maxD; d++) { colX[d] = x; x += colW[d] + GAPX; }
    const W = x - GAPX + PAD;
    const roots = members.filter(it => !hasPar(it)).sort((a, b) => a.b - b.b);
    const gE = el("g", {}, svg), gN = el("g", {}, svg);
    let y = PAD, bottom = PAD;
    for (const root of roots) { // 简化版整齐树布局:叶子自上而下占位,父节点居于首末子节点中点
      const list = [];
      (function place(it) {
        const kids = kidsOf(it);
        list.push(it);
        if (!kids.length) { it._y = y; y += LEAF; }
        else { kids.forEach(place); it._y = (kids[0]._y + kids[kids.length - 1]._y) / 2; }
      })(root);
      bottom = y - LEAF + NH / 2;
      y = bottom + TGAP + NH / 2;
      el("text", { x: PAD + YEARW - 16, y: root._y + 3.5, "text-anchor": "end", "font-size": 10, fill: MUTED }, gE).textContent = (root.bd ? A.L().approx : "") + A.fmtYear(root.b); // 约数年份同样标“约”
      for (const it of list) {
        it._x = colX[it._d];
        const cat = A.catById.get(it.c), alive = it.d == null;
        if (hasPar(it)) {
          const p = A.itemById.get(it.p), x1 = p._x + p._w, x2 = it._x, dx = Math.max(26, (x2 - x1) / 2);
          const path = el("path", { d: `M ${x1} ${p._y} C ${x1 + dx} ${p._y}, ${x2 - dx} ${it._y}, ${x2 - 7} ${it._y}`, fill: "none", stroke: EDGE, "stroke-width": 1.1 }, gE);
          const head = el("path", { d: `M ${x2} ${it._y} l -7 -3.6 l 0 7.2 z`, fill: EDGE }, gE);
          tLinks.push({ from: p, to: it, path, head });
        }
        const g = el("g", { class: "tnode", "data-id": it.id, tabindex: 0, role: "button" }, gN);
        el("rect", {
          x: it._x, y: it._y - NH / 2, width: it._w, height: NH, rx: 9,
          fill: cat.color, "fill-opacity": alive ? 1 : 0.2,
          stroke: cat.color, "stroke-opacity": alive ? 0 : 0.8, "stroke-dasharray": "2 2.5"
        }, g);
        el("text", { x: it._x + 14, y: it._y, "dominant-baseline": "central", "font-size": 11.5, fill: alive ? A.onColor(cat.color) : INK2 }, g).textContent = A.nm(it);
        if (!alive) el("path", { d: `M ${it._x + it._w - 17} ${it._y - 3} l 6 6 m 0 -6 l -6 6`, stroke: cat.color, "stroke-width": 1.4, "stroke-linecap": "round", fill: "none" }, g);
        tNodes.set(it.id, { it, g });
      }
    }
    svg.setAttribute("viewBox", `0 0 ${W} ${bottom + PAD}`);
    svg.setAttribute("width", W); svg.setAttribute("height", bottom + PAD); // 1:1 像素,过宽时容器横向滚动
    const orphans = D.items.filter(it => !members.includes(it)).sort((a, b) => a.b - b.b);
    $("#treeOrphans").textContent = t.treeOrphans.replace("{N}", orphans.length);
    $("#orphans").innerHTML = orphans.map(it => `<button class="pill" type="button" data-id="${it.id}">${A.nm(it)}</button>`).join("");
  }
  const lineage = it => { // 整条谱系:所有祖先与所有后代
    const s = new Set([it.id]);
    for (let c = it; hasPar(c); c = A.itemById.get(c.p)) s.add(c.p);
    (function down(n) { for (const k of kidsOf(n)) { s.add(k.id); down(k); } })(it);
    return s;
  };
  function treeRefresh() {
    if (!treeBuilt) return;
    const path = treeSel ? lineage(treeSel) : null;
    for (const [id, n] of tNodes) {
      n.g.style.opacity = !A.matches(n.it) ? 0.12 : path && !path.has(id) ? 0.2 : 1;
      n.g.classList.toggle("sel", n.it === treeSel);
    }
    for (const l of tLinks) {
      const on = path && path.has(l.from.id) && path.has(l.to.id);
      l.path.setAttribute("stroke", on ? INK2 : EDGE);
      l.path.setAttribute("stroke-width", on ? 1.8 : 1.1);
      l.head.setAttribute("fill", on ? INK2 : EDGE);
      const op = A.matches(l.from) && A.matches(l.to) ? 1 : 0.08;
      l.path.style.opacity = op; l.head.style.opacity = op;
    }
  }
  const hideTreeTip = () => $("#treeTip").classList.remove("show");
  function selectTree(it) {
    hideTreeTip(); treeSel = it; A.openPanel(it); A.setSelect(it); treeRefresh();
  }
  function showTreeTip(it, node) {
    const tip = $("#treeTip"), cat = A.catById.get(it.c);
    const host = $(".tree-card").getBoundingClientRect(), r = node.getBoundingClientRect();
    tip.innerHTML = `<div class="tip-head"><i class="dot" style="background:${cat.color}"></i><b>${A.nm(it)}</b>${A.altNm(it) ? `<span>${A.altNm(it)}</span>` : ""}</div>` +
      `<div class="tip-meta">${A.fmtSpan(it)} · ${A.regionNm(it.g)} · ${A.catNm(cat)}</div><div class="tip-desc">${A.ds(it)}</div>`;
    tip.classList.add("show");
    let left = r.right - host.left + 12;
    if (left + tip.offsetWidth > host.width - 8) left = r.left - host.left - tip.offsetWidth - 12;
    tip.style.left = Math.max(4, left) + "px";
    tip.style.top = Math.max(4, r.top - host.top - 8) + "px";
  }

  /* ================= 职业分类对照:现行分类体系的数量与层级,用来给本图的条目数提供参照 ================= */
  let taxBuilt = false;
  function buildTax() {
    if (taxBuilt) return;
    taxBuilt = true;
    const D = A.D, X = D.taxonomy, t = A.L(), zh = A.zh(), num = n => n.toLocaleString(zh ? "zh-CN" : "en-US");
    const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const fill = (s, m) => s.replace(/\{(\w+)\}/g, (_, k) => m[k]);
    const items = D.items, alive = items.filter(i => i.d == null).length, extinct = items.length - alive, fine = X.lightcast.count;
    $("#taxOverline").textContent = t.taxOverline; $("#taxTitle").textContent = t.taxTitle; $("#taxIntro").textContent = t.taxIntro;
    /* 数量对比:各体系最细一级 */
    const rows = [
      { n: fine, lab: t.taxLightcast, note: t.taxLightcastNote, plus: true },
      { n: X.china.levels[3], lab: t.taxChina, note: t.taxChinaLevels[3] },
      { n: X.isco.levels[3], lab: t.taxIsco, note: t.taxIscoLevels[3] },
      { n: items.length, lab: t.taxSelf, note: fill(t.taxSelfNote, { A: alive, E: extinct }), self: true }
    ];
    const max = Math.max(...rows.map(r => r.n));
    const bars = rows.map(r => `<div class="tax-row${r.self ? " self" : ""}"><span class="lab">${esc(r.lab)}<small>${esc(r.note)}</small></span><span class="tax-track"><span class="tax-bar" style="width:${(r.n / max * 100).toFixed(1)}%"></span></span><span class="tax-num">${num(r.n)}${r.plus ? "+" : ""}</span></div>`).join("");
    const cell = (n, name, plus) => `<td>${n == null ? "—" : num(n) + (plus ? "+" : "")}<small>${esc(name)}</small></td>`;
    const table = `<table class="tax-table"><thead><tr><th></th>${[1, 2, 3, 4].map(i => `<th>${esc(t["taxL" + i])}</th>`).join("")}</tr></thead><tbody>
      <tr><td>${esc(t.taxChina)}<small>2022</small></td>${X.china.levels.map((n, i) => cell(n, t.taxChinaLevels[i])).join("")}</tr>
      <tr><td>${esc(t.taxIsco)}<small>2008</small></td>${X.isco.levels.map((n, i) => cell(n, t.taxIscoLevels[i])).join("")}</tr>
      <tr><td>${esc(t.taxLightcast)}</td>${t.taxLightcastLevels.map((nm, i) => cell(i === 3 ? fine : null, i === 3 ? t.taxLightcastNote : nm, i === 3)).join("")}</tr>
    </tbody></table>`;
    /* 最粗一级的名称 */
    const tops = `<div class="tax-cols">
      <div><h3 class="tax-h">${esc(t.taxChina)}</h3><ul class="tax-top">${X.china.top.map((p, i) => `<li><code>${i + 1}</code><span>${esc(zh ? p[0] : p[1])}</span></li>`).join("")}</ul></div>
      <div><h3 class="tax-h">${esc(t.taxIsco)}</h3><ul class="tax-top">${X.isco.top.map((p, i) => `<li><code>${i}</code><span>${zh ? `${esc(p[0])}<small>${esc(p[1])}</small>` : esc(p[1])}</span></li>`).join("")}</ul>${t.taxIscoZhNote ? `<p class="tax-note">${esc(t.taxIscoZhNote)}</p>` : ""}</div>
    </div>`;
    $("#taxBody").innerHTML = `<div><h3 class="tax-h">${esc(t.taxScaleH)}</h3><div class="tax-bars">${bars}</div></div>` +
      `<div><h3 class="tax-h">${esc(t.taxLevelsH)}</h3>${table}</div>` +
      `<div><h3 class="tax-h">${esc(t.taxTopH)}</h3>${tops}</div>` +
      `<div><h3 class="tax-h">${esc(t.taxScopeH)}</h3><p class="tax-note">${esc(fill(t.taxScope, { C: num(X.china.levels[3]), I: num(X.isco.levels[3]), A: alive, E: extinct }))}</p></div>`;
    $("#taxBody").insertAdjacentHTML("beforeend", `<div><h3 class="tax-h">${esc(t.taxScopeH)}</h3><p class="tax-note">${esc(fill(t.taxScope, { C: num(X.china.levels[3]), I: num(X.isco.levels[3]), A: alive, E: extinct }))}</p><button class="pill" type="button" data-goto="catalog">${esc(t.catOpenCatalog)} →</button></div>`);
  }

  /* ================= 初始化 ================= */
  (function init() {
    const t = A.L(), labels = { timeline: t.view_timeline, tour: t.view_tour, tree: t.view_tree, tax: t.view_tax, catalog: t.view_catalog };
    for (const b of document.querySelectorAll("#viewSeg button")) {
      b.textContent = labels[b.dataset.view];
      b.addEventListener("click", () => setView(b.dataset.view));
    }
    $("#cvHome").textContent = t.overviewBtn;
    $("#cvPrev").setAttribute("aria-label", t.prevChapter);
    $("#cvNext").setAttribute("aria-label", t.nextChapter);
    $("#cvHome").addEventListener("click", () => overview(true));
    $("#cvPrev").addEventListener("click", () => { const n = chapters().length; go(active < 0 ? n - 1 : active - 1, true); });
    $("#cvNext").addEventListener("click", () => go(active < 0 ? 0 : active + 1, true));
    $("#cvSheet").addEventListener("click", ev => {
      const c = ev.target.closest(".ccard");
      if (c) A.openPanel(A.itemById.get(c.dataset.id));
      const nv = ev.target.closest("[data-nav]");
      if (nv) { const n = chapters().length, step = nv.dataset.nav === "next" ? 1 : -1; go(active < 0 ? (step > 0 ? 0 : n - 1) : active + step, true); }
    });

    const svg = $("#treeSvg");
    svg.addEventListener("click", ev => {
      const n = ev.target.closest(".tnode");
      if (n) selectTree(A.itemById.get(n.dataset.id));
      else if (treeSel) { treeSel = null; A.setSelect(null); treeRefresh(); }
    });
    svg.addEventListener("keydown", ev => {
      const n = ev.target.closest(".tnode");
      if (n && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); selectTree(A.itemById.get(n.dataset.id)); }
    });
    svg.addEventListener("pointerover", ev => { const n = ev.target.closest(".tnode"); if (n) showTreeTip(A.itemById.get(n.dataset.id), n); });
    svg.addEventListener("pointerout", ev => { if (ev.target.closest(".tnode")) hideTreeTip(); });
    $("#orphans").addEventListener("click", ev => { const p = ev.target.closest(".pill"); if (p) A.openPanel(A.itemById.get(p.dataset.id)); });
    $("#taxBody").addEventListener("click", ev => { if (ev.target.closest("[data-goto=\"catalog\"]")) setView("catalog"); });

    A.onChange(() => { treeRefresh(); canvasRefresh(); });

    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => {
      if (mode === "tour") layoutCanvas(false);
      if (mode === "tree") buildTree();
    }, 150); });
  })();
})();
