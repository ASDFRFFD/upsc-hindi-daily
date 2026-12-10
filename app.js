const state = {
  dates: [],
  currentDate: "",
  pibData: null,
  ncertData: null,
  activeTab: "pib", // "pib" | "quiz" | "ncert"
  quizSource: "pib", // "pib" | "ncert"
  slideIndex: 0,
  direction: "next",
  answers: {},
  theme: localStorage.getItem("upsc_theme") || "day",
  fontSize: Number(localStorage.getItem("upsc_font")) || 19,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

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
}

function applyFontSize(size) {
  const clamped = Math.max(15, Math.min(26, size));
  state.fontSize = clamped;
  document.documentElement.style.setProperty("--reader-size", `${clamped}px`);
  localStorage.setItem("upsc_font", String(clamped));
}

async function fetchJson(url) {
  const res = await fetch(`${url}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function init() {
  applyTheme(state.theme);
  applyFontSize(state.fontSize);
  bindEvents();

  try {
    const index = await fetchJson("data/index.json");
    state.dates = index.dates || [];
    state.currentDate = index.latest || state.dates[0] || "";
    renderDateSelector();
    await loadDateContent(state.currentDate);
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
  state.answers = {};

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

function getSlides() {
  if (state.activeTab === "pib") {
    return (state.pibData?.news || []).map((item, idx) => ({ kind: "pib", idx, item }));
  }

  if (state.activeTab === "quiz") {
    const items =
      state.quizSource === "ncert"
        ? state.ncertData?.mcqs || []
        : state.pibData?.mcqs || [];
    return items.map((q, idx) => ({ kind: "quiz", idx, q, total: items.length }));
  }

  // NCERT broken into clean readable slides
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
    slides.push({
      kind: "ncert-notes",
      meta: d,
      notes: d.revision_notes,
    });
  }
  (d.mains_questions || []).forEach((mq, i) => {
    slides.push({
      kind: "ncert-mains",
      meta: d,
      qNo: i + 1,
      mq,
    });
  });
  return slides;
}

function renderCurrentSlide() {
  const slides = getSlides();
  const container = $("#slideContent");

  if (!slides.length) {
    container.innerHTML = `<div class="loading-card">इस सेक्शन के लिए आज डेटा उपलब्ध नहीं है।</div>`;
    updateNavUI(0, 0);
    return;
  }

  if (state.slideIndex >= slides.length) state.slideIndex = slides.length - 1;
  if (state.slideIndex < 0) state.slideIndex = 0;

  const slide = slides[state.slideIndex];
  const animClass = state.direction === "prev" ? "anim-prev" : "anim-next";
  let html = "";

  if (slide.kind === "pib") {
    const item = slide.item;
    html = `
      <article class="slide-card ${animClass}">
        <div class="card-kicker">
          <span class="slide-tag">${escapeHtml(item.gs_tag || "PIB करंट अफेयर्स")}</span>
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
    const q = slide.q;
    const key = `${state.quizSource}-${slide.idx}`;
    const picked = state.answers[key];
    const answered = picked !== undefined;
    const labels = ["(a)", "(b)", "(c)", "(d)"];

    const allItems =
      state.quizSource === "ncert"
        ? state.ncertData?.mcqs || []
        : state.pibData?.mcqs || [];
    let score = 0;
    allItems.forEach((it, i) => {
      if (state.answers[`${state.quizSource}-${i}`] === it.correct_option_id) score++;
    });

    const optsHtml = (q.options || [])
      .map((opt, oIdx) => {
        let cls = "opt-btn";
        if (answered) {
          if (oIdx === q.correct_option_id) cls += " correct";
          else if (oIdx === picked) cls += " wrong";
        }
        return `<button class="${cls}" type="button" data-oidx="${oIdx}" ${answered ? "disabled" : ""}>${labels[oIdx] || ""} ${escapeHtml(opt)}</button>`;
      })
      .join("");

    html = `
      <article class="slide-card ${animClass}">
        <div class="quiz-subtabs">
          <button class="sub-pill ${state.quizSource === "pib" ? "active" : ""}" data-qsrc="pib">PIB क्विज़</button>
          <button class="sub-pill ${state.quizSource === "ncert" ? "active" : ""}" data-qsrc="ncert">NCERT क्विज़</button>
        </div>
        <div class="card-kicker">
          <span class="slide-tag">${escapeHtml(q.type || "UPSC/PCS")} पैटर्न</span>
          <span class="slide-num">प्रश्न ${slide.idx + 1} / ${slide.total}</span>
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
          <button id="resetQuizBtn" class="sub-pill" type="button">क्विज़ रीसेट करें</button>
        </div>
      </article>
    `;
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

  // Bind quiz dynamic controls
  container.querySelectorAll(".opt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const oIdx = Number(btn.dataset.oidx);
      state.answers[`${state.quizSource}-${state.slideIndex}`] = oIdx;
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

  const resetBtn = $("#resetQuizBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      Object.keys(state.answers).forEach((k) => {
        if (k.startsWith(`${state.quizSource}-`)) delete state.answers[k];
      });
      state.slideIndex = 0;
      state.direction = "prev";
      renderCurrentSlide();
    });
  }

  updateNavUI(state.slideIndex, slides.length);
  window.scrollTo({ top: 0, behavior: "smooth" });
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
  for (let i = 0; i < total; i++) {
    const dot = document.createElement("span");
    dot.className = `dot ${i === idx ? "active" : ""}`;
    dot.onclick = () => {
      state.direction = i >= state.slideIndex ? "next" : "prev";
      state.slideIndex = i;
      renderCurrentSlide();
    };
    dotsBox.appendChild(dot);
  }
}

function goPrev() {
  if (state.slideIndex > 0) {
    state.direction = "prev";
    state.slideIndex -= 1;
    renderCurrentSlide();
  }
}

function goNext() {
  const total = getSlides().length;
  if (state.slideIndex < total - 1) {
    state.direction = "next";
    state.slideIndex += 1;
    renderCurrentSlide();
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

  // Keyboard navigation
  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") goPrev();
    else if (e.key === "ArrowRight") goNext();
  });

  // Touch swipe navigation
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
