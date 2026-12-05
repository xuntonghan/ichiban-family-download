(function (root) {
  "use strict";

  const subjects = "道德与法治|信息科技|信息技术|语文|数学|英语|科学|物理|化学|生物|历史|地理|政治|道法|美术|音乐|体育|劳动|综合|其他";
  const heading = "(?:(?:【|\\[)\\s*(?:" + subjects + ")(?:作业)?\\s*(?:】|\\])|(?:" + subjects + ")(?:作业)?\\s*[：:])";
  const headerBreak = new RegExp("([\\s，,。！？])(?=" + heading + ")", "gu");
  const subjectAtStart = new RegExp("^(?:[【\\[]\\s*)?(" + subjects + ")(?:作业)?(?=$|[\\s：:】\\]])(?:\\s*[】\\]])?\\s*[：:]?\\s*", "u");
  const marker = String.raw`(?:[（(]\d{1,2}[）)]|\d{1,2}[)）.．、](?!\s*\d)|[一二三四五六七八九十]{1,3}、|[①-⑳])`;
  const firstMarker = new RegExp("^" + marker + "\\s*", "u");
  const nextMarker = new RegExp("([\\s。！？])(?=" + marker + ")", "gu");
  const baseSnapshot = Symbol("loadedDay");
  const states = ["todo", "help", "done"];

  function stripBullet(text) {
    return text.trim().replace(/^(?:[-*•●▪]\s*|[①-⑳]\s*)/u, "").replace(firstMarker, "").trim();
  }

  function splitCompactList(text) {
    if (!/^(?:.*?[：:】\]]\s*)?1[.．、)）](?!\s*\d)/u.test(text)) return text;
    let previous = 1;
    return text.replace(/([\u3400-\u9fff\uf900-\ufaff）])([1-9]\d?)([.．、)）])(?!\s*\d)/gu, (whole, preceding, number, punctuation) => {
      if (preceding === "第" || Number(number) !== previous + 1) return whole;
      previous = Number(number);
      return preceding + "\n" + number + punctuation;
    });
  }

  function parse(input) {
    const tasks = [];
    let subject = "其他";
    for (const line of String(input || "").replace(/\r\n?/g, "\n").replace(headerBreak, "$1\n").split(/[\n；;]/u)) {
      for (const part of splitCompactList(line.trim()).replace(nextMarker, "$1\n").split("\n")) {
        let title = stripBullet(part);
        if (!title || /^(?:(?:今天|今日|家庭|课后|周末|本周)(?:的)?)?作业(?:通知|清单|如下)?[：:]?$/u.test(title)) continue;
        const header = title.match(subjectAtStart);
        if (header) {
          subject = header[1];
          title = stripBullet(title.slice(header[0].length));
        }
        if (title) tasks.push({ subject, title });
      }
    }
    return tasks;
  }

  function dateKey(date = new Date()) {
    if (typeof date === "string") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || dateKey(new Date(date + "T12:00:00")) !== date) {
        throw new RangeError("无效日期");
      }
      return date;
    }
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new RangeError("无效日期");
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }

  function shiftDate(key, delta) {
    const day = new Date(dateKey(key) + "T12:00:00");
    day.setDate(day.getDate() + delta);
    return dateKey(day);
  }

  function storageKey(date) {
    return "mi-homework-lamp:v1:" + dateKey(date);
  }

  function taskMinutes(value) {
    const minutes = Number(value);
    if (value == null || String(value).trim() === "" || !Number.isFinite(minutes)) return 15;
    return Math.min(180, Math.max(1, Math.round(minutes)));
  }

  function createTask(input, title) {
    const values = typeof input === "object" && input ? input : { subject: input, title };
    const id = (root.crypto && root.crypto.randomUUID && root.crypto.randomUUID()) || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    return { id, subject: String(values.subject || "").trim() || "其他", title: String(values.title || "").trim(), minutes: taskMinutes(values.minutes), state: "todo", note: "" };
  }

  function getDay(date) {
    const key = storageKey(date);
    let raw;
    try {
      raw = root.localStorage.getItem(key);
    } catch (error) {
      // Users with browser storage disabled can still open and try the page.
    }
    const day = raw ? JSON.parse(raw) : { version: 1, tasks: [] };
    if (day.version !== 1 || !Array.isArray(day.tasks)) throw new Error("无法读取保存的作业");
    for (const task of day.tasks) task.minutes = taskMinutes(task.minutes);
    day[baseSnapshot] = { key, day: JSON.parse(JSON.stringify(day)) };
    return day;
  }

  // Reconcile edits against the snapshot the tab originally loaded. Independent
  // changes survive, and editing a stale list cannot restore a deleted task.
  function saveDay(date, day) {
    const key = storageKey(date);
    const latest = getDay(date);
    const snapshot = day[baseSnapshot];
    const before = snapshot && snapshot.key === key ? snapshot.day : latest;
    const oldTasks = new Map(before.tasks.map(task => [task.id, task]));
    const edited = new Map(day.tasks.map(task => [task.id, { ...task, minutes: taskMinutes(task.minutes) }]));
    const merged = latest.tasks.filter(task => !oldTasks.has(task.id) || edited.has(task.id));
    const byId = new Map(merged.map(task => [task.id, task]));

    for (const task of edited.values()) {
      const prior = oldTasks.get(task.id);
      const current = byId.get(task.id);
      if (!task.id || !task.title || !task.title.trim() || !states.includes(task.state)) throw new Error("作业内容无效");
      if (!current && !prior) merged.push({ ...task });
      if (current) {
        for (const field of ["subject", "title", "minutes", "state", "note"]) {
          if (!prior || task[field] !== prior[field]) current[field] = task[field];
        }
      }
    }
    const result = { ...latest, tasks: merged };
    for (const field of Object.keys(day)) {
      if (field !== "tasks" && field !== "version" && day[field] !== before[field]) result[field] = day[field];
    }
    root.localStorage.setItem(key, JSON.stringify(result));
    result[baseSnapshot] = { key, day: JSON.parse(JSON.stringify(result)) };
    day[baseSnapshot] = result[baseSnapshot];
    day.tasks = merged.map(task => ({ ...task }));
    return result;
  }

  const model = { parse, dateKey, shiftDate, storageKey, createTask, getDay, saveDay };
  root.HomeworkModel = model;
  if (typeof module !== "undefined" && module.exports) module.exports = model;
})(globalThis);
