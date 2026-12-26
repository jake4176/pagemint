const KEY_STORAGE = "pagemint_gemini_api_key";
const MODEL_STORAGE = "pagemint_gemini_model";
const LANG_STORAGE = "pagemint_lang";
const DEFAULT_MODEL = "gemini-nano-banana-3";

let lang = localStorage.getItem(LANG_STORAGE) || ((navigator.language || "ko").toLowerCase().startsWith("ko") ? "ko" : "en");
let mode = "print"; // "print" | "play"
let type = "sudoku";
let diff = "medium";
let paper = "a4";
let batchCount = 1;
let userEditedWords = false;
let coloringUrl = "";
let currentBatch = []; // array of generated puzzles

let playState = {
  sdUser: null,
  sdSel: null,
  sdCheck: false,
  sdWon: false,
  mazeStrokes: [],
  mazeShowSol: false,
  wsFound: new Set(),
  wsFoundCells: new Set(),
  wsDragStart: null,
  wsDragCells: []
};

function resetPlayState() {
  const first = currentBatch[0];
  playState = {
    sdUser: (type === "sudoku" && first?.puzzle) ? first.puzzle.map(row => [...row]) : null,
    sdSel: null,
    sdCheck: false,
    sdWon: false,
    mazeStrokes: [],
    mazeShowSol: false,
    wsFound: new Set(),
    wsFoundCells: new Set(),
    wsDragStart: null,
    wsDragCells: []
  };
}

const toastEl = document.getElementById("toast");
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove("show"), 2300);
}
const escapeHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const DEFAULT_WORDS = {
  ko: "사과, 바나나, 포도, 딸기, 수박, 오렌지, 복숭아, 레몬",
  en: "APPLE, BANANA, GRAPE, MANGO, LEMON, MELON, PEACH, BERRY"
};

/* ---------- Dynamic @page size for exact A4 / US Letter printing ---------- */
function applyPaper() {
  const styleTag = document.getElementById("page-size-style");
  if (styleTag) {
    styleTag.textContent = paper === "letter"
      ? "@page { size: letter portrait; margin: 0; }"
      : "@page { size: A4 portrait; margin: 0; }";
  }
  document.querySelectorAll(".paper").forEach(el => {
    el.classList.remove("a4", "letter");
    el.classList.add(paper);
  });
  document.querySelectorAll("[data-paper]").forEach(b => b.classList.toggle("active", b.dataset.paper === paper));
}

/* ---------- 1. Sudoku Generator with Backtracking Uniqueness Check ---------- */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function countSudokuSolutions(board, limit = 2, deadline = Infinity) {
  let bestR = -1, bestC = -1, bestOpts = null;
  if (performance.now() > deadline) return 2;

  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      if (board[r][c] !== 0) continue;
      const used = new Set();
      for (let i = 0; i < 9; i++) {
        if (board[r][i]) used.add(board[r][i]);
        if (board[i][c]) used.add(board[i][c]);
      }
      const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) {
        if (board[br + dr][bc + dc]) used.add(board[br + dr][bc + dc]);
      }
      const opts = [];
      for (let v = 1; v <= 9; v++) if (!used.has(v)) opts.push(v);
      if (opts.length === 0) return 0;
      if (!bestOpts || opts.length < bestOpts.length) {
        bestR = r; bestC = c; bestOpts = opts;
        if (opts.length === 1) break;
      }
    }
    if (bestOpts && bestOpts.length === 1) break;
  }

  if (bestR === -1) return 1;
  let total = 0;
  for (const v of bestOpts) {
    board[bestR][bestC] = v;
    total += countSudokuSolutions(board, limit - total, deadline);
    board[bestR][bestC] = 0;
    if (total >= limit) return total;
  }
  return total;
}

function generateSudoku(difficulty) {
  const base = [
    [1,2,3,4,5,6,7,8,9],
    [4,5,6,7,8,9,1,2,3],
    [7,8,9,1,2,3,4,5,6],
    [2,3,1,5,6,4,8,9,7],
    [5,6,4,8,9,7,2,3,1],
    [8,9,7,2,3,1,5,6,4],
    [3,1,2,6,4,5,9,7,8],
    [6,4,5,9,7,8,3,1,2],
    [9,7,8,3,1,2,6,4,5]
  ];
  const digits = shuffle([1,2,3,4,5,6,7,8,9]);
  const bandOrder = shuffle([0,1,2]);
  const rowOrder = bandOrder.flatMap(b => shuffle([0,1,2]).map(r => b * 3 + r));
  const stackOrder = shuffle([0,1,2]);
  const colOrder = stackOrder.flatMap(s => shuffle([0,1,2]).map(c => s * 3 + c));

  const solution = rowOrder.map(r => colOrder.map(c => digits[base[r][c] - 1]));
  const targetBlanks = difficulty === "easy" ? 32 : difficulty === "hard" ? 50 : 42;
  const puzzle = solution.map(row => [...row]);
  const indices = shuffle([...Array(81).keys()]);
  const deadline = performance.now() + 450; // safety guard
  let removed = 0;

  for (const idx of indices) {
    if (removed >= targetBlanks || performance.now() > deadline) break;
    const r = Math.floor(idx / 9), c = idx % 9;
    const saved = puzzle[r][c];
    puzzle[r][c] = 0;
    const copy = puzzle.map(row => [...row]);
    if (countSudokuSolutions(copy, 2, deadline) === 1) {
      removed++;
    } else {
      puzzle[r][c] = saved;
    }
  }
  return { puzzle, solution, blanks: removed };
}

function renderSudokuHtml(board, solution, showSol) {
  let html = `<div class="sudoku-grid">`;
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const val = board[r][c];
      const solVal = solution[r][c];
      const cls = [
        "sd-cell",
        (c === 2 || c === 5) ? "r-thick" : "",
        (r === 2 || r === 5) ? "b-thick" : "",
        (val === 0 && showSol) ? "solved" : ""
      ].filter(Boolean).join(" ");
      html += `<div class="${cls}">${val !== 0 ? val : (showSol ? solVal : "")}</div>`;
    }
  }
  html += `</div>`;
  return html;
}

