(function (root) {
  "use strict";

  const prefix = "mi-homework-lamp:habits:v1:";
  const defaults = [
    { id: "notice", label: "对照老师的通知，看看有没有漏项" },
    { id: "review", label: "检查漏题、单位和需要订正的地方" },
    { id: "bag", label: "把作业和明天要带的东西装进书包" }
  ];
  const drafts = new Map();
  const bindings = new WeakMap();

  function read(key) {
    const raw = root.localStorage.getItem(prefix + key);
    if (!raw) return [];
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) throw new Error("清单格式有误");
    return items;
  }

  function write(key, items) {
    root.localStorage.setItem(prefix + key, JSON.stringify(items));
  }

  function currentHabits(date) {
    return defaults.concat(read("custom").filter(item =>
      item && item.id && typeof item.label === "string" && item.start <= date && (!item.end || date < item.end)
    ));
  }

  function summary(date) {
    try {
      const habits = currentHabits(date);
      const checked = new Set(read("day:" + date));
      return { total: habits.length, done: habits.filter(item => checked.has(item.id)).length };
    } catch (error) {
      return { total: defaults.length, done: 0, unavailable: true };
    }
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function mount(container, options) {
    const { date } = options;
    const draft = drafts.get(date) || { text: "", open: false };
    drafts.set(date, draft);
    const previous = bindings.get(container);
    if (previous && previous.date === date && previous.card.parentNode === container) {
      previous.options = options;
      previous.refresh();
      return;
    }
    const card = node("section", "homework-habits");
    card.setAttribute("aria-label", "收书包前");
    const head = node("div", "hh-head");
    const title = node("h2", "hh-title", "收书包前");
    const count = node("span", "hh-count");
    const art = root.HomeworkScenes.picture("keion-2", "habit-scene");
    head.append(title, count, art);
    const items = node("div", "hh-items");
    const feedback = node("div", "hh-feedback");
    feedback.setAttribute("role", "status");
    const editor = node("details", "hh-editor");
    editor.open = draft.open;
    const toggle = node("summary", "", "调整固定习惯");
    const customList = node("div", "hh-custom-list");
    const form = node("form", "hh-form");
    const input = node("input");
    input.maxLength = 70;
    input.placeholder = "例如，给水壶装水";
    input.setAttribute("aria-label", "要添加的固定习惯");
    input.value = draft.text;
    const add = node("button", "hh-add", "添加");
    add.type = "submit";
    form.append(input, add);
    editor.append(toggle, node("p", "hh-hint", "改动从所选日期起生效。"), customList, form);
    card.append(head, items, editor, feedback);
    container.replaceChildren(card);
    const binding = { date, card, options, refresh };
    bindings.set(container, binding);

    function update(work) {
      try {
        work();
      } catch (error) {
        refresh();
        feedback.textContent = "这次改动未能保存，请检查浏览器的存储空间后再试。";
        return;
      }
      refresh();
      if (binding.options.onChange) binding.options.onChange(summary(date));
    }

    function refresh() {
      const focusedHabit = items.contains(document.activeElement) && document.activeElement.dataset.habitId;
      let habits = defaults;
      let checked = new Set();
      let readable = true;
      try {
        habits = currentHabits(date);
        checked = new Set(read("day:" + date));
      } catch (error) {
        readable = false;
      }
      feedback.textContent = readable ? "" : "暂时无法读取已保存的习惯，请检查浏览器的本地存储设置。";
      const done = habits.filter(habit => checked.has(habit.id)).length;
      root.HomeworkScenes.paint(art, done === habits.length && done > 0 ? "bocchi-3" : "keion-2");
      count.textContent = done + " / " + habits.length;
      count.setAttribute("aria-label", "已完成 " + done + " 项，共 " + habits.length + " 项");
      items.replaceChildren();
      customList.replaceChildren();
      for (const habit of habits) {
        const row = node("label", "hh-row");
        const box = node("input", "hh-box");
        box.type = "checkbox";
        box.dataset.habitId = habit.id;
        box.checked = checked.has(habit.id);
        box.disabled = !readable;
        box.addEventListener("change", () => update(() => {
          const selected = new Set(read("day:" + date));
          if (box.checked) selected.add(habit.id);
          else selected.delete(habit.id);
          write("day:" + date, [...selected]);
        }));
        row.append(box, node("span", "hh-label", habit.label));
        items.append(row);
        if (focusedHabit === habit.id) box.focus({ preventScroll: true });
        if (!habit.start) continue;
        const custom = node("div", "hh-custom");
        const remove = node("button", "hh-remove", "移除");
        remove.type = "button";
        remove.setAttribute("aria-label", "移除固定习惯 " + habit.label);
        remove.addEventListener("click", () => update(() => {
          const rules = read("custom");
          const rule = rules.find(item => item.id === habit.id);
          if (rule) rule.end = date;
          write("custom", rules);
        }));
        custom.append(node("span", "", habit.label), remove);
        customList.append(custom);
      }
      input.disabled = add.disabled = !readable;
    }

    editor.addEventListener("toggle", () => { draft.open = editor.open; });
    input.addEventListener("input", () => { draft.text = input.value; });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const label = input.value.trim();
      if (!label) {
        feedback.textContent = "先写下要添加的习惯。";
        input.focus();
        return;
      }
      try {
        if (currentHabits(date).some(habit => habit.label === label)) {
          feedback.textContent = "清单里已经有这个习惯了。";
          return;
        }
      } catch (error) {
        refresh();
        return;
      }
      update(() => {
        const rules = read("custom");
        const id = (root.crypto && root.crypto.randomUUID && root.crypto.randomUUID()) || "habit-" + Date.now().toString(36) + Math.random().toString(36).slice(2);
        rules.push({ id, label, start: date });
        write("custom", rules);
        draft.text = input.value = "";
      });
    });
    refresh();
  }

  root.HomeworkHabits = { mount, summary };
})(globalThis);
