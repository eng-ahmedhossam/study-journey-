/* ==========================================================================
   رحلة المذاكرة — منطق التطبيق
   التخزين المحلي + خطة قابلة للتوليد + فيديو المشهد + مزامنة اختيارية
   ========================================================================== */
(function (SEED_DATA, SEED_SCHEDULE, SCENES_SEED, CONFIG, MOTIVATION_CARDS, CONTENT, SUBJECT_GUIDE) {
  "use strict";

  const STORAGE_KEY = "study-journey-v2";
  const LEGACY_KEY = "study-journey-v1";
  const PLAN_KEY = "study-journey-plan-v1";
  const SETUP_KEY = "study-journey-setup-v1";
  const TOKEN_KEY = "study-journey-token";
  const USER_KEY = "study-journey-user";

  const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  const DAYS_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const BREAK_TIPS = [
    "قوم اتمشّى، اشرب مياه، حط الموبايل بعيد، متفتحش سوشيال.",
    "بُص على حاجة بعيدة من الشباك عشان تريّح عينك.",
    "اشرب كوباية مياه كاملة وحرّك رقبتك وكتافك.",
    "خليك بعيد عن الشاشات العشر دقايق دول عشان تركيزك يرجع."
  ];

  /* ===== أدوات صغيرة ===== */
  function toArDigits(val) {
    return String(val).replace(/\d/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[Number(d)]; });
  }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function isoOf(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function localISO(d) { return isoOf(d) + "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()); }
  function getTodayIso() { return isoOf(new Date()); }
  const DEFAULT_START = "2026-12-14";
  function parseIsoLocal(isoStr) {
    const parts = String(isoStr).split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
  }
  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function formatArabicDate(isoStr, dayName) {
    const parts = String(isoStr).split("-").map(Number);
    return (dayName ? dayName + " " : "") + toArDigits(parts[2]) + " " + MONTHS_AR[parts[1] - 1] + " " + toArDigits(parts[0]);
  }
  function daysUntil(targetIso) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((parseIsoLocal(targetIso).getTime() - todayStart.getTime()) / 86400000);
  }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function unstore(key) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }

  /* ===== الخطة: البيانات والجدول (قابلة للتوليد والتعديل) ===== */
  function validPlan(p) {
    return p && Array.isArray(p.subjects) && p.subjects.length > 0 && Array.isArray(p.schedule) && p.schedule.length > 0 &&
      p.subjects.every(function (s) { return s && s.id && s.name && Array.isArray(s.units) && s.units.length; });
  }

  let PLAN_SOURCE = "seed";
  let PLAN = unstore(PLAN_KEY);
  if (!validPlan(PLAN)) { PLAN = { subjects: SEED_DATA.subjects, schedule: SEED_SCHEDULE }; PLAN_SOURCE = "seed"; }

  let DATA = { name: SEED_DATA.name, subjects: PLAN.subjects };
  let SCHEDULE = PLAN.schedule;
  const SCENES = SCENES_SEED;

  let unitIndex = {};
  let subjectIndex = {};

  function buildIndexes() {
    unitIndex = {};
    subjectIndex = {};
    DATA.subjects.forEach(function (subj) {
      subjectIndex[subj.id] = subj;
      subj.units.forEach(function (u) { unitIndex[u.id] = { unit: u, subject: subj }; });
    });
  }
  buildIndexes();

  function savePlan() {
    PLAN = { subjects: DATA.subjects, schedule: SCHEDULE };
    store(PLAN_KEY, PLAN);
    PLAN_SOURCE = "custom";
  }
  function useSeedPlan() {
    DATA = { name: SEED_DATA.name, subjects: SEED_DATA.subjects };
    SCHEDULE = SEED_SCHEDULE;
    try { localStorage.removeItem(PLAN_KEY); } catch (e) {}
    PLAN_SOURCE = "seed";
    buildIndexes();
  }

  /* ===== الحالة والتخزين ===== */
  function defaultState() {
    return {
      v: 2,
      sessions: [],
      ticks: {},
      doneUnits: {},
      markAt: {},
      prefs: {
        transport: CONFIG.transport,
        sessionLen: 50,
        route: CONFIG.defaultRoute,
        scene: CONFIG.defaultScene || (SCENES[0] && SCENES[0].id) || "",
        theme: "neon",
        selectedSubject: DATA.subjects[0].id,
        selectedUnit: DATA.subjects[0].units[0].id
      }
    };
  }

  function normalizeState(parsed) {
    const base = defaultState();
    if (!parsed || typeof parsed !== "object") return base;
    return {
      v: 2,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      ticks: parsed.ticks && typeof parsed.ticks === "object" ? parsed.ticks : {},
      doneUnits: parsed.doneUnits && typeof parsed.doneUnits === "object" ? parsed.doneUnits : {},
      markAt: parsed.markAt && typeof parsed.markAt === "object" ? parsed.markAt : {},
      prefs: Object.assign(base.prefs, parsed.prefs || {})
    };
  }

  function loadState() {
    const current = unstore(STORAGE_KEY);
    if (current) return normalizeState(current);
    const legacy = unstore(LEGACY_KEY);
    if (legacy) return normalizeState(legacy);
    return defaultState();
  }

  let state = loadState();
  if (!subjectIndex[state.prefs.selectedSubject]) state.prefs.selectedSubject = DATA.subjects[0].id;
  if (!unitIndex[state.prefs.selectedUnit]) state.prefs.selectedUnit = DATA.subjects[0].units[0].id;
  if (!state.prefs.scene || !SCENES.some(function (s) { return s.id === state.prefs.scene; })) {
    state.prefs.scene = (SCENES[0] && SCENES[0].id) || "";
  }

  function saveState(skipSync) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    if (!skipSync) backendDirty();
  }

  /* العلامات: كل تغيير بياخد وقت، عشان المزامنة تعرف الأحدث */
  function markAtKey(kind, key) { return kind + ":" + key; }
  function setMark(kind, key, on) {
    const target = kind === "t" ? state.ticks : state.doneUnits;
    if (on) target[key] = true; else delete target[key];
    state.markAt[markAtKey(kind, key)] = Date.now();
  }

  /* الوحدات والأجزاء: الوحدة بتتحسب خلصت لما كل أيامها تتعلّم */
  function occurrencesOf(unitId) {
    const out = [];
    SCHEDULE.forEach(function (day) {
      (day.items || []).forEach(function (it) {
        if (it.u === unitId) out.push({ date: day.date, key: day.date + ":" + unitId, part: it.part || "" });
      });
    });
    return out;
  }
  function isUnitComplete(unitId) {
    if (state.doneUnits[unitId]) return true;
    const occ = occurrencesOf(unitId);
    if (!occ.length) return false;
    return occ.every(function (o) { return Boolean(state.ticks[o.key]); });
  }
  function setUnitComplete(unitId, on) {
    setMark("d", unitId, on);
    occurrencesOf(unitId).forEach(function (o) { setMark("t", o.key, on); });
  }

  /* ========================================================================
     الثيمات والشاشات
     ======================================================================== */
  const themeBtns = document.querySelectorAll("[data-theme-pick]");
  const themeColors = { neon: "#070B12", pistachio: "#07110E", sunset: "#0F0A18" };

  function applyTheme(themeId, skipSave) {
    const valid = themeColors[themeId] ? themeId : "neon";
    document.documentElement.setAttribute("data-theme", valid);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", themeColors[valid]);
    state.prefs.theme = valid;
    if (!skipSave) saveState();
    themeBtns.forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-theme-pick") === valid);
    });
  }
  themeBtns.forEach(function (btn) {
    btn.addEventListener("click", function () { applyTheme(btn.getAttribute("data-theme-pick")); });
  });

  const screens = document.querySelectorAll(".screen");
  const navBtns = document.querySelectorAll("[data-nav]");
  let currentScreen = "focus";

  function showScreen(screenId) {
    currentScreen = screenId;
    document.body.classList.toggle("in-session", screenId === "session");
    document.body.classList.toggle("is-login", screenId === "login");
    screens.forEach(function (sec) { sec.classList.toggle("is-active", sec.id === "screen-" + screenId); });
    navBtns.forEach(function (btn) { btn.classList.toggle("is-active", btn.getAttribute("data-nav") === screenId); });
    if (screenId === "focus") renderFocusScreen();
    if (screenId === "schedule") renderScheduleScreen();
    if (screenId === "progress") renderProgressScreen();
    if (screenId === "setup") { renderSetupScreen(); if (typeof updateAiUi === "function") updateAiUi(); }
    if (screenId === "studio") renderStudioScreen();
    window.scrollTo(0, 0);
  }
  navBtns.forEach(function (btn) {
    btn.addEventListener("click", function () { showScreen(btn.getAttribute("data-nav")); });
  });

  /* ========================================================================
     الشاشة ١: التركيز
     ======================================================================== */
  const subjectSelect = document.getElementById("subjectSelect");
  const unitSelect = document.getElementById("unitSelect");
  const routeSelect = document.getElementById("routeSelect");
  const transportSelect = document.getElementById("transportSelect");
  const sceneSelect = document.getElementById("sceneSelect");
  const lenBtns = document.querySelectorAll("[data-len-btn]");

  function sceneById(id) {
    for (let i = 0; i < SCENES.length; i++) if (SCENES[i].id === id) return SCENES[i];
    return SCENES[0] || null;
  }
  function currentScene() { return sceneById(state.prefs.scene); }

  function getExamsSorted() {
    return DATA.subjects.map(function (s) {
      return { id: s.id, name: s.name, examDate: s.examDate, examDay: s.examDay, daysLeft: daysUntil(s.examDate) };
    }).sort(function (a, b) { return a.daysLeft - b.daysLeft; });
  }

  function computeRemainingHours() {
    let total = 0;
    DATA.subjects.forEach(function (subj) {
      subj.units.forEach(function (u) { if (!isUnitComplete(u.id)) total += Number(u.hours) || 0; });
    });
    return Math.round(total * 10) / 10;
  }

  function getTodayStats() {
    const today = getTodayIso();
    let count = 0, minutes = 0;
    state.sessions.forEach(function (s) {
      if (s.at && s.at.slice(0, 10) === today) { count += 1; minutes += Number(s.minutes) || 0; }
    });
    return { count: count, minutes: minutes };
  }

  function populateSelectors() {
    subjectSelect.innerHTML = "";
    DATA.subjects.forEach(function (subj) {
      const opt = document.createElement("option");
      opt.value = subj.id;
      opt.textContent = subj.name;
      subjectSelect.appendChild(opt);
    });
    if (!subjectIndex[state.prefs.selectedSubject]) state.prefs.selectedSubject = DATA.subjects[0].id;
    subjectSelect.value = state.prefs.selectedSubject;

    routeSelect.innerHTML = "";
    CONFIG.routes.forEach(function (r) {
      const opt = document.createElement("option");
      opt.value = r.id;
      opt.textContent = r.from + " ← " + r.to + " (" + toArDigits(r.km) + " كم)";
      routeSelect.appendChild(opt);
    });
    routeSelect.value = state.prefs.route || CONFIG.defaultRoute;
    transportSelect.value = state.prefs.transport || CONFIG.transport;

    sceneSelect.innerHTML = "";
    SCENES.forEach(function (sc) {
      const opt = document.createElement("option");
      opt.value = sc.id;
      opt.textContent = sc.name;
      sceneSelect.appendChild(opt);
    });
    sceneSelect.value = state.prefs.scene;

    populateUnitSelector();
  }

  function populateUnitSelector() {
    const subj = subjectIndex[subjectSelect.value] || DATA.subjects[0];
    document.getElementById("subjectBookMeta").textContent = subj.book + " • " + toArDigits(subj.units.length) + " وحدات";

    unitSelect.innerHTML = "";
    subj.units.forEach(function (u) {
      const opt = document.createElement("option");
      opt.value = u.id;
      opt.textContent = u.name + (isUnitComplete(u.id) ? " ✓" : "");
      unitSelect.appendChild(opt);
    });

    const belongs = subj.units.some(function (u) { return u.id === state.prefs.selectedUnit; });
    if (!belongs) {
      const firstUndone = subj.units.filter(function (u) { return !isUnitComplete(u.id); })[0];
      state.prefs.selectedUnit = firstUndone ? firstUndone.id : subj.units[0].id;
    }
    unitSelect.value = state.prefs.selectedUnit;
    updateUnitChips();
    updateStartCard();
  }

  function updateUnitChips() {
    const info = unitIndex[unitSelect.value];
    const row = document.getElementById("unitChipRow");
    if (!info) { row.innerHTML = ""; return; }
    const u = info.unit;
    const kindClass = u.kind === "مراجعة" ? "chip" : "chip chip-new";
    row.innerHTML =
      '<span class="' + kindClass + '">' + esc(u.kind) + "</span>" +
      '<span class="chip chip-muted">' + toArDigits(u.hours) + " ساعة</span>" +
      (isUnitComplete(u.id) ? '<span class="chip">خلصتها ✓</span>' : "");
  }

  function updateStartCard() {
    const info = unitIndex[unitSelect.value];
    const sc = currentScene();
    document.getElementById("startSummary").textContent = info
      ? info.subject.name + " • " + info.unit.name
      : "اختار وحدة من تحت";
    document.getElementById("startSceneLabel").textContent = sc ? sc.name : "من غير مشهد فيديو";
    document.getElementById("sceneMeta").textContent = sc
      ? ("المركبة: " + sc.vehicle + " • " + sc.period + " • الفيديو بيتحمّل وقت ما تبدأ بس")
      : "";
    const preview = document.getElementById("scenePreview");
    preview.style.backgroundImage = sc ? 'url("' + sc.poster + '")' : "none";
  }

  subjectSelect.addEventListener("change", function () {
    state.prefs.selectedSubject = subjectSelect.value;
    populateUnitSelector();
    saveState();
  });
  unitSelect.addEventListener("change", function () {
    state.prefs.selectedUnit = unitSelect.value;
    updateUnitChips();
    updateStartCard();
    saveState();
  });
  routeSelect.addEventListener("change", function () { state.prefs.route = routeSelect.value; saveState(); });
  transportSelect.addEventListener("change", function () {
    state.prefs.transport = transportSelect.value;
    const match = SCENES.filter(function (s) { return s.vehicle === transportSelect.value; })[0];
    if (match) { state.prefs.scene = match.id; sceneSelect.value = match.id; }
    updateStartCard();
    saveState();
  });
  sceneSelect.addEventListener("change", function () {
    state.prefs.scene = sceneSelect.value;
    const sc = currentScene();
    if (sc) { state.prefs.transport = sc.vehicle; transportSelect.value = sc.vehicle; }
    updateStartCard();
    saveState();
  });
  lenBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      const len = Number(btn.getAttribute("data-len-btn"));
      state.prefs.sessionLen = len;
      saveState();
      lenBtns.forEach(function (b) { b.classList.toggle("is-active", Number(b.getAttribute("data-len-btn")) === len); });
    });
  });

  function renderFocusScreen() {
    document.getElementById("headerUserName").textContent = "• " + DATA.name;
    populateUnitSelector();

    const exams = getExamsSorted();
    const upcoming = exams.filter(function (e) { return e.daysLeft >= 0; })[0] || exams[exams.length - 1];
    const bannerTitle = document.getElementById("nearestExamTitle");
    const bannerMeta = document.getElementById("nearestExamMeta");

    if (!upcoming) {
      bannerTitle.textContent = "مفيش امتحانات مسجّلة";
      bannerMeta.textContent = "روح لشاشة الإعداد وضيف موادك";
    } else {
      if (upcoming.daysLeft > 0) bannerTitle.textContent = "فاضل " + toArDigits(upcoming.daysLeft) + " يوم على " + upcoming.name;
      else if (upcoming.daysLeft === 0) bannerTitle.textContent = "النهاردة امتحان " + upcoming.name;
      else bannerTitle.textContent = "خلصت كل الامتحانات";
      bannerMeta.textContent = formatArabicDate(upcoming.examDate, upcoming.examDay) + " • من ١ لـ ٣ العصر";
    }

    document.getElementById("remainingHoursChip").textContent = "فاضل " + toArDigits(computeRemainingHours()) + " ساعة مذاكرة";

    lenBtns.forEach(function (b) {
      b.classList.toggle("is-active", Number(b.getAttribute("data-len-btn")) === (state.prefs.sessionLen || 50));
    });

    const todayIso = getTodayIso();
    const dayEntry = SCHEDULE.filter(function (d) { return d.date === todayIso; })[0];
    const label = document.getElementById("todayScheduleDateLabel");
    const previewBox = document.getElementById("todaySchedulePreview");
    previewBox.innerHTML = "";

    if (!dayEntry) {
      label.textContent = "مفيش يوم في الخطة للنهاردة";
      previewBox.innerHTML = '<div class="mini-row"><span>الخطة بتبدأ من ' + formatArabicDate(SCHEDULE[0].date, SCHEDULE[0].day) + '</span><span class="chip">راجع شاشة الإعداد</span></div>';
    } else {
      label.textContent = formatArabicDate(dayEntry.date, dayEntry.day) + " (النهاردة)";
      if (dayEntry.buffer) {
        previewBox.innerHTML = '<div class="mini-row"><span>يوم راحة واستعادة نشاط</span><span class="chip">بافر</span></div>';
      } else if (dayEntry.exam) {
        const exSubj = subjectIndex[dayEntry.exam];
        previewBox.innerHTML = '<div class="mini-row"><span>امتحان ' + esc(exSubj ? exSubj.name : "") + '</span><span class="chip chip-new">١ – ٣ العصر</span></div>';
      } else if (dayEntry.task) {
        previewBox.innerHTML = '<div class="mini-row"><span>' + esc(dayEntry.task) + '</span><span class="chip chip-muted">' + toArDigits(dayEntry.hours) + " س</span></div>";
      } else {
        (dayEntry.items || []).forEach(function (it) {
          const info = unitIndex[it.u];
          if (!info) return;
          const row = document.createElement("div");
          row.className = "mini-row";
          const partTxt = it.part ? " (" + esc(it.part) + ")" : "";
          row.innerHTML = "<span>" + esc(info.subject.name) + " • " + esc(info.unit.name) + partTxt + "</span>" +
            '<span class="chip ' + (info.unit.kind === "مراجعة" ? "" : "chip-new") + '">' + toArDigits(it.h) + " س</span>";
          previewBox.appendChild(row);
        });
        if (!previewBox.children.length) {
          previewBox.innerHTML = '<div class="mini-row"><span>مفيش وحدات جديدة النهاردة</span><span class="chip">مراجعة</span></div>';
        }
      }
    }

    const todayStats = getTodayStats();
    document.getElementById("focusTodaySessions").textContent = toArDigits(todayStats.count);
    document.getElementById("focusTodayMinutes").textContent = toArDigits(todayStats.minutes) + " دقيقة";
    updateStartCard();
  }

  /* ========================================================================
     الشاشة ٢: الجلسة (التايمر = الرحلة + فيديو المشهد)
     ======================================================================== */
  let activeSession = null;
  let rafId = null;
  let lastQuoteIdx = -1;
  let wakeLockSentinel = null;
  let videoSceneId = null;
  const prefersReducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const sessionVideoBg = document.getElementById("sessionVideoBg");
  const sessionPoster = document.getElementById("sessionPoster");
  const journeyEnvSvg = document.getElementById("journeyEnvSvg");

  function showPoster(sc) {
    if (!sc) return;
    sessionPoster.src = sc.poster;
    sessionPoster.classList.add("is-visible");
    journeyEnvSvg.classList.add("is-hidden");
  }
  sessionPoster.addEventListener("error", function () {
    sessionPoster.classList.remove("is-visible");
    journeyEnvSvg.classList.remove("is-hidden");
  });
  function markStageVideo(on) {
    const stage = sessionVideoBg.closest(".journey-stage");
    if (stage) stage.classList.toggle("has-video", Boolean(on));
  }
  sessionVideoBg.addEventListener("playing", function () {
    sessionPoster.classList.remove("is-visible");
    journeyEnvSvg.classList.add("is-hidden");
    markStageVideo(true);
  });
  sessionVideoBg.addEventListener("error", function () {
    markStageVideo(false);
    sessionVideoBg.classList.remove("is-visible");
    sessionVideoBg.style.display = "none";
    sessionPoster.classList.remove("is-visible");
    journeyEnvSvg.classList.remove("is-hidden");
  });

  /* قبل البدء: صورة الغلاف. لو الحركة متقفلة: الصورة هي المشهد النهائي */
  function prepareStage(sc) {
    sessionVideoBg.pause();
    sessionVideoBg.classList.remove("is-visible");
    sessionVideoBg.style.display = "";
    sessionPoster.classList.remove("is-visible");
    journeyEnvSvg.classList.remove("is-hidden");
    markStageVideo(false);
    if (sc) showPoster(sc);
  }
  /* الكليب: لو فيه كليب مرفوع من الموبايل بياخد الأولوية، وبعده <اسم المشهد>-loop.mp4
     (مكان ما تحط الكليب الجديد وتشتغل من غير أي تعديل كود)، وبعده الملف المدمج. */
  function playSceneVideo(sc) {
    if (!sc || prefersReducedMotion) return;
    const local = localVideos[sc.id];
    if (local) {
      if (videoSceneId !== "local:" + sc.id) {
        videoSceneId = "local:" + sc.id;
        sessionVideoBg.innerHTML = "";
        sessionVideoBg.src = local.url;
        if (local.poster && typeof showPoster === "function") {
          const pEl = document.querySelector(".journey-poster");
          if (pEl) pEl.setAttribute("src", local.poster);
        }
        sessionVideoBg.load();
      }
    } else if (videoSceneId !== sc.id) {
      videoSceneId = sc.id;
      sessionVideoBg.innerHTML = "";
      ["assets/videos/" + sc.id + "-loop.mp4", "assets/videos/" + sc.id + ".mp4"].forEach(function (u) {
        const src = document.createElement("source");
        src.src = u;
        src.type = "video/mp4";
        sessionVideoBg.appendChild(src);
      });
      sessionVideoBg.load();
    }
    sessionVideoBg.classList.add("is-visible");
    const p = sessionVideoBg.play();
    if (p && p.catch) p.catch(function () {});
  }
  function pauseSceneVideo() {
    if (!sessionVideoBg.paused) sessionVideoBg.pause();
  }
  function resumeSceneVideo() {
    if (prefersReducedMotion || !videoSceneId) return;
    const p = sessionVideoBg.play();
    if (p && p.catch) p.catch(function () {});
  }
  function stopSceneVideo() {
    sessionVideoBg.pause();
    if (videoSceneId) { try { sessionVideoBg.currentTime = 0; } catch (e) {} }
    sessionVideoBg.classList.remove("is-visible");
    markStageVideo(false);
  }

  function pickNextQuote() {
    if (!MOTIVATION_CARDS.length) return "";
    if (MOTIVATION_CARDS.length === 1) return MOTIVATION_CARDS[0];
    let idx = Math.floor(Math.random() * MOTIVATION_CARDS.length);
    if (idx === lastQuoteIdx) idx = (idx + 1) % MOTIVATION_CARDS.length;
    lastQuoteIdx = idx;
    return MOTIVATION_CARDS[idx];
  }

  function renderVehicleSvg(transport) {
    if (transport === "طيارة") {
      return '<svg width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="7" y="2" width="2" height="12" fill="#00F5D4"/><rect x="2" y="6" width="12" height="2" fill="#F0F6FF"/><rect x="5" y="12" width="6" height="2" fill="#FF2A85"/></svg>';
    }
    if (transport === "أتوبيس") {
      return '<svg width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="3" y="3" width="10" height="9" fill="#4BA3A8"/><rect x="4" y="5" width="8" height="3" fill="#FFD166"/><rect x="4" y="12" width="2" height="2" fill="#FF2A85"/><rect x="10" y="12" width="2" height="2" fill="#FF2A85"/></svg>';
    }
    return '<svg width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="3" y="2" width="10" height="10" fill="#B07A4E"/><rect x="5" y="4" width="6" height="4" fill="#BFE3F2"/><rect x="4" y="10" width="2" height="2" fill="#00F5D4"/><rect x="10" y="10" width="2" height="2" fill="#FF2A85"/><rect x="4" y="12" width="2" height="2" fill="#070A12"/><rect x="10" y="12" width="2" height="2" fill="#070A12"/></svg>';
  }

  function buildRouteStations(routeObj) {
    const layer = document.getElementById("stationNodesLayer");
    layer.innerHTML = "";
    const count = routeObj.stations.length;
    routeObj.stations.forEach(function (stName, idx) {
      const pct = count > 1 ? (idx / (count - 1)) * 100 : 0;
      const node = document.createElement("div");
      node.className = "station-node";
      node.style.bottom = pct + "%";
      node.setAttribute("data-station-pct", String(pct));
      const dot = document.createElement("div");
      dot.className = "station-dot" + (idx === 0 ? " is-passed" : "");
      node.appendChild(dot);
      if (stName && idx > 0 && idx < count - 1) {
        const lbl = document.createElement("span");
        lbl.className = "station-label";
        lbl.textContent = stName;
        node.appendChild(lbl);
      }
      layer.appendChild(node);
    });
  }

  function playArrivalChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [523.25, 659.25, 783.99].forEach(function (freq, i) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.14);
        osc.stop(ctx.currentTime + i * 0.14 + 0.36);
      });
    } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate([180, 90, 220]); } catch (e) {}
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("وصلت بالسلامة 🤍", { body: "خلصت جلسة المذاكرة بنجاح!" });
      }
    } catch (e) {}
  }

  const wakeLockBtn = document.getElementById("wakeLockBtn");
  if ("wakeLock" in navigator) {
    wakeLockBtn.style.display = "inline-flex";
    wakeLockBtn.addEventListener("click", async function () {
      try {
        if (wakeLockSentinel) {
          await wakeLockSentinel.release();
          wakeLockSentinel = null;
          wakeLockBtn.textContent = "سيّب الشاشة صاحية";
          wakeLockBtn.classList.remove("is-active");
        } else {
          wakeLockSentinel = await navigator.wakeLock.request("screen");
          wakeLockBtn.textContent = "الشاشة صاحية ✓";
          wakeLockBtn.classList.add("is-active");
        }
      } catch (e) { wakeLockBtn.style.display = "none"; }
    });
  }

  function updateJourneyVisuals(progressRatio, remainingMs) {
    const clamped = Math.max(0, Math.min(1, progressRatio));
    const routeObj = activeSession.route;
    const stationCount = routeObj.stations.length;

    let visualRatio = clamped;
    if (prefersReducedMotion && stationCount > 1) {
      const steps = stationCount - 1;
      visualRatio = Math.floor(clamped * steps) / steps;
    }

    const inner = document.getElementById("trackInner");
    const trackHeight = inner ? inner.clientHeight : 260;
    const offsetPx = visualRatio * trackHeight;

    document.getElementById("vehicleMover").style.transform = "translate(-50%, calc(50% - " + offsetPx.toFixed(1) + "px))";
    document.getElementById("trackRailDone").style.transform = "scaleY(" + visualRatio.toFixed(4) + ")";

    const pct100 = visualRatio * 100;
    document.querySelectorAll("#stationNodesLayer .station-node").forEach(function (node) {
      const stPct = Number(node.getAttribute("data-station-pct"));
      const dot = node.querySelector(".station-dot");
      if (dot) dot.classList.toggle("is-passed", pct100 + 0.5 >= stPct);
    });

    const remMinutes = Math.max(0, Math.ceil(remainingMs / 60000));
    const remKm = Math.max(0, Math.round(routeObj.km * (1 - clamped)));

    const bubble = document.getElementById("bubbleMinutes");
    bubble.textContent = toArDigits(remMinutes);
    bubble.classList.toggle("is-urgent", remMinutes > 0 && remMinutes <= 5);

    document.getElementById("journeyRemMin").textContent = "فاضل " + toArDigits(remMinutes) + " دقيقة";
    document.getElementById("journeyRemKm").textContent = "فاضل " + toArDigits(remKm) + " كم";
    document.getElementById("journeyArrivedMsg").classList.toggle("is-shown", clamped >= 1);

    const streetLayer = document.getElementById("envStreetLayer");
    const skyLayer = document.getElementById("envSkyLayer");
    streetLayer.setAttribute("opacity", Math.max(0.12, 1 - visualRatio * 0.88).toFixed(2));
    streetLayer.setAttribute("transform", "translate(0, " + (visualRatio * 36).toFixed(1) + ")");
    skyLayer.setAttribute("opacity", Math.min(1, 0.35 + visualRatio * 0.65).toFixed(2));
  }

  function tickSessionLoop() {
    if (!activeSession || activeSession.paused) return;
    const now = Date.now();
    const elapsedMs = Math.max(0, now - activeSession.startTime - activeSession.pausedTotalMs);
    const remainingMs = Math.max(0, activeSession.durationMs - elapsedMs);
    const ratio = activeSession.durationMs > 0 ? elapsedMs / activeSession.durationMs : 1;

    const bucket = Math.floor(elapsedMs / 600000);
    if (bucket > activeSession.lastQuoteBucket) {
      activeSession.lastQuoteBucket = bucket;
      document.getElementById("sessionQuoteText").textContent = pickNextQuote();
    }
    updateJourneyVisuals(ratio, remainingMs);

    if (remainingMs <= 0) { completeActiveSession(activeSession.durationMinutes, true); return; }
    rafId = requestAnimationFrame(tickSessionLoop);
  }

  function startStudySession() {
    try {
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(function () {});
      }
    } catch (e) {}

    const info = unitIndex[unitSelect.value];
    const durationMinutes = Number(state.prefs.sessionLen) || 50;
    const routeObj = CONFIG.routes.filter(function (r) { return r.id === routeSelect.value; })[0] || CONFIG.routes[0];
    const sc = currentScene();
    const transport = sc ? sc.vehicle : (transportSelect.value || CONFIG.transport);

    activeSession = {
      subjectId: subjectSelect.value,
      unitId: unitSelect.value,
      durationMinutes: durationMinutes,
      durationMs: durationMinutes * 60000,
      startTime: Date.now(),
      paused: false,
      pauseStartedAt: 0,
      pausedTotalMs: 0,
      lastQuoteBucket: 0,
      route: routeObj,
      transport: transport,
      scene: sc ? sc.id : ""
    };

    document.getElementById("sessionHeaderLabel").textContent = info ? (info.subject.name + " • " + info.unit.name) : "";
    document.getElementById("journeyToCity").textContent = routeObj.to;
    document.getElementById("trackTopCity").textContent = routeObj.to;
    document.getElementById("trackBottomCity").textContent = routeObj.from;
    document.getElementById("vehiclePixelIcon").innerHTML = renderVehicleSvg(transport);
    document.getElementById("sessionQuoteText").textContent = pickNextQuote();
    document.getElementById("pauseResumeBtn").textContent = "إيقاف مؤقت";
    document.getElementById("cancelConfirmStrip").classList.remove("is-open");
    document.getElementById("journeyArrivedMsg").classList.remove("is-shown");

    buildRouteStations(routeObj);
    showScreen("session");
    prepareStage(sc);
    playSceneVideo(sc);
    updateJourneyVisuals(0, activeSession.durationMs);
    rafId = requestAnimationFrame(tickSessionLoop);
  }

  function completeActiveSession(loggedMinutes, markUnitComplete) {
    if (rafId) cancelAnimationFrame(rafId);
    if (!activeSession) return;
    const finalMinutes = Math.max(1, Math.round(loggedMinutes));
    const destCity = activeSession.route.to;
    const sessionLen = activeSession.durationMinutes;
    const at = localISO(new Date());

    state.sessions.push({
      id: at + "_" + activeSession.unitId,
      subject: activeSession.subjectId,
      unit: activeSession.unitId,
      minutes: finalMinutes,
      at: at,
      route: activeSession.route.id,
      full: Boolean(markUnitComplete)
    });

    if (markUnitComplete) {
      setUnitComplete(activeSession.unitId, true);
    }
    stopSceneVideo();
    saveState();
    playArrivalChime();
    activeSession = null;
    startBreakScreen(sessionLen === 90 ? 15 : 10, destCity);
  }

  document.getElementById("startSessionBtn").addEventListener("click", startStudySession);

  document.getElementById("pauseResumeBtn").addEventListener("click", function () {
    if (!activeSession) return;
    const btn = document.getElementById("pauseResumeBtn");
    if (!activeSession.paused) {
      activeSession.paused = true;
      activeSession.pauseStartedAt = Date.now();
      if (rafId) cancelAnimationFrame(rafId);
      pauseSceneVideo();
      btn.textContent = "استكمال";
    } else {
      activeSession.paused = false;
      activeSession.pausedTotalMs += Date.now() - activeSession.pauseStartedAt;
      btn.textContent = "إيقاف مؤقت";
      resumeSceneVideo();
      rafId = requestAnimationFrame(tickSessionLoop);
    }
  });

  document.getElementById("finishEarlyBtn").addEventListener("click", function () {
    if (!activeSession) return;
    if (rafId) cancelAnimationFrame(rafId);
    const effectiveNow = activeSession.paused ? activeSession.pauseStartedAt : Date.now();
    const elapsedMs = Math.max(0, effectiveNow - activeSession.startTime - activeSession.pausedTotalMs);
    const elapsedMins = Math.max(1, Math.round(elapsedMs / 60000));
    const startRatio = Math.min(1, elapsedMs / activeSession.durationMs);
    const animStart = performance.now();
    const animDur = 400;
    function fastForward(ts) {
      const t = Math.min(1, (ts - animStart) / animDur);
      updateJourneyVisuals(startRatio + (1 - startRatio) * t, 0);
      if (t < 1) requestAnimationFrame(fastForward);
      else completeActiveSession(elapsedMins, false);
    }
    requestAnimationFrame(fastForward);
  });

  document.getElementById("cancelSessionBtn").addEventListener("click", function () {
    document.getElementById("cancelConfirmStrip").classList.add("is-open");
  });
  document.getElementById("dismissCancelBtn").addEventListener("click", function () {
    document.getElementById("cancelConfirmStrip").classList.remove("is-open");
  });
  document.getElementById("confirmCancelBtn").addEventListener("click", function () {
    if (rafId) cancelAnimationFrame(rafId);
    stopSceneVideo();
    activeSession = null;
    document.getElementById("cancelConfirmStrip").classList.remove("is-open");
    showScreen("focus");
  });

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && activeSession && !activeSession.paused) tickSessionLoop();
  });
  setInterval(function () {
    if (activeSession && !activeSession.paused) {
      const elapsedMs = Math.max(0, Date.now() - activeSession.startTime - activeSession.pausedTotalMs);
      if (elapsedMs >= activeSession.durationMs) completeActiveSession(activeSession.durationMinutes, true);
    }
  }, 1000);

  /* ========================================================================
     الشاشة ٣: الراحة
     ======================================================================== */
  let breakInterval = null;

  function startBreakScreen(breakMinutes, destCity) {
    if (breakInterval) clearInterval(breakInterval);
    const endAt = Date.now() + breakMinutes * 60000;
    document.getElementById("breakArrivedBadge").textContent = "وصلت " + destCity + " 🤍";
    document.getElementById("breakSubtitle").textContent = "استراحة " + toArDigits(breakMinutes) + " دقايق";
    document.getElementById("breakTipText").textContent = BREAK_TIPS[Math.floor(Math.random() * BREAK_TIPS.length)];

    function updateBreakClock() {
      const remMs = Math.max(0, endAt - Date.now());
      const totalSec = Math.ceil(remMs / 1000);
      document.getElementById("breakTimerDisplay").textContent =
        toArDigits(pad2(Math.floor(totalSec / 60))) + ":" + toArDigits(pad2(totalSec % 60));
      if (remMs <= 0) { clearInterval(breakInterval); playArrivalChime(); }
    }
    updateBreakClock();
    breakInterval = setInterval(updateBreakClock, 500);
    showScreen("break");
  }

  document.getElementById("nextSessionBtn").addEventListener("click", function () {
    if (breakInterval) clearInterval(breakInterval);
    showScreen("focus");
  });

  /* ========================================================================
     الشاشة ٤: الجدول
     ======================================================================== */
  function dayHours(d) {
    const sum = (d.items || []).reduce(function (a, it) { return a + (Number(it.h) || 0); }, 0);
    return Math.round((sum + ((d.ret && d.ret.length) ? 0.3 : 0)) * 10) / 10;
  }

  function moveItemToDay(fromIso, unitId, toIso) {
    if (!toIso || fromIso === toIso) return;
    const from = SCHEDULE.filter(function (d) { return d.date === fromIso; })[0];
    const to = SCHEDULE.filter(function (d) { return d.date === toIso; })[0];
    if (!from || !to) return;
    const idx = (from.items || []).findIndex(function (it) { return it.u === unitId; });
    if (idx < 0) return;
    const item = from.items.splice(idx, 1)[0];
    to.items = to.items || [];
    to.items.push(item);
    from.hours = dayHours(from);
    to.hours = dayHours(to);
    const k1 = fromIso + ":" + unitId, k2 = toIso + ":" + unitId;
    if (state.ticks[k1]) { setMark("t", k2, true); setMark("t", k1, false); }
    savePlan();
    saveState();
    renderScheduleScreen();
  }

  function createTickRow(titleText, hoursLabel, kindLabel, isDone, onToggle, moveSelect) {
    const row = document.createElement("div");
    row.className = "check-row";
    row.innerHTML =
      '<button type="button" class="tick-btn" aria-label="تم">' +
        '<span class="box-tick' + (isDone ? " is-done" : "") + '">' +
          (isDone ? '<svg width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M3 7.2l2.6 2.6L11 4.4" stroke="#070B12" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' : "") +
        "</span>" +
      "</button>" +
      '<div style="flex:1; min-width:0;">' +
        '<div style="font-size:15px; font-weight:700;' + (isDone ? " text-decoration:line-through; color:var(--ink-2);" : "") + '">' + esc(titleText) + "</div>" +
        '<div class="chip-row">' +
          '<span class="chip ' + (kindLabel === "مراجعة" ? "" : "chip-new") + '">' + esc(kindLabel) + "</span>" +
          '<span class="meta">' + hoursLabel + "</span>" +
        "</div>" +
      "</div>";

    if (moveSelect) {
      const chipRow = row.querySelector(".chip-row");
      if (chipRow) chipRow.appendChild(moveSelect);
      else row.appendChild(moveSelect);
    }

    row.addEventListener("click", function (e) {
      if (e.target.closest("select")) return;
      onToggle();
    });
    return row;
  }

  function buildMoveSelect(dayIso, unitId) {
    const sel = document.createElement("select");
    sel.className = "move-select";
    sel.setAttribute("aria-label", "انقل الوحدة ليوم تاني");
    const first = document.createElement("option");
    first.value = "";
    first.textContent = "نقل";
    sel.appendChild(first);
    SCHEDULE.forEach(function (d) {
      if (d.date === dayIso) return;
      const opt = document.createElement("option");
      opt.value = d.date;
      opt.textContent = toArDigits(d.date.slice(8, 10)) + "/" + toArDigits(d.date.slice(5, 7)) + " " + d.day + (d.exam ? " (امتحان)" : "");
      sel.appendChild(opt);
    });
    sel.addEventListener("change", function () {
      const target = sel.value;
      sel.value = "";
      if (target) moveItemToDay(dayIso, unitId, target);
    });
    return sel;
  }

  function renderTodayGoal() {
    const el = document.getElementById("todayGoal");
    if (!el) return;
    const today = getTodayIso();
    const day = (typeof SCHEDULE !== "undefined" ? SCHEDULE : []).filter(function (d) { return d.date === today; })[0];
    if (!day) {
      const first = (typeof SCHEDULE !== "undefined" && SCHEDULE[0]) ? SCHEDULE[0].date : "";
      el.textContent = first && first > today ? "الخطة تبدأ " + formatArabicDate(first, (SCHEDULE[0] || {}).day) : "يوم راحة";
      return;
    }
    const hours = Number(day.hours) || 0;
    el.textContent = hours > 0 ? toArDigits(hours) + " ساعات" : "يوم راحة";
  }

  function renderScheduleScreen() {
    const scheduledUnits = {};
    (typeof SCHEDULE !== "undefined" ? SCHEDULE : []).forEach(function (d) {
      (d.items || []).forEach(function (it) { if (it && it.u) scheduledUnits[it.u] = true; });
    });
    const unitIds = Object.keys(scheduledUnits).filter(function (uid) { return unitIndex[uid]; });
    const totalUnits = unitIds.length;
    const doneCount = unitIds.filter(function (uid) { return isUnitComplete(uid); }).length;
    const pct = totalUnits > 0 ? Math.round((doneCount / totalUnits) * 100) : 0;

    renderTodayGoal();
    document.getElementById("scheduleProgressLabel").textContent =
      "خلصت " + toArDigits(doneCount) + " من " + toArDigits(totalUnits) + " وحدة";
    document.getElementById("scheduleProgressPct").textContent = toArDigits(pct) + "٪";
    document.getElementById("scheduleProgressBar").style.width = pct + "%";

    const container = document.getElementById("scheduleDaysList");
    container.innerHTML = "";
    const todayIso = getTodayIso();

    SCHEDULE.forEach(function (dayObj) {
      const isToday = dayObj.date === todayIso;
      const card = document.createElement("div");
      card.className = "card" + (isToday ? " day-today" : "");
      if (isToday) card.id = "todayScheduleCard";

      card.innerHTML =
        '<div class="card-head"' + (dayObj.buffer ? ' style="margin-bottom:0;"' : "") + ">" +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<span class="card-title">' + formatArabicDate(dayObj.date, dayObj.day) + "</span>" +
            (isToday ? '<span class="chip chip-new">النهاردة</span>' : "") +
          "</div>" +
          (dayObj.buffer
            ? '<span class="chip">يوم راحة</span>'
            : '<span class="meta">' + (dayObj.exam ? "امتحان" : toArDigits(dayObj.hours) + " ساعة") + "</span>") +
        "</div>";

      if (dayObj.exam) {
        const subj = subjectIndex[dayObj.exam];
        const banner = document.createElement("div");
        banner.className = "exam-banner";
        banner.textContent = "امتحان " + (subj ? subj.name : "") + " • من ١ لـ ٣ العصر";
        card.appendChild(banner);
      } else if (dayObj.task) {
        const tickKey = dayObj.date + ":task";
        const checked = Boolean(state.ticks[tickKey]);
        card.appendChild(createTickRow(esc(dayObj.task), toArDigits(dayObj.hours) + " س", "مراجعة", checked, function () {
          setMark("t", tickKey, !state.ticks[tickKey]);
          saveState();
          renderScheduleScreen();
        }));
      } else if (dayObj.items && dayObj.items.length > 0) {
        dayObj.items.forEach(function (it) {
          const info = unitIndex[it.u];
          if (!info) return;
          const tickKey = dayObj.date + ":" + it.u;
          const checked = Boolean(state.ticks[tickKey]);
          const label = info.subject.name + " — " + info.unit.name + (it.part ? " (" + it.part + ")" : "");
          card.appendChild(createTickRow(label, toArDigits(it.h) + " س", info.unit.kind, checked, function () {
            const next = !state.ticks[tickKey];
            setMark("t", tickKey, next);
            const occ = occurrencesOf(it.u);
            const allDone = occ.length > 0 && occ.every(function (o) { return Boolean(state.ticks[o.key]); });
            if (next && allDone) setMark("d", it.u, true);
            if (!next) setMark("d", it.u, false);
            saveState();
            renderScheduleScreen();
          }, buildMoveSelect(dayObj.date, it.u)));
        });
      }

      if (dayObj.ret && dayObj.ret.length > 0) {
        const names = dayObj.ret.map(function (uid) {
          const inf = unitIndex[uid];
          return inf ? inf.unit.name + " (" + inf.subject.name + ")" : uid;
        });
        const retDiv = document.createElement("div");
        retDiv.className = "ret-line";
        retDiv.textContent = "استرجاع: " + names.join("، ");
        card.appendChild(retDiv);
      }

      if (dayObj.note) {
        const noteDiv = document.createElement("div");
        noteDiv.className = "note-box";
        noteDiv.textContent = dayObj.note;
        card.appendChild(noteDiv);
      }

      container.appendChild(card);
    });
  }

  document.getElementById("jumpTodayBtn").addEventListener("click", function () {
    const el = document.getElementById("todayScheduleCard") || document.getElementById("scheduleDaysList").firstElementChild;
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  /* ========================================================================
     الشاشة ٥: التقدّم
     ======================================================================== */
  function computeLongestStreak() {
    const daysSet = {};
    state.sessions.forEach(function (s) { if (s.at) daysSet[s.at.slice(0, 10)] = true; });
    const sorted = Object.keys(daysSet).sort();
    if (!sorted.length) return 0;
    let longest = 1, current = 1;
    for (let i = 1; i < sorted.length; i++) {
      const prev = parseIsoLocal(sorted[i - 1]).getTime();
      const curr = parseIsoLocal(sorted[i]).getTime();
      if (Math.round((curr - prev) / 86400000) === 1) { current += 1; if (current > longest) longest = current; }
      else current = 1;
    }
    return longest;
  }

  function renderProgressScreen() {
    const todayStats = getTodayStats();
    document.getElementById("progTodaySessions").textContent = toArDigits(todayStats.count);
    document.getElementById("progTodayMinutes").textContent = toArDigits(todayStats.minutes);
    const streak = computeLongestStreak();
    document.getElementById("progLongestStreak").textContent =
      toArDigits(streak) + (streak === 1 ? " يوم" : " أيام");

    renderSyncCard();

    const grid = document.getElementById("subjectsProgressGrid");
    grid.innerHTML = "";

    DATA.subjects.forEach(function (subj) {
      const total = subj.units.length;
      const done = subj.units.filter(function (u) { return isUnitComplete(u.id); }).length;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      let subjMinutes = 0;
      state.sessions.forEach(function (s) { if (s.subject === subj.id) subjMinutes += Number(s.minutes) || 0; });

      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML =
        '<div class="card-head" style="margin-bottom:0;">' +
          '<span class="card-title">' + esc(subj.name) + "</span>" +
          '<span class="chip">' + toArDigits(pct) + "٪</span>" +
        "</div>" +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
        '<div class="subj-meta">' +
          "<span>" + toArDigits(done) + " من " + toArDigits(total) + " وحدات</span>" +
          "<span>" + toArDigits(subjMinutes) + " دقيقة تركيز</span>" +
        "</div>";

      const list = document.createElement("div");
      list.className = "unit-checklist";

      subj.units.forEach(function (u) {
        const isDone = isUnitComplete(u.id);
        const item = document.createElement("div");
        item.className = "unit-mini-item";
        item.innerHTML =
          '<span style="' + (isDone ? "text-decoration:line-through; color:var(--ink-2);" : "font-weight:600;") + '">' + esc(u.name) + "</span>" +
          '<button type="button" class="btn ' + (isDone ? "btn-soft" : "btn-ghost") + '" style="min-height:44px; padding:0 10px; font-size:12px;">' +
            (isDone ? "خلصتها ✓" : "خلّصها") +
          "</button>";
        item.querySelector("button").addEventListener("click", function () {
          setUnitComplete(u.id, !isUnitComplete(u.id));
          saveState();
          renderProgressScreen();
        });
        list.appendChild(item);
      });

      card.appendChild(list);
      grid.appendChild(card);
    });

    const examsContainer = document.getElementById("examsListContainer");
    examsContainer.innerHTML = "";
    const exams = getExamsSorted();
    const nearest = exams.filter(function (e) { return e.daysLeft >= 0; })[0];

    exams.forEach(function (ex) {
      const isNearest = nearest && nearest.id === ex.id;
      const row = document.createElement("div");
      row.className = "exam-item" + (isNearest ? " is-nearest" : "");
      let badgeTxt = "";
      if (ex.daysLeft > 0) badgeTxt = "فاضل " + toArDigits(ex.daysLeft) + " يوم";
      else if (ex.daysLeft === 0) badgeTxt = "النهاردة";
      else badgeTxt = "خلص";
      row.innerHTML =
        '<div style="font-weight:700; font-size:14px;">' + formatArabicDate(ex.examDate, ex.examDay) + " — " + esc(ex.name) + " (١–٣ العصر)</div>" +
        '<span class="' + (isNearest ? "chip chip-new" : "meta") + '">' + badgeTxt + "</span>";
      examsContainer.appendChild(row);
    });
  }

  /* ========================================================================
     الشاشة ٦: إعداد الخطة ومولّد الجدول
     ======================================================================== */
  function defaultSetup() {
    return {
      startDate: DEFAULT_START,
      week: [3, 3, 3, 3, 3, 2, 3],
      blocked: [false, false, false, false, false, false, false],
      subjects: DATA.subjects.map(function (s) {
        return {
          name: s.name,
          examDate: s.examDate,
          units: s.units.map(function (u) { return { name: u.name, hours: u.hours, hard: u.kind === "جديد" }; })
        };
      })
    };
  }

  let setupDraft = (function () {
    const saved = unstore(SETUP_KEY);
    if (saved && Array.isArray(saved.subjects) && saved.subjects.length) {
      saved.week = Array.isArray(saved.week) && saved.week.length === 7 ? saved.week : [3, 3, 3, 3, 3, 2, 3];
      saved.blocked = Array.isArray(saved.blocked) && saved.blocked.length === 7 ? saved.blocked : [false, false, false, false, false, false, false];
      if (!saved.startDate) saved.startDate = DEFAULT_START;
      return saved;
    }
    return defaultSetup();
  })();

  function saveSetupDraft() { store(SETUP_KEY, setupDraft); }

  function setupMsg(text, isError) {
    const el = document.getElementById("setupMsg");
    if (!text) { el.className = "setup-msg"; el.textContent = ""; return; }
    el.className = "setup-msg is-shown" + (isError ? " is-error" : "");
    el.textContent = text;
  }

  function renderSetupScreen() {
    document.getElementById("setupStartDate").value = setupDraft.startDate;

    const box = document.getElementById("setupSubjects");
    box.innerHTML = "";
    setupDraft.subjects.forEach(function (s, i) {
      const sub = document.createElement("div");
      sub.className = "setup-subject";
      sub.setAttribute("data-i", String(i));
      sub.innerHTML =
        '<div class="setup-subject-head">' +
          '<span class="card-title" style="font-size:14px;">مادة ' + toArDigits(i + 1) + "</span>" +
          '<button type="button" class="btn btn-ghost" data-act="del-subject" style="min-height:36px; padding:0 10px; font-size:12px;">حذف</button>' +
        "</div>" +
        '<div class="field" style="margin-bottom:0;">' +
          '<label class="field-label">اسم المادة</label>' +
          '<input class="text-input" data-f="name" value="' + esc(s.name || "") + '" placeholder="مثال: الحوسبة الموزعة">' +
        "</div>" +
        '<div class="field" style="margin-bottom:0;">' +
          '<label class="field-label">تاريخ الامتحان</label>' +
          '<input type="date" class="text-input" data-f="examDate" value="' + esc(s.examDate || "") + '">' +
        "</div>" +
        '<div class="field-label" style="margin-top:4px;">الوحدات</div>' +
        '<div class="setup-units"></div>' +
        '<div class="setup-sub-actions">' +
          '<button type="button" class="btn btn-ghost" data-act="add-unit" style="min-height:40px; font-size:12px;">أضف وحدة</button>' +
        "</div>";

      const unitsBox = sub.querySelector(".setup-units");
      (s.units || []).forEach(function (u, j) {
        const row = document.createElement("div");
        row.className = "setup-unit";
        row.setAttribute("data-j", String(j));
        row.innerHTML =
          '<input class="text-input u-name" data-f="uname" value="' + esc(u.name || "") + '" placeholder="اسم الوحدة">' +
          '<input class="text-input u-hours" data-f="hours" type="number" min="0.5" max="12" step="0.5" value="' + esc(String(u.hours || 1)) + '" aria-label="ساعات">' +
          '<label class="hard-toggle"><input type="checkbox" data-f="hard"' + (u.hard ? " checked" : "") + "> صعبة</label>" +
          '<button type="button" class="btn btn-ghost" data-act="del-unit" style="min-height:36px; padding:0 8px; font-size:12px;">حذف</button>';
        unitsBox.appendChild(row);
      });

      box.appendChild(sub);
    });

    const weekBox = document.getElementById("setupWeek");
    weekBox.innerHTML = "";
    DAYS_AR.forEach(function (dayName, dow) {
      const row = document.createElement("div");
      row.className = "week-row";
      row.setAttribute("data-dow", String(dow));
      row.innerHTML =
        '<span class="w-label">' + dayName + "</span>" +
        '<input class="text-input w-hours" type="number" min="0" max="14" step="0.5" value="' +
          esc(String(setupDraft.blocked[dow] ? 0 : setupDraft.week[dow])) + '" aria-label="ساعات ' + dayName + '"' +
          (setupDraft.blocked[dow] ? " disabled" : "") + ">" +
        '<label class="hard-toggle"><input type="checkbox" class="w-blocked"' + (setupDraft.blocked[dow] ? " checked" : "") + "> كلية/جيم</label>";
      weekBox.appendChild(row);
    });
  }

  document.getElementById("setupStartDate").addEventListener("change", function () {
    setupDraft.startDate = this.value || DEFAULT_START;
    saveSetupDraft();
  });

  document.getElementById("setupSubjects").addEventListener("input", onSubjectEdit);
  document.getElementById("setupSubjects").addEventListener("change", onSubjectEdit);
  document.getElementById("setupSubjects").addEventListener("click", function (e) {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const subEl = btn.closest(".setup-subject");
    const i = Number(subEl.getAttribute("data-i"));
    const act = btn.getAttribute("data-act");
    if (act === "del-subject") {
      setupDraft.subjects.splice(i, 1);
      if (!setupDraft.subjects.length) setupDraft = defaultSetup();
    } else if (act === "add-unit") {
      setupDraft.subjects[i].units.push({ name: "", hours: 1, hard: false });
    } else if (act === "del-unit") {
      const j = Number(btn.closest(".setup-unit").getAttribute("data-j"));
      setupDraft.subjects[i].units.splice(j, 1);
      if (!setupDraft.subjects[i].units.length) setupDraft.subjects[i].units.push({ name: "", hours: 1, hard: false });
    }
    saveSetupDraft();
    renderSetupScreen();
  });

  function onSubjectEdit(e) {
    const t = e.target;
    const subEl = t.closest(".setup-subject");
    if (!subEl) return;
    const i = Number(subEl.getAttribute("data-i"));
    const f = t.getAttribute("data-f");
    const subj = setupDraft.subjects[i];
    if (!subj) return;
    if (f === "name") subj.name = t.value;
    else if (f === "examDate") subj.examDate = t.value;
    else {
      const unitEl = t.closest(".setup-unit");
      if (!unitEl) return;
      const j = Number(unitEl.getAttribute("data-j"));
      const unit = subj.units[j];
      if (!unit) return;
      if (f === "uname") unit.name = t.value;
      else if (f === "hours") unit.hours = Number(t.value) || 0;
      else if (f === "hard") unit.hard = t.checked;
    }
    saveSetupDraft();
  }

  document.getElementById("setupWeek").addEventListener("input", function (e) {
    const row = e.target.closest(".week-row");
    if (!row) return;
    const dow = Number(row.getAttribute("data-dow"));
    if (e.target.classList.contains("w-hours")) setupDraft.week[dow] = Number(e.target.value) || 0;
    saveSetupDraft();
  });
  document.getElementById("setupWeek").addEventListener("change", function (e) {
    const row = e.target.closest(".week-row");
    if (!row) return;
    const dow = Number(row.getAttribute("data-dow"));
    if (e.target.classList.contains("w-blocked")) {
      setupDraft.blocked[dow] = e.target.checked;
      if (e.target.checked) setupDraft.week[dow] = 0;
      saveSetupDraft();
      renderSetupScreen();
    }
  });

  document.getElementById("addSubjectBtn").addEventListener("click", function () {
    setupDraft.subjects.push({ name: "", examDate: "", units: [{ name: "", hours: 1, hard: false }] });
    saveSetupDraft();
    renderSetupScreen();
  });

  document.getElementById("resetSetupBtn").addEventListener("click", function () {
    useSeedPlan();
    setupDraft = defaultSetup();
    saveSetupDraft();
    renderSetupScreen();
    populateSelectors();
    showPlanWarnings([]);
    setupMsg("رجعت الخطة الأصلية اللي جاهزة.", false);
  });

  /* المولّد: بياخد الإعداد ويرجّع بيانات + جدول بنفس شكل الملف الأصلي */
  function buildPlanFromSetup(setup) {
    const warnings = [];
    const subjects = [];

    setup.subjects.forEach(function (s, i) {
      const units = (s.units || []).filter(function (u) {
        return String(u.name || "").trim() && Number(u.hours) > 0;
      });
      if (!String(s.name || "").trim()) { warnings.push("مادة من غير اسم اتشالت."); return; }
      if (!s.examDate) { warnings.push("مادة «" + s.name + "» من غير تاريخ امتحان اتشالت."); return; }
      if (!units.length) { warnings.push("مادة «" + s.name + "» من غير وحدات اتشالت."); return; }
      const id = "s" + (subjects.length + 1);
      subjects.push({
        id: id,
        name: String(s.name).trim(),
        book: "خطة مولّدة",
        examDate: s.examDate,
        examDay: DAYS_AR[parseIsoLocal(s.examDate).getDay()],
        units: units.map(function (u, j) {
          return {
            id: id + "u" + (j + 1),
            name: String(u.name).trim(),
            kind: u.hard ? "جديد" : "مراجعة",
            hours: Number(u.hours),
            hard: !!u.hard
          };
        })
      });
    });

    if (!subjects.length) return { subjects: [], schedule: [], warnings: warnings.concat(["مفيش مواد صالحة، مش هقدر أولّد."]) };

    const startIso = setup.startDate || DEFAULT_START;
    const lastExam = subjects.reduce(function (m, s) { return s.examDate > m ? s.examDate : m; }, startIso);
    const examByDate = {};
    subjects.forEach(function (s) {
      if (!examByDate[s.examDate]) examByDate[s.examDate] = [];
      examByDate[s.examDate].push(s.id);
    });
    const subjectNameById = {};
    subjects.forEach(function (s) { subjectNameById[s.id] = s.name; });
    const bufferByDate = {};
    subjects.forEach(function (s) {
      const d = parseIsoLocal(s.examDate);
      d.setDate(d.getDate() - 1);
      bufferByDate[isoOf(d)] = s.name;
    });

    const days = [];
    const cur = parseIsoLocal(startIso);
    const last = parseIsoLocal(lastExam);
    while (cur.getTime() <= last.getTime()) {
      const iso = isoOf(cur);
      const dow = cur.getDay();
      const examsToday = examByDate[iso] || [];
      const isExam = examsToday.length > 0;
      const isBuffer = Boolean(bufferByDate[iso]) && !isExam;
      const hours = setup.blocked[dow] ? 0 : (Number(setup.week[dow]) || 0);
      days.push({
        iso: iso,
        day: DAYS_AR[dow],
        cap: (isExam || isBuffer) ? 0 : hours,
        used: 0,
        items: [],
        ret: [],
        exam: examsToday[0] || null,
        isBuffer: isBuffer,
        note: isBuffer
          ? ("اليوم اللي قبل امتحان " + bufferByDate[iso] + "، مراجعة بس.")
          : (examsToday.length > 1
            ? ("امتحانين في نفس اليوم: " + examsToday.map(function (id) { return subjectNameById[id]; }).join(" و "))
            : "")
      });
      cur.setDate(cur.getDate() + 1);
    }

    const queue = [];
    subjects.slice().sort(function (a, b) { return a.examDate < b.examDate ? -1 : 1; }).forEach(function (s) {
      s.units.slice().sort(function (a, b) {
        return (b.hard ? 1 : 0) - (a.hard ? 1 : 0) || b.hours - a.hours;
      }).forEach(function (u) { queue.push({ subject: s, unit: u }); });
    });

    queue.forEach(function (item) {
      let remaining = item.unit.hours;
      const parts = [];
      /* لو الوحدة بتدخل يوم واحد كاملة، نحطها كاملة قبل ما نفكر نقسّمها */
      const whole = days.filter(function (d) {
        return d.iso < item.subject.examDate && !d.exam && !d.isBuffer && (d.cap - d.used) >= item.unit.hours;
      })[0];
      if (whole) {
        whole.items.push({ u: item.unit.id, h: item.unit.hours });
        whole.used += item.unit.hours;
        return;
      }
      /* مفيش يوم كامل: نقسّمها على الأيام اللي فيها أكبر مساحة الأول */
      const cands = days.filter(function (d) {
        return d.iso < item.subject.examDate && !d.exam && !d.isBuffer && (d.cap - d.used) >= 0.5;
      }).sort(function (a, b) {
        const sa = a.cap - a.used, sb = b.cap - b.used;
        if (sb !== sa) return sb - sa;
        return a.iso < b.iso ? -1 : 1;
      });
      cands.forEach(function (d) {
        if (remaining <= 0.01) return;
        let take = Math.min(d.cap - d.used, remaining);
        take = Math.round(take * 2) / 2;
        if (take < 0.5) return;
        parts.push({ day: d, h: take });
        d.used += take;
        remaining -= take;
      });
      parts.sort(function (a, b) { return a.day.iso < b.day.iso ? -1 : 1; });
      if (!parts.length) {
        warnings.push("مفيش مكان لـ «" + item.unit.name + "» قبل امتحان " + item.subject.name + "، زوّد الساعات.");
        return;
      }
      if (remaining > 0.01) {
        warnings.push("«" + item.unit.name + "» مش هتخلص قبل الامتحان، اتقسمت على " + toArDigits(parts.length) + " يوم.");
      }
      parts.forEach(function (p, idx) {
        const it = { u: item.unit.id, h: p.h };
        if (parts.length > 1) it.part = "الجزء " + toArDigits(idx + 1) + " من " + toArDigits(parts.length);
        p.day.items.push(it);
      });
    });

    const studied = [];
    days.forEach(function (d) { d.items.forEach(function (it) { studied.push({ iso: d.iso, unitId: it.u }); }); });
    days.forEach(function (d) {
      if (d.exam || d.cap <= 0) return;
      const seen = [];
      for (let i = studied.length - 1; i >= 0 && seen.length < 2; i--) {
        if (studied[i].iso < d.iso && seen.indexOf(studied[i].unitId) < 0) seen.push(studied[i].unitId);
      }
      d.ret = seen;
    });

    const schedule = days.map(function (d) {
      const sum = d.items.reduce(function (a, it) { return a + it.h; }, 0);
      const entry = { date: d.iso, day: d.day, items: d.items, hours: Math.round((sum + (d.ret.length ? 0.3 : 0)) * 10) / 10 };
      if (d.ret.length) entry.ret = d.ret;
      if (d.exam) entry.exam = d.exam;
      if (d.note) entry.note = d.note;
      if (!d.exam && !d.items.length && !d.ret.length) entry.buffer = true;
      return entry;
    });

    return { subjects: subjects, schedule: schedule, warnings: warnings };
  }

  function showPlanWarnings(warnings) {
    let box = document.getElementById("planWarnings");
    if (!box) {
      const host = document.getElementById("screen-focus");
      if (!host) return;
      box = document.createElement("div");
      box.id = "planWarnings";
      box.className = "plan-warnings";
      host.insertBefore(box, host.firstChild);
    }
    if (!warnings || !warnings.length) { box.innerHTML = ""; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = "<b>خد بالك من الخطة:</b><ul>" + warnings.map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>";
  }

  function generateFromDraft() {
    const out = buildPlanFromSetup(setupDraft);
    if (!out.schedule.length) {
      setupMsg(out.warnings.join(" ") || "مش قادر أولّد جدول بالإعدادات دي.", true);
      return false;
    }
    DATA = { name: DATA.name, subjects: out.subjects };
    SCHEDULE = out.schedule;
    buildIndexes();
    savePlan();

    if (!subjectIndex[state.prefs.selectedSubject]) state.prefs.selectedSubject = DATA.subjects[0].id;
    if (!unitIndex[state.prefs.selectedUnit]) state.prefs.selectedUnit = DATA.subjects[0].units[0].id;
    saveState();

    populateSelectors();
    setupMsg(out.warnings.length ? out.warnings.join(" ") : "", out.warnings.length > 0);
    showPlanWarnings(out.warnings);
    showScreen("focus");
    return true;
  }

  document.getElementById("generateBtn").addEventListener("click", generateFromDraft);

  /* ========================================================================
     استيراد جدول الامتحانات (CSV أو لصق) — محلي بالكامل، مفيش أي نت
     ======================================================================== */
  const AR_MONTHS = {
    "يناير": 1, "فبراير": 2, "مارس": 3, "ابريل": 4, "أبريل": 4, "مايو": 5, "يونيو": 6,
    "يوليو": 7, "اغسطس": 8, "أغسطس": 8, "سبتمبر": 9, "اكتوبر": 10, "أكتوبر": 10, "نوفمبر": 11, "ديسمبر": 12,
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3, "apr": 4, "april": 4,
    "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7, "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9, "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12
  };
  const WEEKDAY_WORDS = ["الأحد", "الاحد", "الإثنين", "الاثنين", "الثلاثاء", "الأربعاء", "الاربعاء", "الخميس", "الجمعة", "الجمعه", "السبت",
    "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

  function normalizeDigits(str) {
    return String(str).replace(/[٠-٩]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩".indexOf(d); })
      .replace(/[۰-۹]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹".indexOf(d); });
  }
  function isoFromYmd(y, m, d) {
    if (!(y >= 2000 && y <= 2100) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return y + "-" + pad2(m) + "-" + pad2(d);
  }
  function guessYear(m, d) {
    const now = new Date();
    const y = now.getFullYear();
    const cand = new Date(y, m - 1, d);
    return cand.getTime() < now.getTime() - 60 * 86400000 ? y + 1 : y;
  }
  function monthFromWord(word) {
    if (!word) return null;
    const w = String(word).replace(/[\u064B-\u0652]/g, "").replace(/^ال/, "").toLowerCase();
    return AR_MONTHS[w] || AR_MONTHS["ال" + w] || null;
  }
  function matchDateIn(text) {
    const t = normalizeDigits(text);
    let m;
    m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
    if (m) { const iso = isoFromYmd(+m[1], +m[2], +m[3]); if (iso) return { iso: iso, index: m.index, length: m[0].length }; }
    m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(t);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      const iso = isoFromYmd(y, +m[2], +m[1]);
      if (iso) return { iso: iso, index: m.index, length: m[0].length };
    }
    m = /(\d{1,2})\s+([^\s\d:،,]{2,12})\s*(\d{4})?/.exec(t);
    if (m) {
      const mon = monthFromWord(m[2]);
      if (mon) {
        const iso = isoFromYmd(m[3] ? +m[3] : guessYear(mon, +m[1]), mon, +m[1]);
        if (iso) return { iso: iso, index: m.index, length: m[0].length };
      }
    }
    m = /([^\s\d:،,]{2,12})\s+(\d{1,2})\s*(\d{4})?/.exec(t);
    if (m) {
      const mon = monthFromWord(m[1]);
      if (mon) {
        const iso = isoFromYmd(m[3] ? +m[3] : guessYear(mon, +m[2]), mon, +m[2]);
        if (iso) return { iso: iso, index: m.index, length: m[0].length };
      }
    }
    m = /(?<![:=\d.])(\d{1,2})[-/.](\d{1,2})(?![\d:])/.exec(t);
    if (m) {
      const iso = isoFromYmd(guessYear(+m[2], +m[1]), +m[2], +m[1]);
      if (iso) return { iso: iso, index: m.index, length: m[0].length };
    }
    return null;
  }
  function splitFields(str) {
    return String(str).split(/\t|,|;|\||،|\s{2,}|\s+[-–]\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function parseScheduleLine(raw) {
    let line = normalizeDigits(raw);
    WEEKDAY_WORDS.forEach(function (w) { line = line.split(w).join(" "); });
    const dm = matchDateIn(line);
    if (!dm) return { error: "مفيش تاريخ مفهوم" };
    const rest = (line.slice(0, dm.index) + " " + line.slice(dm.index + dm.length)).trim();
    const parts = splitFields(rest);
    const units = [], nameBits = [];
    parts.forEach(function (p) {
      const m = /^(.*?)\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*(?:س(?:اعة|اعات)?|h|hr|hours?)?$/i.exec(p);
      const hours = m ? Number(m[2].replace(",", ".")) : 0;
      if (m && m[1].trim() && hours > 0) units.push({ name: m[1].trim(), hours: hours });
      else nameBits.push(p);
    });
    const name = nameBits.join(" ").replace(/\s+/g, " ").replace(/^[-–—،,:.\s]+|[-–—،,:.\s]+$/g, "").trim();
    if (!name) return { error: "مفيش اسم مادة" };
    return { name: name, examDate: dm.iso, units: units };
  }
  function parseScheduleText(text) {
    const rows = [], errors = [], seen = {};
    let headerSkipped = false;
    String(text).split(/\r?\n/).forEach(function (line, i) {
      const raw = line.trim();
      if (!raw || raw.charAt(0) === "#" || raw.slice(0, 2) === "//") return;
      const res = parseScheduleLine(raw);
      if (res.error) {
        if (!headerSkipped && i < 3 && /مادة|مواد|تاريخ|امتحان|اسم|subject|date|exam/i.test(raw)) { headerSkipped = true; return; }
        errors.push({ line: i + 1, raw: raw.slice(0, 70), reason: res.error });
        return;
      }
      const key = res.name.replace(/\s+/g, " ").toLowerCase();
      if (seen[key]) {
        errors.push({ line: i + 1, raw: raw.slice(0, 70), reason: "المادة دي متكررة، سيبت الأولى" });
        return;
      }
      seen[key] = true;
      rows.push(res);
    });
    return { rows: rows, errors: errors };
  }

  function weekSummaryText() {
    return DAYS_AR.map(function (d, i) {
      return d.replace("ال", "") + " " + toArDigits(setupDraft.blocked[i] ? 0 : (Number(setupDraft.week[i]) || 0));
    }).join(" • ");
  }

  function renderImportPreview(parsed) {
    const box = document.getElementById("importPreview");
    if (!parsed.rows.length && !parsed.errors.length) { box.innerHTML = ""; return; }
    let html = '<div class="import-preview">';
    html += '<div class="meta">قريت ' + toArDigits(parsed.rows.length) + " مادة" +
      (parsed.errors.length ? "، و" + toArDigits(parsed.errors.length) + " صف مفهمتوش" : "") + "</div>";
    if (parsed.note) html += '<div class="meta" style="color:var(--accent);">' + esc(parsed.note) + "</div>";
    if (parsed.notes && parsed.notes.length) {
      html += '<div class="import-bad"><b>اللي مش موجود في الملفات:</b><ul>';
      parsed.notes.forEach(function (n) { html += "<li>" + esc(n) + "</li>"; });
      html += "</ul></div>";
    }
    parsed.rows.forEach(function (r) {
      const unitsTxt = r.units.length ? toArDigits(r.units.length) + " وحدة" : "من غير وحدات (هتتحسب ٦ ساعات)";
      html += '<div class="import-row"><span class="imp-name">' + esc(r.name) + "</span>" +
        '<span class="imp-date">' + formatArabicDate(r.examDate, DAYS_AR[parseIsoLocal(r.examDate).getDay()]) + " • " + unitsTxt + "</span></div>";
    });
    html += '<div class="meta" style="margin-top:8px;">هيولّد بساعاتك الحالية: ' + esc(weekSummaryText()) + "</div>";
    if (parsed.errors.length) {
      html += '<div class="import-bad"><b>الصفوف دي مفهمتهاش (وهي مش هتتدخل):</b><ul>';
      parsed.errors.forEach(function (e) {
        html += "<li>سطر " + toArDigits(e.line) + ": «" + esc(e.raw) + "» — " + esc(e.reason) + "</li>";
      });
      html += "</ul></div>";
    }
    if (parsed.rows.length) {
      html += '<div class="import-confirm">' +
        '<button type="button" class="btn btn-primary" id="importConfirmBtn">استخدم ' + toArDigits(parsed.rows.length) + " مواد وولّد خطة</button>" +
        '<button type="button" class="btn btn-ghost" id="importCancelBtn">إلغاء</button>' +
        "</div>";
    } else {
      html += '<div class="import-bad"><b>مفيش أي صف مفهوم.</b> لازم كل صف يكون فيه اسم المادة وتاريخ الامتحان.</div>';
    }
    html += "</div>";
    box.innerHTML = html;

    const confirmBtn = document.getElementById("importConfirmBtn");
    if (confirmBtn) confirmBtn.addEventListener("click", function () { applyImport(parsed); });
    const cancelBtn = document.getElementById("importCancelBtn");
    if (cancelBtn) cancelBtn.addEventListener("click", function () { document.getElementById("importPreview").innerHTML = ""; });
  }

  function runImportParse() {
    const text = document.getElementById("importText").value || "";
    if (!text.trim()) { setupMsg("الصق الصفوف الأول أو ارفع ملف.", true); document.getElementById("importPreview").innerHTML = ""; return; }
    setupMsg("", false);
    renderImportPreview(parseScheduleText(text));
  }

  function applyImport(parsed) {
    setupDraft.subjects = parsed.rows.map(function (r) {
      return {
        name: r.name,
        examDate: r.examDate,
        units: r.units.length
          ? r.units.map(function (u) { return { name: u.name, hours: u.hours, hard: false }; })
          : [{ name: "المنهج كله", hours: 6, hard: false }]
      };
    });
    saveSetupDraft();
    renderSetupScreen();
    document.getElementById("importPreview").innerHTML = "";
    const ok = generateFromDraft();
    if (!ok) {
      showScreen("setup");
      setupMsg("البيانات اتقرت بس مش قادر أولّد جدول بيها. راجع التواريخ والساعات.", true);
    }
  }

  document.getElementById("importParseBtn").addEventListener("click", runImportParse);
  document.getElementById("importFile").addEventListener("change", function (e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      let txt = "";
      try { txt = new TextDecoder("utf-8").decode(reader.result); } catch (err) { txt = ""; }
      if (!txt || txt.indexOf("\uFFFD") >= 0) {
        try { txt = new TextDecoder("windows-1256").decode(reader.result); } catch (err) {}
      }
      document.getElementById("importText").value = String(txt || "").slice(0, 20000);
      runImportParse();
    };
    reader.readAsArrayBuffer(file);
    e.target.value = "";
  });

  /* ========================================================================
     استيراد بصورة عن طريق Gemini بمفتاح المستخدم نفسه
     - المفتاح بيتخزن في localStorage على جهازه بس.
     - بيتبعت لجوجل (generativelanguage.googleapis.com) وقت قراءة الصورة وبس.
     - مفيش مفتاح في الكود، ومفيش سيرفر وسيط، ومفيش تسجيل للمفتاح في أي مكان.
     ======================================================================== */
  const AI_KEYS_STORE = "sj_gemini_keys_v1";
  const AI_OLD_KEY_STORE = "sj_gemini_key_v1";
  const AI_MODEL_STORE = "sj_gemini_model_v1";
  const AI_ACTIVE_STORE = "sj_gemini_active_v1";
  const AI_MODELS = ["gemini-flash-latest", "gemini-3.5-flash-lite", "gemini-2.5-flash"];
  const AI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/";
  const AI_MAX_INLINE = 18 * 1024 * 1024;
  let aiFiles = [];

  function aiKeys() {
    let list = [];
    try {
      const raw = localStorage.getItem(AI_KEYS_STORE);
      list = raw ? JSON.parse(raw) : [];
    } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    if (!list.length) {
      let old = "";
      try { old = localStorage.getItem(AI_OLD_KEY_STORE) || ""; } catch (e) {}
      if (old) {
        list = [{ id: "k1", key: old }];
        try { localStorage.setItem(AI_KEYS_STORE, JSON.stringify(list)); localStorage.removeItem(AI_OLD_KEY_STORE); } catch (e) {}
      }
    }
    return list.filter(function (k) { return k && k.key; });
  }

  function aiSaveKeys(list) {
    try { localStorage.setItem(AI_KEYS_STORE, JSON.stringify(list)); } catch (e) {}
  }

  function aiActiveId() {
    try { return localStorage.getItem(AI_ACTIVE_STORE) || ""; } catch (e) { return ""; }
  }

  function aiSetActive(id) {
    try { localStorage.setItem(AI_ACTIVE_STORE, id); } catch (e) {}
  }

  function aiKeyLabel(entry, index) {
    const tail = String(entry && entry.key ? entry.key : "").slice(-4);
    return "مفتاح " + toArDigits(index + 1) + (tail ? " (…" + tail + ")" : "");
  }

  function aiSetStatus(elId, text, isError) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.className = "ai-status" + (text ? " is-shown" : "") + (isError ? " is-error" : "");
    el.textContent = text || "";
  }

  function aiRenderKeyList() {
    const box = document.getElementById("aiKeyList");
    const state = document.getElementById("aiKeyState");
    const keys = aiKeys();
    if (state) {
      state.textContent = keys.length
        ? (keys.length === 1 ? "فيه مفتاح محفوظ" : toArDigits(keys.length) + " مفاتيح محفوظة")
        : "مش محفوظ";
    }
    if (!box) return;
    box.innerHTML = keys.map(function (k, i) {
      const active = aiActiveId() === k.id ? " · شغال دلوقتي" : "";
      return '<div class="key-row"><span>' + esc(aiKeyLabel(k, i)) + active + "</span>" +
        '<button type="button" class="btn btn-ghost key-del" data-key-id="' + esc(k.id) + '">امسح</button></div>';
    }).join("");
    Array.prototype.forEach.call(box.querySelectorAll(".key-del"), function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-key-id");
        aiSaveKeys(aiKeys().filter(function (k) { return k.id !== id; }));
        if (aiActiveId() === id) aiSetActive("");
        aiRenderKeyList();
        updateAiUi();
      });
    });
  }

  function updateAiUi() {
    const keys = aiKeys();
    const btn = document.getElementById("aiReadBtn");
    const ready = keys.length > 0 && (aiFiles.length > 0 || (document.getElementById("aiText") && document.getElementById("aiText").value.trim()));
    if (btn) btn.disabled = !ready;
    if (!keys.length) {
      aiSetStatus("aiStatus", "", false);
      const state = document.getElementById("aiKeyState");
      if (state) state.textContent = "مش محفوظ";
    }
    aiRenderKeyList();
  }

  function aiRenderFileList() {
    const box = document.getElementById("aiFileList");
    if (!box) return;
    box.innerHTML = aiFiles.map(function (f, i) {
      const kb = Math.max(1, Math.round(f.file.size / 1024));
      return '<div class="file-row"><span class="file-name">' + esc(f.file.name) + "</span>" +
        '<span class="file-size">' + toArDigits(kb) + " ك.ب</span>" +
        '<button type="button" class="btn btn-ghost file-del" data-idx="' + i + '">شيل</button></div>';
    }).join("");
    Array.prototype.forEach.call(box.querySelectorAll(".file-del"), function (btn) {
      btn.addEventListener("click", function () {
        aiFiles.splice(Number(btn.getAttribute("data-idx")), 1);
        aiRenderFileList();
        updateAiUi();
      });
    });
  }

  function aiNormalizeDate(value) {
    let s = normalizeDigits(String(value == null ? "" : value)).trim();
    if (!s) return "";
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    }
    return "";
  }

  function aiToParsed(data) {
    const rows = [], errors = [], seen = {};
    const list = data && Array.isArray(data.subjects) ? data.subjects : [];
    list.forEach(function (item, i) {
      const name = String((item && item.name) || "").replace(/\s+/g, " ").trim();
      const iso = aiNormalizeDate(item && item.exam_date);
      if (!name) { errors.push({ line: i + 1, raw: "مادة من غير اسم", reason: "مفيش اسم مادة" }); return; }
      if (!iso) { errors.push({ line: i + 1, raw: name, reason: "تاريخ الامتحان مش موجود في اللي بعتّه — ضيفه من الإعدادات المتقدمة" }); return; }
      const key = name.toLowerCase();
      if (seen[key]) { errors.push({ line: i + 1, raw: name, reason: "المادة دي متكررة، سيبت الأولى" }); return; }
      seen[key] = true;
      const units = (Array.isArray(item.units) ? item.units : []).map(function (u) {
        const hours = Number(u && u.hours);
        return {
          name: String((u && u.name) || "").trim() || "محاضرة",
          hours: isFinite(hours) && hours > 0 ? Math.min(12, Math.max(0.5, hours)) : 1
        };
      });
      rows.push({ name: name, examDate: iso, units: units });
    });
    const notes = (data && Array.isArray(data.notes) ? data.notes : []).map(function (n) { return String(n || "").trim(); }).filter(Boolean);
    return {
      rows: rows,
      errors: errors,
      notes: notes,
      note: "القراءة دي جاية من الملفات اللي بعتها. راجعها كويس قبل ما تأكد."
    };
  }

  function aiImagePart(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) { reject(new Error("الملف «" + file.name + "» نوعه مش مدعوم لسه. ارفع صور دلوقتي، وباقي الأنواع جاية في التحديث الجاي.")); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        try {
          const max = 1400;
          const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          const scale = Math.min(1, max / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement("canvas");
          canvas.width = cw; canvas.height = ch;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
          URL.revokeObjectURL(url);
          resolve({ mime_type: "image/jpeg", data: String(dataUrl).split(",")[1] || "" });
        } catch (e) { URL.revokeObjectURL(url); reject(new Error("مقدرتش أجهّز الصورة «" + file.name + "».")); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("المتصفح مقدرش يفتح «" + file.name + "». جرب JPEG أو PNG.")); };
      img.src = url;
    });
  }

  function aiReadFileAsText(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(new Error("مقدرتش أقرا «" + file.name + "».")); };
      reader.readAsText(file, "utf-8");
    });
  }

  function aiReadFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const s = String(reader.result || "");
        resolve(s.indexOf(",") >= 0 ? s.split(",")[1] : s);
      };
      reader.onerror = function () { reject(new Error("مقدرتش أقرا «" + file.name + "».")); };
      reader.readAsDataURL(file);
    });
  }

  async function aiUnzip(buffer) {
    const u8 = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    let eocd = -1;
    for (let i = u8.length - 22; i >= 0 && i >= u8.length - 66000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("zip");
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const compSize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true);
      const extraLen = dv.getUint16(off + 30, true);
      const commentLen = dv.getUint16(off + 32, true);
      const localOff = dv.getUint32(off + 42, true);
      const name = new TextDecoder("utf-8").decode(u8.subarray(off + 46, off + 46 + nameLen));
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      files[name] = { method: method, data: u8.subarray(dataStart, dataStart + compSize) };
      off += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  async function aiEntryText(entry) {
    if (!entry) return "";
    if (entry.method === 0) return new TextDecoder("utf-8").decode(entry.data);
    if (typeof DecompressionStream === "undefined") throw new Error("المتصفح ده قديم ومش قادر يفك الملف. جرب تحدّثه أو حوّل الملف PDF.");
    const stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return await new Response(stream).text();
  }

  function aiXmlToText(xml, breaks) {
    let s = String(xml || "");
    (breaks || []).forEach(function (tag) { s = s.split(tag).join("\n"); });
    s = s.replace(/<[^>]+>/g, " ");
    s = s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    return s.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }

  async function aiDocxText(buffer) {
    const files = await aiUnzip(buffer);
    const xml = await aiEntryText(files["word/document.xml"]);
    return aiXmlToText(xml, ["</w:p>", "</w:tr>"]);
  }

  async function aiPptxText(buffer) {
    const files = await aiUnzip(buffer);
    const names = Object.keys(files).filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); })
      .sort(function (a, b) { return Number(a.replace(/\D+/g, "")) - Number(b.replace(/\D+/g, "")); });
    const out = [];
    for (let i = 0; i < names.length; i++) {
      const xml = await aiEntryText(files[names[i]]);
      const runs = (xml.match(/<a:t>[\s\S]*?<\/a:t>/g) || []).map(function (t) { return aiXmlToText(t); }).filter(Boolean);
      if (runs.length) out.push("سلايد " + (i + 1) + ": " + runs.join(" | "));
    }
    return out.join("\n");
  }

  async function aiXlsxText(buffer) {
    const files = await aiUnzip(buffer);
    let shared = [];
    if (files["xl/sharedStrings.xml"]) {
      const sx = await aiEntryText(files["xl/sharedStrings.xml"]);
      shared = (sx.match(/<si>[\s\S]*?<\/si>/g) || []).map(function (si) { return aiXmlToText(si); });
    }
    const sheets = Object.keys(files).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); }).sort();
    const out = [];
    for (let i = 0; i < sheets.length && i < 6; i++) {
      const xml = await aiEntryText(files[sheets[i]]);
      const rows = xml.match(/<row[\s\S]*?<\/row>/g) || [];
      out.push("شيت " + (i + 1) + ":");
      rows.slice(0, 300).forEach(function (row) {
        const cells = row.match(/<c[^>]*>[\s\S]*?<\/c>/g) || [];
        const vals = cells.map(function (c) {
          const isStr = /t="s"/.test(c);
          const v = c.match(/<v>([\s\S]*?)<\/v>/);
          const inline = c.match(/<is>[\s\S]*?<\/is>/);
          if (inline) return aiXmlToText(inline[0]);
          if (!v) return "";
          const raw = aiXmlToText(v[1]);
          if (isStr) { const idx = Number(raw); return shared[idx] != null ? shared[idx] : ""; }
          return raw;
        }).filter(function (x) { return x; });
        if (vals.length) out.push(vals.join(" | "));
      });
    }
    return out.join("\n");
  }

  function aiExt(name) {
    const m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }

  async function aiFileParts(file) {
    const ext = aiExt(file.name);
    const type = String(file.type || "").toLowerCase();

    if (/^image\//.test(type) || /^(png|jpg|jpeg|webp|heic|heif|gif)$/.test(ext)) {
      const part = await aiImagePart(file);
      return [{ inline_data: part, kind: "inline" }];
    }
    if (type === "application/pdf" || ext === "pdf") {
      const data = await aiReadFileAsBase64(file);
      return [{ inline_data: { mime_type: "application/pdf", data: data }, kind: "inline" }];
    }
    if (/^audio\//.test(type) || /^(mp3|wav|m4a|aac|ogg|flac|opus|webm)$/.test(ext) && /^audio\//.test(type)) {
      const data = await aiReadFileAsBase64(file);
      return [{ inline_data: { mime_type: type || "audio/mp3", data: data }, kind: "inline" }];
    }
    if (/^video\//.test(type)) {
      const data = await aiReadFileAsBase64(file);
      return [{ inline_data: { mime_type: type || "video/mp4", data: data }, kind: "inline" }];
    }
    if (/^text\//.test(type) || /^(txt|md|csv|tsv|json)$/.test(ext)) {
      const text = await aiReadFileAsText(file);
      return [{ text: "محتوى الملف " + file.name + ":\n" + text.slice(0, 40000), kind: "text" }];
    }
    if (ext === "docx") {
      const text = await aiDocxText(await file.arrayBuffer());
      return [{ text: "محتوى مستخرج من ملف Word «" + file.name + "»:\n" + text.slice(0, 40000), kind: "text" }];
    }
    if (ext === "xlsx") {
      const text = await aiXlsxText(await file.arrayBuffer());
      return [{ text: "محتوى مستخرج من ملف Excel «" + file.name + "»:\n" + text.slice(0, 40000), kind: "text" }];
    }
    if (ext === "pptx") {
      const text = await aiPptxText(await file.arrayBuffer());
      return [{ text: "محتوى مستخرج من ملف PowerPoint «" + file.name + "»:\n" + text.slice(0, 40000), kind: "text" }];
    }
    if (/^(doc|xls|ppt)$/.test(ext)) {
      throw new Error("«" + file.name + "» من نوع Office القديم ومقدرتش أقراه. افتحه واعمله Save As بصيغة PDF أو " + ext + "x وارفعه تاني.");
    }
    throw new Error("نوع الملف «" + file.name + "» مش مدعوم. المدعوم: صور، PDF، Word، Excel، PowerPoint، صوت، فيديو، أو نص.");
  }

  function aiErrorDetail(body) {
    try { const p = JSON.parse(body); return (p && p.error && p.error.message) || ""; } catch (e) { return ""; }
  }

  function aiTextFrom(data) {
    if (data && data.promptFeedback && data.promptFeedback.blockReason) {
      throw new Error("جوجل رفضت المحتوى (فلتر محتوى). جرب ملف تاني أو استخدم اللصق.");
    }
    const cand = data && data.candidates && data.candidates[0];
    if (!cand) throw new Error("جوجل رجّعت رد فاضي. جرب تاني.");
    if (cand.finishReason && /SAFETY|BLOCK/i.test(cand.finishReason)) {
      throw new Error("جوجل رفضت المحتوى (فلتر محتوى). جرب ملف تاني أو استخدم اللصق.");
    }
    const parts = (cand.content && cand.content.parts) || [];
    return parts.map(function (p) { return p && p.text ? p.text : ""; }).join("").trim();
  }

  function aiModelId(name) { return String(name || "").replace(/^models\//, ""); }

  function aiModelScore(name) {
    const id = String(name || "").toLowerCase();
    let score = 0;
    if (id.indexOf("flash-lite") >= 0) score += 40;
    else if (id.indexOf("flash") >= 0) score += 30;
    else if (id.indexOf("pro") >= 0) score += 10;
    if (id.indexOf("latest") >= 0) score += 5;
    const ver = id.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (ver) score += Math.min(20, Number(ver[1]) * 4 + Number(ver[2] || 0));
    return score;
  }

  function aiLooksUsable(name) {
    const id = String(name || "").toLowerCase();
    if (!id) return false;
    return !/(embedding|embed|aqa|tts|image-generation|image-preview|veo|imagen|live|native-audio)/.test(id);
  }

  async function aiListModels(key) {
    let res;
    try {
      res = await fetch(AI_ENDPOINT.replace("/models/", "/models") + "?pageSize=200", { method: "GET", headers: { Accept: "application/json", "x-goog-api-key": key } });
    } catch (e) {
      throw new Error("مفيش اتصال بالنت، أو المتصفح منع الطلب. اتأكد من النت وجرب تاني.");
    }
    if (!res.ok) {
      const body = await res.text().catch(function () { return ""; });
      const detail = aiErrorDetail(body);
      const hay = (detail + " " + body).toLowerCase();
      if (res.status === 400 && /api key|api_key_invalid|invalid/.test(hay)) throw new Error("المفتاح مش صح");
      if (res.status === 401 || res.status === 403) throw new Error("المفتاح مرفوض من جوجل");
      if (res.status === 429) throw new Error("خلصت حصة المفتاح (429)");
      throw new Error("مقدرتش أجيب قايمة الموديلات (" + res.status + ")");
    }
    const data = await res.json().catch(function () { return null; });
    return ((data && data.models) || [])
      .filter(function (m) {
        const methods = m.supportedGenerationMethods || m.supported_generation_methods || [];
        return methods.indexOf("generateContent") >= 0 && aiLooksUsable(m.name);
      })
      .map(function (m) { return aiModelId(m.name); })
      .sort(function (a, b) { return aiModelScore(b) - aiModelScore(a); });
  }

  function aiLocalCandidates() {
    const out = [];
    function push(id) { const c = aiModelId(id).trim(); if (c && out.indexOf(c) < 0) out.push(c); }
    push(AI_MODELS[0]);
    let cached = "";
    try { cached = localStorage.getItem(AI_MODEL_STORE) || ""; } catch (e) {}
    if (cached) push(cached);
    AI_MODELS.slice(1).forEach(push);
    return out;
  }

  async function aiGenerate(key, model, parts, prompt, schema) {
    let res;
    try {
      res = await fetch(AI_ENDPOINT + model + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }].concat(parts) }],
          generationConfig: schema
            ? { temperature: 0, response_mime_type: "application/json", response_schema: schema }
            : { temperature: 0.4 }
        })
      });
    } catch (e) {
      throw new Error("مفيش اتصال بالنت، أو المتصفح منع الطلب.");
    }
    if (res.ok) {
      const data = await res.json().catch(function () { return null; });
      const text = aiTextFrom(data);
      if (!text) throw new Error("جوجل رجّعت رد فاضي. جرب تاني.");
      if (!schema) return { __text: text };
      let out = null;
      try { out = JSON.parse(text); } catch (e) {
        const m = text.match(/\{[\s\S]*\}/);
        if (m) { try { out = JSON.parse(m[0]); } catch (e2) { out = null; } }
      }
      if (!out) throw new Error("الرد اللي رجع من جوجل مش مفهوم. جرب تاني.");
      return out;
    }
    const body = await res.text().catch(function () { return ""; });
    const detail = aiErrorDetail(body);
    const hay = (detail + " " + body).toLowerCase();
    if (res.status === 404 || /not found|not supported|unsupported model/.test(hay)) {
      const e = new Error("model-missing"); e.modelMissing = true; throw e;
    }
    if (res.status === 400 && /api key|api_key_invalid|invalid api key/.test(hay)) throw new Error("المفتاح مش صح");
    if (res.status === 401 || res.status === 403) throw new Error("المفتاح مرفوض من جوجل");
    if (res.status === 429) throw new Error("خلصت حصة المفتاح (429)");
    if (res.status === 400) throw new Error("جوجل رفضت الطلب (٤٠٠)" + (detail ? ": " + detail.slice(0, 120) : ""));
    if (res.status >= 500) throw new Error("سيرفر جوجل مش متاح دلوقتي (" + res.status + ")");
    throw new Error("جوجل رفضت الطلب (" + res.status + ")");
  }

  async function aiAskOneKey(key, parts, prompt, schema) {
    const tried = [];
    async function attempt(models) {
      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        if (tried.indexOf(model) >= 0) continue;
        tried.push(model);
        try {
          const out = await aiGenerate(key, model, parts, prompt, schema);
          try { localStorage.setItem(AI_MODEL_STORE, model); } catch (e) {}
          return out;
        } catch (err) {
          if (err && err.modelMissing) continue;
          throw err;
        }
      }
      return null;
    }
    const first = await attempt(aiLocalCandidates());
    if (first) return first;
    let listed = [];
    try { listed = await aiListModels(key); } catch (err) {
      if (err && /المفتاح|حصة/.test(err.message || "")) throw err;
    }
    const second = await attempt(listed);
    if (second) return second;
    throw new Error("مفيش موديل متاح (جرّبت: " + tried.join(", ") + ")");
  }

  async function aiAskAllKeys(parts, prompt, schema) {
    const keys = aiKeys();
    if (!keys.length) throw new Error("مفيش مفتاح محفوظ. حط مفتاح Gemini الأول من زرار «مفتاح Gemini».");
    const fails = [];
    const ordered = keys.slice().sort(function (a, b) {
      if (a.id === aiActiveId()) return -1;
      if (b.id === aiActiveId()) return 1;
      return 0;
    });
    for (let i = 0; i < ordered.length; i++) {
      const entry = ordered[i];
      const label = aiKeyLabel(entry, keys.indexOf(entry));
      aiSetStatus("aiStatus", "بقرا الملفات… (" + label + ")", false);
      try {
        const out = await aiAskOneKey(entry.key, parts, prompt, schema);
        aiSetActive(entry.id);
        aiRenderKeyList();
        return out;
      } catch (err) {
        const msg = (err && err.message) || "خطأ";
        if (/مفيش موديل متاح/.test(msg) || /فلتر|رد فاضي|مش مفهوم|مفيش اتصال/.test(msg)) throw err;
        fails.push(label + ": " + msg);
      }
    }
    throw new Error("كل المفاتيح فشلت:\n" + fails.join("\n"));
  }

  async function aiReadFiles() {
    const keys = aiKeys();
    if (!keys.length) { aiSetStatus("aiStatus", "مفيش مفتاح محفوظ. حط مفتاح Gemini الأول.", true); return; }
    const pasted = (document.getElementById("aiText") && document.getElementById("aiText").value || "").trim();
    if (!aiFiles.length && !pasted) { aiSetStatus("aiStatus", "اختار ملف أو صورة الأول، أو الزق الكلام.", true); return; }
    const btn = document.getElementById("aiReadBtn");
    if (btn) btn.disabled = true;
    aiSetStatus("aiStatus", "بجهّز الملفات…", false);
    try {
      const parts = [];
      let inlineBytes = 0;
      for (let i = 0; i < aiFiles.length; i++) {
        const f = aiFiles[i].file;
        aiSetStatus("aiStatus", "بجهّز «" + f.name + "»…", false);
        const chunks = await aiFileParts(f);
        parts.push({ text: "ملف: " + f.name });
        for (let c = 0; c < chunks.length; c++) {
          const chunk = chunks[c];
          if (chunk.kind === "inline") {
            inlineBytes += Math.round((chunk.inline_data.data.length * 3) / 4);
            if (inlineBytes > AI_MAX_INLINE) {
              throw new Error("الملفات كبيرة أوي على طلب واحد (أكتر من ١٨ ميجا). شيل ملف كبير وارفع تاني — آخر ملف عدّى الحد: «" + f.name + "».");
            }
            parts.push({ inline_data: chunk.inline_data });
          } else {
            parts.push({ text: chunk.text });
          }
        }
      }
      if (pasted) parts.push({ text: "كلام مكتوب من المستخدم:\n" + pasted.slice(0, 20000) });
      const data = await aiAskAllKeys(parts, aiPromptText(), aiSchema());
      const parsed = aiToParsed(data);
      if (!parsed.rows.length && !parsed.errors.length) {
        aiSetStatus("aiStatus", "مقدرتش أطلّع مواد من اللي بعتّه. جرب ملف أوضح، أو استخدم اللصق.", true);
        return;
      }
      aiSetStatus("aiStatus", "", false);
      renderImportPreview(parsed);
      const box = document.getElementById("importPreview");
      if (box && box.scrollIntoView) box.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch (err) {
      aiSetStatus("aiStatus", (err && err.message) ? err.message : "حصلت مشكلة. جرب تاني.", true);
    } finally {
      updateAiUi();
    }
  }

  function aiPromptText() {
    return "الملفات دي فيها معلومات عن ترم دراسي: قايمة مواد، جدول امتحانات نهائي، جدول ميدتيرم، وصور/سكرين شوت لمحاضرات لسه عليه. " +
      "استخرج صورة واحدة كاملة للترم: لكل مادة اسمها زي ما هي مكتوبة، وتاريخ امتحانها النهائي بصيغة YYYY-MM-DD، والوحدات أو المحاضرات بتاعتها بساعاتها لو مذكورة. " +
      "لو المادة متكررة في أكتر من ملف، اجمعها في مادة واحدة. " +
      "مهم جدًا: أي تاريخ أو عدد وحدات مش موجود في الملفات، سيبه فاضي وحطه في notes وقل مش موجود — متخترعش ولا تخمّن تاريخ. " +
      "لو السنة مش مكتوبة، خد السنة اللي تخلي التاريخ في المستقبل القريب. " +
      "لو الملفات مفيهاش مواد خالص، رجّع subjects فاضية.";
  }

  function aiSchema() {
    return {
      type: "object",
      properties: {
        subjects: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              exam_date: { type: "string", description: "YYYY-MM-DD أو فاضي لو مش موجود" },
              units: {
                type: "array",
                items: {
                  type: "object",
                  properties: { name: { type: "string" }, hours: { type: "number" } },
                  required: ["name", "hours"]
                }
              }
            },
            required: ["name"]
          }
        },
        notes: { type: "array", items: { type: "string" } }
      },
      required: ["subjects"]
    };
  }

  (function aiWiring() {
    const fileInput = document.getElementById("aiFiles");
    const readBtn = document.getElementById("aiReadBtn");
    const keyInput = document.getElementById("aiKey");
    const saveBtn = document.getElementById("aiSaveKey");
    const clearBtn = document.getElementById("aiClearKey");
    const toggle = document.getElementById("aiKeyToggle");
    const panel = document.getElementById("aiKeyPanel");
    const textArea = document.getElementById("aiText");
    if (!fileInput || !readBtn || !keyInput) return;

    function aiAddFiles(list) {
      Array.prototype.slice.call(list || []).forEach(function (file) {
        const dup = aiFiles.some(function (f) { return f.file.name === file.name && f.file.size === file.size; });
        if (!dup) aiFiles.push({ file: file });
      });
      aiRenderFileList();
      updateAiUi();
    }

    fileInput.addEventListener("change", function (e) {
      const picked = Array.prototype.slice.call(e.target.files || []);
      e.target.value = "";
      aiAddFiles(picked);
    });

    const dropZone = document.getElementById("aiDrop");
    if (dropZone) {
      ["dragenter", "dragover"].forEach(function (ev) {
        dropZone.addEventListener(ev, function (e) { e.preventDefault(); dropZone.classList.add("is-drag"); });
      });
      ["dragleave", "dragend"].forEach(function (ev) {
        dropZone.addEventListener(ev, function () { dropZone.classList.remove("is-drag"); });
      });
      dropZone.addEventListener("drop", function (e) {
        e.preventDefault();
        dropZone.classList.remove("is-drag");
        const dropped = e.dataTransfer && e.dataTransfer.files;
        if (dropped && dropped.length) aiAddFiles(dropped);
      });
    }

    if (saveBtn) saveBtn.addEventListener("click", function () {
      const value = String(keyInput.value || "").trim();
      if (!value) { aiSetStatus("aiStatus", "اكتب المفتاح الأول.", true); return; }
      if (value.length < 20) { aiSetStatus("aiStatus", "المفتاح ده قصير أوي. اتأكد إنك ناسخه كامل.", true); return; }
      const list = aiKeys();
      const exists = list.some(function (k) { return k.key === value; });
      if (!exists) list.push({ id: "k" + Date.now().toString(36), key: value });
      aiSaveKeys(list);
      keyInput.value = "";
      aiSetStatus("aiStatus", "المفتاح اتحفظ على الجهاز ده.", false);
      if (panel) panel.hidden = true;
      updateAiUi();
    });

    if (clearBtn) clearBtn.addEventListener("click", function () {
      aiSaveKeys([]);
      aiSetActive("");
      keyInput.value = "";
      aiSetStatus("aiStatus", "المفاتيح اتشالت من الجهاز.", false);
      updateAiUi();
    });

    if (toggle) toggle.addEventListener("click", function () {
      if (panel) panel.hidden = !panel.hidden;
    });

    if (textArea) textArea.addEventListener("input", updateAiUi);
    readBtn.addEventListener("click", aiReadFiles);
    aiRenderKeyList();
    updateAiUi();
  })();

  /* ===== المساعد: شات عربي + تسجيل صوتي (بيستخدم نفس المفاتيح) ===== */
  let chatTurns = [];
  let chatFiles = [];
  let chatBusy = false;
  let micRecorder = null;
  let micChunks = [];

  const CHAT_ACTION_SCHEMA = {
    type: "object",
    properties: {
      reply: { type: "string" },
      action: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["none", "add_subject", "remove_subject", "set_exam_date", "set_start_date"] },
          subject: { type: "string" },
          exam_date: { type: "string" },
          units: { type: "number" },
          start_date: { type: "string" }
        },
        required: ["type"]
      }
    },
    required: ["reply", "action"]
  };

  function chatActionText(action) {
    if (!action || action.type === "none") return "";
    if (action.type === "add_subject") return "هزوّد مادة «" + action.subject + "» امتحانها " + action.exam_date + (action.units ? " بـ" + toArDigits(action.units) + " وحدات" : "");
    if (action.type === "remove_subject") return "هشيل مادة «" + action.subject + "» من الخطة";
    if (action.type === "set_exam_date") return "هغيّر تاريخ امتحان «" + action.subject + "» لـ " + action.exam_date;
    if (action.type === "set_start_date") return "هخلّي بداية الخطة " + action.start_date;
    return "";
  }

  function chatApplyAction(action) {
    if (!action || action.type === "none") return false;
    setupDraft = (function () {
      const saved = unstore(SETUP_KEY);
      return saved && saved.subjects ? saved : defaultSetup();
    })();
    if (action.type === "add_subject") {
      const name = String(action.subject || "").trim();
      const date = aiNormalizeDate(action.exam_date);
      if (!name || !date) throw new Error("ناقص اسم المادة أو تاريخها.");
      const exists = setupDraft.subjects.some(function (s) { return String(s.name || "").trim() === name; });
      if (exists) throw new Error("المادة دي موجودة في الخطة بالفعل.");
      const n = Math.max(1, Math.min(12, Number(action.units) || 4));
      const units = [];
      for (let i = 1; i <= n; i++) units.push({ name: "محاضرة " + i, hours: 1, hard: false });
      setupDraft.subjects.push({ name: name, examDate: date, units: units });
    } else if (action.type === "remove_subject") {
      const name = String(action.subject || "").trim();
      const before = setupDraft.subjects.length;
      setupDraft.subjects = setupDraft.subjects.filter(function (s) { return String(s.name || "").trim() !== name; });
      if (setupDraft.subjects.length === before) throw new Error("مفيش مادة بالاسم ده في الخطة.");
      if (!setupDraft.subjects.length) setupDraft.subjects = defaultSetup().subjects;
    } else if (action.type === "set_exam_date") {
      const name = String(action.subject || "").trim();
      const date = aiNormalizeDate(action.exam_date);
      if (!date) throw new Error("التاريخ مش واضح.");
      const s = setupDraft.subjects.filter(function (x) { return String(x.name || "").trim() === name; })[0];
      if (!s) throw new Error("مفيش مادة بالاسم ده في الخطة.");
      s.examDate = date;
    } else if (action.type === "set_start_date") {
      const date = aiNormalizeDate(action.start_date);
      if (!date) throw new Error("التاريخ مش واضح.");
      setupDraft.startDate = date;
    } else {
      throw new Error("طلب غير معروف.");
    }
    saveSetupDraft();
    renderSetupScreen();
    const ok = generateFromDraft();
    return ok !== false;
  }

  function chatRender() {
    const log = document.getElementById("chatLog");
    if (!log) return;
    if (!chatTurns.length) {
      log.innerHTML = '<div class="chat-empty">مفيش رسايل لسه. اسأل عن أي حاجة في خطتك.</div>';
      return;
    }
    log.innerHTML = chatTurns.map(function (t) {
      const heard = t.heard ? '<div class="chat-heard">فهمت إنك بتقول: ' + esc(t.heard) + "</div>" : "";
      if (t.role === "proposal") {
        return heard + '<div class="chat-proposal"><div class="chat-msg from-ai">' + esc(t.text || "") + "</div>" +
          '<div class="chat-diff">' + esc(chatActionText(t.action)) + "</div>" +
          '<div class="chat-proposal-actions"><button type="button" class="btn btn-primary chat-apply" data-turn="' + t.id + '">طبّق التعديل</button>' +
          '<button type="button" class="btn btn-ghost chat-drop" data-turn="' + t.id + '">إلغاء</button></div></div>';
      }
      return heard + '<div class="chat-msg ' + (t.role === "user" ? "from-user" : "from-ai") + '">' +
        (t.audio ? '<span class="chat-audio">تسجيل صوتي</span>' : "") +
        esc(t.text || "") + "</div>";
    }).join("");
    Array.prototype.forEach.call(log.querySelectorAll(".chat-apply"), function (btn) {
      btn.addEventListener("click", function () {
        const turn = chatTurns.filter(function (t) { return String(t.id) === btn.getAttribute("data-turn"); })[0];
        if (!turn) return;
        try {
          const ok = chatApplyAction(turn.action);
          turn.applied = true;
          turn.role = "model";
          turn.text = (turn.text ? turn.text + "\n\n" : "") + (ok ? "تم ✅ الخطة اتعدلت." : "الخطة اتعدلت بس فيه تحذيرات، بص على الإعداد.");
          chatStatus("", false);
        } catch (err) {
          chatStatus((err && err.message) || "مقدرتش أطبق التعديل.", true);
        }
        chatRender();
      });
    });
    Array.prototype.forEach.call(log.querySelectorAll(".chat-drop"), function (btn) {
      btn.addEventListener("click", function () {
        chatTurns = chatTurns.filter(function (t) { return String(t.id) !== btn.getAttribute("data-turn"); });
        chatRender();
      });
    });
    log.scrollTop = log.scrollHeight;
  }

  function chatStatus(text, isError) {
    const el = document.getElementById("chatStatus");
    if (!el) return;
    el.className = "chat-status ai-status" + (text ? " is-shown" : "") + (isError ? " is-error" : "");
    el.textContent = text || "";
  }

  function planSubjects() {
    try {
      if (typeof SUBJECTS !== "undefined" && Array.isArray(SUBJECTS)) return SUBJECTS;
      if (typeof DATA !== "undefined" && DATA && Array.isArray(DATA.SUBJECTS)) return DATA.SUBJECTS;
    } catch (e) {}
    return [];
  }

  function chatPlanContext() {
    const today = getTodayIso();
    const days = (typeof SCHEDULE !== "undefined" ? SCHEDULE : []).filter(function (d) { return d.date >= today; }).slice(0, 10);
    const units = {};
    planSubjects().forEach(function (s) {
      (s.units || []).forEach(function (u) { units[u.id] = s.name + " - " + u.name; });
    });
    const lines = days.map(function (d) {
      const items = (d.items || []).map(function (it) { return (units[it.u] || it.u) + " (" + it.h + "س)"; });
      const bits = [];
      if (d.exam) bits.push("امتحان: " + ((planSubjects().filter(function (s) { return s.id === d.exam; })[0] || {}).name || d.exam));
      if (d.task) bits.push(d.task);
      if (items.length) bits.push(items.join("، "));
      return d.date + " (" + d.day + "): " + (bits.join(" · ") || "يوم فاضي") + (d.hours ? " — " + d.hours + " ساعات" : "");
    });
    const exams = planSubjects().filter(function (s) { return s.examDate; })
      .map(function (s) { return s.name + ": " + s.examDate; });
    return "خطة أحمد الحالية (تبدأ " + ((typeof SCHEDULE !== "undefined" && SCHEDULE[0]) ? SCHEDULE[0].date : "") + "):\n" +
      lines.join("\n") + "\nالامتحانات: " + exams.join("، ");
  }

  function chatPrompt(userText, wantJson) {
    const history = chatTurns.slice(-8).map(function (t) {
      return (t.role === "user" ? "أنا: " : "المساعد: ") + (t.text || (t.audio ? "[تسجيل صوتي]" : ""));
    }).join("\n");
    return "إنت مساعد مصري بيتكلم عامية مصرية بسيطة وودودة مع أحمد. " +
      "إنت مساعد عام: أي حاجة يجيبها — سؤال، فكرة، قلق، كلام عابر — اتكلم فيها عادي وساعده. " +
      "عمرك ما ترفض رسالة عادية بكلام زي «ده مش من اختصاصي» أو «مش مجال شغلي»؛ ده ممنوع تمامًا. " +
      "تنظيم خطته الدراسية جزء من شغلك، مش الشغل كله: لما يبعتلك مواد أو جداول أو يطلب تعديل، نظّمها. " +
      "لو بعتلك مرفق (صورة أو تسجيل أو ملف) متفترضش إنه جدول امتحانات: بص عليه الأول وقول بلغتك هو فيه إيه. " +
      "ولو مكنش فيه مواد ولا تواريخ، رد على اللي فيه عادي (مثلاً «سمعتك بتقول…» أو «الصورة دي فيها كذا») من غير أي كلام عن الاستيراد أو إنك مش لاقي مواد. " +
      "الاقتراح بتاع تعديل الخطة بيتبعت بس لما يكون فيه فعلاً مواد أو مواعيد تستاهل. " +
      "ولو سأل عن خطته أو أسبوعه استخدم الخطة اللي تحت كمرجع، ومتخترعش مواعيد مش موجودة فيها. " +
      "حدودك الوحيدة: متغيّرش خطة دكتوره أو جرعاته أو مكمّلاته، ومتخترعش حقائق طبية أو قانونية — لو السؤال طبي أو قانوني قول إنه يسأل مختص. " +
      "خليك قصير وبأسلوبه، سطرين تلاتة مش مقال.\n" +
      "لو طلب منك تغيير في الخطة، متعملوش بنفسك: رجّع في reply سطر قصير بتقول هتعمل إيه، وفي action التغيير المطلوب. " +
      "أنواع action المسموحة: add_subject (subject + exam_date + units)، remove_subject (subject)، set_exam_date (subject + exam_date)، set_start_date (start_date). " +
      "لو مش طلب تغيير، خلي action.type = none. متخترعش تواريخ.\n\n" +
      chatPlanContext() + "\n\n" +
      (history ? "المحادثة السابقة:\n" + history + "\n\n" : "") +
      (wantJson
        ? "ده تسجيل صوتي من أحمد. اكتب في understood اللي فهمته منه بالعامية في سطر قصير، وفي answer ردك عليه.\n"
        : "") +
      "رسالة أحمد دلوقتي: " + (userText || "تسجيل صوتي (اسمع اللي فيه ورد)");
  }

  function chatToWav(arrayBuffer) {
    return new Promise(function (resolve, reject) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) { reject(new Error("المتصفح مش قادر يقرا التسجيل.")); return; }
      const ctx = new Ctx();
      ctx.decodeAudioData(arrayBuffer.slice(0), function (buf) {
        try {
          const target = 16000;
          const ch = buf.getChannelData(0);
          const ratio = buf.sampleRate / target;
          const len = Math.floor(ch.length / ratio);
          const out = new Int16Array(len);
          for (let i = 0; i < len; i++) {
            const s = Math.max(-1, Math.min(1, ch[Math.floor(i * ratio)] || 0));
            out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          const header = new ArrayBuffer(44);
          const view = new DataView(header);
          function str(off, s) { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); }
          str(0, "RIFF"); view.setUint32(4, 36 + out.length * 2, true); str(8, "WAVE");
          str(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
          view.setUint32(24, target, true); view.setUint32(28, target * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
          str(36, "data"); view.setUint32(40, out.length * 2, true);
          const bytes = new Uint8Array(header.byteLength + out.length * 2);
          bytes.set(new Uint8Array(header), 0);
          bytes.set(new Uint8Array(out.buffer), 44);
          let bin = "";
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          ctx.close();
          resolve(btoa(bin));
        } catch (e) { reject(new Error("مقدرتش أجهّز التسجيل.")); }
      }, function () { reject(new Error("مقدرتش أقرا التسجيل ده.")); });
    });
  }

  async function chatSend(text, audioB64) {
    if (chatBusy) return;
    if (!aiKeys().length) { chatStatus("مفيش مفتاح محفوظ. روح للإعداد وحط مفتاح Gemini الأول.", true); return; }
    const userText = String(text || "").trim();
    const pendingFiles = chatFiles.slice();
    if (!userText && !audioB64 && !pendingFiles.length) { chatStatus("اكتب سؤالك أو سجّل أو ارفق ملف الأول.", true); return; }
    chatBusy = true;
    chatStatus("بفكر…", false);
    chatTurns.push({ role: "user", text: userText || (pendingFiles.length ? "[" + pendingFiles.map(function (f) { return f.name; }).join("، ") + "]" : ""), audio: !!audioB64 });
    chatRender();
    const parts = [];
    if (audioB64) parts.push({ inline_data: { mime_type: "audio/wav", data: audioB64 } });
    for (let fi = 0; fi < pendingFiles.length; fi++) {
      const f = pendingFiles[fi];
      const chunks = await aiFileParts(f);
      parts.push({ text: "مرفق: " + f.name });
      for (let ci = 0; ci < chunks.length; ci++) {
        parts.push(chunks[ci].kind === "inline" ? { inline_data: chunks[ci].inline_data } : { text: chunks[ci].text });
      }
    }
    chatFiles = [];
    chatChipsRender();
    parts.push({ text: userText || "شوف المرفق ده ورد عليه." });
    try {
      let answer = "", heard = "";
      if (audioB64) {
        const out = await aiAskAllKeys(parts, chatPrompt(userText, true), {
          type: "object",
          properties: { understood: { type: "string" }, answer: { type: "string" } },
          required: ["understood", "answer"]
        });
        heard = String((out && out.understood) || "").trim();
        answer = String((out && out.answer) || "").trim();
        if (heard) chatTurns[chatTurns.length - 1].heard = heard;
      } else {
        const out = await aiAskAllKeys(parts, chatPrompt(userText), CHAT_ACTION_SCHEMA);
        answer = String((out && out.reply) || "").trim();
        const act = out && out.action;
        if (act && act.type && act.type !== "none") {
          chatTurns.push({ id: Date.now(), role: "proposal", text: answer, action: act });
          chatStatus("", false);
          chatRender();
          return;
        }
      }
      if (!answer) throw new Error("مفيش رد واضح من جوجل. جرب تاني.");
      chatTurns.push({ role: "model", text: answer });
      chatStatus("", false);
    } catch (err) {
      chatStatus((err && err.message) ? err.message : "حصلت مشكلة. جرب تاني.", true);
      chatTurns.pop();
    } finally {
      chatBusy = false;
      chatRender();
    }
  }

  function chatChipsRender() {
    const box = document.getElementById("chatChips");
    if (!box) return;
    box.innerHTML = chatFiles.map(function (f, i) {
      return '<span class="chat-chip">' + esc(f.name) + ' <button type="button" class="chip-x" data-i="' + i + '">×</button></span>';
    }).join("");
    Array.prototype.forEach.call(box.querySelectorAll(".chip-x"), function (b) {
      b.addEventListener("click", function () {
        chatFiles.splice(Number(b.getAttribute("data-i")), 1);
        chatChipsRender();
      });
    });
  }

  (function chatWiring() {
    const sendBtn = document.getElementById("chatSendBtn");
    const micBtn = document.getElementById("chatMicBtn");
    const input = document.getElementById("chatText");
    const clearBtn = document.getElementById("chatClearBtn");
    if (!sendBtn || !micBtn || !input) return;

    const fileInput = document.getElementById("chatFile");
    if (fileInput) fileInput.addEventListener("change", function (e) {
      const picked = Array.prototype.slice.call(e.target.files || []);
      e.target.value = "";
      picked.forEach(function (f) {
        const dup = chatFiles.some(function (x) { return x.name === f.name && x.size === f.size; });
        if (!dup) chatFiles.push(f);
      });
      chatChipsRender();
    });

    sendBtn.addEventListener("click", function () {
      const text = input.value;
      input.value = "";
      chatSend(text, null);
    });

    clearBtn.addEventListener("click", function () {
      chatTurns = [];
      chatStatus("", false);
      chatRender();
    });

    let micTimer = 0;
    let micStart = 0;
    function micLabel(text, recording) {
      const lbl = document.getElementById("chatMicLabel");
      if (lbl) lbl.textContent = text;
      micBtn.classList.toggle("is-recording", !!recording);
    }
    function micStopTimer() {
      if (micTimer) { clearInterval(micTimer); micTimer = 0; }
      const t = document.getElementById("chatTimer");
      if (t) { t.hidden = true; t.textContent = "0:00"; }
    }

    micBtn.addEventListener("click", function () {
      if (micRecorder && micRecorder.state === "recording") {
        micBtn.disabled = true;
        micLabel("بجهّز التسجيل…", false);
        micRecorder.stop();
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
        micLabel("المتصفح ده مش بيدعم التسجيل — اكتب سؤالك", false);
        chatStatus("المتصفح ده مش بيدعم التسجيل. اكتب سؤالك بالكلام عادي.", true);
        return;
      }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        try {
          micChunks = [];
          micRecorder = new MediaRecorder(stream);
          micRecorder.ondataavailable = function (e) { if (e.data && e.data.size) micChunks.push(e.data); };
          micRecorder.onstop = async function () {
            micStopTimer();
            micBtn.disabled = true;
            micLabel("ببعت التسجيل…", false);
            stream.getTracks().forEach(function (t) { t.stop(); });
            const blob = new Blob(micChunks, { type: micRecorder.mimeType || "audio/webm" });
            chatStatus("بجهّز التسجيل…", false);
            try {
              const wav = await chatToWav(await blob.arrayBuffer());
              chatStatus("", false);
              await chatSend("", wav);
            } catch (err) {
              chatStatus((err && err.message) || "مقدرتش أقرا التسجيل.", true);
            }
            micBtn.disabled = false;
            micLabel("دوس على المايك واحكي", false);
          };
          micRecorder.start();
          micStart = Date.now();
          micBtn.disabled = false;
          micLabel("بسجّل… دوس توقّف", true);
          chatStatus("", false);
          micStopTimer();
          const timerEl = document.getElementById("chatTimer");
          if (timerEl) { timerEl.hidden = false; timerEl.textContent = "0:00"; }
          micTimer = setInterval(function () {
            const secs = Math.floor((Date.now() - micStart) / 1000);
            const mm = Math.floor(secs / 60), ss = ("0" + (secs % 60)).slice(-2);
            if (timerEl) timerEl.textContent = mm + ":" + ss;
          }, 500);
        } catch (e) {
          micLabel("مقدرتش أبدأ التسجيل — اكتب سؤالك", false);
          chatStatus("مقدرتش أبدأ التسجيل. اكتب سؤالك بالكلام.", true);
        }
      }).catch(function () {
        micLabel("المتصفح رفض المايك — اكتب سؤالك", false);
        chatStatus("المتصفح رفض المايك. اسمح بالميكروفون من إعدادات المتصفح، أو اكتب سؤالك بالكلام.", true);
      });
    });

    chatRender();
  })();

  /* ========================================================================
     المزامنة الاختيارية مع سيرفر Node.js (server/server.js)
     ======================================================================== */
  let TOKEN = null;
  let ME = null;
  let syncTimer = 0;
  let syncMsg = "";
  let syncing = false;

  try {
    TOKEN = localStorage.getItem(TOKEN_KEY);
    ME = localStorage.getItem(USER_KEY);
  } catch (e) {}

  async function apiCall(path, method, payload) {
    const headers = { "Content-Type": "application/json" };
    if (TOKEN) headers.Authorization = "Bearer " + TOKEN;
    const res = await fetch((BACKEND.url || "") + path, {
      method: method,
      headers: headers,
      body: payload ? JSON.stringify(payload) : undefined
    });
    const json = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      const err = new Error(json.error || "حصلت مشكلة");
      err.status = res.status;
      throw err;
    }
    return json;
  }

  /* العلامات بتتزامن بالوقت: الأحدث بيكسب، فالحذف بيفضل محذوف */
  function toPrefixed(s) {
    const on = {}, at = {};
    Object.keys(s.ticks || {}).forEach(function (k) { if (s.ticks[k]) on["t:" + k] = true; });
    Object.keys(s.doneUnits || {}).forEach(function (k) { if (s.doneUnits[k]) on["d:" + k] = true; });
    Object.keys(s.markAt || {}).forEach(function (k) { const v = Number(s.markAt[k]); if (v) at[k] = v; });
    return { on: on, at: at };
  }
  function fromPrefixed(on, at) {
    const ticks = {}, doneUnits = {}, markAt = {};
    Object.keys(on).forEach(function (k) {
      if (k.slice(0, 2) === "t:") ticks[k.slice(2)] = true;
      else if (k.slice(0, 2) === "d:") doneUnits[k.slice(2)] = true;
    });
    Object.keys(at).forEach(function (k) { markAt[k] = at[k]; });
    return { ticks: ticks, doneUnits: doneUnits, markAt: markAt };
  }
  function mergeOnAt(a, b) {
    const on = {}, at = {};
    const keys = {};
    [a.on, a.at, b.on, b.at].forEach(function (m) { Object.keys(m).forEach(function (k) { keys[k] = true; }); });
    Object.keys(keys).forEach(function (k) {
      const av = Boolean(a.on[k]), bv = Boolean(b.on[k]);
      const at1 = a.at[k] || 0, at2 = b.at[k] || 0;
      let v;
      if (av === bv) v = av;
      else if (at1 === at2) v = av || bv;
      else v = at1 > at2 ? av : bv;
      if (v) on[k] = true;
      const t = Math.max(at1, at2);
      if (t) at[k] = t;
    });
    return { on: on, at: at };
  }

  function mergeStateInto(local, remote) {
    const merged = mergeOnAt(toPrefixed(local), toPrefixed(remote));
    const marks = fromPrefixed(merged.on, merged.at);
    const have = {};
    const sessions = local.sessions.slice();
    local.sessions.forEach(function (x) { have[x.id || (x.at + "_" + x.unit)] = true; });
    (remote.sessions || []).forEach(function (x) {
      const id = x.id || (x.at + "_" + x.unit);
      if (!have[id]) { sessions.push(x); have[id] = true; }
    });
    sessions.sort(function (x, y) { return x.at < y.at ? -1 : 1; });
    return {
      v: 2,
      sessions: sessions,
      ticks: marks.ticks,
      doneUnits: marks.doneUnits,
      markAt: marks.markAt,
      prefs: Object.assign({}, remote.prefs || {}, local.prefs)
    };
  }

  async function syncNow() {
    if (!BACKEND.enabled || !TOKEN || syncing) return;
    syncing = true;
    try {
      const out = await apiCall("/api/sync", "POST", {
        ticks: state.ticks,
        doneUnits: state.doneUnits,
        markAt: state.markAt,
        sessions: state.sessions,
        prefs: state.prefs
      });
      state = mergeStateInto(state, out);
      saveState(true);
      syncMsg = "";
    } catch (e) {
      if (e.status === 401) {
        TOKEN = null; ME = null;
        try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); } catch (x) {}
        syncMsg = "سجّل دخول تاني";
      } else {
        syncMsg = e.message === "Failed to fetch" ? "السيرفر مش متاح دلوقتي" : e.message;
      }
    }
    syncing = false;
    if (currentScreen === "progress") renderProgressScreen();
    if (currentScreen === "focus") renderFocusScreen();
  }

  function backendDirty() {
    if (!BACKEND.enabled || !TOKEN) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 1200);
  }

  function logout() {
    TOKEN = null; ME = null; syncMsg = "";
    try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); } catch (e) {}
    renderSyncCard();
  }

  function renderSyncCard() {
    const card = document.getElementById("backendSyncCard");
    if (!card) return;
    if (!BACKEND.enabled) { card.style.display = "none"; return; }
    card.style.display = "block";
    if (TOKEN) {
      card.innerHTML =
        '<div class="card-head" style="margin-bottom:0;">' +
          '<span class="card-title">متزامن ✓ <span class="meta">(' + esc(ME || "") + ")</span></span>" +
          '<button type="button" class="btn btn-soft" id="btnSyncLogout">اخرج</button>' +
        "</div>" +
        (syncMsg ? '<div class="sync-msg">' + esc(syncMsg) + "</div>" : "");
      document.getElementById("btnSyncLogout").addEventListener("click", logout);
    } else {
      card.innerHTML =
        '<div class="card-head" style="margin-bottom:0;">' +
          '<span class="card-title">مش متزامن</span>' +
          '<button type="button" class="btn btn-soft" id="btnOpenLogin">سجّل دخول</button>' +
        "</div>" +
        (syncMsg ? '<div class="sync-msg">' + esc(syncMsg) + "</div>" : "");
      document.getElementById("btnOpenLogin").addEventListener("click", function () { showScreen("login"); });
    }
  }

  /* ========================================================================
     شاشة الدخول
     ======================================================================== */
  async function authGo(kind) {
    const uEl = document.getElementById("loginUser");
    const pEl = document.getElementById("loginPass");
    const msgEl = document.getElementById("loginMsg");
    const username = (uEl.value || "").trim();
    const password = pEl.value || "";
    if (!username || password.length < 8) {
      msgEl.textContent = "اسم المستخدم مطلوب، وكلمة السر ٨ حروف على الأقل.";
      return;
    }
    msgEl.textContent = "بنحاول...";
    try {
      const out = await apiCall("/api/" + kind, "POST", { username: username, password: password });
      TOKEN = out.token;
      ME = out.username;
      try { localStorage.setItem(TOKEN_KEY, TOKEN); localStorage.setItem(USER_KEY, ME); } catch (e) {}
      msgEl.textContent = "";
      pEl.value = "";
      await syncNow();
      showScreen("focus");
    } catch (e) {
      msgEl.textContent = e.message === "Failed to fetch" ? "السيرفر مش متاح دلوقتي، جرّب بعد شوية أو ابدأ من غير حساب." : e.message;
    }
  }

  document.getElementById("loginBtn").addEventListener("click", function () { authGo("login"); });
  const loginForm = document.getElementById("loginForm");
  if (loginForm) loginForm.addEventListener("submit", function (e) { e.preventDefault(); authGo("login"); });
  document.getElementById("registerBtn").addEventListener("click", function () { authGo("register"); });
  document.getElementById("skipLoginBtn").addEventListener("click", function () { showScreen("focus"); });
  document.getElementById("loginPass").addEventListener("keydown", function (e) {
    if (e.key === "Enter") authGo("login");
  });

  /* ========================================================================
     استوديو المشاهد: رفع كليب من الموبايل وتخزينه على الجهاز
     ======================================================================== */
  const MEDIA_DB = "study-journey-media";
  const localVideos = {};

  function mediaDB() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error("no-idb"));
      const req = indexedDB.open(MEDIA_DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore("videos"); };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
  }
  function mediaTx(mode, fn) {
    return mediaDB().then(function (db) {
      return new Promise(function (res, rej) {
        const tx = db.transaction("videos", mode);
        const store = tx.objectStore("videos");
        const r = fn(store);
        tx.oncomplete = function () { res(r && r.result); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  async function loadLocalVideos() {
    try {
      const db = await mediaDB();
      const keys = await new Promise(function (res, rej) {
        const r = db.transaction("videos", "readonly").objectStore("videos").getAllKeys();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
      });
      for (let i = 0; i < keys.length; i++) {
        const rec = await mediaTx("readonly", function (st) { return st.get(keys[i]); });
        if (rec && rec.blob) localVideos[keys[i]] = { url: URL.createObjectURL(rec.blob), name: rec.name || "كليب مرفوع", size: rec.blob.size };
      }
    } catch (e) {}
  }

  function studioMsg(text, isError) {
    const el = document.getElementById("studioMsg");
    if (!el) return;
    if (!text) { el.className = "setup-msg"; el.textContent = ""; return; }
    el.className = "setup-msg is-shown" + (isError ? " is-error" : "");
    el.textContent = text;
  }

  function renderStudioScreen() {
    const box = document.getElementById("studioList");
    box.innerHTML = "";
    SCENES.forEach(function (sc) {
      const local = localVideos[sc.id];
      const row = document.createElement("div");
      row.className = "studio-row";
      row.innerHTML =
        '<div class="studio-thumb" style="background-image:url(\'' + esc((local && local.poster) || sc.poster) + '\')"></div>' +
        '<div class="studio-info">' +
          '<div class="studio-name">' + esc(sc.name) + "</div>" +
          '<div class="studio-state">' + (local
            ? "كليب مرفوع: " + esc(local.name) + " (" + toArDigits(Math.round(local.size / 1048576 * 10) / 10) + " ميجا)"
            : "بيشتغل من ملف الموقع") + "</div>" +
          '<div class="studio-actions">' +
            '<label class="btn btn-soft">ارفع كليب<input type="file" accept="video/*" data-scene="' + sc.id + '" hidden></label>' +
            (local ? '<button type="button" class="btn btn-ghost" data-clear="' + sc.id + '">امسح</button>' : "") +
          "</div>" +
        "</div>";
      row.setAttribute("data-drop-scene", sc.id);
      box.appendChild(row);
    });
  }

  (function studioDragDrop() {
    const box = document.getElementById("studioList");
    if (!box) return;
    box.addEventListener("dragover", function (e) {
      const row = e.target.closest("[data-drop-scene]");
      if (!row) return;
      e.preventDefault();
      row.classList.add("is-drag");
    });
    box.addEventListener("dragleave", function (e) {
      const row = e.target.closest("[data-drop-scene]");
      if (row) row.classList.remove("is-drag");
    });
    box.addEventListener("drop", function (e) {
      const row = e.target.closest("[data-drop-scene]");
      if (!row) return;
      e.preventDefault();
      row.classList.remove("is-drag");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      studioSave(row.getAttribute("data-drop-scene"), file);
    });
  })();

  const STUDIO_OK = /^video\/(mp4|webm|ogg)$/;

  function studioPosterFromFile(file) {
    return new Promise(function (resolve) {
      let url;
      try { url = URL.createObjectURL(file); } catch (e) { resolve(""); return; }
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "metadata";
      const done = function (out) { try { URL.revokeObjectURL(url); } catch (e) {} resolve(out || ""); };
      const timer = setTimeout(function () { done(""); }, 6000);
      v.onloadeddata = function () {
        try {
          v.currentTime = Math.min(1, (v.duration || 2) / 3);
        } catch (e) {}
      };
      v.onseeked = function () {
        try {
          const c = document.createElement("canvas");
          const w = v.videoWidth || 720, h = v.videoHeight || 405;
          c.width = Math.min(720, w);
          c.height = Math.round(c.width * h / w);
          c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
          clearTimeout(timer);
          done(c.toDataURL("image/jpeg", 0.8));
        } catch (e) { clearTimeout(timer); done(""); }
      };
      v.onerror = function () { clearTimeout(timer); done(""); };
      v.src = url;
    });
  }

  async function studioSave(sceneId, file) {
    if (!file || !sceneId) return;
    const typeOk = STUDIO_OK.test(String(file.type || "").toLowerCase());
    const nameOk = /\.(mp4|webm|ogg)$/i.test(file.name || "");
    if (!typeOk && !nameOk) {
      studioMsg("الملف «" + file.name + "» صيغته مش من اللي المتصفح بيشغلها. حوّله mp4 (أو webm) وارفعه تاني — من أي برنامج تحويل أو من الموبايل مباشرة.", true);
      return;
    }
    studioMsg("بنحفظ الكليب على الجهاز...", false);
    let poster = "";
    try { poster = await studioPosterFromFile(file); } catch (e) { poster = ""; }
    try {
      await mediaTx("readwrite", function (st) { return st.put({ blob: file, name: file.name, at: Date.now(), poster: poster }, sceneId); });
      if (localVideos[sceneId]) URL.revokeObjectURL(localVideos[sceneId].url);
      localVideos[sceneId] = { url: URL.createObjectURL(file), name: file.name, size: file.size, poster: poster };
      renderStudioScreen();
      studioMsg(poster ? "تم. الكليب والبوستر بتاعه اتحفظوا، وهيتشغّل في الجلسة الجاية." : "تم حفظ الكليب. المتصفح مقدرش يطلّع منه بوستر، فهيشتغل ببوستر المشهد الأصلي.", false);
    } catch (err) {
      studioMsg("المتصفح مش قادر يخزّن الفيديو ده (مساحة أو وضع خاص).", true);
    }
  }

  document.getElementById("studioList").addEventListener("change", async function (e) {
    const input = e.target;
    if (!input || input.type !== "file") return;
    const sceneId = input.getAttribute("data-scene");
    const file = input.files && input.files[0];
    if (!file || !sceneId) return;
    input.value = "";
    await studioSave(sceneId, file);
  });

  document.getElementById("studioList").addEventListener("click", async function (e) {
    const btn = e.target.closest("[data-clear]");
    if (!btn) return;
    const sceneId = btn.getAttribute("data-clear");
    try {
      await mediaTx("readwrite", function (st) { return st.delete(sceneId); });
      if (localVideos[sceneId]) URL.revokeObjectURL(localVideos[sceneId].url);
      delete localVideos[sceneId];
      renderStudioScreen();
      studioMsg("اتمسح، رجعنا لملف الموقع.", false);
    } catch (err) {
      studioMsg("مش قادر يمسح.", true);
    }
  });

  /* ========================================================================
     شيت محتوى الوحدة
     ======================================================================== */
  function openUnitSheet(unitId) {
    const info = unitIndex[unitId];
    if (!info) return;
    const c = (CONTENT && CONTENT[unitId]) || null;
    const g = (SUBJECT_GUIDE && SUBJECT_GUIDE[info.subject.id]) || null;
    const title = document.getElementById("unitSheetTitle");
    const body = document.getElementById("unitSheetBody");
    title.textContent = info.subject.name + " • " + info.unit.name;

    let html = "";
    if (c && c.topic) html += '<div class="sheet-topic">الموضوع: ' + esc(c.topic) + "</div>";
    if (c && c.goal) html += "<h4>الهدف من الجلسة</h4><p>" + esc(c.goal) + "</p>";
    if (c && c.steps && c.steps.length) {
      html += "<h4>خطوات الجلسة</h4><ul>";
      c.steps.forEach(function (x) { html += "<li>" + esc(x) + "</li>"; });
      html += "</ul>";
    }
    if (c && c.test && c.test.length) {
      html += "<h4>اختبر نفسك بعدها</h4><ul>";
      c.test.forEach(function (x) { html += "<li>" + esc(x) + "</li>"; });
      html += "</ul>";
    }
    if (c && c.fill) {
      html += '<div class="sheet-note">اسم الوحدة دي رقم بس، فالنقاط اللي فوق طريقة مذاكرة مش محتوى المحاضرة. حدّد موضوعها في <span class="mono">data.js</span> وهيظهر هنا.</div>';
    }
    if (g) {
      html += "<h4>دليل المادة</h4><p>" + esc(g.how) + "</p>";
      if (g.source) html += '<p class="sheet-meta">المصدر: ' + esc(g.source) + " • الامتحان: " + esc(g.exam) + "</p>";
    }
    if (!html) html = '<p class="sheet-meta">مفيش محتوى مسجّل للوحدة دي.</p>';
    body.innerHTML = html;
    document.getElementById("unitSheet").classList.add("is-open");
  }
  function closeUnitSheet() { document.getElementById("unitSheet").classList.remove("is-open"); }

  document.getElementById("unitGuideBtn").addEventListener("click", function () { openUnitSheet(unitSelect.value); });
  document.getElementById("unitSheetClose").addEventListener("click", closeUnitSheet);
  document.getElementById("unitSheet").addEventListener("click", function (e) {
    if (e.target.id === "unitSheet") closeUnitSheet();
  });

  /* ========================================================================
     تشغيل مبدئي
     ======================================================================== */
  applyTheme(state.prefs.theme || "neon", true);
  populateSelectors();
  loadLocalVideos();

  if (BACKEND.enabled && !TOKEN) {
    showScreen("login");
  } else {
    showScreen("focus");
    if (BACKEND.enabled && TOKEN) syncNow();
  }

})(DATA, SCHEDULE, SCENES, CONFIG, MOTIVATION_CARDS, CONTENT, SUBJECT_GUIDE);
