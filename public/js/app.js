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
    if (screenId === "setup") renderSetupScreen();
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
      '<span class="' + kindClass + '">' + u.kind + "</span>" +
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
        previewBox.innerHTML = '<div class="mini-row"><span>امتحان ' + (exSubj ? exSubj.name : "") + '</span><span class="chip chip-new">١ – ٣ العصر</span></div>';
      } else if (dayEntry.task) {
        previewBox.innerHTML = '<div class="mini-row"><span>' + esc(dayEntry.task) + '</span><span class="chip chip-muted">' + toArDigits(dayEntry.hours) + " س</span></div>";
      } else {
        (dayEntry.items || []).forEach(function (it) {
          const info = unitIndex[it.u];
          if (!info) return;
          const row = document.createElement("div");
          row.className = "mini-row";
          const partTxt = it.part ? " (" + it.part + ")" : "";
          row.innerHTML = "<span>" + info.subject.name + " • " + info.unit.name + partTxt + "</span>" +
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
        '<div style="font-size:15px; font-weight:700;' + (isDone ? " text-decoration:line-through; color:var(--ink-2);" : "") + '">' + titleText + "</div>" +
        '<div class="chip-row">' +
          '<span class="chip ' + (kindLabel === "مراجعة" ? "" : "chip-new") + '">' + kindLabel + "</span>" +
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

  function renderScheduleScreen() {
    const totalUnits = Object.keys(unitIndex).length;
    const doneCount = Object.keys(unitIndex).filter(function (uid) { return isUnitComplete(uid); }).length;
    const pct = totalUnits > 0 ? Math.round((doneCount / totalUnits) * 100) : 0;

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
      startDate: getTodayIso(),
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
      if (!saved.startDate) saved.startDate = getTodayIso();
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
    setupDraft.startDate = this.value || getTodayIso();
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

    const startIso = setup.startDate || getTodayIso();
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

    setupMsg(out.warnings.length ? out.warnings.join(" ") : "", out.warnings.length > 0);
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
        '<div class="studio-thumb" style="background-image:url(\'' + sc.poster + '\')"></div>' +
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
      box.appendChild(row);
    });
  }

  document.getElementById("studioList").addEventListener("change", async function (e) {
    const input = e.target;
    if (!input || input.type !== "file") return;
    const sceneId = input.getAttribute("data-scene");
    const file = input.files && input.files[0];
    if (!file || !sceneId) return;
    if (!/^video\//.test(file.type)) { studioMsg("الملف ده مش فيديو.", true); return; }
    studioMsg("بنحفظ الكليب على الجهاز...", false);
    try {
      await mediaTx("readwrite", function (st) { return st.put({ blob: file, name: file.name, at: Date.now() }, sceneId); });
      if (localVideos[sceneId]) URL.revokeObjectURL(localVideos[sceneId].url);
      localVideos[sceneId] = { url: URL.createObjectURL(file), name: file.name, size: file.size };
      renderStudioScreen();
      studioMsg("تم. الكليب هيتشغّل في الجلسة الجاية بدل الملف المدمج.", false);
    } catch (err) {
      studioMsg("المتصفح مش قادر يخزّن الفيديو ده (مساحة أو وضع خاص).", true);
    }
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
