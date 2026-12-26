const KEY_STORAGE = "pagemint_gemini_api_key";
const LANG_STORAGE = "pagemint_lang";
const DEFAULT_MODEL = "gemini-nano-banana-3";

let lang = localStorage.getItem(LANG_STORAGE) || ((navigator.language || "ko").toLowerCase().startsWith("ko") ? "ko" : "en");
let type = "sudoku";
let diff = "medium";
let paper = "a4";
let coloringUrl = "";
let cachedPuzzle = null;

const toastEl = document.getElementById("toast");
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove("show"), 2200);
}

const DEFAULT_WORDS = {
  ko: "사과, 바나나, 포도, 딸기, 수박, 오렌지, 복숭아, 레몬",
  en: "APPLE, BANANA, GRAPE, MANGO, LEMON, MELON, PEACH, BERRY"
};

/* ---------- 1. Sudoku Generator (shuffled valid base + clues by difficulty) ---------- */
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
  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const digits = shuffle([1,2,3,4,5,6,7,8,9]);
  const bandOrder = shuffle([0,1,2]);
  const rowOrder = bandOrder.flatMap(b => shuffle([0,1,2]).map(r => b * 3 + r));
  const stackOrder = shuffle([0,1,2]);
  const colOrder = stackOrder.flatMap(s => shuffle([0,1,2]).map(c => s * 3 + c));

  const solution = rowOrder.map(r => colOrder.map(c => digits[base[r][c] - 1]));
  const blanks = difficulty === "easy" ? 32 : difficulty === "hard" ? 50 : 42;
  const puzzle = solution.map(row => [...row]);
  const indices = shuffle([...Array(81).keys()]);
  for (let k = 0; k < blanks; k++) {
    const idx = indices[k];
    puzzle[Math.floor(idx / 9)][idx % 9] = 0;
  }
  return { puzzle, solution };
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

/* ---------- 2. Maze Generator (Recursive Backtracking + BFS Solution) ---------- */
function generateMaze(difficulty) {
  const n = difficulty === "easy" ? 11 : difficulty === "hard" ? 21 : 15;
  const cells = Array.from({ length: n }, () => Array.from({ length: n }, () => ({ v: false, w: [true, true, true, true] })));
  // w: [top, right, bottom, left]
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
  // Open start & exit
  cells[0][0].w[3] = false;
  cells[n - 1][n - 1].w[1] = false;

  // BFS shortest path for answer key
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
  const s = 26, pad = 16;
  const size = n * s + pad * 2;
  let lines = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = pad + c * s, y = pad + r * s;
      const w = cells[r][c].w;
      if (w[0]) lines += `<line x1="${x}" y1="${y}" x2="${x + s}" y2="${y}"/>`;
      if (w[1]) lines += `<line x1="${x + s}" y1="${y}" x2="${x + s}" y2="${y + s}"/>`;
      if (w[2]) lines += `<line x1="${x}" y1="${y + s}" x2="${x + s}" y2="${y + s}"/>`;
      if (w[3]) lines += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + s}"/>`;
    }
  }
  let solLine = "";
  if (showSol && path.length) {
    const pts = path.map(([r, c]) => `${pad + c * s + s / 2},${pad + r * s + s / 2}`).join(" ");
    solLine = `<polyline points="${pts}" fill="none" stroke="#059669" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>`;
  }
  return `<svg class="maze-svg" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${size}" height="${size}" fill="#ffffff"/>
    ${solLine}
    <g stroke="#111827" stroke-width="2.5" stroke-linecap="square">${lines}</g>
  </svg>`;
}

/* ---------- 3. Word Search Generator ---------- */
function generateWordSearch(difficulty, rawWords) {
  const n = difficulty === "easy" ? 9 : difficulty === "hard" ? 13 : 11;
  const words = String(rawWords || "")
    .split(",")
    .map(w => w.trim().replace(/\s+/g, "").toUpperCase())
    .filter(w => w.length >= 2 && w.length <= n)
    .slice(0, 10);
  const grid = Array.from({ length: n }, () => Array(n).fill(""));
  const marked = Array.from({ length: n }, () => Array(n).fill(false));
  const dirs = [[0, 1], [1, 0], [1, 1]];
  const placed = [];

  for (const w of words) {
    let ok = false;
    for (let tries = 0; tries < 80 && !ok; tries++) {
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
  }
  const pool = lang === "ko"
    ? "가나다라마바사아자차카타파하거너더러머버서어저고노도로모보소오조"
    : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!grid[r][c]) grid[r][c] = pool[Math.floor(Math.random() * pool.length)];
    }
  }
  return { n, grid, marked, placed };
}