/* ---------- 2. Maze Generator (START/EXIT labels + arrow SVG + BFS path) ---------- */
function generateMaze(difficulty) {
  const n = difficulty === "easy" ? 11 : difficulty === "hard" ? 21 : 15;
  const cells = Array.from({ length: n }, () => Array.from({ length: n }, () => ({ v: false, w: [true, true, true, true] })));
  const dirs = [[-1, 0, 0, 2], [0, 1, 1, 3], [1, 0, 2, 0], [0, -1, 3, 1]];
  const stack = [[0, 0]];
  cells[0][0].v = true;
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const nexts = dirs
      .map(([dr, dc, wd, wo]) => [r + dr, c + dc, wd, wo])
      .filter(([nr, nc]) => nr >= 0 && nc >= 0 && nr < n && nc < n && !cells[nr][nc].v);
    if (!nexts.length) { stack.pop(); continue; }
    const [nr, nc, wd, wo] = nexts[Math.floor(Math.random() * nexts.length)];
    cells[r][c].w[wd] = false;
    cells[nr][nc].w[wo] = false;
    cells[nr][nc].v = true;
    stack.push([nr, nc]);
  }
  cells[0][0].w[3] = false;
  cells[n - 1][n - 1].w[1] = false;

  const prev = Array.from({ length: n }, () => Array(n).fill(null));
  const q = [[0, 0]];
  prev[0][0] = [-1, -1];
  while (q.length) {
    const [r, c] = q.shift();
    if (r === n - 1 && c === n - 1) break;
    for (const [dr, dc, wd] of dirs) {
      if (cells[r][c].w[wd]) continue;
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nc >= 0 && nr < n && nc < n && !prev[nr][nc]) {
        prev[nr][nc] = [r, c];
        q.push([nr, nc]);
      }
    }
  }
  const path = [];
  let cur = [n - 1, n - 1];
  while (cur && cur[0] >= 0) {
    path.push(cur);
    cur = prev[cur[0]][cur[1]];
  }
  path.reverse();
  return { n, cells, path };
}

function renderMazeSvg(maze, showSol) {
  const { n, cells, path } = maze;
  const s = 26, padX = 56, padY = 18;
  const w = n * s + padX * 2;
  const h = n * s + padY * 2;
  let lines = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = padX + c * s, y = padY + r * s;
      const wall = cells[r][c].w;
      if (wall[0]) lines += `<line x1="${x}" y1="${y}" x2="${x + s}" y2="${y}"/>`;
      if (wall[1]) lines += `<line x1="${x + s}" y1="${y}" x2="${x + s}" y2="${y + s}"/>`;
      if (wall[2]) lines += `<line x1="${x}" y1="${y + s}" x2="${x + s}" y2="${y + s}"/>`;
      if (wall[3]) lines += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + s}"/>`;
    }
  }
  let solLine = "";
  if (showSol && path.length) {
    const pts = path.map(([r, c]) => `${padX + c * s + s / 2},${padY + r * s + s / 2}`).join(" ");
    solLine = `<polyline points="${pts}" fill="none" stroke="#059669" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>`;
  }
  const startLbl = lang === "en" ? "START" : "출발";
  const exitLbl = lang === "en" ? "EXIT" : "도착";
  const sy = padY + s / 2;
  const ey = padY + (n - 1) * s + s / 2;
  const ex = padX + n * s;
  return `<svg class="maze-svg" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${w}" height="${h}" fill="#ffffff"/>
    ${solLine}
    <g stroke="#111827" stroke-width="2.5" stroke-linecap="square">${lines}</g>
    <text x="${padX - 18}" y="${sy + 4}" text-anchor="end" font-family="Pretendard,sans-serif" font-size="11" font-weight="800" fill="#059669">${startLbl}</text>
    <polygon points="${padX - 14},${sy - 5} ${padX - 4},${sy} ${padX - 14},${sy + 5}" fill="#059669"/>
    <polygon points="${ex + 4},${ey - 5} ${ex + 14},${ey} ${ex + 4},${ey + 5}" fill="#dc2626"/>
    <text x="${ex + 18}" y="${ey + 4}" text-anchor="start" font-family="Pretendard,sans-serif" font-size="11" font-weight="800" fill="#dc2626">${exitLbl}</text>
  </svg>`;
}

/* ---------- 3. Word Search Generator (difficulty directions + failed list) ---------- */
function generateWordSearch(difficulty, rawWords) {
  const n = difficulty === "easy" ? 9 : difficulty === "hard" ? 13 : 11;
  const words = String(rawWords || "")
    .split(",")
    .map(w => w.trim().replace(/\s+/g, "").toUpperCase())
    .filter(w => w.length >= 2)
    .slice(0, 12);

  const dirs = difficulty === "easy"
    ? [[0, 1], [1, 0]]
    : difficulty === "medium"
      ? [[0, 1], [1, 0], [1, 1]]
      : [[0, 1], [1, 0], [1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1], [-1, 1]];

  const grid = Array.from({ length: n }, () => Array(n).fill(""));
  const marked = Array.from({ length: n }, () => Array(n).fill(false));
  const placed = [];
  const failed = [];

  for (const w of words) {
    if (w.length > n) { failed.push(w); continue; }
    let ok = false;
    for (let tries = 0; tries < 100 && !ok; tries++) {
      const [dr, dc] = dirs[Math.floor(Math.random() * dirs.length)];
      const r0 = Math.floor(Math.random() * n);
      const c0 = Math.floor(Math.random() * n);
      const rEnd = r0 + dr * (w.length - 1);
      const cEnd = c0 + dc * (w.length - 1);
      if (rEnd < 0 || cEnd < 0 || rEnd >= n || cEnd >= n) continue;
      let clash = false;
      for (let i = 0; i < w.length; i++) {
        const cur = grid[r0 + dr * i][c0 + dc * i];
        if (cur && cur !== w[i]) { clash = true; break; }
      }
      if (clash) continue;
      for (let i = 0; i < w.length; i++) {
        grid[r0 + dr * i][c0 + dc * i] = w[i];
        marked[r0 + dr * i][c0 + dc * i] = true;
      }
      placed.push(w);
      ok = true;
    }
    if (!ok) failed.push(w);
  }
  const hasHangul = words.some(w => /[가-힣]/.test(w));
  const pool = (hasHangul || lang === "ko")
    ? "가나다라마바사아자차카타파하거너더러머버서어저고노도로모보소오조"
    : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!grid[r][c]) grid[r][c] = pool[Math.floor(Math.random() * pool.length)];
    }
  }
  return { n, grid, marked, placed, failed };
}

