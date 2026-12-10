const state = {
  dates: [],
  currentDate: "",
  pibData: null,
  ncertData: null,
  activeTab: "pib",
  activeGsFilter: "ALL",
  searchQuery: "",
  quizSource: "pib",
  answers: {},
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

async function fetchJson(url) {
  const res = await fetch(`${url}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function init() {
  bindEvents();
  try {
    const index = await fetchJson("data/index.json");
    state.dates = index.dates || [];
    state.currentDate = index.latest || state.dates[0] || "";
    renderDateSelector();
    await loadDateContent(state.currentDate);
  } catch (err) {
    $("#pibList").innerHTML = `<div class="empty-state">डेटा लोड नहीं हो सका (${escapeHtml(err.message)})</div>`;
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
  state.answers = {};
  $("#dateBadge").textContent = dateStr || "DAILY";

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

  $("#pibCount").textContent = (state.pibData?.news || []).length;
  updateQuizCountBadge();
  $("#ncertDayBadge").textContent = state.ncertData ? `Day ${state.ncertData.day}` : "NCERT";

  renderGsFilters();
  renderPibList();
  renderQuiz();
  renderNcert();
}

function renderGsFilters() {
  const tags = new Set(["ALL"]);
  (state.pibData?.news || []).forEach((n) => {
    if (n.gs_tag) tags.add(n.gs_tag);
  });

  const bar = $("#gsFilterBar");
  bar.innerHTML = "";
  tags.forEach((tag) => {
    const btn = document.createElement("button");
    btn.className = `filter-pill ${state.activeGsFilter === tag ? "active" : ""}`;
    btn.textContent = tag === "ALL" ? "सभी विषय" : tag;
    btn.onclick = () => {
      state.activeGsFilter = tag;
      renderGsFilters();
      renderPibList();
    };
    bar.appendChild(btn);
  });
}

function renderPibList() {
  const list = $("#pibList");
  const news = state.pibData?.news || [];
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = news.filter((item) => {
    const matchTag = state.activeGsFilter === "ALL" || item.gs_tag === state.activeGsFilter;
    if (!matchTag) return false;
    if (!q) return true;
    const blob = [item.title, item.ministry, item.gs_tag, item.prelims_fact, ...(item.bullets || [])]
      .join(" ")
      .toLowerCase();
    return blob.includes(q);
  });

  if (!filtered.length) {
    list.innerHTML = `<div class="empty-state">कोई खबर नहीं मिली। फ़िल्टर या सर्च बदलकर देखें।</div>`;
    return;
  }

  list.innerHTML = filtered
    .map(
      (item, idx) => `
      <article class="card">
        <div class="card-top">
          <span class="card-num">NEWS #${String(idx + 1).padStart(2, "0")}</span>
          ${item.gs_tag ? `<span class="gs-badge">${escapeHtml(item.gs_tag)}</span>` : ""}
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        <div class="card-meta">
          <strong>मंत्रालय:</strong> ${escapeHtml(item.ministry || "भारत सरकार")}
          ${item.date ? ` &nbsp;|&nbsp; <strong>दिनांक:</strong> ${escapeHtml(item.date)}` : ""}
        </div>
        <ul>
          ${(item.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
        </ul>
        ${
          item.prelims_fact
            ? `<div class="prelims-box"><strong>Prelims विशेष:</strong> ${escapeHtml(item.prelims_fact)}</div>`
            : ""
        }
        ${
          item.link
            ? `<div class="card-foot"><a class="src-link" href="${escapeHtml(item.link)}" target="_blank" rel="noopener">आधिकारिक PIB लिंक →</a></div>`
            : ""
        }
      </article>
    `
    )
    .join("");
}

function getActiveQuizItems() {
  if (state.quizSource === "ncert") {
    return state.ncertData?.mcqs || [];
  }
  return state.pibData?.mcqs || [];
}

function updateQuizCountBadge() {
  const total = getActiveQuizItems().length;
  $("#quizCount").textContent = total;
}

function renderQuiz() {
  const items = getActiveQuizItems();
  updateQuizCountBadge();
  $("#quizTitle").textContent =
    state.quizSource === "ncert" && state.ncertData
      ? `NCERT Day ${state.ncertData.day}: ${state.ncertData.chapter}`
      : `PIB करंट अफेयर्स क्विज़ (${state.currentDate})`;

  const list = $("#quizList");
  if (!items.length) {
    list.innerHTML = `<div class="empty-state">इस सेक्शन के लिए आज कोई क्विज़ उपलब्ध नहीं है।</div>`;
    $("#scoreVal").textContent = "0";
    $("#scoreTotal").textContent = "0";
    return;
  }

  let correctCount = 0;
  items.forEach((q, idx) => {
    const key = `${state.quizSource}-${idx}`;
    if (state.answers[key] === q.correct_option_id) correctCount++;
  });
  $("#scoreVal").textContent = correctCount;
  $("#scoreTotal").textContent = items.length;

  list.innerHTML = items
    .map((q, idx) => {
      const key = `${state.quizSource}-${idx}`;
      const picked = state.answers[key];
      const answered = picked !== undefined;
      const labels = ["(a)", "(b)", "(c)", "(d)"];

      const optsHtml = (q.options || [])
        .map((opt, oIdx) => {
          let cls = "opt-btn";
          if (answered) {
            if (oIdx === q.correct_option_id) cls += " correct";
            else if (oIdx === picked) cls += " wrong";
          }
          return `<button class="${cls}" type="button" data-qidx="${idx}" data-oidx="${oIdx}" ${answered ? "disabled" : ""}>${labels[oIdx] || ""} ${escapeHtml(opt)}</button>`;
        })
        .join("");

      return `
        <div class="q-card">
          <div class="q-type">प्रश्न ${idx + 1} · ${escapeHtml(q.type || "UPSC/PCS")} पैटर्न</div>
          <p class="q-text">${escapeHtml(q.question)}</p>
          <div class="opt-list">${optsHtml}</div>
          <div class="q-explain ${answered ? "show" : ""}">
            <strong>व्याख्या:</strong> ${escapeHtml(q.explanation || "")}
          </div>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".opt-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qIdx = Number(btn.dataset.qidx);
      const oIdx = Number(btn.dataset.oidx);
      state.answers[`${state.quizSource}-${qIdx}`] = oIdx;
      renderQuiz();
    });
  });
}