function renderWordSearchHtml(ws, showSol) {
  let html = `<div class="ws-grid" style="grid-template-columns:repeat(${ws.n},1fr)">`;
  for (let r = 0; r < ws.n; r++) {
    for (let c = 0; c < ws.n; c++) {
      const cls = showSol && ws.marked[r][c] ? "ws-cell found" : "ws-cell";
      html += `<div class="${cls}">${ws.grid[r][c]}</div>`;
    }
  }
  html += `</div><div class="ws-bank">${ws.placed.map(w => `<span>${w}</span>`).join("")}</div>`;
  return html;
}

/* ---------- UI & Rendering ---------- */
function applyPaper() {
  document.querySelectorAll(".paper").forEach(el => {
    el.classList.remove("a4", "letter");
    el.classList.add(paper);
  });
  document.querySelectorAll("[data-paper]").forEach(b => b.classList.toggle("active", b.dataset.paper === paper));
}

function updateSheetText() {
  const en = lang === "en";
  const typeNames = en
    ? { sudoku: "Sudoku", maze: "Maze", wordsearch: "Word Search", coloring: "Coloring Page" }
    : { sudoku: "스도쿠", maze: "미로 찾기", wordsearch: "단어 찾기", coloring: "컬러링 페이지" };
  const diffNames = en
    ? { easy: "Easy", medium: "Medium", hard: "Hard" }
    : { easy: "쉬움", medium: "보통", hard: "어려움" };

  document.getElementById("out-title").textContent = document.getElementById("input-title").value || (en ? "Activity Sheet" : "활동지");
  document.getElementById("out-meta").textContent = document.getElementById("input-meta").value;
  const sub = type === "coloring" ? typeNames[type] : `${typeNames[type]} · ${diffNames[diff]}`;
  document.getElementById("out-subtitle").textContent = sub;
  document.getElementById("out-ans-sub").textContent = sub;
  document.getElementById("out-ans-title").textContent = en ? "Answer Key" : "정답지 (Answer Key)";
}

function regenerateAndRender() {
  const mainBody = document.getElementById("sheet-body-main");
  const ansBody = document.getElementById("sheet-body-answer");
  const ansSheet = document.getElementById("sheet-answer");
  const showAns = document.getElementById("chk-show-answer").checked && type !== "coloring";

  if (type === "sudoku") {
    cachedPuzzle = generateSudoku(diff);
    mainBody.innerHTML = renderSudokuHtml(cachedPuzzle.puzzle, cachedPuzzle.solution, false);
    ansBody.innerHTML = renderSudokuHtml(cachedPuzzle.puzzle, cachedPuzzle.solution, true);
  } else if (type === "maze") {
    cachedPuzzle = generateMaze(diff);
    mainBody.innerHTML = renderMazeSvg(cachedPuzzle, false);
    ansBody.innerHTML = renderMazeSvg(cachedPuzzle, true);
  } else if (type === "wordsearch") {
    const raw = document.getElementById("input-words").value || DEFAULT_WORDS[lang];
    cachedPuzzle = generateWordSearch(diff, raw);
    mainBody.innerHTML = renderWordSearchHtml(cachedPuzzle, false);
    ansBody.innerHTML = renderWordSearchHtml(cachedPuzzle, true);
  } else {
    mainBody.innerHTML = coloringUrl
      ? `<img class="coloring-img" src="${coloringUrl}" alt="Coloring page"/>`
      : `<div class="coloring-placeholder">${lang === "en" ? "Enter a theme and your Gemini API key on the left to generate a clean printable coloring page." : "왼쪽에서 주제와 Gemini API 키를 입력하면 인쇄용 흑백 컬러링 라인아트가 여기에 생성됩니다."}</div>`;
  }
  ansSheet.hidden = !showAns;
  updateSheetText();
  applyPaper();
}