function renderWordSearchHtml(ws, showSol) {
  let html = `<div class="ws-grid" style="grid-template-columns:repeat(${ws.n},1fr)">`;
  for (let r = 0; r < ws.n; r++) {
    for (let c = 0; c < ws.n; c++) {
      const cls = showSol && ws.marked[r][c] ? "ws-cell found" : "ws-cell";
      html += `<div class="${cls}">${escapeHtml(ws.grid[r][c])}</div>`;
    }
  }
  html += `</div><div class="ws-bank">${ws.placed.map(w => `<span>${escapeHtml(w)}</span>`).join("")}</div>`;
  return html;
}

/* ---------- Batch Sheet Rendering ---------- */
function sheetMetaLabels() {
  const en = lang === "en";
  const typeNames = en
    ? { sudoku: "Sudoku", maze: "Maze", wordsearch: "Word Search", coloring: "Coloring Page" }
    : { sudoku: "스도쿠", maze: "미로 찾기", wordsearch: "단어 찾기", coloring: "컬러링 페이지" };
  const diffNames = en
    ? { easy: "Easy", medium: "Medium", hard: "Hard" }
    : { easy: "쉬움", medium: "보통", hard: "어려움" };
  return { en, typeNames, diffNames };
}

function generateBatchData() {
  const count = type === "coloring" ? 1 : batchCount;
  const arr = [];
  let allFailed = new Set();
  for (let i = 0; i < count; i++) {
    if (type === "sudoku") arr.push(generateSudoku(diff));
    else if (type === "maze") arr.push(generateMaze(diff));
    else if (type === "wordsearch") {
      const raw = document.getElementById("input-words").value || DEFAULT_WORDS[lang];
      const ws = generateWordSearch(diff, raw);
      ws.failed.forEach(w => allFailed.add(w));
      arr.push(ws);
    } else {
      arr.push({ coloringUrl });
    }
  }
  const warnEl = document.getElementById("ws-warn");
  if (warnEl) {
    if (type === "wordsearch" && allFailed.size > 0) {
      warnEl.hidden = false;
      const list = [...allFailed].map(escapeHtml).join(", ");
      warnEl.textContent = lang === "en"
        ? `Could not place: ${list} (try shorter words or Hard difficulty)`
        : `배치 실패 단어: ${list} (더 짧은 단어나 어려움 난이도로 시도하세요)`;
    } else {
      warnEl.hidden = true;
    }
  }
  currentBatch = arr;
}

function renderSheets() {
  const area = document.getElementById("sheet-area");
  const { en, typeNames, diffNames } = sheetMetaLabels();
  const baseTitle = document.getElementById("input-title").value || (en ? "Activity Sheet" : "활동지");
  const metaText = document.getElementById("input-meta").value;
  const isPlay = mode === "play" && type !== "coloring";
  const showAns = !isPlay && document.getElementById("chk-show-answer").checked && type !== "coloring";
  const sub = type === "coloring" ? typeNames[type] : `${typeNames[type]} · ${diffNames[diff]}`;

  if (isPlay) {
    const first = currentBatch[0];
    if (!first) { area.innerHTML = ""; return; }
    let body = "";
    if (type === "sudoku") body = renderPlaySudokuHtml(first, en);
    else if (type === "maze") body = renderPlayMazeHtml(first, en);
    else if (type === "wordsearch") body = renderPlayWordSearchHtml(first, en);

    area.innerHTML = `<article class="paper ${paper} play-sheet">
      <div class="sheet-head">
        <div><h1>${escapeHtml(baseTitle)}</h1><p>${escapeHtml(sub)} · ${en ? "Play Mode" : "직접 풀기"}</p></div>
        <div class="sheet-meta">${en ? "Interactive" : "화면 풀이 중"}</div>
      </div>
      <div class="sheet-body">${body}</div>
      <div class="sheet-foot"><span>PageMint Studio</span><span>${en ? "Play Mode" : "직접 풀기"}</span></div>
    </article>`;
    applyPaper();
    bindPlayEvents(first, en);
    return;
  }

  const totalPages = currentBatch.length + (showAns ? currentBatch.length : 0);

  let html = "";
  // Problem pages
  currentBatch.forEach((puz, i) => {
    const titleStr = currentBatch.length > 1 ? `${baseTitle} #${i + 1}` : baseTitle;
    let body = "";
    if (type === "sudoku") body = renderSudokuHtml(puz.puzzle, puz.solution, false);
    else if (type === "maze") body = renderMazeSvg(puz, false);
    else if (type === "wordsearch") body = renderWordSearchHtml(puz, false);
    else {
      body = coloringUrl
        ? `<img class="coloring-img" src="${coloringUrl}" alt="Coloring page"/>`
        : `<div class="coloring-placeholder">${en ? "Enter a theme and your Gemini API key on the left to generate a clean printable coloring page." : "왼쪽에서 주제와 Gemini API 키를 입력하면 인쇄용 흑백 컬러링 라인아트가 여기에 생성됩니다."}</div>`;
    }
    html += `<article class="paper ${paper}">
      <div class="sheet-head">
        <div><h1>${escapeHtml(titleStr)}</h1><p>${escapeHtml(sub)}</p></div>
        <div class="sheet-meta">${escapeHtml(metaText)}</div>
      </div>
      <div class="sheet-body">${body}</div>
      <div class="sheet-foot"><span>PageMint Studio</span><span>Page ${i + 1} / ${totalPages}</span></div>
    </article>`;
  });

  // Answer key pages appended at the end
  if (showAns) {
    currentBatch.forEach((puz, i) => {
      const ansTitle = currentBatch.length > 1
        ? (en ? `Answer Key #${i + 1}` : `정답지 #${i + 1}`)
        : (en ? "Answer Key" : "정답지 (Answer Key)");
      let body = "";
      if (type === "sudoku") body = renderSudokuHtml(puz.puzzle, puz.solution, true);
      else if (type === "maze") body = renderMazeSvg(puz, true);
      else if (type === "wordsearch") body = renderWordSearchHtml(puz, true);
      html += `<article class="paper ${paper} answer-sheet">
        <div class="sheet-head">
          <div><h1>${escapeHtml(ansTitle)}</h1><p>${escapeHtml(sub)}</p></div>
          <div class="sheet-meta">PageMint Studio</div>
        </div>
        <div class="sheet-body">${body}</div>
        <div class="sheet-foot"><span>Answer Key</span><span>Page ${currentBatch.length + i + 1} / ${totalPages}</span></div>
      </article>`;
    });
  }

  area.innerHTML = html;
  applyPaper();
}

