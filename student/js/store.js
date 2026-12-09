/* 一番战 3.0 — 数据层与作业解析引擎（100% 兼容 v2.1 本地存储） */
(function (root) {
  "use strict";

  const mem = new Map();
  function lsGet(k) {
    try { const v = root.localStorage.getItem(k); return v !== null ? v : (mem.has(k) ? mem.get(k) : null); }
    catch (e) { return mem.has(k) ? mem.get(k) : null; }
  }
  function lsSet(k, v) {
    mem.set(k, v);
    try { root.localStorage.setItem(k, v); return true; } catch (e) { return false; }
  }
  function lsDel(k) {
    mem.delete(k);
    try { root.localStorage.removeItem(k); } catch (e) {}
  }
  function lsKeys() {
    const out = new Set(mem.keys());
    try {
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        if (k) out.add(k);
      }
    } catch (e) {}
    return Array.from(out);
  }

  function dateKey(input) {
    const d = input === undefined ? new Date() : input;
    if (typeof d === "string") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new RangeError("无效日期");
      return d;
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function shiftDate(key, delta) {
    const d = new Date(key + "T12:00:00");
    d.setDate(d.getDate() + delta);
    return dateKey(d);
  }

  function beijingNow() {
    return new Date(Date.now() + 8 * 3600000);
  }

  function formatClock(ms) {
    return new Date(ms + 8 * 3600000).toISOString().slice(11, 16);
  }

  /* ==================== 科目色彩 & 动漫剧照语义映射 ==================== */
  const SUBJECT_META = {
    "语文": { cls: "c-red", scene: "haruhi-1" },
    "数学": { cls: "c-blue", scene: "eupho-3" },
    "英语": { cls: "c-amber", scene: "keion-3" },
    "科学": { cls: "c-teal", scene: "haruhi-2" },
    "物理": { cls: "c-teal", scene: "eupho-3" },
    "化学": { cls: "c-teal", scene: "eupho-1" },
    "生物": { cls: "c-teal", scene: "haruhi-2" },
    "道德与法治": { cls: "c-violet", scene: "haruhi-3" },
    "道法": { cls: "c-violet", scene: "haruhi-3" },
    "历史": { cls: "c-violet", scene: "haruhi-3" },
    "地理": { cls: "c-teal", scene: "keion-2" },
    "政治": { cls: "c-violet", scene: "haruhi-3" },
    "音乐": { cls: "c-red", scene: "keion-1" },
    "美术": { cls: "c-amber", scene: "bocchi-2" },
    "体育": { cls: "c-teal", scene: "bocchi-3" },
    "信息科技": { cls: "c-blue", scene: "eupho-2" },
    "信息技术": { cls: "c-blue", scene: "eupho-2" },
    "劳动": { cls: "c-amber", scene: "keion-2" },
    "综合": { cls: "c-slate", scene: "eupho-2" },
    "其他": { cls: "c-slate", scene: "haruhi-1" }
  };

  function subjectClass(subj) {
    return (SUBJECT_META[subj] && SUBJECT_META[subj].cls) || "c-slate";
  }

  /* ==================== 老师作业通知智能拆分 ==================== */
  const SUBJECTS_RE = "道德与法治|信息科技|信息技术|语文|数学|英语|科学|物理|化学|生物|历史|地理|政治|道法|美术|音乐|体育|劳动|综合|其他";
  const HEADING_RE = "(?:(?:【|\\[)\\s*(?:" + SUBJECTS_RE + ")(?:作业)?\\s*(?:】|\\])|(?:" + SUBJECTS_RE + ")(?:作业)?\\s*[：:])";
  const HEADER_BREAK = new RegExp("([\\s，,。！？])(?=" + HEADING_RE + ")", "gu");
  const SUBJECT_START = new RegExp("^(?:[【\\[]\\s*)?(" + SUBJECTS_RE + ")(?:作业)?(?=$|[\\s：:】\\]])(?:\\s*[】\\]])?\\s*[：:]?\\s*", "u");
  const MARKER = "(?:[（(]\\d{1,2}[）)]|\\d{1,2}[)）.．、](?!\\s*\\d)|[一二三四五六七八九十]{1,3}、|[①-⑳])";
  const FIRST_MARKER = new RegExp("^" + MARKER + "\\s*", "u");
  const NEXT_MARKER = new RegExp("([\\s。！？])(?=" + MARKER + ")", "gu");

  function stripBullet(text) {
    return text.trim().replace(/^(?:[-*•●▪]\s*|[①-⑳]\s*)/u, "").replace(FIRST_MARKER, "").trim();
  }

  function splitCompact(text) {
    if (!/^(?:.*?[：:】\]]\s*)?1[.．、)）](?!\s*\d)/u.test(text)) return text;
    let prev = 1;
    return text.replace(/([\u3400-\u9fff\uf900-\ufaff）])([1-9]\d?)([.．、)）])(?!\s*\d)/gu, (m, p, num, punct) => {
      if (p === "第" || Number(num) !== prev + 1) return m;
      prev = Number(num);
      return p + "\n" + num + punct;
    });
  }

  function guessMinutes(title) {
    if (/作文|写一篇|试卷|套卷|单元测/.test(title)) return 35;
    if (/练习册|计算|应用题|背诵|默写/.test(title)) return 20;
    if (/朗读|跟读|听写|预习|签字/.test(title)) return 10;
    return 15;
  }

  function parseNotice(input) {
    const tasks = [];
    let subject = "其他";
    const lines = String(input || "").replace(/\r\n?/g, "\n").replace(HEADER_BREAK, "$1\n").split(/[\n；;]/u);
    for (const rawLine of lines) {
      const parts = splitCompact(rawLine.trim()).replace(NEXT_MARKER, "$1\n").split("\n");
      for (const part of parts) {
        let title = stripBullet(part);
        if (!title || /^(?:(?:今天|今日|家庭|课后|周末|本周)(?:的)?)?作业(?:通知|清单|如下)?[：:]?$/u.test(title)) continue;
        const header = title.match(SUBJECT_START);
        if (header) {
          subject = header[1];
          title = stripBullet(title.slice(header[0].length));
        }
        if (title) tasks.push({ subject, title, minutes: guessMinutes(title) });
      }
    }
    return tasks;
  }

  const EXAMPLE_NOTICE = "语文：朗读《春》第二段，圈出两个喜欢的词。\n数学：完成练习册第 12 页的第 1、2 题。\n英语：听课文录音，跟读两遍。";

  function clampMinutes(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 15;
    return Math.min(180, Math.max(1, Math.round(n)));
  }

  function uid() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  /* ==================== 作业本 CRUD ==================== */
  const TASK_PREFIX = "mi-homework-lamp:v1:";

  function getDay(key) {
    const raw = lsGet(TASK_PREFIX + key);
    if (!raw) return { version: 1, tasks: [] };
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tasks)) {
        parsed.tasks.forEach(t => { t.minutes = clampMinutes(t.minutes); });
        return parsed;
      }
    } catch (e) {}
    return { version: 1, tasks: [] };
  }

  function saveDay(key, dayObj) {
    const clean = {
      version: 1,
      tasks: (dayObj.tasks || []).map(t => ({
        id: t.id || uid(),
        subject: String(t.subject || "其他").trim() || "其他",
        title: String(t.title || "").trim(),
        minutes: clampMinutes(t.minutes),
        state: ["todo", "help", "done"].includes(t.state) ? t.state : "todo",
        note: String(t.note || "")
      })).filter(t => t.title)
    };
    lsSet(TASK_PREFIX + key, JSON.stringify(clean));
    return clean;
  }

  function createTask(obj) {
    return {
      id: uid(),
      subject: String(obj.subject || "其他").trim() || "其他",
      title: String(obj.title || "").trim(),
      minutes: clampMinutes(obj.minutes),
      state: "todo",
      note: ""
    };
  }

  function getPastUnfinished(beforeKey) {
    const out = [];
    for (const k of lsKeys()) {
      if (!k.startsWith(TASK_PREFIX)) continue;
      const d = k.slice(TASK_PREFIX.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= beforeKey) continue;
      const tasks = getDay(d).tasks.filter(t => t.state !== "done");
      if (tasks.length) out.push({ date: d, count: tasks.length });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }

  function helpEntry(date, task) {
    return {
      date, id: task.id,
      subject: String(task.subject || "").slice(0, 80),
      title: String(task.title || "").slice(0, 512),
      note: String(task.note || "").slice(0, 1200)
    };
  }

  function recentHelpRequests() {
    const today = dateKey();
    const earliest = shiftDate(today, -29);
    const dates = lsKeys().filter(key => key.startsWith(TASK_PREFIX)).map(key => key.slice(TASK_PREFIX.length))
      .filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= earliest && date <= today).sort().reverse();
    const entries = [];
    for (const date of dates) {
      for (const task of getDay(date).tasks) {
        if (task.state !== "help" || typeof task.id !== "string" || !task.id || task.id.length > 128) continue;
        entries.push(helpEntry(date, task));
        if (entries.length === 64) return entries;
      }
    }
    return entries;
  }

  function acceptResolvedHelp(resolved) {
    if (!Array.isArray(resolved)) return;
    for (const entry of resolved.slice(0, 64)) {
      if (!entry || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) continue;
      const day = getDay(entry.date);
      const task = day.tasks.find(t => t.id === entry.id && t.state === "help");
      if (!task) continue;
      const current = helpEntry(entry.date, task);
      if (["subject", "title", "note"].some(field => current[field] !== entry[field])) continue;
      task.state = "todo";
      task.note = "";
      saveDay(entry.date, day);
    }
  }

  /* ==================== 习惯与收书包（兼容 v2.1） ==================== */
  const HABIT_PREFIX = "mi-homework-lamp:habits:v1:";
  const DEFAULT_HABITS = [
    { id: "notice", label: "对照老师的通知，核对有没有漏项" },
    { id: "review", label: "检查漏题、计算单位和错题订正" },
    { id: "bag", label: "把作业本和明天要带的文具装进书包" }
  ];

  function readHabitArr(suffix) {
    const raw = lsGet(HABIT_PREFIX + suffix);
    if (!raw) return [];
    try { const a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function getHabits(key) {
    const custom = readHabitArr("custom").filter(item =>
      item && item.id && item.label && (!item.start || item.start <= key) && (!item.end || key < item.end)
    );
    const checked = new Set(readHabitArr("day:" + key));
    return DEFAULT_HABITS.concat(custom).map(h => ({
      id: h.id,
      label: h.label,
      custom: Boolean(h.start),
      checked: checked.has(h.id)
    }));
  }

  function toggleHabit(key, id) {
    const checked = new Set(readHabitArr("day:" + key));
    if (checked.has(id)) checked.delete(id); else checked.add(id);
    lsSet(HABIT_PREFIX + "day:" + key, JSON.stringify(Array.from(checked)));
    return getHabits(key);
  }

  function addHabit(key, label) {
    const clean = String(label || "").trim();
    if (!clean) return false;
    const list = readHabitArr("custom");
    if (DEFAULT_HABITS.some(h => h.label === clean) || list.some(h => h.label === clean && !h.end)) return false;
    list.push({ id: "habit-" + uid().slice(0, 8), label: clean, start: key });
    lsSet(HABIT_PREFIX + "custom", JSON.stringify(list));
    return true;
  }

  function removeHabit(key, id) {
    const list = readHabitArr("custom");
    const target = list.find(h => h.id === id);
    if (target) {
      target.end = key;
      lsSet(HABIT_PREFIX + "custom", JSON.stringify(list));
    }
  }

  /* ==================== 本机设置、专注累计、自习课表、跑步记录 ==================== */
  const SETTINGS_KEY = "ichiban.v3.settings";
  const DEFAULT_SETTINGS = {
    guardianPhone: "",
    alarmTime: "",
    localPlan: { enabled: false, days: [1, 2, 3, 4, 5], start: "19:00", end: "20:00", studyAiAllowed: false, override: null },
    serverOrigin: "",
    serverPin: "",
    deepseekKey: "",
    deepseekModel: "deepseek-flash",
    focusPlain: false,
    focusStats: {} // { "YYYY-MM-DD": minutes }
  };

  function getSettings() {
    const raw = lsGet(SETTINGS_KEY);
    let parsed = {};
    if (raw) { try { parsed = JSON.parse(raw) || {}; } catch (e) {} }
    if (Object.prototype.hasOwnProperty.call(parsed, "parentPin")) {
      delete parsed.parentPin;
      lsSet(SETTINGS_KEY, JSON.stringify(parsed));
    }
    const merged = Object.assign({}, DEFAULT_SETTINGS, parsed);
    merged.localPlan = Object.assign({}, DEFAULT_SETTINGS.localPlan, parsed.localPlan || {});
    merged.focusStats = Object.assign({}, parsed.focusStats || {});
    // 兼容旧版 alarm 键
    if (!merged.alarmTime) {
      const legacyAlarm = lsGet("ichiban:desk-alarm");
      if (legacyAlarm) merged.alarmTime = legacyAlarm;
    }
    return merged;
  }

  function saveTutorSettings(key, model) {
    const saved = saveSettings({deepseekKey:key,deepseekModel:model});
    try {
      return JSON.parse(root.localStorage.getItem(SETTINGS_KEY)).deepseekKey === saved.deepseekKey;
    } catch { return false; }
  }

  function saveSettings(patch) {
    const cur = getSettings();
    const next = Object.assign({}, cur, patch);
    if (patch.localPlan) next.localPlan = Object.assign({}, cur.localPlan, patch.localPlan);
    if (patch.focusStats) next.focusStats = Object.assign({}, cur.focusStats, patch.focusStats);
    lsSet(SETTINGS_KEY, JSON.stringify(next));
    if (patch.alarmTime !== undefined) {
      if (patch.alarmTime) lsSet("ichiban:desk-alarm", patch.alarmTime);
      else lsDel("ichiban:desk-alarm");
    }
    return next;
  }

  function addFocusMinutes(key, mins) {
    const s = getSettings();
    const prev = Number(s.focusStats[key]) || 0;
    s.focusStats[key] = prev + Math.max(1, Math.round(mins));
    saveSettings({ focusStats: s.focusStats });
    return s.focusStats[key];
  }

  /* ==================== 家庭连接凭据 ==================== */
  const FAMILY_KEY = "ichiban.student.family.v1";
  function getFamily() {
    const raw = lsGet(FAMILY_KEY);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function saveFamily(val) {
    if (val) lsSet(FAMILY_KEY, JSON.stringify(val));
    else lsDel(FAMILY_KEY);
    return val;
  }

  /* ==================== 跑步历史（兼容 v2.1 Web） ==================== */
  const RUNS_KEY = "ichiban.student.runs.v1";
  function getRuns() {
    const raw = lsGet(RUNS_KEY);
    if (!raw) return [];
    try { const arr = JSON.parse(raw); return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
  }
  function saveRun(run) {
    const list = getRuns();
    const idx = list.findIndex(r => r.id === run.id);
    if (idx >= 0) list[idx] = run;
    else list.unshift(run);
    lsSet(RUNS_KEY, JSON.stringify(list.slice(0, 30)));
    return list;
  }
  function deleteRun(id) {
    const list = getRuns().filter(r => r.id !== id);
    lsSet(RUNS_KEY, JSON.stringify(list));
    return list;
  }

  /* ==================== 课表时段判断（北京时间 UTC+8） ==================== */
  function isStudyWindow(plan, nowMs) {
    if (!plan) return false;
    const now = nowMs || Date.now();
    if (plan.override && plan.override.until > now) return plan.override.mode === "study";
    if (!plan.enabled || !Array.isArray(plan.days) || !plan.days.length) return false;
    const bj = new Date(now + 8 * 3600000);
    const weekday = bj.getUTCDay() || 7;
    const cur = bj.toISOString().slice(11, 16);
    if (plan.start < plan.end) {
      return plan.days.includes(weekday) && cur >= plan.start && cur < plan.end;
    }
    const prevDay = weekday === 1 ? 7 : weekday - 1;
    return (plan.days.includes(weekday) && cur >= plan.start) || (plan.days.includes(prevDay) && cur < plan.end);
  }

  function formatPlanSummary(plan) {
    if (!plan) return "未设置学习时段";
    const names = ["", "一", "二", "三", "四", "五", "六", "日"];
    if (plan.override && plan.override.until > Date.now()) {
      return (plan.override.mode === "study" ? "临时学习" : "临时放行") + " · 至 " + formatClock(plan.override.until);
    }
    if (!plan.enabled) return "常规时段已关闭";
    const days = (plan.days || []).map(d => names[d]).join("、");
    return `周${days}  ${plan.start} — ${plan.end}`;
  }

  /* ==================== 数据导出备份 ==================== */
  function exportBackup() {
    const data = { format: "ichiban-backup/3", exportedAt: new Date().toISOString(), items: {} };
    for (const k of lsKeys()) {
      if (k.startsWith(TASK_PREFIX) || k.startsWith(HABIT_PREFIX) || k === SETTINGS_KEY || k === RUNS_KEY) {
        data.items[k] = lsGet(k);
      }
    }
    // 导出时剔除敏感 API key
    if (data.items[SETTINGS_KEY]) {
      try {
        const s = JSON.parse(data.items[SETTINGS_KEY]);
        delete s.parentPin;
        delete s.householdService;
        s.deepseekKey = "";
        data.items[SETTINGS_KEY] = JSON.stringify(s);
      } catch (e) {}
    }
    return JSON.stringify(data, null, 2);
  }

  root.IchibanStore = {
    dateKey, shiftDate, beijingNow, formatClock, uid,
    subjectClass, parseNotice, EXAMPLE_NOTICE, clampMinutes,
    getDay, saveDay, createTask, getPastUnfinished, recentHelpRequests, acceptResolvedHelp,
    getHabits, toggleHabit, addHabit, removeHabit,
    getSettings, saveSettings, saveTutorSettings, addFocusMinutes,
    getFamily, saveFamily,
    getRuns, saveRun, deleteRun,
    isStudyWindow, formatPlanSummary, exportBackup
  };
})(window);