function applyLang(next) {
  lang = next === "en" ? "en" : "ko";
  localStorage.setItem(LANG_STORAGE, lang);
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-lang]").forEach(b => b.classList.toggle("active", b.dataset.lang === lang));
  const en = lang === "en";
  document.getElementById("hdr-sub").textContent = en ? "Printable Puzzles & Coloring" : "인쇄용 활동지 · 퍼즐 스튜디오";
  document.getElementById("btn-new-puzzle").textContent = en ? "Regenerate" : "새로 생성";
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
  document.getElementById("lbl-words").textContent = en ? "Words (comma-separated)" : "단어 목록 (쉼표로 구분)";
  document.getElementById("lbl-col-prompt").textContent = en ? "Coloring Theme (BYOK Gemini)" : "컬러링 주제 (BYOK Gemini)";
  document.getElementById("lbl-api-key").textContent = en ? "Gemini API Key (stored locally)" : "Gemini API 키 (브라우저 저장)";
  document.getElementById("btn-gen-coloring").textContent = en ? "Generate Line Art" : "라인아트 생성하기";
  document.getElementById("lbl-paper").textContent = en ? "Paper Size" : "용지 규격";
  document.getElementById("lbl-sheet-title").textContent = en ? "Sheet Title" : "활동지 제목";
  document.getElementById("lbl-sheet-meta").textContent = en ? "Header Info (Name / Date)" : "상단 안내 (이름·날짜)";
  document.getElementById("lbl-show-answer").textContent = en ? "Include Answer Key (Page 2)" : "정답지 페이지 함께 포함 (2페이지)";
  document.getElementById("lbl-free-badge").textContent = en ? "100% Free · No Card Required" : "가입·카드 없이 100% 무료";
  document.getElementById("lbl-free-desc").textContent = en
    ? "Sudoku, Maze, and Word Search run directly in your browser. Choose 'Save as PDF' in the print dialog."
    : "스도쿠·미로·단어 찾기는 서버 없이 브라우저에서 즉시 생성됩니다. 인쇄 창에서 'PDF로 저장'을 선택하세요.";
  document.getElementById("input-words").value = DEFAULT_WORDS[lang];
  if (en && document.getElementById("input-title").value === "오늘의 두뇌 퍼즐") {
    document.getElementById("input-title").value = "Daily Brain Puzzle";
    document.getElementById("input-meta").value = "Name: ______________   Date: ____ / __ / __";
  } else if (!en && document.getElementById("input-title").value === "Daily Brain Puzzle") {
    document.getElementById("input-title").value = "오늘의 두뇌 퍼즐";
    document.getElementById("input-meta").value = "이름: ______________   날짜: ____ / __ / __";
  }
  regenerateAndRender();
}

// Events
document.querySelectorAll("[data-lang]").forEach(b => b.onclick = () => applyLang(b.dataset.lang));
document.querySelectorAll("[data-type]").forEach(b => {
  b.onclick = () => {
    type = b.dataset.type;
    document.querySelectorAll("[data-type]").forEach(x => x.classList.toggle("active", x === b));
    document.getElementById("grp-difficulty").hidden = type === "coloring";
    document.getElementById("grp-words").hidden = type !== "wordsearch";
    document.getElementById("grp-coloring").hidden = type !== "coloring";
    document.getElementById("grp-answer").hidden = type === "coloring";
    regenerateAndRender();
  };
});
document.querySelectorAll("[data-diff]").forEach(b => {
  b.onclick = () => {
    diff = b.dataset.diff;
    document.querySelectorAll("[data-diff]").forEach(x => x.classList.toggle("active", x === b));
    regenerateAndRender();
  };
});
document.querySelectorAll("[data-paper]").forEach(b => {
  b.onclick = () => {
    paper = b.dataset.paper;
    applyPaper();
  };
});
document.getElementById("chk-show-answer").onchange = () => {
  document.getElementById("sheet-answer").hidden = !(document.getElementById("chk-show-answer").checked && type !== "coloring");
};
document.getElementById("input-title").oninput = updateSheetText;
document.getElementById("input-meta").oninput = updateSheetText;
document.getElementById("input-words").onchange = () => { if (type === "wordsearch") regenerateAndRender(); };
document.getElementById("btn-new-puzzle").onclick = () => { regenerateAndRender(); toast(lang === "en" ? "New puzzle generated!" : "새 활동지를 생성했어요!"); };
document.getElementById("btn-print-pdf").onclick = () => window.print();

// Coloring AI (BYOK Gemini)
const keyInp = document.getElementById("input-gem-key");
keyInp.value = localStorage.getItem(KEY_STORAGE) || "";
document.getElementById("btn-gen-coloring").onclick = async () => {
  const errEl = document.getElementById("col-err");
  const key = keyInp.value.trim();
  const topic = document.getElementById("input-col-prompt").value.trim() || "cute puppy walking outside a bakery";
  if (!key) {
    errEl.hidden = false;
    errEl.textContent = lang === "en" ? "Enter your Gemini API key first." : "Gemini API 키를 먼저 입력하세요.";
    return;
  }
  localStorage.setItem(KEY_STORAGE, key);
  const btn = document.getElementById("btn-gen-coloring");
  btn.disabled = true; errEl.hidden = true;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: `Black and white printable coloring book page of: ${topic}. Thick clean closed outlines, pure white background, no shading, no grayscale, no text, kid-friendly minimalist line art.` }]
        }],
        generationConfig: { responseModalities: ["IMAGE"] }
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find(p => p?.inlineData?.data || p?.inline_data?.data);
    if (!imgPart) throw new Error(lang === "en" ? "No image returned." : "응답에 이미지 데이터가 없습니다.");
    const inline = imgPart.inlineData || imgPart.inline_data;
    coloringUrl = `data:${inline.mimeType || inline.mime_type || "image/png"};base64,${inline.data}`;
    regenerateAndRender();
    toast(lang === "en" ? "Coloring page ready!" : "컬러링 페이지 생성 완료!");
  } catch (e) {
    errEl.hidden = false;
    errEl.textContent = e.message || String(e);
  } finally {
    btn.disabled = false;
  }
};

// Init
applyLang(lang);