/* ---------- Interactive Play Mode Renderers & Events ---------- */
function renderPlaySudokuHtml(puz, en) {
  if (!playState.sdUser) playState.sdUser = puz.puzzle.map(row => [...row]);
  const u = playState.sdUser;
  let left = 0;
  let wrong = 0;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if (u[r][c] === 0) left++;
    else if (puz.puzzle[r][c] === 0 && u[r][c] !== puz.solution[r][c]) wrong++;
  }
  playState.sdWon = left === 0 && wrong === 0;

  const sel = playState.sdSel;
  const selVal = sel ? u[sel[0]][sel[1]] : 0;

  let html = `<div class="play-bar no-print">
    <span class="play-stat" id="play-stat">${en ? `Left: ${left}` : `남은 칸: ${left}`}</span>
    <button type="button" class="play-btn ${playState.sdCheck ? "active" : ""}" id="pb-check">${en ? "Check" : "정답 체크"}</button>
    <button type="button" class="play-btn" id="pb-hint">${en ? "Hint" : "힌트 1칸"}</button>
    <button type="button" class="play-btn" id="pb-reset">${en ? "Reset" : "초기화"}</button>
  </div>`;

  if (playState.sdWon) {
    html += `<div class="play-banner no-print">${en ? "Solved! You completed the Sudoku." : "완료! 스도쿠를 모두 풀었습니다."}</div>`;
  }

  html += `<div class="sudoku-grid playable" id="sd-play-grid">`;
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const isGiven = puz.puzzle[r][c] !== 0;
      const val = u[r][c];
      const isSel = sel && sel[0] === r && sel[1] === c;
      const isPeer = sel && !isSel && (sel[0] === r || sel[1] === c || (Math.floor(sel[0] / 3) === Math.floor(r / 3) && Math.floor(sel[1] / 3) === Math.floor(c / 3)));
      const isSame = selVal !== 0 && val === selVal && !isSel;
      const cls = [
        "sd-cell",
        (c === 2 || c === 5) ? "r-thick" : "",
        (r === 2 || r === 5) ? "b-thick" : "",
        isGiven ? "given" : "editable",
        (!isGiven && val !== 0) ? "user-val" : "",
        isPeer ? "peer" : "",
        isSame ? "same-num" : "",
        isSel ? "selected" : "",
        (playState.sdCheck && !isGiven && val !== 0) ? (val === puz.solution[r][c] ? "right" : "wrong") : ""
      ].filter(Boolean).join(" ");
      html += `<div class="${cls}" data-r="${r}" data-c="${c}">${val !== 0 ? val : ""}</div>`;
    }
  }
  html += `</div>`;

  html += `<div class="numpad no-print">`;
  for (let v = 1; v <= 9; v++) html += `<button type="button" class="np-btn" data-num="${v}">${v}</button>`;
  html += `<button type="button" class="np-btn erase" data-num="0">${en ? "Del" : "지움"}</button></div>`;
  return html;
}

function setSudokuPlayValue(val) {
  const first = currentBatch[0];
  if (mode !== "play" || type !== "sudoku" || !first || !playState.sdSel) return;
  const [r, c] = playState.sdSel;
  if (first.puzzle[r][c] !== 0) return;
  playState.sdUser[r][c] = val;
  renderSheets();
  if (playState.sdWon) toast(lang === "en" ? "Solved! Great job!" : "완료! 스도쿠를 모두 풀었습니다!");
}

