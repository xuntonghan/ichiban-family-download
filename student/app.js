(function () {
  "use strict";

  const model = window.HomeworkModel;
  const $ = id => document.getElementById(id);
  const dialog = $("dialog");
  const drafts = new Map();
  const dateFormat = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  let key = model.dateKey();
  let day;
  let loadError = false;
  let view = "child";
  let page = "home";
  let pendingRefresh = false;
  let toastTimeout;
  let dialogBack = null;

  const paths = {
    route: "M6 6a2 2 0 1 0 .01 0M18 16a2 2 0 1 0 .01 0M6 10v4a3 3 0 0 0 3 3h2a3 3 0 0 0 0-6h0a3 3 0 0 1 0-6h5",
    home: "M3 10l9-7 9 7v10H6v-9m4 8v-6h4v6",
    user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2",
    check: "M3 4h18v16H3zM7 12l3 3 7-8",
    film: "M3 5h18v15H3zM3 10h18M6 5l3 5m3-5 3 5",
    gift: "M3 8h18v4H3zm2 4v9h14v-9M12 8v13M12 8C4 8 6 1 9 3c2 1 3 5 3 5Zm0 0c8 0 6-7 3-5-2 1-3 5-3 5Z",
    book: "M3 4q5-2 9 2 4-4 9-2v15q-5-2-9 2-4-4-9-2V4Zm9 2v15",
    cup: "M3 7h14v6a7 7 0 0 1-14 0V7Zm14 1h2a3 3 0 0 1 0 6h-2M3 21h17",
    calendar: "M3 6h18v15H3zM7 3v6m10-6v6M3 11h18",
    list: "M4 5l1 1 2-3M10 5h10M4 12l1 1 2-3M10 12h10M4 19l1 1 2-3M10 19h10",
    plus: "M12 5v14M5 12h14",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l4 2",
    bell: "M5 16h14l-2-3V9a5 5 0 0 0-10 0v4l-2 3Zm5 3a2 2 0 0 0 4 0M12 2v2",
    chat: "M4 5h16v12H9l-5 4V5Zm4 4h8m-8 4h5",
    x: "M6 6l12 12M18 6 6 18",
    pencil: "m4 16-1 5 5-1L20 8l-4-4L4 16Zm10-10 4 4",
    paste: "M9 5H5v16h14V5h-4M9 3h6v4H9z",
    phone: "M7 2.5h10a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 20V4A1.5 1.5 0 0 1 7 2.5ZM10 5h4m-3 13h2"
  };

  function drawIcon(holder, name) {
    const path = paths[name];
    if (!path) return;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    for (const [attr, value] of Object.entries({viewBox:"0 0 24 24", fill:"none", stroke:"currentColor", "stroke-width":"1.7", "stroke-linecap":"round", "stroke-linejoin":"round", "aria-hidden":"true"})) {
      svg.setAttribute(attr, value);
    }
    const line = document.createElementNS(ns, "path");
    line.setAttribute("d", path);
    svg.append(line);
    holder.replaceChildren(svg);
  }

  function node(tag, cls, text) {
    const result = document.createElement(tag);
    if (cls) result.className = cls;
    if (text !== undefined) result.textContent = text;
    return result;
  }

  function button(text, cls, action) {
    const element = node("button", cls, text);
    element.type = "button";
    element.addEventListener("click", action);
    return element;
  }

  function message(text) {
    clearTimeout(toastTimeout);
    $("toast").textContent = String(text);
    toastTimeout = setTimeout(() => { $("toast").textContent = ""; }, 4600);
  }

  function open(title, content, scene = "kirino-study", back = null) {
    dialogBack = back;
    $("back-dialog").hidden = !back;
    window.HomeworkScenes.paint($("dialog-scene"), scene);
    $("dialog-title").textContent = title;
    $("dialog-body").replaceChildren(content);
    if (!dialog.open) dialog.showModal();
    else dialog.scrollTop = 0;
    window.HomeworkFilm.sync();
  }

  function close() { if (dialog.open) dialog.close(); }

  function load() {
    try {
      day = model.getDay(key);
      loadError = false;
    } catch (error) {
      day = { version: 1, tasks: [] };
      loadError = true;
      message("这个日期的记录无法读取，已暂停写入。");
    }
  }

  function commit(change) {
    if (loadError) {
      message("这个日期的记录无法读取，请选其他日期或检查浏览器存储。");
      return false;
    }
    try {
      change(day);
      day = model.saveDay(key, day);
    } catch (error) {
      load();
      render();
      message("这次改动没有保存，请检查浏览器存储后重试。");
      return false;
    }
    if (day.tasks.length) drafts.delete(key);
    render();
    return true;
  }

  const forms = window.HomeworkForms.init({open, close, date: () => key, tasks: () => day.tasks, commit, message});

  function changeDate(date) {
    try { model.dateKey(date); } catch (error) { $("day").value = key; return; }
    key = date;
    pendingRefresh = false;
    load();
    render();
  }

  function showPage(next, mom = false) {
    if (!["home", "tasks", "habits", "mine"].includes(next)) return;
    view = mom ? "mom" : "child";
    page = next;
    render();
    window.scrollTo(0, 0);
  }

  function emptyEntry() {
    const fragment = node("div", "empty-entry");
    const label = node("label", "", "粘贴老师的作业通知");
    label.htmlFor = "first-notice";
    const input = node("textarea");
    input.id = "first-notice";
    input.placeholder = "语文：朗读课文两遍\n数学：完成练习册第 18 页";
    input.value = drafts.get(key) || "";
    input.addEventListener("input", () => drafts.set(key, input.value));
    const actions = node("div", "entry-actions");
    const example = button("试试示例", "text-button", () => {
      if (input.value.trim()) { forms.review(window.HomeworkForms.example); return; }
      input.value = window.HomeworkForms.example;
      drafts.set(key, input.value);
      input.focus();
    });
    const preview = button("整理成清单", "btn", () => {
      if (input.value.trim()) forms.review(input.value);
      else { input.focus(); message("先粘贴作业通知，或点「试试示例」。"); }
    });
    actions.append(example, preview);
    const top = node("div", "entry-top");
    top.append(label, window.HomeworkScenes.picture("haruhi-1", "entry-scene"));
    fragment.append(top, input, actions);
    return fragment;
  }

  function resetTask(id, solved) {
    if (commit(data => {
      const task = data.tasks.find(item => item.id === id);
      if (task && task.state === (solved ? "help" : "done")) task.state = "todo";
    })) message(solved ? "已讲解，妹妹可以回到这项作业继续做。" : "已恢复为待完成。");
  }

  const subjectColors = {语文:0, 数学:1, 英语:2, 科学:3};
  const subjectScenes = new Map(Object.entries({
    语文:"haruhi-1", 数学:"eupho-3", 英语:"keion-3", 科学:"haruhi-2",
    历史:"haruhi-3", 地理:"keion-2", 物理:"eupho-3", 化学:"eupho-1",
    音乐:"keion-1", 美术:"bocchi-2", 体育:"bocchi-3"
  }));
  function record(task, mom) {
    const article = node("article", "record " + task.state);
    const row = node("div", "row-title");
    const title = node("h3");
    const chip = node("span", "chip c" + (subjectColors[task.subject] || 0), task.subject);
    title.append(chip, document.createTextNode(task.title));
    const stateName = { todo: "待完成", help: "需要帮忙", done: "已完成" }[task.state];
    const keyArt = task.state === "help" ? "bocchi-1" : task.state === "done" ? "keion-1" : (subjectScenes.get(task.subject) || "haruhi-1");
    const summary = node("div", "record-heading");
    summary.append(title, node("p", "tagline", stateName + " · 预计 " + task.minutes + " 分钟"));
    row.append(window.HomeworkScenes.picture(keyArt, "record-scene"), summary);
    if (!mom) {
      const edit = button("", "icon-btn", () => forms.edit(task));
      edit.setAttribute("aria-label", "编辑作业 " + task.title);
      edit.title = "编辑作业";
      drawIcon(edit, "pencil");
      row.append(edit);
    }
    article.append(row);
    if (task.state === "help") {
      article.append(node("p", "help-note", task.note || "这项作业需要一起看看。"));
    }
    const actions = node("div", "record-actions");
    if (mom) {
      if (task.state === "help") actions.append(button("已讲解，交还给妹妹", "mini", () => resetTask(task.id, true)));
    } else if (task.state === "done") {
      actions.append(button("撤销完成", "minor", () => resetTask(task.id, false)));
    } else {
      actions.append(
        button("开始专注", "mini", () => window.HomeworkFocus.start(key, task)),
        button("做完自查", "minor", () => forms.check(task)),
        button(task.state === "help" ? "编辑问题" : "我需要帮忙", "minor warn", () => forms.help(task))
      );
    }
    if (actions.childElementCount) article.append(actions);
    return article;
  }

  function renderList(mom, help) {
    const list = $("list");
    list.replaceChildren();
    if (loadError) {
      list.append(node("p", "empty-info", "这一天的作业记录暂时无法读取。"));
      return;
    }
    if (!mom) {
      if (day.tasks.length) list.append(...day.tasks.map(task => record(task, false)));
      else list.append(emptyEntry());
      return;
    }
    if (help.length) list.append(...help.map(task => record(task, true)));
    else list.append(node("p", "empty-info", day.tasks.length ? "妹妹目前没有留下需要帮忙的问题。" : "这一天还没有作业。可以从「添加作业」录入老师的通知。"));
    const other = day.tasks.filter(task => task.state !== "help");
    if (other.length) {
      const details = node("details");
      details.append(node("summary", "mom-heading", "查看其余 " + other.length + " 项作业"), ...other.map(task => record(task, true)));
      list.append(details);
    }
    const bag = window.HomeworkHabits.summary(key);
    list.append(node("p", "mom-summary", bag.unavailable ? "暂时无法读取收书包进度。" : "收书包前的检查已完成 " + bag.done + " / " + bag.total + " 项。"));
  }

  function renderPast() {
    const box = $("past");
    const unfinished = [];
    box.replaceChildren();
    try {
      const prefix = model.storageKey(key).slice(0, -10);
      for (let n = 0; n < localStorage.length; n++) {
        const storageKey = localStorage.key(n);
        if (!storageKey || !storageKey.startsWith(prefix)) continue;
        const previous = storageKey.slice(prefix.length);
        if (previous >= key || !/^\d{4}-\d{2}-\d{2}$/.test(previous)) continue;
        try {
          const count = model.getDay(previous).tasks.filter(item => item.state !== "done").length;
          if (count) unfinished.push({ previous, count });
        } catch (error) { /* Other dates can still be opened. */ }
      }
    } catch (error) { /* Storage can be disabled in private browsing. */ }
    box.hidden = !unfinished.length;
    if (!unfinished.length) return;
    unfinished.sort((a, b) => b.previous.localeCompare(a.previous));
    box.className = "past-banner";
    box.append(node("span", "", "之前有 " + unfinished.reduce((sum, item) => sum + item.count, 0) + " 项作业还没完成。"));
    box.append(button("查看之前的作业", "small-link", () => {
      const menu = node("div");
      for (const {previous, count} of unfinished) {
        menu.append(button(previous + " · " + count + " 项待完成", "past-link", () => { close(); changeDate(previous); }));
      }
      open("之前的未完作业", menu, "haruhi-2");
    }));
  }

  function render() {
    const mom = view === "mom";
    const help = day.tasks.filter(task => task.state === "help");
    const done = day.tasks.filter(task => task.state === "done").length;
    const complete = day.tasks.length > 0 && done === day.tasks.length;
    const covers = {home:"kirino-study",tasks:complete ? "keion-1" : "haruhi-1",habits:"keion-2",mine:"eupho-2"};
    window.HomeworkScenes.paint(document.querySelector(".campus-scene"), mom ? "eupho-2" : covers[page]);
    document.body.dataset.view = mom ? "mom" : "child";
    document.body.dataset.finished = String(complete);
    document.body.dataset.listed = String(day.tasks.length > 0);
    $("day").value = key;
    const formattedDate = dateFormat.format(new Date(key + "T12:00:00")).replace("星期", " 周");
    $("hero-date").textContent = key.slice(0,4) === model.dateKey().slice(0,4) ? formattedDate : key.slice(0,4) + "年" + formattedDate;
    const remainingMinutes = day.tasks.reduce((sum, task) => sum + (task.state === "done" ? 0 : task.minutes), 0);
    const bag = window.HomeworkHabits.summary(key);
    const titles = {home:"我的书桌", tasks:mom ? "作业速览" : "作业清单", habits:"我的习惯", mine:"我的家庭"};
    $("title").textContent = titles[page];
    $("hero-text").textContent = page === "habits" ? "收书包前，逐项检查。" : page === "mine" ? "连接家人，安排学习时间。" : day.tasks.length ?
      (complete ? "当天作业已全部完成" : (day.tasks.length - done) + " 项待完成 · 约 " + remainingMinutes + " 分钟") : "当天还没有作业 · 可以离线添加";
    document.body.dataset.page = page;
    $("quick").hidden = $("resources").hidden = $("agenda").hidden = page !== "home";
    $("work-panel").hidden = page !== "tasks";
    $("habits").hidden = page !== "habits";
    $("family-panel").hidden = page !== "mine";
    document.querySelectorAll(".tabbar button").forEach(item => {
      if (item.dataset.page === page) item.setAttribute("aria-current","page");
      else item.removeAttribute("aria-current");
    });
    $("list-heading").textContent = mom ? "需要帮忙的作业" : "当天清单";
    const shownCount = mom ? help.length : day.tasks.length;
    $("list-count").hidden = !shownCount;
    $("list-count").textContent = shownCount + " 项";
    $("habit-tally").textContent = bag.unavailable ? "查看检查项" : bag.done + " / " + bag.total + " 项已完成";
    $("add-task").disabled = loadError;
    $("agenda-date").textContent = Number(key.slice(5,7)) + "月" + Number(key.slice(8)) + "日作业";
    $("today").hidden = key === model.dateKey();
    const weekday = new Date(key + "T12:00:00").getDay() || 7;
    const labels = ["一","二","三","四","五","六","日"];
    const week = $("week"); week.replaceChildren();
    labels.forEach((label,i) => {
      const date = model.shiftDate(key,i+1-weekday);
      const pick = button("", date === model.dateKey() ? "today" : "", () => changeDate(date));
      pick.setAttribute("aria-label",date + " 星期" + label);
      pick.setAttribute("aria-pressed",String(key === date));
      pick.append(node("small","","周" + label),node("b","",Number(date.slice(8))));
      week.append(pick);
    });
    const agendaList = $("agenda-list"); agendaList.replaceChildren();
    if (!day.tasks.length) agendaList.append(button("还没有作业，点这里记一项 ＋","agenda-empty",() => launch("add")));
    day.tasks.slice(0,3).forEach(task => {
      const row = button("","agenda-item",() => { showPage("tasks"); forms.edit(task); });
      row.append(node("span","chip",task.subject),node("strong","",task.title),node("small","",task.state === "done" ? "已完成" : task.minutes + " 分钟"));
      agendaList.append(row);
    });
    renderList(mom, help);
    renderPast();
    window.HomeworkFocus.mount(mom || loadError ? null : $("focus"), {date:key, tasks:day.tasks, message, onFinish: id => {
      const task = day.tasks.find(item => item.id === id);
      if (task) forms.check(task);
    }});
    if (page === "habits") window.HomeworkHabits.mount($("habits"), {date:key});
    if (window.StudentFamily) window.StudentFamily.updateSummary(key);
    refreshAlarm();
  }

  function refreshAlarm() {
    try {
      const time = window.LampAndroid ? window.LampAndroid.getDailyAlarm() : localStorage.getItem("ichiban:desk-alarm");
      $("alarm-summary").textContent = time ? "每天 " + time : "安排提醒时间";
    } catch (error) { $("alarm-summary").textContent = "查看提醒"; }
  }

  function launch(tool) {
    if (["home","tasks","habits","mine"].includes(tool)) { showPage(tool); return; }
    if (tool === "add") { forms.add(drafts.get(key) || ""); return; }
    if (tool === "reminder") { forms.reminder(); return; }
    if (tool === "focus") {
      const ongoing = window.HomeworkFocus.current(key);
      if (ongoing) { window.HomeworkFocus.expand(); return; }
      const task = day.tasks.find(item => item.state !== "done") || window.HomeworkFocus.free;
      if (window.HomeworkFocus.start(key, task)) window.HomeworkFocus.expand();
      return;
    }
    if (window.LampAndroid && typeof window.LampAndroid.openTool === "function") window.LampAndroid.openTool(tool);
    else if (window.StudentFamily) window.StudentFamily.open(tool);
    else message("请返回一番战首页打开这个功能。");
  }

  function refreshSaved() {
    if (dialog.open) { pendingRefresh = true; return; }
    pendingRefresh = false;
    load();
    render();
  }

  document.querySelectorAll("[data-icon]").forEach(holder => drawIcon(holder, holder.dataset.icon));
  document.querySelectorAll("[data-action]").forEach(el => el.addEventListener("click", () => launch(el.dataset.action)));
  document.querySelectorAll(".tabbar button").forEach(el => el.addEventListener("click", () => showPage(el.dataset.page)));
  $("mom-view").addEventListener("click", () => showPage("tasks",true));
  $("schedule-line").addEventListener("click", () => launch("family"));
  $("day").addEventListener("change", event => changeDate(event.target.value));
  $("today").addEventListener("click", () => changeDate(model.dateKey()));
  $("add-task").addEventListener("click", () => launch("add"));
  $("gift").addEventListener("click", () => forms.gift());
  $("reminder").addEventListener("click", () => launch("reminder"));
  $("credits").addEventListener("click", () => open("画面出处",window.HomeworkScenes.credits(),"bocchi-2"));
  function back() {
    if (!dialog.open) {
      if (window.HomeworkFocus.back()) return true;
      if (page !== "home") { showPage("home"); return true; }
      return false;
    }
    if (dialogBack) dialogBack();
    else close();
    return true;
  }
  $("close-dialog").addEventListener("click", close);
  $("back-dialog").addEventListener("click", back);
  dialog.addEventListener("cancel", event => {
    if (dialogBack) { event.preventDefault(); back(); }
  });
  dialog.addEventListener("close", () => { if (pendingRefresh) refreshSaved(); window.HomeworkFilm.sync(); });
  window.addEventListener("storage", event => {
    if (!event.key || event.key.startsWith("mi-homework-lamp:v1:") || event.key.startsWith("mi-homework-lamp:habits:v1:")) refreshSaved();
  });
  window.HomeworkApp = {open, close, back, message, launch, refreshAlarm, date: () => key};
  load();
  render();
})();
