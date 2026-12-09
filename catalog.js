/* 职业大全 · 现行职业分类的完整层级(数据见 catalog-data.js)
 *  树状森林:每个最粗一级条目是一棵横向的节点连线树,自上而下排成一片森林;点击逐级展开,可按名称或编码搜索定位
 *  树图:面积等于条目数的嵌套矩形,点击分组逐级下钻
 *  依赖 app.js 暴露的 window.OCCApp;与时间轴共用右侧详情面板。 */
(function () {
  "use strict";
  const A = window.OCCApp, DATA = window.OCC_CATALOG, D = A.D;
  const $ = (s, el) => (el || document).querySelector(s);
  const ROW = 22, MAX_ROWS = 400, DEPTH = 3; // 四级:0 最粗 … 3 最细(职业)
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const fill = (s, m) => s.replace(/\{(\w+)\}/g, (_, k) => m[k]);
  const name = n => (A.zh() ? n.zh : n.en);
  const FLAGS = { L: ["#3f8f4f", "catFlagL"], S: ["#3d6fb8", "catFlagS"] };

  /* ---- 模型:数组节点 → 对象节点,预计算叶子数 ---- */
  const sampleByZh = new Map(D.items.map(i => [i.n, i]));
  function convert(arr, depth, parent, sys) {
    return arr.map(a => {
      const n = { code: a[0], zh: a[1], en: a[2], flag: a[3], depth, parent, children: [], hits: 0 };
      n.children = convert(a.slice(4), depth + 1, n, sys);
      n.occ = depth === DEPTH; // 最细一级才算“职业”;没有细类的小类只是分组
      n.leaves = n.children.length ? n.children.reduce((s, c) => s + c.leaves, 0) : (n.occ ? 1 : 0);
      n.sample = sys.id === "cn" && n.occ ? sampleByZh.get(n.zh) || null : null; // 时间轴里同名的时间轴条目
      sys.all.push(n);
      return n;
    });
  }
  /* 色调:根节点取调色板,下一级按序号微调明度;树图里同一分组同一色调 */
  function hsl(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    const h = d === 0 ? 0 : mx === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : mx === g ? (b - r) / d * 60 + 120 : (r - g) / d * 60 + 240;
    return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
  }
  const SYS = {};
  function build() {
    for (const id of ["cn", "isco", "lot"]) {
      const sys = SYS[id] = { id, all: [], roots: [], levels: "cat" + id[0].toUpperCase() + id.slice(1) + "Levels", note: "cat" + id[0].toUpperCase() + id.slice(1) + "Note" };
      sys.roots = convert(DATA[id], 0, null, sys);
      sys.byCode = new Map(sys.all.map(n => [n.code, n]));
      const count = d => sys.all.filter(n => n.depth === d).length;
      sys.counts = [0, 1, 2, 3].map(count); // 由粗到细
      sys.version = id === "lot" ? DATA.lotVersion : "";
      const paint = (n, tint) => { n.tint = n.tint || tint; n.children.forEach(c => paint(c, n.tint)); };
      sys.roots.forEach((r, i) => {
        const [h, s, l] = hsl(D.cats[(i + 3) % D.cats.length].color);
        r.tint = `hsl(${h} ${s}% ${l}%)`;
        r.children.forEach((c, j) => { c.tint = `hsl(${h} ${s}% ${Math.min(80, Math.max(40, Math.min(l + 18, 64) + ((j % 5) - 2) * 7))}%)`; }); // 整体调亮,深浅有别但不发暗
        paint(r, r.tint);
      });
    }
  }
  const sys = () => SYS[st.sys];
  const st = { sys: "cn", shape: "tree", q: "", sel: null, mapRoot: null, expanded: {} };
  const expanded = () => st.expanded[st.sys];
  const defaultExpansion = () => { const s = new Set(); sys().roots.forEach(r => s.add(r.code)); return s; };

  /* ---- 文本宽度:用隐藏的 SVG 文本节点实测,带缓存 ---- */
  const widths = new Map();
  let mText;
  /* big:根节点的字号与字重(13.5px / 600),其余为 12.5px / 400 —— 量宽要用实际渲染的字体 */
  function width(text, big) {
    const key = (big ? "R" : "N") + text;
    if (widths.has(key)) return widths.get(key);
    if (!mText) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("aria-hidden", "true");
      svg.style.cssText = "position:absolute;left:-9999px;top:0;width:auto;height:auto;overflow:visible;white-space:nowrap";
      mText = document.createElementNS("http://www.w3.org/2000/svg", "text");
      mText.setAttribute("font-family", getComputedStyle(document.body).fontFamily);
      svg.appendChild(mText); document.body.appendChild(svg);
    }
    mText.setAttribute("font-size", big ? "13.5" : "12.5");
    mText.setAttribute("font-weight", big ? "600" : "400");
    mText.textContent = text;
    const w = Math.ceil(mText.getComputedTextLength());
    widths.set(key, w);
    return w;
  }
  /* 截断到 max 像素宽,放不下时以省略号结尾 */
  function fit(text, max, min, big) { // min:放不下这么多字符就整个不写
    if (width(text, big) <= max) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (width(text.slice(0, mid) + "…", big) <= max) lo = mid; else hi = mid - 1; }
    return lo >= (min || 1) ? text.slice(0, lo) + "…" : "";
  }
  const matches = (n, q) => n.occ && (n.zh.toLowerCase().includes(q) || n.en.toLowerCase().includes(q) || n.code.includes(q));
  const pathOf = n => { const p = []; for (let c = n.parent; c; c = c.parent) p.unshift(c); return p; };

  /* 列宽:名称实测宽度 + 留白。只给“当前可见的最深层级”以内的列分配宽度(更深的一级还没有内容),
   * 收起时两列分满宽度,逐级展开时再让位,同一层级内列宽稳定。总宽超出可用宽度时先收窄下面各级
   * (每列至少 120),最粗一级是每棵树的标题,最后才动它(至少 200);仍放不下就横向滚动 */
  function columns(maxW, avail, shown) { // shown:可见的最深层级(0 … 3)
    const cap = [480, 480, 360, 320][shown], min = d => (d ? 120 : 200); // 标题列的上限随可见层级增多而收窄
    const w = maxW.slice(0, shown + 1).map((m, d) => Math.min(d ? 480 : cap, Math.max(96, m + 28 + (d < DEPTH ? 14 : 0))));
    const cut = (idx, over) => { // 按各列余量等比收窄,返回仍超出的宽度
      const slack = idx.map(d => w[d] - min(d)), total = slack.reduce((a, b) => a + b, 0);
      idx.forEach((d, i) => { if (total) w[d] = Math.max(min(d), w[d] - over * slack[i] / total); });
      return over - Math.min(over, total);
    };
    let over = w.reduce((a, b) => a + b, 0) - avail;
    if (over > 0) cut([0], cut(w.map((_, d) => d).filter(d => d > 0), over));
    while (w.length < DEPTH + 1) w.push(0); // 还不可见的列宽为 0
    return w;
  }

  /* ================= 树状森林 ================= */
  let treeBuilt = false;
  function renderTree() {
    const s = sys(), q = st.q.trim().toLowerCase(), search = !!q, open = expanded();
    for (const n of s.all) n.hits = 0;
    let total = 0;
    if (search) { // 只显示命中条目及其祖先
      const hits = s.all.filter(n => matches(n, q));
      total = hits.length;
      for (const m of hits.slice(0, MAX_ROWS)) for (let p = m; p; p = p.parent) p.hits++;
    }
    const nodes = [];
    let row = 0;
    const place = (n, depth) => { // 整齐树:可见叶子自上而下占位,父节点居于首末子节点中点
      const kids = search ? n.children.filter(c => c.hits > 0) : open.has(n.code) ? n.children : [];
      let y;
      if (kids.length) { const ys = kids.map(k => place(k, depth + 1)); y = (ys[0] + ys[ys.length - 1]) / 2; }
      else y = row++;
      const v = { n, depth, y, open: kids.length > 0 };
      nodes.push(v);
      return y;
    };
    const treeTops = []; // 每棵树第一行的行号;分隔线画在它上方那一空行的中间(根节点位于子树的垂直中点,不能用它的位置)
    for (const r of s.roots) { if (search && !r.hits) continue; treeTops.push(row); place(r, 0); row++; } // 树与树之间空一行
    if (!nodes.length) {
      const tree = $("#catTree");
      tree.style.display = ""; $("#catMap").hidden = true; $("#catCrumb").hidden = true;
      tree.querySelectorAll("svg, .cat-empty").forEach(e => e.remove());
      $("#catCols").innerHTML = "";
      tree.insertAdjacentHTML("beforeend", `<p class="cat-empty">${esc(A.L().catNoMatch)}</p>`);
      return;
    }
    const tree = $("#catTree");
    tree.style.display = ""; $("#catMap").hidden = true; $("#catCrumb").hidden = true; // 先显示再量宽度:从树图切回来时它是隐藏的
    if (!s.colMax) { // 列宽按整套体系的全部节点来定,不只看可见节点:展开、收起、搜索时列不跳动
      s.colMax = [0, 0, 0, 0];
      for (const n of s.all) s.colMax[n.depth] = Math.max(s.colMax[n.depth], width(name(n), !n.parent) + (n.occ && n.flag ? n.flag.length * 15 : 0) + (n.children.length ? width(String(n.leaves)) + 14 : 0));
    }
    const colW = columns(s.colMax, tree.clientWidth - 6, Math.max(...nodes.map(v => v.depth)));
    const colX = colW.map((_, d) => colW.slice(0, d).reduce((a, b) => a + b, 0));
    const W = colW.reduce((a, b) => a + b, 0) + 6, H = (row - 1) * ROW + 20;
    const at = new Map(nodes.map(v => [v.n, v]));
    let links = "", body = "";
    const rules = treeTops.slice(1).map(t => `<line class="rule" x1="0" x2="${W}" y1="${(t - 0.5) * ROW + 10}" y2="${(t - 0.5) * ROW + 10}"/>`).join("");
    const Y = v => v.y * ROW + ROW / 2 + 10;
    for (const v of nodes) { // 先算好截断后名称的实际宽度,连线才知道从父节点名称末尾的哪里出发
      const n = v.n, count = n.children.length && !search ? width(String(n.leaves)) + 14 : 0, badges = n.occ && n.flag ? n.flag.length * 15 : 0;
      v.label = fit(name(n), colW[v.depth] - 28 - count - badges, 1, !n.parent);
      v.end = 13 + width(v.label, !n.parent) + count + badges + 8;
    }
    for (const v of nodes) {
      const n = v.n, x = colX[v.depth], y = Y(v), parent = n.parent && at.get(n.parent);
      if (parent && parent.open) { // 连线从父节点的名称末尾出发,不压字
        const px = colX[parent.depth] + parent.end, py = Y(parent), dx = Math.max(10, (x - 7 - px) / 2);
        links += `<path class="lnk" d="M${px} ${py} C${px + dx} ${py} ${x - 7 - dx} ${y} ${x - 7} ${y}"/>`;
      }
      const cls = ["node", n.parent === null ? "root" : "", n.occ ? "occ" : "", !n.children.length && !n.occ ? "res" : "", search && n.occ ? "match" : "", st.sel === n ? "sel" : ""].join(" ");
      const glyph = n.children.length
        ? `<circle class="tgl" r="4.5"/><text class="sign" y="0.5">${v.open ? "−" : "+"}</text>`
        : `<circle class="${n.occ ? "dot" : "res"}" r="3"${n.occ ? ` fill="${n.tint}"` : ""}/>`;
      const badges = n.occ && n.flag ? `<g class="bdg" transform="translate(${13 + width(v.label) + 5} -5.5)">${[...n.flag].map((f, i) => `<rect x="${i * 15}" width="12" height="11" rx="2.5" fill="${FLAGS[f][0]}"/><text x="${i * 15 + 6}" y="8.2">${f}</text>`).join("")}</g>` : "";
      body += `<g class="${cls}" data-code="${n.code}" tabindex="0" role="treeitem" aria-label="${esc(name(n))}" aria-level="${v.depth + 1}"${n.children.length ? ` aria-expanded="${v.open}"` : ""} transform="translate(${x} ${y})">` +
        `<rect class="hit" x="-9" y="-11" width="${colW[v.depth] - 4}" height="${ROW}"/>${glyph}` +
        `<text class="nlbl" x="13" y="0">${esc(v.label)}${n.children.length && !search ? `<tspan class="cnt" dx="7">${n.leaves}</tspan>` : ""}</text>${badges}</g>`;
    }
    const keep = { top: tree.scrollTop, left: tree.scrollLeft };
    tree.querySelectorAll("svg, .cat-empty").forEach(e => e.remove());
    const t = A.L(), levels = t[s.levels];
    $("#catCols").style.width = W + "px";
    $("#catCols").innerHTML = colW.map((w, d) => w > 0 ? `<span style="left:${colX[d]}px;width:${w}px">${esc(levels[d])}</span>` : "").join("");
    tree.insertAdjacentHTML("beforeend", `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="tree" aria-label="${esc(t.view_catalog)}">${links}${rules}${body}</svg>`);
    tree.scrollTop = keep.top; tree.scrollLeft = keep.left;
    return total;
  }

  /* ================= 树图 ================= */
  /* Squarified treemap(Bruls 等,2000):把子项按面积铺满矩形,长宽比尽量接近 1 */
  function squarify(children, r) {
    const kids = children.filter(c => c.leaves > 0);
    const total = kids.reduce((a, c) => a + c.leaves, 0);
    if (!total || r.w <= 0 || r.h <= 0) return [];
    const scale = r.w * r.h / total;
    const items = kids.map(c => ({ n: c, area: c.leaves * scale })).sort((a, b) => b.area - a.area);
    const out = [];
    let row = [], x0 = r.x, y0 = r.y, w = r.w, h = r.h;
    const worst = (row, side) => {
      const sum = row.reduce((a, i) => a + i.area, 0), mx = Math.max(...row.map(i => i.area)), mn = Math.min(...row.map(i => i.area));
      return Math.max(side * side * mx / (sum * sum), sum * sum / (side * side * mn));
    };
    const flush = () => {
      const sum = row.reduce((a, i) => a + i.area, 0);
      if (w >= h) { const cw = sum / h; let y = y0; for (const i of row) { const ih = i.area / cw; out.push({ n: i.n, x: x0, y, w: cw, h: ih }); y += ih; } x0 += cw; w -= cw; }
      else { const ch = sum / w; let x = x0; for (const i of row) { const iw = i.area / ch; out.push({ n: i.n, x, y: y0, w: iw, h: ch }); x += iw; } y0 += ch; h -= ch; }
      row = [];
    };
    for (const it of items) {
      const side = Math.min(w, h);
      if (!row.length || worst(row, side) >= worst(row.concat(it), side)) row.push(it);
      else { flush(); row.push(it); }
    }
    if (row.length) flush();
    return out;
  }
  function renderMap() {
    const s = sys(), host = $("#catMap"), t = A.L(), q = st.q.trim().toLowerCase(), search = !!q;
    for (const n of s.all) n.dim = search && !matches(n, q);
    $("#catTree").style.display = "none"; $("#catMap").hidden = false; // 先显示再量容器尺寸
    const W = Math.max(300, Math.floor(host.clientWidth)), H = Math.max(260, Math.floor(host.clientHeight));
    let out = "";
    const plate = (x, y, w, h, head) => `<rect class="plate${head ? " head" : ""}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${h}" rx="3"/>`; // 标签下的浅色底板:格子有深有浅,深色字直接压在上面看不清
    const leaf = (n, r) => {
      out += `<rect class="lf${n.dim ? " dim" : ""}${st.sel === n ? " on" : ""}" data-code="${n.code}" x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${Math.max(0, r.w - 0.6).toFixed(1)}" height="${Math.max(0, r.h - 0.6).toFixed(1)}" rx="1.5" fill="${n.tint}"/>`;
      const label = r.h >= 16 && r.w >= 40 ? fit(name(n), r.w - 12, 5) : ""; // 放不下 5 个字符就不写:三个字母加省略号认不出是什么
      if (label) out += plate(r.x + 2, r.y + 1.5, Math.min(r.w - 4, width(label) + 7), 13) + `<text class="llbl" x="${(r.x + 5.5).toFixed(1)}" y="${(r.y + 11.3).toFixed(1)}">${esc(label)}</text>`;
    };
    const draw = (n, r, depth) => {
      if (!n.children.length) return leaf(n, r);
      const head = r.h >= 40 && r.w >= 90 ? 19 : 0; // 放得下才写分组名
      out += `<rect class="grp" data-code="${n.code}" x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.w.toFixed(1)}" height="${r.h.toFixed(1)}" rx="2"/>`;
      if (head) {
        const label = fit(name(n) + "  " + n.leaves, r.w - 16, 4, true);
        if (label) out += plate(r.x + 1, r.y + 1, Math.min(r.w - 2, width(label, true) + 14), head - 3, true) + `<text class="glbl" x="${(r.x + 8).toFixed(1)}" y="${(r.y + 14).toFixed(1)}">${esc(label)}</text>`;
      }
      const body = head ? { x: r.x + 2, y: r.y + head, w: r.w - 4, h: r.h - head - 2 } : { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 };
      for (const c of squarify(n.children, body)) draw(c.n, c, depth + 1);
    };
    const root = st.mapRoot ? s.byCode.get(st.mapRoot) : null;
    if (root) draw(root, { x: 0, y: 0, w: W, h: H }, root.depth);
    else for (const c of squarify(s.roots, { x: 0, y: 0, w: W, h: H })) draw(c.n, c, 0);
    host.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t.view_catalog)}">${out}</svg>`;
    // 面包屑:当前范围及各级祖先
    const crumb = $("#catCrumb");
    if (!root) { crumb.hidden = true; crumb.innerHTML = ""; return; }
    const trail = pathOf(root).concat(root);
    crumb.hidden = false;
    crumb.innerHTML = `<b>${esc(t.catScope)}</b><button class="pill" type="button" data-code="">${esc(t.catTop)}</button>` +
      trail.map(p => `<span class="ar">›</span><button class="pill${p === root ? " on" : ""}" type="button" data-code="${p.code}">${esc(fit(name(p), 220))}</button>`).join("");
  }

  /* ================= 详情面板与悬浮卡 ================= */
  function showNode(n) {
    const t = A.L(), zh = A.zh(), num = k => k.toLocaleString(zh ? "zh-CN" : "en-US");
    const alt = zh ? n.en : n.zh;
    const kids = n.children.slice(0, 40), path = pathOf(n);
    $("#panelBody").innerHTML = `<p class="overline">${esc(t.catOverline)}</p>` +
      `<h2>${esc(name(n))}${alt && alt !== name(n) ? `<small>${esc(alt)}</small>` : ""}</h2>` +
      `<div class="meta"><span class="region">${esc(n.code)}</span>${n.children.length ? `<span class="status alive">${esc(fill(t.catHolds, { N: num(n.leaves) }))}</span>` : ""}</div>` +
      (n.occ && n.flag ? `<div class="meta cat-flags">${[...n.flag].map(f => `<span class="region" style="border-color:${FLAGS[f][0]};color:${FLAGS[f][0]}">${f} · ${esc(t[FLAGS[f][1]])}</span>`).join("")}</div>` : "") +
      (path.length ? `<p class="cat-path">${path.map(p => `<button class="pill" type="button" data-code="${p.code}">${esc(fit(name(p), 180))}</button>`).join('<span class="ar">›</span>')}</p>` : "") +
      (n.sample ? `<div class="block"><p class="overline">${esc(t.catSampleH)}</p><p class="desc">${esc(fill(t.catSample, { SPAN: A.fmtSpan(n.sample) }))}</p><button class="pill" type="button" data-sample="${n.sample.id}">${esc(t.catOpenSample)} →</button></div>` : "") +
      (kids.length ? `<div class="block cat-kids"><p class="overline">${esc(t.catKidsH)}</p><div class="chain">${kids.map(k => `<button class="pill" type="button" data-code="${k.code}">${esc(name(k))}</button>`).join("")}</div>${n.children.length > kids.length ? `<p class="cat-more">${esc(fill(t.catMore, { N: num(n.children.length - kids.length) }))}</p>` : ""}</div>` : "");
    const body = $("#panelBody");
    body.classList.remove("enter"); void body.offsetWidth; body.classList.add("enter");
  }
  function select(n) { st.sel = n; showNode(n); render(); }
  function tip(n, target) {
    const t = A.L(), card = $(".cat-card"), tipEl = $("#catTip"), host = card.getBoundingClientRect(), r = target.getBoundingClientRect();
    const alt = A.zh() ? n.en : n.zh;
    tipEl.innerHTML = `<div class="tip-head"><i class="dot" style="background:${n.tint}"></i><b>${esc(name(n))}</b>${alt && alt !== name(n) ? `<span>${esc(alt)}</span>` : ""}</div>` +
      `<div class="tip-meta">${esc(n.code)}${n.occ ? (n.flag ? " · " + [...n.flag].map(f => esc(t[FLAGS[f][1]])).join(" · ") : "") : n.children.length ? " · " + esc(fill(t.catHolds, { N: n.leaves.toLocaleString(A.zh() ? "zh-CN" : "en-US") })) : ""}</div>` +
      `<div class="tip-desc">${esc(pathOf(n).map(name).join(" › "))}</div>`;
    tipEl.classList.add("show");
    let left = r.right - host.left + 12;
    if (left + tipEl.offsetWidth > host.width - 8) left = r.left - host.left - tipEl.offsetWidth - 12;
    tipEl.style.left = Math.max(4, left) + "px";
    tipEl.style.top = Math.max(4, Math.min(r.top - host.top - 8, host.height - tipEl.offsetHeight - 8)) + "px";
  }
  const hideTip = () => $("#catTip").classList.remove("show");

  /* ================= 工具条与总渲染 ================= */
  function chrome() {
    const t = A.L(), s = sys(), num = k => k.toLocaleString(A.zh() ? "zh-CN" : "en-US");
    for (const b of document.querySelectorAll("#catSys button")) b.classList.toggle("on", b.dataset.sys === st.sys);
    for (const b of document.querySelectorAll("#catShape button")) b.classList.toggle("on", b.dataset.shape === st.shape);
    for (const id of ["catExpandAll", "catCollapseAll"]) $("#" + id).disabled = !!st.q.trim();
    const lv = t[s.levels], c = s.counts;
    $("#catNote").textContent = fill(t[s.note], { V: s.version || "" });
    $("#catCount").textContent = fill(t.catCount, { A: num(c[3]), B: num(c[2]), C: num(c[1]), D: num(c[0]), L1: lv[0], L2: lv[1], L3: lv[2], L4: lv[3] });
  }
  function render() { // 重渲染会换掉鼠标下的节点,不触发移出事件,悬浮卡要先收起
    hideTip();
    chrome();
    const total = st.shape === "tree" ? renderTree() : renderMap();
    const q = st.q.trim();
    $("#catCount").textContent += q && total > MAX_ROWS ? " · " + fill(A.L().catTruncated, { N: total.toLocaleString(A.zh() ? "zh-CN" : "en-US"), M: MAX_ROWS }) : "";
  }
  function show() { if (!treeBuilt) { treeBuilt = true; init(); } render(); }

  /* ================= 初始化 ================= */
  function init() {
    build();
    for (const id of Object.keys(SYS)) st.expanded[id] = new Set(SYS[id].roots.map(r => r.code));
    const t = A.L();
    $("#catOverline").textContent = t.catOverline; $("#catTitle").textContent = t.catTitle;
    const all = SYS.cn.counts[3] + SYS.isco.counts[3] + SYS.lot.counts[3];
    $("#catIntro").textContent = fill(t.catIntro, { N: all.toLocaleString(A.zh() ? "zh-CN" : "en-US") });
    const labels = { cn: t.catSysCn, isco: t.catSysIsco, lot: t.catSysLot };
    for (const b of document.querySelectorAll("#catSys button")) {
      b.textContent = labels[b.dataset.sys];
      b.addEventListener("click", () => { if (st.sys === b.dataset.sys) return; st.sys = b.dataset.sys; st.q = ""; $("#catQ").value = ""; st.sel = null; st.mapRoot = null; render(); });
    }
    const shapes = { tree: t.catShapeTree, map: t.catShapeMap };
    for (const b of document.querySelectorAll("#catShape button")) {
      b.textContent = shapes[b.dataset.shape];
      b.addEventListener("click", () => { if (st.shape === b.dataset.shape) return; st.shape = b.dataset.shape; hideTip(); render(); });
    }
    $("#catExpandAll").textContent = t.catExpand; $("#catCollapseAll").textContent = t.catCollapse;
    $("#catQ").placeholder = t.catSearchPh; $("#catQ").setAttribute("aria-label", t.catSearchPh);
    $("#catExpandAll").addEventListener("click", () => { const e = expanded(); sys().all.forEach(n => { if (n.children.length) e.add(n.code); }); render(); });
    $("#catCollapseAll").addEventListener("click", () => { st.expanded[st.sys] = defaultExpansion(); render(); });
    $("#catQ").addEventListener("input", ev => { st.q = ev.target.value; render(); });

    const act = (n, fromMap) => { // 分组:展开/收起(树图:下钻);职业:查看详情
      if (!n) { st.mapRoot = null; render(); return; }
      if (n.children.length && (fromMap || !st.q.trim())) { // 树图里搜索只是调暗不匹配的格子,分组照样下钻
        if (fromMap) { st.mapRoot = n.code; st.sel = n; render(); showNode(n); return; }
        const e = expanded(); e.has(n.code) ? e.delete(n.code) : e.add(n.code);
        st.sel = n; render(); showNode(n); return;
      }
      select(n);
    };
    const nodeOf = ev => { const g = ev.target.closest("[data-code]"); return g ? sys().byCode.get(g.dataset.code) : null; };
    for (const [id, fromMap] of [["catTree", false], ["catMap", true]]) {
      const el = $("#" + id);
      el.addEventListener("click", ev => { const n = nodeOf(ev); if (n) act(n, fromMap); else if (st.sel) { st.sel = null; render(); } });
      el.addEventListener("pointerover", ev => { const n = nodeOf(ev); if (n) tip(n, ev.target.closest("[data-code]")); });
      el.addEventListener("pointerout", ev => { if (ev.target.closest("[data-code]")) hideTip(); });
      el.addEventListener("keydown", ev => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        const n = nodeOf(ev); if (!n) return;
        ev.preventDefault(); act(n, fromMap);
        const again = el.querySelector(`[data-code="${n.code}"]`); // 重渲染后节点是新建的,把焦点接回去
        if (again) again.focus({ preventScroll: true });
      });
    }
    $("#catCrumb").addEventListener("click", ev => { const b = ev.target.closest("[data-code]"); if (b) act(sys().byCode.get(b.dataset.code), true); });
    $("#panelBody").addEventListener("click", ev => { // 面板里的层级与下一级按钮:在当前体系里定位
      const sp = ev.target.closest("[data-sample]");
      if (sp) { A.setView("timeline"); A.openPanel(A.itemById.get(sp.dataset.sample)); return; }
      const b = ev.target.closest("[data-code]");
      if (!b) return;
      const s = SYS[st.sys], n = s.byCode.get(b.dataset.code);
      if (!n) return;
      const e = expanded();
      for (let p = n.parent; p; p = p.parent) e.add(p.code); // 树里保证可见
      if (st.shape === "map") st.mapRoot = (n.children.length ? n : n.parent).code; // 树图:下钻到它或它的上一级,保证看得见
      select(n);
      $(".cat-card").scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (!$("#viewCatalog").hidden) render(); }, 150); }); // 列宽与树图都随容器宽度变化
  }
  window.OCCCatalog = { show };
})();
``