function renderNcert() {
  const box = $("#ncertContent");
  const d = state.ncertData;
  if (!d) {
    box.innerHTML = `<div class="empty-state">आज का NCERT अध्याय अभी उपलब्ध नहीं है।</div>`;
    return;
  }

  box.innerHTML = `
    <div class="ncert-block">
      <div class="card-top">
        <span class="card-num">DAY ${d.day} · ${escapeHtml(d.subject)}</span>
        <span class="gs-badge">${escapeHtml(d.class)} · ${escapeHtml(d.book)}</span>
      </div>
      <h2>अध्याय ${d.chapter_no}: ${escapeHtml(d.chapter)}</h2>
      <h3>1. अध्याय की आसान समझ (UPSC Basic Understanding)</h3>
      ${(d.understanding_paragraphs || []).map((p) => `<p class="ncert-para">${escapeHtml(p)}</p>`).join("")}
    </div>

    <div class="ncert-block">
      <h3>2. शॉर्ट रिवीजन नोट्स (Exam-Ready Points)</h3>
      <ul>
        ${(d.revision_notes || []).map((n) => `<li>${escapeHtml(n)}</li>`).join("")}
      </ul>
    </div>

    <div class="ncert-block">
      <h3>3. Mains उत्तर-लेखन अभ्यास (मॉडल उत्तर संरचना देखें)</h3>
      ${(d.mains_questions || [])
        .map(
          (m, idx) => `
          <details class="mains-card">
            <summary>Mains प्रश्न ${idx + 1}: ${escapeHtml(m.question)}</summary>
            <ul>
              <li><strong>भूमिका (Intro):</strong> ${escapeHtml(m.intro)}</li>
              ${(m.body || []).map((b) => `<li><strong>मुख्य भाग:</strong> ${escapeHtml(b)}</li>`).join("")}
              <li><strong>निष्कर्ष (Conclusion):</strong> ${escapeHtml(m.conclusion)}</li>
            </ul>
          </details>
        `
        )
        .join("")}
    </div>
  `;
}

function bindEvents() {
  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.activeTab = tab.dataset.tab;
      $$(".tab").forEach((t) => {
        t.classList.toggle("active", t === tab);
        t.setAttribute("aria-selected", t === tab ? "true" : "false");
      });
      $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${state.activeTab}`));
    });
  });

  $$(".mode-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.quizSource = pill.dataset.quizSource;
      $$(".mode-pill").forEach((p) => p.classList.toggle("active", p === pill));
      renderQuiz();
    });
  });

  $("#resetQuizBtn").addEventListener("click", () => {
    Object.keys(state.answers).forEach((k) => {
      if (k.startsWith(`${state.quizSource}-`)) delete state.answers[k];
    });
    renderQuiz();
  });

  $("#searchInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    if (state.activeTab !== "pib") {
      document.querySelector('.tab[data-tab="pib"]').click();
    }
    renderPibList();
  });

  $("#dateSelect").addEventListener("change", (e) => {
    loadDateContent(e.target.value);
  });
}

init();
