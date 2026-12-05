(function (root) {
  "use strict";

  const prefix = "mi-homework-focus:v1:";
  const fallback = new Map();
  const free = {id:"ichiban-free-timer", title:"自由专注", minutes:25, state:"todo"};
  const screen = document.getElementById("focus-screen");
  const focusBox = document.getElementById("focus");
  const home = document.createComment("专注计时器");
  focusBox.before(home);

  function closeScreen() {
    if (!screen.open) return false;
    screen.close();
    home.after(focusBox);
    root.HomeworkFilm.sync();
    return true;
  }

  function focusControl(parent, selector) {
    const control = parent.querySelector(selector);
    if (control) control.focus({preventScroll:true});
  }

  function toggleScreen() {
    if (!closeScreen()) {
      screen.append(focusBox);
      screen.showModal();
    }
    render();
    focusControl(focusBox, ".focus-expand");
  }

  screen.addEventListener("cancel", event => {
    event.preventDefault();
    closeScreen();
    render();
    focusControl(focusBox, ".focus-expand");
  });
  let mounted = null;
  let updateHandle;
  let savedNotice = false;
  const plainKey = "mi-homework-focus:plain-view:v1";
  let plain = false;
  try { plain = root.localStorage.getItem(plainKey) === "true"; } catch (error) {}

  function read(date) {
    if (fallback.has(date)) return fallback.get(date);
    try {
      const record = JSON.parse(root.localStorage.getItem(prefix + date));
      if (!record || typeof record.taskId !== "string") return null;
      if (record.paused === true && record.remainingMs > 0) return record;
      if (record.paused === false && Number.isFinite(record.endAt)) return record;
    } catch (error) {
      // Private browsing and file previews can disable local storage.
    }
    return null;
  }

  function save(date, value) {
    try {
      if (value) root.localStorage.setItem(prefix + date, JSON.stringify(value));
      else root.localStorage.removeItem(prefix + date);
      fallback.delete(date);
    } catch (error) {
      fallback.set(date, value);
      if (!savedNotice && mounted && mounted.options.message) mounted.options.message("此浏览器无法保存计时，关闭页面后会丢失。");
      savedNotice = true;
    }
  }

  function remainingMs(record) {
    return record.paused ? record.remainingMs : Math.max(0, record.endAt - Date.now());
  }

  function format(ms) {
    const seconds = Math.ceil(ms / 1000);
    const minutesPart = String(Math.floor(seconds / 60)).padStart(2, "0");
    return minutesPart + ":" + String(seconds % 60).padStart(2, "0");
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function control(text, style, fn) {
    const button = node("button", "focus-action " + style, text);
    button.type = "button";
    button.addEventListener("click", fn);
    return button;
  }

  function change(date, id, fn) {
    const current = read(date);
    if (current && current.taskId === id) save(date, fn(current));
    render();
  }

  function render() {
    clearTimeout(updateHandle);
    if (!mounted) { closeScreen(); root.HomeworkFilm.release(); return; }
    const {container, options} = mounted;
    const date = options.date;
    const record = read(date);
    const task = record && (record.taskId === free.id ? free : options.tasks.find(item => item.id === record.taskId));
    if (!task || task.state === "done") {
      closeScreen();
      if (record) save(date, null);
      root.HomeworkFilm.release();
      container.replaceChildren();
      container.hidden = true;
      return;
    }

    const ms = remainingMs(record);
    const state = record.paused ? "paused" : ms === 0 ? "finished" : "running";
    const panel = node("section", "focus-panel");
    panel.dataset.state = state;
    panel.dataset.plain = String(plain);
    panel.setAttribute("aria-label", "作业专注计时器");
    const copy = node("div", "focus-copy");
    const label = node("strong", "focus-state", {running:"正在专注", paused:"计时已暂停", finished:"本轮时间到"}[state]);
    label.setAttribute("role", "status");
    copy.append(label, node("p", "focus-task-name", task.title));
    if (state === "finished") copy.append(node("p", "focus-hint", "休息一下，也可以开始自查。"));

    const clock = node("span", "focus-clock", format(ms));
    clock.setAttribute("role", "timer");
    clock.setAttribute("aria-label", "剩余时间");
    const controls = node("div", "focus-controls");
    if (state === "running") {
      controls.append(control("暂停计时", "focus-primary", () => change(date, task.id, value => {
        const left = remainingMs(value);
        return left > 0 ? {taskId:task.id, paused:true, remainingMs:left} : value;
      })));
    } else if (state === "paused") {
      controls.append(control("继续计时", "focus-primary", () => change(date, task.id, value =>
        value.paused ? {taskId:task.id, paused:false, endAt:Date.now() + value.remainingMs} : value
      )));
    } else if (options.onFinish && task.id !== free.id) {
      controls.append(control("开始自查", "focus-primary", () => options.onFinish(task.id)));
    }
    controls.append(control(state === "finished" ? "收起计时" : "取消计时", "focus-secondary", () => change(date, task.id, () => null)));
    const viewMode = control(plain ? "显示画面" : "只看计时", "focus-view", () => {
      plain = !plain;
      try { root.localStorage.setItem(plainKey, String(plain)); } catch (error) {}
      render();
      focusControl(container, ".focus-view");
    });
    const expand = control(screen.open ? "退出全屏" : "全屏专注", "focus-expand", toggleScreen);
    controls.append(viewMode, expand);
    panel.append(copy, clock, controls);
    if (plain) root.HomeworkFilm.release();
    else panel.append(root.HomeworkFilm.mount(date + ":" + task.id, state));
    container.hidden = false;
    container.replaceChildren(panel);
    root.HomeworkFilm.sync();

    if (state === "running") {
      function tick() {
        const left = remainingMs(record);
        if (left === 0) {
          render();
          return;
        }
        clock.textContent = format(left);
        updateHandle = setTimeout(tick, left % 1000 || 1000);
      }
      tick();
    }
  }

  function mount(container, options) {
    if (mounted && mounted.container !== container) {
      mounted.container.replaceChildren();
      mounted.container.hidden = true;
    }
    mounted = container ? {container, options} : null;
    render();
  }

  function start(date, task) {
    if (!task || task.state === "done") return false;
    const current = read(date);
    if (current && current.taskId !== task.id && (current.paused || remainingMs(current) > 0)) {
      if (!root.confirm("切换到这项作业？上一项作业的计时将结束。")) return false;
    }
    if (!current || current.taskId !== task.id || remainingMs(current) === 0) {
      const minutes = Number(task.minutes);
      const duration = Number.isFinite(minutes) && minutes > 0 ? minutes : 15;
      save(date, {taskId:task.id, paused:false, endAt:Date.now() + duration * 60000});
    }
    if (mounted && mounted.options.date === date) {
      render();
      mounted.container.scrollIntoView({block:"nearest"});
    }
    return true;
  }

  root.addEventListener("storage", event => {
    if (event.key === plainKey || event.key === null) {
      plain = event.newValue === "true";
      if (mounted) render();
    }
    if (mounted && (event.key === null || event.key === prefix + mounted.options.date)) {
      fallback.delete(mounted.options.date);
      render();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) render();
  });
  function back() {
    if (!closeScreen()) return false;
    render();
    focusControl(focusBox, ".focus-expand");
    return true;
  }

  root.HomeworkFocus = {mount, start, back, free, current: read, expand: () => { if (!screen.open) toggleScreen(); }};
})(globalThis);
