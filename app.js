const state = {
  dates: [],
  months: [],
  currentDate: "",
  currentMonth: "",
  pibData: null,
  ncertData: null,
  monthData: null,
  activeTab: "pib", // "pib" | "quiz" | "monthly" | "ncert"
  quizSource: "pib", // "pib" | "ncert"
  monthlyMode: "news", // "news" | "quiz"
  slideIndex: 0,
  direction: "next",
  answers: {},
  theme: localStorage.getItem("upsc_theme") || "day",
  fontSize: Number(localStorage.getItem("upsc_font")) || 19,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const HINDI_MONTHS = {
  "01": "जनवरी",
  "02": "फ़रवरी",
  "03": "मार्च",
  "04": "अप्रैल",
  "05": "मई",
  "06": "जून",
  "07": "जुलाई",
  "08": "अगस्त",
  "09": "सितंबर",
  "10": "अक्टूबर",
  "11": "नवंबर",
  "12": "दिसंबर",
};

function formatMonthLabel(ym = "") {
  const [y, m] = ym.split("-");
  if (!y || !m) return ym;
  return `${HINDI_MONTHS[m] || m} ${y}`;
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("upsc_theme", theme);
  $("#themeToggle").textContent = theme === "night" ? "☀️" : "🌙";
  $("#themeToggle").title = theme === "night" ? "Day Mode चालू करें" : "Night Mode चालू करें";
  const metaTheme = $("#metaThemeColor");
  if (metaTheme) metaTheme.setAttribute("content", theme === "night" ? "#161c26" : "#fffdf8");
}

function applyFontSize(size) {
  const clamped = Math.max(15, Math.min(26, size));
  state.fontSize = clamped;
  document.documentElement.style.setProperty("--reader-size", `${clamped}px`);
  localStorage.setItem("upsc_font", String(clamped));
}

const jsonCache = new Map();
async function fetchJson(url) {
  if (jsonCache.has(url)) return jsonCache.get(url);
  const res = await fetch(`${url}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  jsonCache.set(url, data);
  return data;
}

async function init() {
  applyTheme(state.theme);
  applyFontSize(state.fontSize);
  bindEvents();

  try {
    const index = await fetchJson("data/index.json");
    state.dates = index.dates || [];
    state.months = index.months || [];
    state.currentDate = index.latest || state.dates[0] || "";
    state.currentMonth = index.latest_month || state.months[0] || state.currentDate.slice(0, 7);
    renderDateSelector();
    await Promise.all([
      loadDateContent(state.currentDate),
      loadMonthContent(state.currentMonth),
    ]);
  } catch (err) {
    $("#slideContent").innerHTML = `<div class="loading-card">डेटा लोड नहीं हो सका (${escapeHtml(err.message)})</div>`;
  }
}

function renderDateSelector() {
  const sel = $("#dateSelect");
  sel.innerHTML = "";
  state.dates.forEach((d) => {
    const opt = document.createElement("option");
    opt.value = d;
    opt.textContent = d;
    if (d === state.currentDate) opt.selected = true;
    sel.appendChild(opt);
  });
}

async function loadDateContent(dateStr) {
  state.currentDate = dateStr;
  state.slideIndex = 0;

  try {
    state.pibData = await fetchJson(`data/pib-${dateStr}.json`);
  } catch {
    try {
      state.pibData = await fetchJson("data/pib-latest.json");
    } catch {
      state.pibData = { date: dateStr, news: [], mcqs: [] };
    }
  }

  try {
    state.ncertData = await fetchJson(`data/ncert-${dateStr}.json`);
  } catch {
    try {
      state.ncertData = await fetchJson("data/ncert-latest.json");
    } catch {
      state.ncertData = null;
    }
  }

  renderCurrentSlide();
}

async function loadMonthContent(ym) {
  if (!ym) return;
  state.currentMonth = ym;
  try {
    state.monthData = await fetchJson(`data/month-${ym}.json`);
  } catch {
    state.monthData = null;
  }
  if (state.activeTab === "monthly") {
    state.slideIndex = 0;
    renderCurrentSlide();
  }
}

function getSlides() {
  if (state.activeTab === "pib") {
    return (state.pibData?.news || []).map((item, idx) => ({ kind: "pib", idx, item }));
  }

  if (state.activeTab === "quiz") {
    const items =
      state.quizSource === "ncert"
        ? state.ncertData?.mcqs || []
        : state.pibData?.mcqs || [];
    return items.map((q, idx) => ({
      kind: "quiz",
      answerPrefix: state.quizSource,
      idx,
      q,
      total: items.length,
    }));
  }

  if (state.activeTab === "monthly") {
    const mData = state.monthData;
    if (!mData) return [];
    if (state.monthlyMode === "quiz") {
      const items = mData.mcqs || [];
      return items.map((q, idx) => ({
        kind: "monthly-quiz",
        answerPrefix: `month-${state.currentMonth}`,
        idx,
        q,
        total: items.length,
      }));
    }
    return (mData.news || []).map((item, idx) => ({ kind: "monthly-news", idx, item }));
  }

  const d = state.ncertData;
  if (!d) return [];
  const slides = [];
  const paras = d.understanding_paragraphs || [];
  for (let i = 0; i < paras.length; i += 2) {
    slides.push({
      kind: "ncert-para",
      meta: d,
      part: Math.floor(i / 2) + 1,
      paras: paras.slice(i, i + 2),
    });
  }
  if ((d.revision_notes || []).length) {
    slides.push({ kind: "ncert-notes", meta: d, notes: d.revision_notes });
  }
  (d.mains_questions || []).forEach((mq, i) => {
    slides.push({ kind: "ncert-mains", meta: d, qNo: i + 1, mq });
  });
  return slides;
}

function renderMonthlyHeaderControls() {
  const monthOpts = state.months
    .map(
      (ym) =>
        `<option value="${escapeHtml(ym)}" ${ym === state.currentMonth ? "selected" : ""}>${escapeHtml(formatMonthLabel(ym))}</option>`
    )
    .join("");
  const newsCount = (state.monthData?.news || []).length;
  const quizCount = (state.monthData?.mcqs || []).length;
  return `
    <div class="quiz-subtabs" style="justify-content:space-between;align-items:center;">
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="sub-pill ${state.monthlyMode === "news" ? "active" : ""}" data-mmode="news">📰 मासिक खबरें (${newsCount})</button>
        <button class="sub-pill ${state.monthlyMode === "quiz" ? "active" : ""}" data-mmode="quiz">📝 मासिक क्विज़ (${quizCount})</button>
      </div>
      <select id="monthSelect" class="date-select" aria-label="महीना चुनें">${monthOpts}</select>
    </div>
  `;
}

function renderQuizCard(slide, slidesTotal, headerHtml) {
  const q = slide.q;
  const prefix = slide.answerPrefix;
  const key = `${prefix}-${slide.idx}`;
  const picked = state.answers[key];
  const answered = picked !== undefined;
  const labels = ["(a)", "(b)", "(c)", "(d)"];

  const allItems =
    prefix.startsWith("month-")
      ? state.monthData?.mcqs || []
      : state.quizSource === "ncert"
      ? state.ncertData?.mcqs || []
      : state.pibData?.mcqs || [];

  let score = 0;
  allItems.forEach((it, i) => {
    if (state.answers[`${prefix}-${i}`] === it.correct_option_id) score++;
  });

  const optsHtml = (q.options || [])
    .map((opt, oIdx) => {
      let cls = "opt-btn";
      if (answered) {
        if (oIdx === q.correct_option_id) cls += " correct";
        else if (oIdx === picked) cls += " wrong";
      }
      return `<button class="${cls}" type="button" data-oidx="${oIdx}" data-aprefix="${escapeHtml(prefix)}" ${answered ? "disabled" : ""}>${labels[oIdx] || ""} ${escapeHtml(opt)}</button>`;
    })
    .join("");

  const animClass =
    state.direction === "prev"
      ? "anim-prev"
      : state.direction === "next"
      ? "anim-next"
      : "";
  return `
    <article class="slide-card ${animClass}">
      ${headerHtml}
      <div class="card-kicker">
        <span class="slide-tag">${escapeHtml(q.type || "UPSC/PCS")} पैटर्न${q.day_date ? ` · ${escapeHtml(q.day_date)}` : ""}</span>
        <span class="slide-num">प्रश्न ${slide.idx + 1} / ${slidesTotal}</span>
      </div>
      <p class="q-question">${escapeHtml(q.question)}</p>
      <div class="opt-list">${optsHtml}</div>
      ${
        answered
          ? `<div class="q-explain"><strong>व्याख्या:</strong> ${escapeHtml(q.explanation || "")}</div>`
          : ""
      }
      <div class="score-banner">
        <span><strong>आपका स्कोर:</strong> ${score} / ${allItems.length}</span>
        <button id="resetQuizBtn" data-rprefix="${escapeHtml(prefix)}" class="sub-pill" type="button">क्विज़ रीसेट करें</button>
      </div>
    </article>
  `;
}

function renderCurrentSlide() {
  const slides = getSlides();
  const container = $("#slideContent");

  if (!slides.length) {
    const extra = state.activeTab === "monthly" ? renderMonthlyHeaderControls() : "";
    container.innerHTML = `<div class="slide-card">${extra}<p style="text-align:center;color:var(--ink-2)">इस सेक्शन के लिए अभी डेटा उपलब्ध नहीं है।</p></div>`;
    bindDynamicControls(container);
    updateNavUI(0, 0);
    return;
  }

  if (state.slideIndex >= slides.length) state.slideIndex = slides.length - 1;
  if (state.slideIndex < 0) state.slideIndex = 0;

  const slide = slides[state.slideIndex];
  const animClass =
    state.direction === "prev"
      ? "anim-prev"
      : state.direction === "next"
      ? "anim-next"
      : "";
  let html = "";

  if (slide.kind === "pib" || slide.kind === "monthly-news") {
    const item = slide.item;
    const isMonthly = slide.kind === "monthly-news";
    html = `
      <article class="slide-card ${animClass}">
        ${isMonthly ? renderMonthlyHeaderControls() : ""}
        <div class="card-kicker">
          <span class="slide-tag">${escapeHtml(item.gs_tag || "PIB करंट अफेयर्स")}${isMonthly && item.day_date ? ` · ${escapeHtml(item.day_date)}` : ""}</span>
          <span class="slide-num">खबर ${slide.idx + 1} / ${slides.length}</span>
        </div>
        <h1 class="slide-title">${escapeHtml(item.title)}</h1>
        <div class="slide-meta">
          <strong>मंत्रालय:</strong> ${escapeHtml(item.ministry || "भारत सरकार")}
          ${item.date ? ` &nbsp;|&nbsp; <strong>दिनांक:</strong> ${escapeHtml(item.date)}` : ""}
        </div>
        <div class="slide-body">
          <ul>
            ${(item.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
          </ul>
          ${
            item.prelims_fact
              ? `<div class="prelims-strip"><strong>Prelims विशेष:</strong> ${escapeHtml(item.prelims_fact)}</div>`
              : ""
          }
        </div>
        <div class="card-actions">
          ${
            item.link
              ? `<a class="src-link" href="${escapeHtml(item.link)}" target="_blank" rel="noopener">आधिकारिक PIB पढ़ें →</a>`
              : `<span></span>`
          }
          <div class="tg-mini-links">
            <a href="https://t.me/pibhindii" target="_blank" rel="noopener">@pibhindii</a>
            <a href="https://t.me/ncertbyvaibhav" target="_blank" rel="noopener">@ncertbyvaibhav</a>
          </div>
        </div>
      </article>
    `;
  } else if (slide.kind === "quiz") {
    const headerHtml = `
      <div class="quiz-subtabs">
        <button class="sub-pill ${state.quizSource === "pib" ? "active" : ""}" data-qsrc="pib">PIB क्विज़</button>
        <button class="sub-pill ${state.quizSource === "ncert" ? "active" : ""}" data-qsrc="ncert">NCERT क्विज़</button>
      </div>
    `;
    html = renderQuizCard(slide, slides.length, headerHtml);
  } else if (slide.kind === "monthly-quiz") {
    html = renderQuizCard(slide, slides.length, renderMonthlyHeaderControls());
  } else if (slide.kind === "ncert-para") {
    const d = slide.meta;
    html = `
      <article class="slide-card ${animClass}">
        <div class="card-kicker">
          <span class="slide-tag">DAY ${d.day} · ${escapeHtml(d.subject)}</span>
          <span class="slide-num">${escapeHtml(d.class)} · अध्याय ${d.chapter_no}</span>
        </div>
        <h1 class="slide-title">${escapeHtml(d.chapter)}</h1>
        <div class="slide-meta">
          <strong>पुस्तक:</strong> ${escapeHtml(d.book)} &nbsp;|&nbsp; <strong>आसान समझ — भाग ${slide.part}</strong>
        </div>
        <div class="slide-body">
          ${slide.paras.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
        </div>
      </article>
    `;
  } else if (slide.kind === "ncert-notes") {
    const d = slide.meta;
    html = `
      <article class="slide-card ${animClass}">
        <div class="card-kicker">
          <span class="slide-tag">DAY ${d.day} · रिवीजन नोट्स</span>
          <span class="slide-num">${escapeHtml(d.class)} · अध्याय ${d.chapter_no}</span>
        </div>
        <h1 class="slide-title">${escapeHtml(d.chapter)} — Exam-Ready नोट्स</h1>
        <div class="slide-body">
          <ul>
            ${slide.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}
          </ul>
        </div>
      </article>
    `;
  } else if (slide.kind === "ncert-mains") {
    const d = slide.meta;
    const mq = slide.mq;
    html = `
      <article class="slide-card ${animClass}">
        <div class="card-kicker">
          <span class="slide-tag">UPSC MAINS अभ्यास · प्रश्न ${slide.qNo}</span>
          <span class="slide-num">${escapeHtml(d.subject)}</span>
        </div>
        <h1 class="slide-title">${escapeHtml(mq.question)}</h1>
        <div class="slide-meta">मॉडल उत्तर संरचना (Intro · Body · Conclusion)</div>
        <div class="slide-body">
          <ul>
            <li><strong>भूमिका (Intro):</strong> ${escapeHtml(mq.intro)}</li>
            ${(mq.body || []).map((b) => `<li><strong>मुख्य भाग:</strong> ${escapeHtml(b)}</li>`).join("")}
            <li><strong>निष्कर्ष (Conclusion):</strong> ${escapeHtml(mq.conclusion)}</li>
          </ul>
        </div>
      </article>
    `;
  }

  container.innerHTML = html;
  bindDynamicControls(container);
  updateNavUI(state.slideIndex, slides.length);
  if (window.scrollY > 24) window.scrollTo({ top: 0, behavior: "smooth" });
}

function bindDynamicControls(container) {
  container.querySelectorAll(".opt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const oIdx = Number(btn.dataset.oidx);
      const prefix = btn.dataset.aprefix;
      state.answers[`${prefix}-${state.slideIndex}`] = oIdx;
      state.direction = "none";
      renderCurrentSlide();
    });
  });

  container.querySelectorAll("[data-qsrc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.quizSource = btn.dataset.qsrc;
      state.slideIndex = 0;
      state.direction = "next";
      renderCurrentSlide();
    });
  });

  container.querySelectorAll("[data-mmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.monthlyMode = btn.dataset.mmode;
      state.slideIndex = 0;
      state.direction = "next";
      renderCurrentSlide();
    });
  });

  const mSelect = container.querySelector("#monthSelect");
  if (mSelect) {
    mSelect.addEventListener("change", (e) => {
      loadMonthContent(e.target.value);
    });
  }

  const resetBtn = $("#resetQuizBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      const prefix = resetBtn.dataset.rprefix;
      Object.keys(state.answers).forEach((k) => {
        if (k.startsWith(`${prefix}-`)) delete state.answers[k];
      });
      state.slideIndex = 0;
      state.direction = "prev";
      renderCurrentSlide();
    });
  }
}

function updateNavUI(idx, total) {
  const counter = $("#slideCounter");
  const fill = $("#progressFill");
  const prevBtn = $("#prevBtn");
  const nextBtn = $("#nextBtn");
  const dotsBox = $("#slideDots");

  if (!total) {
    counter.textContent = "00 / 00";
    fill.style.width = "0%";
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    dotsBox.innerHTML = "";
    return;
  }

  counter.textContent = `${String(idx + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
  fill.style.width = `${((idx + 1) / total) * 100}%`;
  prevBtn.disabled = idx === 0;
  nextBtn.disabled = idx === total - 1;

  dotsBox.innerHTML = "";
  if (total <= 18) {
    for (let i = 0; i < total; i++) {
      const dot = document.createElement("span");
      dot.className = `dot ${i === idx ? "active" : ""}`;
      dot.onclick = () => {
        const dir = i >= state.slideIndex ? "next" : "prev";
        flipToSlide(i, dir);
      };
      dotsBox.appendChild(dot);
    }
  }
}

let flipTimer = null;
function flipToSlide(targetIdx, dir) {
  if (flipTimer) clearTimeout(flipTimer);
  const currentCard = $("#slideContent .slide-card");
  state.direction = dir;

  if (!currentCard) {
    state.slideIndex = targetIdx;
    renderCurrentSlide();
    return;
  }

  currentCard.classList.remove("anim-next", "anim-prev");
  currentCard.classList.add(dir === "prev" ? "anim-exit-prev" : "anim-exit-next");
  flipTimer = setTimeout(() => {
    state.slideIndex = targetIdx;
    renderCurrentSlide();
    flipTimer = null;
  }, 105);
}

function goPrev() {
  if (state.slideIndex > 0) {
    flipToSlide(state.slideIndex - 1, "prev");
  }
}

function goNext() {
  const total = getSlides().length;
  if (state.slideIndex < total - 1) {
    flipToSlide(state.slideIndex + 1, "next");
  }
}

function bindEvents() {
  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.activeTab = tab.dataset.tab;
      state.slideIndex = 0;
      state.direction = "next";
      $$(".tab").forEach((t) => {
        t.classList.toggle("active", t === tab);
        t.setAttribute("aria-selected", t === tab ? "true" : "false");
      });
      renderCurrentSlide();
    });
  });

  $("#prevBtn").addEventListener("click", goPrev);
  $("#nextBtn").addEventListener("click", goNext);

  $("#themeToggle").addEventListener("click", () => {
    applyTheme(state.theme === "day" ? "night" : "day");
  });

  $("#fontMinus").addEventListener("click", () => applyFontSize(state.fontSize - 1.5));
  $("#fontPlus").addEventListener("click", () => applyFontSize(state.fontSize + 1.5));

  $("#dateSelect").addEventListener("change", (e) => {
    loadDateContent(e.target.value);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") goPrev();
    else if (e.key === "ArrowRight") goNext();
  });

  let touchStartX = 0;
  let touchStartY = 0;
  const stage = $("#swipeStage");

  stage.addEventListener(
    "touchstart",
    (e) => {
      touchStartX = e.changedTouches[0].screenX;
      touchStartY = e.changedTouches[0].screenY;
    },
    { passive: true }
  );

  stage.addEventListener(
    "touchend",
    (e) => {
      const dx = e.changedTouches[0].screenX - touchStartX;
      const dy = e.changedTouches[0].screenY - touchStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0) goNext();
        else goPrev();
      }
    },
    { passive: true }
  );
}

init();