function renderPlayMazeHtml(maze, en) {
  const { n, cells, path } = maze;
  const s = 26, padX = 56, padY = 18;
  const w = n * s + padX * 2;
  const h = n * s + padY * 2;
  let lines = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = padX + c * s, y = padY + r * s;
      const wall = cells[r][c].w;
      if (wall[0]) lines += `<line x1="${x}" y1="${y}" x2="${x + s}" y2="${y}"/>`;
      if (wall[1]) lines += `<line x1="${x + s}" y1="${y}" x2="${x + s}" y2="${y + s}"/>`;
      if (wall[2]) lines += `<line x1="${x}" y1="${y + s}" x2="${x + s}" y2="${y + s}"/>`;
      if (wall[3]) lines += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + s}"/>`;
    }
  }
  let solLine = "";
  if (playState.mazeShowSol && path.length) {
    const pts = path.map(([r, c]) => `${padX + c * s + s / 2},${padY + r * s + s / 2}`).join(" ");
    solLine = `<polyline points="${pts}" fill="none" stroke="#059669" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>`;
  }
  const userLines = playState.mazeStrokes
    .map(st => `<polyline points="${st.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}" fill="none" stroke="#2563eb" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join("");
  const startLbl = en ? "START" : "출발";
  const exitLbl = en ? "EXIT" : "도착";
  const sy = padY + s / 2;
  const ey = padY + (n - 1) * s + s / 2;
  const ex = padX + n * s;

  return `<div class="play-bar no-print">
    <span class="play-stat">${en ? "Drag to draw path" : "드래그해서 선 그리기"}</span>
    <button type="button" class="play-btn" id="pb-undo">${en ? "Undo" : "되돌리기"}</button>
    <button type="button" class="play-btn" id="pb-clear">${en ? "Clear" : "지우기"}</button>
    <button type="button" class="play-btn ${playState.mazeShowSol ? "active" : ""}" id="pb-sol">${en ? "Show Path" : "정답 경로"}</button>
  </div>
  <svg class="maze-svg playable" id="maze-play-svg" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${w}" height="${h}" fill="#ffffff"/>
    ${solLine}
    <g stroke="#111827" stroke-width="2.5" stroke-linecap="square">${lines}</g>
    <g id="maze-user-layer">${userLines}</g>
    <text x="${padX - 18}" y="${sy + 4}" text-anchor="end" font-family="Pretendard,sans-serif" font-size="11" font-weight="800" fill="#059669">${startLbl}</text>
    <polygon points="${padX - 14},${sy - 5} ${padX - 4},${sy} ${padX - 14},${sy + 5}" fill="#059669"/>
    <polygon points="${ex + 4},${ey - 5} ${ex + 14},${ey} ${ex + 4},${ey + 5}" fill="#dc2626"/>
    <text x="${ex + 18}" y="${ey + 4}" text-anchor="start" font-family="Pretendard,sans-serif" font-size="11" font-weight="800" fill="#dc2626">${exitLbl}</text>
  </svg>`;
}

function getLineCells(r0, c0, r1, c1) {
  const dr = r1 - r0, dc = c1 - c0;
  const adr = Math.abs(dr), adc = Math.abs(dc);
  if (dr === 0 && dc === 0) return [[r0, c0]];
  if (dr !== 0 && dc !== 0 && adr !== adc) return [[r0, c0]];
  const steps = Math.max(adr, adc);
  const sr = dr === 0 ? 0 : dr / adr;
  const sc = dc === 0 ? 0 : dc / adc;
  const out = [];
  for (let i = 0; i <= steps; i++) out.push([r0 + sr * i, c0 + sc * i]);
  return out;
}

function renderPlayWordSearchHtml(ws, en) {
  const total = ws.placed.length;
  const foundCount = playState.wsFound.size;
  const won = total > 0 && foundCount >= total;
  let html = `<div class="play-bar no-print">
    <span class="play-stat" id="play-stat">${en ? `Found: ${foundCount} / ${total}` : `찾음: ${foundCount} / ${total}`}</span>
    <button type="button" class="play-btn" id="pb-ws-reset">${en ? "Reset" : "초기화"}</button>
  </div>`;
  if (won) {
    html += `<div class="play-banner no-print">${en ? "All words found!" : "완료! 모든 단어를 찾았습니다."}</div>`;
  }
  html += `<div class="ws-grid playable" id="ws-play-grid" style="grid-template-columns:repeat(${ws.n},1fr)">`;
  for (let r = 0; r < ws.n; r++) {
    for (let c = 0; c < ws.n; c++) {
      const found = playState.wsFoundCells.has(`${r},${c}`);
      const cls = found ? "ws-cell found-play" : "ws-cell";
      html += `<div class="${cls}" data-r="${r}" data-c="${c}">${escapeHtml(ws.grid[r][c])}</div>`;
    }
  }
  html += `</div><div class="ws-bank">${ws.placed.map(w => `<span class="${playState.wsFound.has(w) ? "done" : ""}">${escapeHtml(w)}</span>`).join("")}</div>`;
  return html;
}

function bindPlayEvents(puz, en) {
  if (type === "sudoku") {
    const grid = document.getElementById("sd-play-grid");
    grid?.querySelectorAll(".sd-cell").forEach(cell => {
      cell.onclick = () => {
        playState.sdSel = [Number(cell.dataset.r), Number(cell.dataset.c)];
        renderSheets();
      };
    });
    document.querySelectorAll(".np-btn").forEach(btn => {
      btn.onclick = () => setSudokuPlayValue(Number(btn.dataset.num));
    });
    const checkBtn = document.getElementById("pb-check");
    if (checkBtn) checkBtn.onclick = () => { playState.sdCheck = !playState.sdCheck; renderSheets(); };
    const hintBtn = document.getElementById("pb-hint");
    if (hintBtn) hintBtn.onclick = () => {
      const empties = [];
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
        if (playState.sdUser[r][c] === 0) empties.push([r, c]);
      }
      if (!empties.length) return;
      const [r, c] = empties[Math.floor(Math.random() * empties.length)];
      playState.sdUser[r][c] = puz.solution[r][c];
      playState.sdSel = [r, c];
      renderSheets();
    };
    const resetBtn = document.getElementById("pb-reset");
    if (resetBtn) resetBtn.onclick = () => { resetPlayState(); renderSheets(); };
  } else if (type === "maze") {
    const svg = document.getElementById("maze-play-svg");
    const layer = document.getElementById("maze-user-layer");
    let drawing = false;
    let activeStroke = null;
    let activeEl = null;
    const toSvgPt = (ev) => {
      const pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      const loc = pt.matrixTransform(svg.getScreenCTM().inverse());
      return [loc.x, loc.y];
    };
    svg?.addEventListener("pointerdown", (ev) => {
      drawing = true;
      svg.setPointerCapture(ev.pointerId);
      const p = toSvgPt(ev);
      activeStroke = [p];
      playState.mazeStrokes.push(activeStroke);
      activeEl = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      activeEl.setAttribute("fill", "none");
      activeEl.setAttribute("stroke", "#2563eb");
      activeEl.setAttribute("stroke-width", "4");
      activeEl.setAttribute("stroke-linecap", "round");
      activeEl.setAttribute("stroke-linejoin", "round");
      activeEl.setAttribute("points", `${p[0].toFixed(1)},${p[1].toFixed(1)}`);
      layer.appendChild(activeEl);
    });
    svg?.addEventListener("pointermove", (ev) => {
      if (!drawing || !activeStroke || !activeEl) return;
      const p = toSvgPt(ev);
      const last = activeStroke[activeStroke.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 2.2) return;
      activeStroke.push(p);
      activeEl.setAttribute("points", activeStroke.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "));
    });
    const endDraw = () => { drawing = false; activeStroke = null; activeEl = null; };
    svg?.addEventListener("pointerup", endDraw);
    svg?.addEventListener("pointercancel", endDraw);

    document.getElementById("pb-undo")?.addEventListener("click", () => { playState.mazeStrokes.pop(); renderSheets(); });
    document.getElementById("pb-clear")?.addEventListener("click", () => { playState.mazeStrokes = []; renderSheets(); });
    document.getElementById("pb-sol")?.addEventListener("click", () => { playState.mazeShowSol = !playState.mazeShowSol; renderSheets(); });
  } else if (type === "wordsearch") {
    const grid = document.getElementById("ws-play-grid");
    const cellEl = (r, c) => grid?.querySelector(`.ws-cell[data-r="${r}"][data-c="${c}"]`);
    const clearSel = () => grid?.querySelectorAll(".ws-cell.selecting").forEach(el => el.classList.remove("selecting"));
    const paintSel = (cells) => {
      clearSel();
      cells.forEach(([r, c]) => cellEl(r, c)?.classList.add("selecting"));
    };
    const pickCell = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const target = el?.closest?.(".ws-cell");
      if (!target || !grid.contains(target)) return null;
      return [Number(target.dataset.r), Number(target.dataset.c)];
    };
    grid?.addEventListener("pointerdown", (ev) => {
      const pos = pickCell(ev);
      if (!pos) return;
      grid.setPointerCapture(ev.pointerId);
      playState.wsDragStart = pos;
      playState.wsDragCells = [pos];
      paintSel([pos]);
    });
    grid?.addEventListener("pointermove", (ev) => {
      if (!playState.wsDragStart) return;
      const pos = pickCell(ev);
      if (!pos) return;
      const line = getLineCells(playState.wsDragStart[0], playState.wsDragStart[1], pos[0], pos[1]);
      playState.wsDragCells = line;
      paintSel(line);
    });
    const finishDrag = () => {
      if (!playState.wsDragStart) return;
      const cells = playState.wsDragCells;
      playState.wsDragStart = null;
      playState.wsDragCells = [];
      clearSel();
      if (cells.length >= 2) {
        const word = cells.map(([r, c]) => puz.grid[r][c]).join("");
        const rev = [...word].reverse().join("");
        const hit = puz.placed.find(w => w === word || w === rev);
        if (hit && !playState.wsFound.has(hit)) {
          playState.wsFound.add(hit);
          cells.forEach(([r, c]) => playState.wsFoundCells.add(`${r},${c}`));
          toast(en ? `Found: ${hit}` : `찾음: ${hit}`);
          renderSheets();
        }
      }
    };
    grid?.addEventListener("pointerup", finishDrag);
    grid?.addEventListener("pointercancel", finishDrag);
    document.getElementById("pb-ws-reset")?.addEventListener("click", () => { resetPlayState(); renderSheets(); });
  }
}

function regenerateAndRender() {
  generateBatchData();
  resetPlayState();
  renderSheets();
}

/* ---------- Direct Image Download (Maze SVG / Coloring PNG / Sudoku & Word Search PNG) ---------- */
function saveCurrentImage() {
  const first = currentBatch[0];
  if (!first) return;
  if (type === "coloring") {
    if (!coloringUrl) return toast(lang === "en" ? "Generate a coloring page first." : "먼저 컬러링 페이지를 생성해 주세요.");
    const a = document.createElement("a");
    a.href = coloringUrl; a.download = "pagemint-coloring.png"; a.click();
    return toast(lang === "en" ? "Saved coloring PNG!" : "컬러링 PNG를 저장했어요!");
  }
  if (type === "maze") {
    const svg = renderMazeSvg(first, false);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "pagemint-maze.svg"; a.click();
    URL.revokeObjectURL(a.href);
    return toast(lang === "en" ? "Saved maze SVG!" : "미로 SVG를 저장했어요!");
  }
  // Sudoku or Word Search -> crisp 1200x1320 PNG via Canvas
  const W = 1200, H = 1320, pad = 100, gs = W - pad * 2;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#111827"; g.font = "800 44px Pretendard, system-ui, sans-serif";
  g.textAlign = "center";
  g.fillText(document.getElementById("input-title").value || "PageMint Puzzle", W / 2, 72);

  if (type === "sudoku") {
    const cs = gs / 9;
    g.textBaseline = "middle"; g.font = "800 52px Pretendard, system-ui, sans-serif";
    for (let r = 0; r < 9; r++) for (let col = 0; col < 9; col++) {
      const v = first.puzzle[r][col];
      if (v) g.fillText(String(v), pad + col * cs + cs / 2, 120 + r * cs + cs / 2);
    }
    for (let i = 0; i <= 9; i++) {
      g.strokeStyle = "#111827"; g.lineWidth = (i % 3 === 0) ? 6 : 2;
      g.beginPath(); g.moveTo(pad + i * cs, 120); g.lineTo(pad + i * cs, 120 + gs); g.stroke();
      g.beginPath(); g.moveTo(pad, 120 + i * cs); g.lineTo(pad + gs, 120 + i * cs); g.stroke();
    }
  } else {
    const n = first.n, cs = gs / n;
    g.textBaseline = "middle"; g.font = `800 ${Math.round(cs * 0.48)}px Pretendard, system-ui, sans-serif`;
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
      g.strokeStyle = "#cbd5e1"; g.lineWidth = 2;
      g.strokeRect(pad + col * cs, 120 + r * cs, cs, cs);
      g.fillStyle = "#111827";
      g.fillText(first.grid[r][col], pad + col * cs + cs / 2, 120 + r * cs + cs / 2);
    }
    g.strokeStyle = "#111827"; g.lineWidth = 5; g.strokeRect(pad, 120, gs, gs);
    g.font = "700 28px Pretendard, system-ui, sans-serif";
    g.fillStyle = "#374151";
    g.fillText(first.placed.join("   "), W / 2, 120 + gs + 76);
  }
  const a = document.createElement("a");
  a.href = c.toDataURL("image/png"); a.download = `pagemint-${type}.png`; a.click();
  toast(lang === "en" ? "Saved puzzle PNG!" : "퍼즐 PNG를 저장했어요!");
}

/* ---------- i18n (preserves user-edited words!) ---------- */
function applyLang(next) {
  lang = next === "en" ? "en" : "ko";
  localStorage.setItem(LANG_STORAGE, lang);
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-lang]").forEach(b => b.classList.toggle("active", b.dataset.lang === lang));
  const en = lang === "en";
  document.getElementById("hdr-sub").textContent = en ? "Printable Puzzles & Coloring" : "인쇄용 활동지 · 퍼즐 스튜디오";
  document.getElementById("m-print").textContent = en ? "Print" : "인쇄 모드";
  document.getElementById("m-play").textContent = en ? "Play" : "직접 풀기";
  document.getElementById("btn-new-puzzle").textContent = en ? "Regenerate" : "새로 생성";
  document.getElementById("btn-save-img").textContent = en ? "Save Image" : "이미지 저장";
  document.getElementById("btn-print-pdf").textContent = en ? "Print / Save PDF" : "인쇄 / PDF 저장";
  document.getElementById("lbl-type").textContent = en ? "Worksheet Type" : "활동지 종류";
  document.getElementById("t-sudoku").textContent = en ? "Sudoku" : "스도쿠";
  document.getElementById("t-maze").textContent = en ? "Maze" : "미로 찾기";
  document.getElementById("t-wordsearch").textContent = en ? "Word Search" : "단어 찾기";
  document.getElementById("t-coloring").textContent = en ? "Coloring AI" : "컬러링 AI";
  document.getElementById("lbl-diff").textContent = en ? "Difficulty" : "난이도";
  document.getElementById("d-easy").textContent = en ? "Easy" : "쉬움";
  document.getElementById("d-medium").textContent = en ? "Medium" : "보통";
  document.getElementById("d-hard").textContent = en ? "Hard" : "어려움";
  document.getElementById("lbl-batch").textContent = en ? "Batch Size (Pages)" : "묶음 생성 (페이지 수)";
  document.getElementById("b-1").textContent = en ? "1 Page" : "1장";
  document.getElementById("b-5").textContent = en ? "5 Pages" : "5장";
  document.getElementById("b-10").textContent = en ? "10 Pages" : "10장";
  document.getElementById("lbl-words").textContent = en ? "Words (comma-separated)" : "단어 목록 (쉼표로 구분)";
  document.getElementById("lbl-col-prompt").textContent = en ? "Coloring Theme (BYOK Gemini)" : "컬러링 주제 (BYOK Gemini)";
  document.getElementById("lbl-model-id").textContent = en ? "Model ID" : "모델 ID";
  document.getElementById("lbl-api-key").textContent = en ? "Gemini API Key (stored locally)" : "Gemini API 키 (브라우저 저장)";
  document.getElementById("btn-gen-coloring").textContent = en ? "Generate Line Art" : "라인아트 생성";
  document.getElementById("btn-clear-gem-key").textContent = en ? "Clear" : "키 삭제";
  document.getElementById("lbl-paper").textContent = en ? "Paper Size" : "용지 규격";
  document.getElementById("lbl-sheet-title").textContent = en ? "Sheet Title" : "활동지 제목";
  document.getElementById("lbl-sheet-meta").textContent = en ? "Header Info (Name / Date)" : "상단 안내 (이름·날짜)";
  document.getElementById("lbl-show-answer").textContent = en ? "Include Answer Key pages" : "정답지 페이지 함께 포함";
  document.getElementById("lbl-free-badge").textContent = en ? "100% Free · No Card Required" : "가입·카드 없이 100% 무료";
  document.getElementById("lbl-free-desc").textContent = en
    ? "Sudoku, Maze, and Word Search run directly in your browser. Choose 'Save as PDF' in the print dialog."
    : "스도쿠·미로·단어 찾기는 서버 없이 브라우저에서 즉시 생성됩니다. 인쇄 창에서 'PDF로 저장'을 선택하세요.";

  if (!userEditedWords) {
    document.getElementById("input-words").value = DEFAULT_WORDS[lang];
  }
  const titleInp = document.getElementById("input-title");
  const metaInp = document.getElementById("input-meta");
  if (en && titleInp.value === "오늘의 두뇌 퍼즐") {
    titleInp.value = "Daily Brain Puzzle";
    metaInp.value = "Name: ______________   Date: ____ / __ / __";
  } else if (!en && titleInp.value === "Daily Brain Puzzle") {
    titleInp.value = "오늘의 두뇌 퍼즐";
    metaInp.value = "이름: ______________   날짜: ____ / __ / __";
  }
  regenerateAndRender();
}

/* ---------- Events ---------- */
function applyMode(next) {
  mode = next === "play" ? "play" : "print";
  document.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("active", b.dataset.mode === mode));
  const hideBatch = type === "coloring" || mode === "play";
  document.getElementById("grp-batch").hidden = hideBatch;
  document.getElementById("grp-answer").hidden = hideBatch;
  if (mode === "play" && type === "coloring") {
    toast(lang === "en" ? "Play mode supports Sudoku, Maze, and Word Search." : "직접 풀기는 스도쿠·미로·단어 찾기에서 사용할 수 있어요.");
  }
  renderSheets();
}
document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => applyMode(b.dataset.mode));
document.querySelectorAll("[data-lang]").forEach(b => b.onclick = () => applyLang(b.dataset.lang));
document.querySelectorAll("[data-type]").forEach(b => {
  b.onclick = () => {
    type = b.dataset.type;
    document.querySelectorAll("[data-type]").forEach(x => x.classList.toggle("active", x === b));
    document.getElementById("grp-difficulty").hidden = type === "coloring";
    const hideBatch = type === "coloring" || mode === "play";
    document.getElementById("grp-batch").hidden = hideBatch;
    document.getElementById("grp-words").hidden = type !== "wordsearch";
    document.getElementById("grp-coloring").hidden = type !== "coloring";
    document.getElementById("grp-answer").hidden = hideBatch;
    regenerateAndRender();
  };
});

document.addEventListener("keydown", (ev) => {
  if (mode !== "play" || type !== "sudoku" || !playState.sdSel) return;
  const tag = (document.activeElement?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea") return;
  const [r, c] = playState.sdSel;
  if (/^[1-9]$/.test(ev.key)) {
    ev.preventDefault();
    setSudokuPlayValue(Number(ev.key));
  } else if (ev.key === "Backspace" || ev.key === "Delete" || ev.key === "0") {
    ev.preventDefault();
    setSudokuPlayValue(0);
  } else if (ev.key === "ArrowUp") { ev.preventDefault(); playState.sdSel = [Math.max(0, r - 1), c]; renderSheets(); }
  else if (ev.key === "ArrowDown") { ev.preventDefault(); playState.sdSel = [Math.min(8, r + 1), c]; renderSheets(); }
  else if (ev.key === "ArrowLeft") { ev.preventDefault(); playState.sdSel = [r, Math.max(0, c - 1)]; renderSheets(); }
  else if (ev.key === "ArrowRight") { ev.preventDefault(); playState.sdSel = [r, Math.min(8, c + 1)]; renderSheets(); }
});
document.querySelectorAll("[data-diff]").forEach(b => {
  b.onclick = () => {
    diff = b.dataset.diff;
    document.querySelectorAll("[data-diff]").forEach(x => x.classList.toggle("active", x === b));
    regenerateAndRender();
  };
});
document.querySelectorAll("[data-batch]").forEach(b => {
  b.onclick = () => {
    batchCount = Number(b.dataset.batch) || 1;
    document.querySelectorAll("[data-batch]").forEach(x => x.classList.toggle("active", x === b));
    regenerateAndRender();
  };
});
document.querySelectorAll("[data-paper]").forEach(b => {
  b.onclick = () => { paper = b.dataset.paper; applyPaper(); };
});
document.getElementById("chk-show-answer").onchange = () => renderSheets();
document.getElementById("input-title").oninput = () => renderSheets();
document.getElementById("input-meta").oninput = () => renderSheets();

// Word Search debounced input preserving user edits across KO/EN switches
let wsTimer = null;
document.getElementById("input-words").addEventListener("input", () => {
  userEditedWords = true;
  clearTimeout(wsTimer);
  wsTimer = setTimeout(() => { if (type === "wordsearch") regenerateAndRender(); }, 250);
});

document.getElementById("btn-new-puzzle").onclick = () => {
  regenerateAndRender();
  toast(lang === "en" ? "New worksheet generated!" : "새 활동지를 생성했어요!");
};
document.getElementById("btn-save-img").onclick = saveCurrentImage;
document.getElementById("btn-print-pdf").onclick = () => { applyPaper(); window.print(); };

/* ---------- Coloring AI (BYOK Gemini with status errors & imageConfig fallback) ---------- */
const keyInp = document.getElementById("input-gem-key");
const modelInp = document.getElementById("input-gem-model");
keyInp.value = localStorage.getItem(KEY_STORAGE) || "";
modelInp.value = localStorage.getItem(MODEL_STORAGE) || DEFAULT_MODEL;
document.getElementById("btn-clear-gem-key").onclick = () => {
  localStorage.removeItem(KEY_STORAGE);
  keyInp.value = "";
  toast(lang === "en" ? "API key cleared." : "저장된 API 키를 삭제했어요.");
};

function friendlyColorErr(status, fallback) {
  const en = lang === "en";
  if (status === 401) return en ? "401 Unauthorized: Invalid or expired Gemini API key." : "401 인증 실패: Gemini API 키가 올바르지 않거나 만료되었습니다.";
  if (status === 403) return en ? "403 Forbidden: Access denied or billing required for this key." : "403 권한 오류: 이 API 키에 모델 사용 권한 또는 결제 설정이 필요합니다.";
  if (status === 404) return en ? "404 Not Found: Model ID not available on this account." : "404 모델 없음: 입력한 모델 ID가 현재 계정에서 지원되지 않습니다.";
  if (status === 429) return en ? "429 Rate Limit: Too many requests. Try again shortly." : "429 한도 초과: 요청이 많습니다. 잠시 후 다시 시도해 주세요.";
  return fallback || `HTTP ${status}`;
}

async function callColoringGemini(key, model, promptText, useCfg) {
  const genCfg = { responseModalities: ["IMAGE"] };
  if (useCfg) genCfg.imageConfig = { aspectRatio: "3:4" };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: genCfg
    })
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

document.getElementById("btn-gen-coloring").onclick = async () => {
  const errEl = document.getElementById("col-err");
  const key = keyInp.value.trim();
  const model = modelInp.value.trim() || DEFAULT_MODEL;
  const topic = document.getElementById("input-col-prompt").value.trim() || "cute puppy walking outside a bakery";
  if (!key) {
    errEl.hidden = false;
    errEl.textContent = lang === "en" ? "Enter your Gemini API key first." : "Gemini API 키를 먼저 입력하세요.";
    return;
  }
  localStorage.setItem(KEY_STORAGE, key);
  localStorage.setItem(MODEL_STORAGE, model);
  const btn = document.getElementById("btn-gen-coloring");
  btn.disabled = true; errEl.hidden = true;
  const promptText = `Black and white printable coloring book page of: ${topic}. Thick clean closed outlines, pure white background, no shading, no grayscale, no text, kid-friendly minimalist line art.`;
  try {
    let out = await callColoringGemini(key, model, promptText, true);
    if (!out.ok && out.status === 400) {
      out = await callColoringGemini(key, model, promptText, false);
    }
    if (!out.ok) throw new Error(friendlyColorErr(out.status, out.data?.error?.message));
    const parts = out.data?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find(p => p?.inlineData?.data || p?.inline_data?.data);
    if (!imgPart) throw new Error(lang === "en" ? "No image returned." : "응답에 이미지 데이터가 없습니다.");
    const inline = imgPart.inlineData || imgPart.inline_data;
    coloringUrl = `data:${inline.mimeType || inline.mime_type || "image/png"};base64,${inline.data}`;
    regenerateAndRender();
    toast(lang === "en" ? "Coloring page ready!" : "컬러링 페이지 생성 완료!");
  } catch (e) {
    errEl.hidden = false;
    errEl.textContent = e?.name === "TypeError"
      ? (lang === "en" ? "Network/CORS Error: Could not reach Gemini API." : "네트워크/CORS 오류: 브라우저에서 Gemini API에 연결하지 못했습니다.")
      : (e.message || String(e));
  } finally {
    btn.disabled = false;
  }
};

// Init
applyLang(lang);
