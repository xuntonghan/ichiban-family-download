/* 一番战 3.0 — 核心应用控制器（小米/OPPO 安卓 + iPhone PWA + 家长手帐一体化） */
(function (root) {
  "use strict";

  const Store = root.IchibanStore;
  const Bridge = root.IchibanBridge;
  const MapView = root.IchibanTrackMap;
  const Api = root.IchibanApi;
  const $ = (id) => document.getElementById(id);

  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

  const state = {
    role: "student", // student | parent
    tab: "desk",     // desk | tasks | focus | life
    tasksSub: "tasks",
    focusSub: "pomodoro",
    lifeSub: "run",
    parentTab: "review",
    date: Store.dateKey(),
    // Pomodoro state
    focusMins: 25,
    focusTaskId: null,
    focusTaskTitle: "自由专注",
    focusRunning: false,
    focusEndAt: 0,
    focusRemainMs: 25 * 60000,
    focusTotalMs: 25 * 60000,
    cinemaPlain: Store.getSettings().focusPlain,
    cinemaVideoPaused: motionPreference.matches,
    overlayClockMode: false, // false = countdown if active, true = wall clock
    // AI chat turns
    aiTurns: [],
    aiBusy: false,
    // Running session (Web / Indoor / Native mirrored)
    webRun: null,       // { id, indoor, startedAt, points: [] }
    webGeoWatch: null,
    selectedRunId: null,
    webSharing: false,
    locSeq: Date.now() * 10,
    // Parent cloud state
    parentUser: null,
    parentPlan: null,
    parentRevision: 0,
    parentDevice: null,
    parentMovement: null,
    incomingPair: "",
    // Toast timer
    toastTimer: null,
    sheetOnClose: null
  };

  /* ==================== Toast & Bottom Sheet ==================== */
  function toast(msg) {
    const el = $("toast");
    el.textContent = String(msg || "");
    el.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function openSheet(title, sceneKey, contentBuilder, onClose = null) {
    $("sheet-title").textContent = title;
    const img = $("sheet-scene");
    if (sceneKey) {
      img.hidden = false;
      img.src = `art/${sceneKey}.jpg`;
    } else {
      img.hidden = true;
    }
    const body = $("sheet-body");
    body.innerHTML = "";
    contentBuilder(body);
    state.sheetOnClose = onClose;
    $("sheet-backdrop").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeSheet() {
    if ($("sheet-backdrop").hidden) return;
    $("sheet-backdrop").hidden = true;
    document.body.style.overflow = "";
    if (typeof state.sheetOnClose === "function") {
      const cb = state.sheetOnClose;
      state.sheetOnClose = null;
      cb();
    }
  }

  function confirmSheet(title, desc, confirmLabel, onConfirm, danger = false) {
    openSheet(title, "eupho-2", (body) => {
      const p = document.createElement("p");
      p.style.fontSize = "14.5px";
      p.style.color = "var(--ink-2)";
      p.textContent = desc;
      const row = document.createElement("div");
      row.className = "sheet-actions";
      const cancel = makeBtn("取消", "btn btn-outline btn-sm", closeSheet);
      const ok = makeBtn(confirmLabel, `btn ${danger ? "btn-danger" : "btn-primary"} btn-sm`, () => {
        closeSheet();
        onConfirm();
      });
      row.append(cancel, ok);
      body.append(p, row);
    });
  }

  function makeBtn(label, cls, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = label;
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ==================== Effective Plan Helper ==================== */
  function effectivePlan() {
    const fam = Store.getFamily();
    if (fam && fam.paired && fam.plan) return { plan: fam.plan, source: "family" };
    return { plan: Store.getSettings().localPlan, source: "local" };
  }

  function effectiveGuardianPhone() {
    const fam = Store.getFamily();
    if (fam && fam.paired && fam.plan && fam.plan.guardianPhone) return fam.plan.guardianPhone;
    return Store.getSettings().guardianPhone || "";
  }

  /* ==================== Topbar & Navigation ==================== */
  function updateStatusPill() {
    const fam = Store.getFamily();
    const { plan } = effectivePlan();
    const studying = Store.isStudyWindow(plan);
    const pill = $("status-pill");
    const txt = $("status-text");
    if (studying) {
      pill.dataset.state = "study";
      txt.textContent = "学习时段中";
    } else if (fam && fam.paired) {
      pill.dataset.state = "online";
      txt.textContent = "家庭已同步";
    } else {
      pill.dataset.state = "local";
      txt.textContent = Bridge.hasAndroid ? "安卓本机" : Bridge.isIOS ? "iOS 离线可用" : "本机模式";
    }
  }

  function setRole(role) {
    if (role === "parent" && state.role !== "parent") {
      const pin = Store.getSettings().parentPin;
      if (pin) {
        openPinPrompt(pin, () => applyRole("parent"));
        return;
      }
    }
    applyRole(role);
  }

  function applyRole(role) {
    state.role = role;
    document.body.dataset.role = role;
    updatePageScene();
    $("brand-sub").textContent = role === "parent" ? "妈妈的家长手帐" : "妹妹的学习书桌";
    $("role-toggle-label").textContent = role === "parent" ? "妹妹书桌" : "妈妈端";
    $("tabbar-wrap").hidden = role === "parent";
    $("view-desk").hidden = role !== "student" || state.tab !== "desk";
    $("view-tasks").hidden = role !== "student" || state.tab !== "tasks";
    $("view-focus").hidden = role !== "student" || state.tab !== "focus";
    $("view-life").hidden = role !== "student" || state.tab !== "life";
    $("view-parent").hidden = role !== "parent";
    window.scrollTo(0, 0);
    syncInlineCinemaVideo();
    renderAll();
    if (role === "parent") refreshParentCloud();
  }

  function switchTab(tab, sub) {
    if (state.role !== "student") applyRole("student");
    state.tab = tab;
    if (tab === "tasks" && sub) state.tasksSub = sub;
    if (tab === "focus" && sub) state.focusSub = sub;
    if (tab === "life" && sub) state.lifeSub = sub;

    ["desk", "tasks", "focus", "life"].forEach((t) => {
      $("view-" + t).hidden = t !== tab;
    });
    document.querySelectorAll(".tabbar button").forEach((btn) => {
      if (btn.dataset.tab === tab) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    applySubTabs();
    syncInlineCinemaVideo();
    window.scrollTo(0, 0);
    renderAll();
  }

  function updatePageScene() {
    const scenes = {desk: "desk", tasks: state.tasksSub, focus: state.focusSub, life: state.lifeSub};
    document.body.dataset.scene = state.role === "parent" ? "parent" : scenes[state.tab];
  }

  function applySubTabs() {
    updatePageScene();
    // Tasks sub
    $("sub-tasks").hidden = state.tasksSub !== "tasks";
    $("sub-habits").hidden = state.tasksSub !== "habits";
    document.querySelectorAll("#view-tasks .segmented button").forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.sub === state.tasksSub))
    );
    // Focus sub
    $("sub-pomodoro").hidden = state.focusSub !== "pomodoro";
    $("sub-cinema").hidden = state.focusSub !== "cinema";
    $("sub-ai").hidden = state.focusSub !== "ai";
    document.querySelectorAll("#view-focus .segmented button").forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.sub === state.focusSub))
    );
    // Life sub
    $("sub-run").hidden = state.lifeSub !== "run";
    $("sub-family").hidden = state.lifeSub !== "family";
    $("sub-more").hidden = state.lifeSub !== "more";
    document.querySelectorAll("#view-life .segmented button").forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.sub === state.lifeSub))
    );
    // Parent sub
    ["review", "schedule", "cloud"].forEach((p) => {
      $("ptab-" + p).hidden = state.parentTab !== p;
    });
    document.querySelectorAll("#parent-tabs button").forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.ptab === state.parentTab))
    );
  }

  /* ==================== Render: Desk ==================== */
  const cnWeekday = ["日", "一", "二", "三", "四", "五", "六"];
  function formatDateZh(key) {
    const d = new Date(key + "T12:00:00");
    return `${d.getMonth() + 1}月${d.getDate()}日 周${cnWeekday[d.getDay()]}`;
  }

  function renderDesk() {
    const day = Store.getDay(state.date);
    const tasks = day.tasks;
    const done = tasks.filter((t) => t.state === "done").length;
    const total = tasks.length;
    const remainMins = tasks.reduce((s, t) => s + (t.state === "done" ? 0 : t.minutes), 0);
    const settings = Store.getSettings();
    const todayFocus = Number(settings.focusStats[state.date]) || 0;
    const allDone = total > 0 && done === total;

    $("global-date").value = state.date;
    $("hero-date-label").textContent = formatDateZh(state.date);
    $("btn-back-today").hidden = state.date === Store.dateKey();

    document.body.dataset.scene = allDone ? "desk-done" : "desk";
    $("desk-title").textContent = allDone ? "作业完成啦" : (state.date === Store.dateKey() ? "今天的书桌" : "这一天的书桌");
    $("desk-subtitle").textContent = allDone ? "收好书包，今天就可以收工了。" : total
      ? `还剩 ${total - done} 项作业，预计 ${remainMins} 分钟。`
      : "贴上老师的通知，排好作业。";

    $("desk-ratio").textContent = `${done}/${total}`;
    $("desk-focus-mins").textContent = `已专注 ${todayFocus} 分钟`;
    $("desk-progress").style.width = total ? Math.round((done / total) * 100) + "%" : "0%";

    // Week strip
    const weekBox = $("desk-week");
    weekBox.innerHTML = "";
    const curDate = new Date(state.date + "T12:00:00");
    const wd = curDate.getDay() || 7;
    const todayStr = Store.dateKey();
    const { plan, source } = effectivePlan();

    for (let i = 0; i < 7; i++) {
      const dKey = Store.shiftDate(state.date, i + 1 - wd);
      const dayNum = Number(dKey.slice(8));
      const hasPlan = plan && plan.enabled && Array.isArray(plan.days) && plan.days.includes(i + 1);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "week-day" + (dKey === todayStr ? " is-today" : "") + (hasPlan ? " has-plan" : "");
      btn.setAttribute("aria-pressed", String(dKey === state.date));
      btn.innerHTML = `<small>周${"一二三四五六日"[i]}</small><strong class="tnum">${dayNum}</strong><span class="dot"></span>`;
      btn.addEventListener("click", () => { state.date = dKey; renderAll(); });
      weekBox.appendChild(btn);
    }

    // Plan summary story strip
    const selWd = new Date(state.date + "T12:00:00").getDay() || 7;
    const isActiveDay = plan && plan.enabled && Array.isArray(plan.days) && plan.days.includes(selWd);
    const hasOverride = plan && plan.override && plan.override.until > Date.now() && state.date === todayStr;
    $("desk-plan-tag").textContent = source === "family" ? "妈妈的家庭课表" : "本机自习课表";
    if (hasOverride) {
      $("desk-plan-time").textContent = plan.override.mode === "study" ? "临时学习中" : "临时放行休息";
      $("desk-plan-desc").textContent = `持续至 ${Store.formatClock(plan.override.until)}（北京时间）`;
    } else if (isActiveDay) {
      $("desk-plan-time").textContent = `${plan.start} — ${plan.end}`;
      $("desk-plan-desc").textContent = source === "family" ? "已与妈妈端同步 · 北京时间" : "本机约定学习时段 · 点此调整";
    } else {
      $("desk-plan-time").textContent = "自由安排时段";
      $("desk-plan-desc").textContent = source === "family" ? "今天没有固定时段，可自主安排专注" : "点击可设置本机课表，或配对妈妈端";
    }

    // Mini tasks preview
    const mini = $("desk-mini-tasks");
    mini.innerHTML = "";
    mini.hidden = !tasks.length;
    if (tasks.length) {
      tasks.slice(0, 4).forEach((t) => {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "mini-task-row" + (t.state === "done" ? " done" : "");
        row.innerHTML = `
          <span class="chip ${Store.subjectClass(t.subject)}">${esc(t.subject)}</span>
          <span class="mini-task-title">${esc(t.title)}</span>
          <span class="mini-task-mins tnum">${t.state === "done" ? "已完成" : t.state === "help" ? "需帮忙" : t.minutes + "分钟"}</span>
        `;
        row.addEventListener("click", () => switchTab("tasks", "tasks"));
        mini.appendChild(row);
      });
      if (tasks.length > 4) {
        const more = makeBtn(`查看全部 ${tasks.length} 项作业 ›`, "btn-ghost", () => switchTab("tasks", "tasks"));
        more.style.width = "100%";
        mini.appendChild(more);
      }
    }

    // Ritual badges
    const habits = Store.getHabits(state.date);
    const hDone = habits.filter((h) => h.checked).length;
    $("ritual-habit-badge").textContent = `${hDone}/${habits.length}`;
    const dev = Bridge.getDeviceInfo();
    const alarm = Bridge.hasAndroid ? dev.alarmTime : settings.alarmTime;
    const blocked = Bridge.hasAndroid && alarm && dev.alarmAvailable === false;
    $("ritual-alarm-badge").textContent = blocked ? "系统通知已关闭" : alarm ? `每天 ${alarm} 提醒` : "点击设定时间";
  }

  /* ==================== Render: Tasks & Habits ==================== */
  function renderTasksAndHabits() {
    const day = Store.getDay(state.date);
    const tasks = day.tasks;
    const done = tasks.filter((t) => t.state === "done").length;
    const helpCount = tasks.filter((t) => t.state === "help").length;

    $("tasks-date-heading").textContent = formatDateZh(state.date) + " · 作业";
    $("tasks-date-summary").textContent = tasks.length
      ? `共 ${tasks.length} 项 · 已完成 ${done} 项${helpCount ? ` · ${helpCount} 项需要帮忙` : ""}`
      : "粘贴微信群作业通知，自动按科目整理";

    // Past unfinished banner
    const pastSlot = $("past-alert-slot");
    pastSlot.innerHTML = "";
    const past = Store.getPastUnfinished(state.date);
    if (past.length) {
      const totalPast = past.reduce((s, p) => s + p.count, 0);
      const box = document.createElement("div");
      box.className = "past-alert";
      box.innerHTML = `<span>之前还有 ${totalPast} 项作业未完成</span>`;
      const go = makeBtn("去查看", "btn btn-sm btn-outline", () => {
        openSheet("往日未完作业", "haruhi-2", (body) => {
          past.forEach((p) => {
            const b = makeBtn(`${p.date} · ${p.count} 项待完成`, "btn btn-outline btn-block", () => {
              state.date = p.date;
              closeSheet();
              renderAll();
            });
            body.appendChild(b);
          });
        });
      });
      box.appendChild(go);
      pastSlot.appendChild(box);
    }

    // Task cards
    const container = $("tasks-container");
    container.innerHTML = "";
    if (!tasks.length) {
      const empty = document.createElement("article");
      empty.className = "empty-panel";
      empty.innerHTML = `
        <div class="empty-panel-body">
          <h3>粘贴老师的作业通知</h3>
          <p>直接复制微信群里的文字贴进来，会自动识别语文、数学、英语等科目并估算时间。</p>
          <textarea class="textarea" id="inline-notice-input" placeholder="例如：\n语文：朗读课文两遍\n数学：练习册第 12 页第 1、2 题"></textarea>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-soft btn-sm" id="inline-try-example">填入示例</button>
            <button type="button" class="btn btn-primary btn-sm" style="flex:1" id="inline-parse-btn">整理成作业清单</button>
          </div>
        </div>
      `;
      container.appendChild(empty);
      $("inline-try-example").addEventListener("click", () => {
        $("inline-notice-input").value = Store.EXAMPLE_NOTICE;
      });
      $("inline-parse-btn").addEventListener("click", () => {
        const raw = $("inline-notice-input").value.trim();
        if (!raw) { toast("请先粘贴作业，或点「填入示例」体验"); return; }
        openReviewParsedSheet(raw);
      });
    } else {
      tasks.forEach((task) => {
        const card = document.createElement("article");
        card.className = "task-card";
        card.dataset.state = task.state;
        const stLabel = task.state === "done" ? "已完成" : task.state === "help" ? "需要帮忙" : "待完成";
        card.innerHTML = `
          <div class="task-top">
            <div class="task-main">
              <div class="task-badges">
                <span class="chip ${Store.subjectClass(task.subject)}">${esc(task.subject)}</span>
                <span class="state-tag ${task.state}">${stLabel}</span>
                <span class="state-tag tnum">约 ${task.minutes} 分钟</span>
              </div>
              <div class="task-title-text">${esc(task.title)}</div>
            </div>
            <button type="button" class="icon-btn" data-act="edit" aria-label="编辑作业"><svg><use href="#ic-edit"/></svg></button>
          </div>
          ${task.state === "help" ? `<div class="help-bubble">卡壳记录：${esc(task.note || "需要和妈妈一起看看")}</div>` : ""}
          <div class="task-actions"></div>
        `;
        card.querySelector('[data-act="edit"]').addEventListener("click", () => openEditTaskSheet(task));
        const actRow = card.querySelector(".task-actions");
        if (task.state === "done") {
          actRow.appendChild(makeBtn("撤销完成", "btn btn-outline btn-sm", () => mutateTask(task.id, { state: "todo" }, "已恢复为待完成")));
        } else {
          actRow.appendChild(makeBtn("开始专注", "btn btn-primary btn-sm", () => startFocusForTask(task)));
          actRow.appendChild(makeBtn("做完自查", "btn btn-soft btn-sm", () => openSelfCheckSheet(task)));
          actRow.appendChild(makeBtn(task.state === "help" ? "修改问题" : "卡住了", "btn btn-outline btn-sm", () => openHelpSheet(task)));
          actRow.appendChild(makeBtn("问 AI", "btn btn-outline btn-sm", () => askAiAboutTask(task)));
        }
        container.appendChild(card);
      });
    }

    // Habits checklist
    const habits = Store.getHabits(state.date);
    const hDone = habits.filter((h) => h.checked).length;
    $("habits-count-badge").textContent = `${hDone} / ${habits.length}`;
    if (state.role === "student" && state.tab === "tasks" && state.tasksSub === "habits") {
      document.body.dataset.scene = habits.length && hDone === habits.length ? "habits-done" : "habits";
    }

    const hList = $("habits-list");
    hList.innerHTML = "";
    habits.forEach((h) => {
      const row = document.createElement("div");
      row.className = "habit-item" + (h.checked ? " checked" : "");
      row.innerHTML = `
        <span class="habit-check"><svg><use href="#ic-check"/></svg></span>
        <span class="habit-text">${esc(h.label)}</span>
      `;
      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        Store.toggleHabit(state.date, h.id);
        renderAll();
      });
      if (h.custom) {
        const del = makeBtn("移除", "btn-ghost", () => {
          Store.removeHabit(state.date, h.id);
          renderAll();
          toast("已从当天起移除该习惯");
        });
        del.style.fontSize = "12px";
        row.appendChild(del);
      }
      hList.appendChild(row);
    });
  }

  function mutateTask(id, patch, msg) {
    const day = Store.getDay(state.date);
    const target = day.tasks.find((t) => t.id === id);
    if (!target) return;
    Object.assign(target, patch);
    Store.saveDay(state.date, day);
    renderAll();
    if (msg) toast(msg);
  }

  /* ==================== Task Sheets ==================== */
  function openAddTaskSheet(initialRaw = "") {
    openSheet("添加作业", "haruhi-1", (body) => {
      const seg = document.createElement("div");
      seg.className = "segmented";
      seg.innerHTML = `<button type="button" aria-selected="true">粘贴整段通知</button><button type="button" aria-selected="false">手动记一项</button>`;

      const batchWrap = document.createElement("div");
      batchWrap.innerHTML = `
        <label class="field">
          <span class="field-label">粘贴老师发的作业通知</span>
          <textarea class="textarea" id="sh-raw-notice" placeholder="${esc(Store.EXAMPLE_NOTICE)}">${esc(initialRaw)}</textarea>
        </label>
      `;
      const bAct = document.createElement("div");
      bAct.className = "sheet-actions";
      bAct.append(
        makeBtn("填入示例", "btn btn-soft btn-sm", () => { $("sh-raw-notice").value = Store.EXAMPLE_NOTICE; }),
        makeBtn("智能拆解核对", "btn btn-primary btn-sm", () => {
          const val = $("sh-raw-notice").value.trim();
          if (!val) { toast("先写一项作业，或点「填入示例」"); return; }
          openReviewParsedSheet(val);
        })
      );
      batchWrap.appendChild(bAct);

      const singleWrap = document.createElement("form");
      singleWrap.hidden = true;
      singleWrap.innerHTML = `
        <div class="form-row-2">
          <label class="field"><span class="field-label">科目</span>
            <select class="select" id="sh-subj">
              <option>语文</option><option>数学</option><option>英语</option><option>科学</option>
              <option>物理</option><option>化学</option><option>生物</option><option>历史</option>
              <option>地理</option><option>道德与法治</option><option>音乐</option><option>美术</option><option>体育</option><option>其他</option>
            </select>
          </label>
          <label class="field"><span class="field-label">预计分钟</span><input class="input tnum" id="sh-mins" type="number" min="1" max="180" value="15" required></label>
        </div>
        <label class="field"><span class="field-label">作业内容</span><textarea class="textarea" id="sh-title" placeholder="例如：完成练习册第 12 页第 1、2 题" required style="min-height:80px"></textarea></label>
        <div class="sheet-actions"><button type="submit" class="btn btn-primary btn-block">加入当天清单</button></div>
      `;
      singleWrap.addEventListener("submit", (e) => {
        e.preventDefault();
        const title = $("sh-title").value.trim();
        if (!title) return;
        const day = Store.getDay(state.date);
        day.tasks.push(Store.createTask({ subject: $("sh-subj").value, title, minutes: $("sh-mins").value }));
        Store.saveDay(state.date, day);
        closeSheet();
        renderAll();
        toast("已添加 1 项作业");
      });

      const tabs = seg.querySelectorAll("button");
      tabs[0].addEventListener("click", () => { tabs[0].setAttribute("aria-selected", "true"); tabs[1].setAttribute("aria-selected", "false"); batchWrap.hidden = false; singleWrap.hidden = true; });
      tabs[1].addEventListener("click", () => { tabs[1].setAttribute("aria-selected", "true"); tabs[0].setAttribute("aria-selected", "false"); batchWrap.hidden = true; singleWrap.hidden = false; });
      body.append(seg, batchWrap, singleWrap);
    });
  }

  function openReviewParsedSheet(raw) {
    const parsed = Store.parseNotice(raw);
    if (!parsed.length) { toast("没有识别出作业条目，请换一行写或改用手动录入"); return; }
    openSheet(`核对拆解结果（${parsed.length} 项）`, "eupho-3", (body) => {
      const list = document.createElement("div");
      list.style.display = "flex";
      list.style.flexDirection = "column";
      list.style.gap = "10px";

      const rows = [];
      function addRow(item) {
        const box = document.createElement("div");
        box.style.cssText = "padding:12px;border-radius:12px;background:var(--bg);border:1px solid var(--line)";
        box.innerHTML = `
          <div class="form-row-2">
            <label class="field" style="margin-bottom:8px"><span class="field-label">科目</span><input class="input r-subj" value="${esc(item.subject || "其他")}" style="padding:8px 10px"></label>
            <label class="field" style="margin-bottom:8px"><span class="field-label">分钟</span><input class="input tnum r-mins" type="number" min="1" max="180" value="${item.minutes || 15}" style="padding:8px 10px"></label>
          </div>
          <textarea class="textarea r-title" style="min-height:60px;padding:8px 10px">${esc(item.title || "")}</textarea>
        `;
        const rm = makeBtn("移除此项", "btn-ghost", () => {
          const i = rows.indexOf(box);
          if (i >= 0) rows.splice(i, 1);
          box.remove();
        });
        rm.style.fontSize = "12px";
        rm.style.padding = "4px 0 0";
        box.appendChild(rm);
        rows.push(box);
        list.appendChild(box);
      }

      parsed.forEach(addRow);
      const addMore = makeBtn("＋ 再补一项", "btn btn-soft btn-sm btn-block", () => addRow({ subject: "其他", title: "", minutes: 15 }));
      const actions = document.createElement("div");
      actions.className = "sheet-actions";
      actions.append(
        makeBtn("返回修改", "btn btn-outline btn-sm", () => openAddTaskSheet(raw)),
        makeBtn("全部加入清单", "btn btn-primary btn-sm", () => {
          const day = Store.getDay(state.date);
          const seen = new Set(day.tasks.map((t) => t.subject + "::" + t.title));
          let added = 0;
          rows.forEach((box) => {
            const subject = box.querySelector(".r-subj").value.trim() || "其他";
            const title = box.querySelector(".r-title").value.trim();
            const minutes = box.querySelector(".r-mins").value;
            if (!title || seen.has(subject + "::" + title)) return;
            day.tasks.push(Store.createTask({ subject, title, minutes }));
            seen.add(subject + "::" + title);
            added++;
          });
          Store.saveDay(state.date, day);
          closeSheet();
          renderAll();
          toast(added ? `已加入 ${added} 项作业到 ${formatDateZh(state.date)}` : "这些作业已经在清单里了");
        })
      );
      body.append(list, addMore, actions);
    });
  }

  function openEditTaskSheet(task) {
    openSheet("编辑作业", "eupho-1", (body) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <div class="form-row-2">
          <label class="field"><span class="field-label">科目</span><input class="input" id="ed-subj" value="${esc(task.subject)}" required></label>
          <label class="field"><span class="field-label">预计分钟</span><input class="input tnum" id="ed-mins" type="number" min="1" max="180" value="${task.minutes}" required></label>
        </div>
        <label class="field"><span class="field-label">作业内容</span><textarea class="textarea" id="ed-title" required>${esc(task.title)}</textarea></label>
      `;
      const row = document.createElement("div");
      row.className = "sheet-actions";
      row.style.justifyContent = "space-between";
      const del = makeBtn("删除作业", "btn btn-danger btn-sm", () => {
        confirmSheet("删除这项作业？", `将从当天清单移除「${task.title}」。`, "确认删除", () => {
          const day = Store.getDay(state.date);
          day.tasks = day.tasks.filter((t) => t.id !== task.id);
          Store.saveDay(state.date, day);
          renderAll();
          toast("已删除该作业");
        }, true);
      });
      const save = document.createElement("button");
      save.type = "submit";
      save.className = "btn btn-primary btn-sm";
      save.textContent = "保存修改";
      row.append(del, save);
      form.appendChild(row);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        mutateTask(task.id, {
          subject: $("ed-subj").value.trim() || "其他",
          minutes: Store.clampMinutes($("ed-mins").value),
          title: $("ed-title").value.trim()
        }, "作业已更新");
        closeSheet();
      });
      body.appendChild(form);
    });
  }

  function openSelfCheckSheet(task) {
    const hints = {
      "数学": "核对了题号、计算步骤和单位。",
      "语文": "核对了字词、标点、朗读或背诵要求。",
      "英语": "再读了一遍单词、拼写或跟读录音。"
    };
    openSheet("完成前自查", "keion-3", (body) => {
      const p = document.createElement("p");
      p.className = "card-meta";
      p.textContent = `${task.subject} · ${task.title}`;
      const c1 = makeCheckRow("我核对了老师的全部要求，没有漏题。");
      const c2 = makeCheckRow(hints[task.subject] || "我重新检查了一遍，补上了遗漏的地方。");
      const btn = makeBtn("自查无误，标记完成", "btn btn-primary btn-block", () => {
        if (!c1.checked() || !c2.checked()) { toast("请先勾选两项自查确认哦"); return; }
        mutateTask(task.id, { state: "done", note: "" }, "太棒了！又完成一项作业");
        closeSheet();
      });
      body.append(p, c1.el, c2.el, btn);
    });
  }

  function makeCheckRow(label) {
    let checked = false;
    const el = document.createElement("div");
    el.className = "habit-item";
    el.style.border = "1px solid var(--line)";
    el.style.borderRadius = "12px";
    el.style.padding = "12px";
    el.innerHTML = `<span class="habit-check"><svg><use href="#ic-check"/></svg></span><span class="habit-text" style="font-size:14px">${esc(label)}</span>`;
    el.addEventListener("click", () => {
      checked = !checked;
      el.classList.toggle("checked", checked);
    });
    return { el, checked: () => checked };
  }

  function openHelpSheet(task) {
    openSheet("记下卡住的问题", "bocchi-1", (body) => {
      const p = document.createElement("p");
      p.className = "card-meta";
      p.textContent = `${task.subject} · ${task.title}`;
      const ta = document.createElement("textarea");
      ta.className = "textarea";
      ta.placeholder = "写下哪一步卡住了，方便妈妈晚点帮你看（也可以直接发给 AI 讲解思路）";
      ta.value = task.note || "";
      const row = document.createElement("div");
      row.className = "sheet-actions";
      row.append(
        makeBtn("直接问 AI 思路", "btn btn-soft btn-sm", () => {
          closeSheet();
          askAiAboutTask(task, ta.value.trim());
        }),
        makeBtn("留给妈妈看", "btn btn-primary btn-sm", () => {
          const note = ta.value.trim() || "这道题有点卡壳，需要和妈妈一起看看。";
          mutateTask(task.id, { state: "help", note }, "已记录到妈妈手帐的「求助问题」里");
          closeSheet();
        })
      );
      body.append(p, ta, row);
    });
  }

  function askAiAboutTask(task, extraNote = "") {
    switchTab("focus", "ai");
    const prompt = `我在做【${task.subject}】作业：「${task.title}」${extraNote ? "，卡在这里：" + extraNote : ""}。请给我分步思路提示，先不要直接给最终答案。`;
    $("ai-input").value = prompt;
    $("ai-input").focus();
  }

  /* ==================== Pomodoro & Cinema Clock ==================== */
  const RING_LEN = 2 * Math.PI * 98; // ~615.75

  function startFocusForTask(task) {
    state.focusTaskId = task.id;
    state.focusTaskTitle = `${task.subject} · ${task.title}`;
    setFocusMinutes(task.minutes || 25, true);
    switchTab("focus", "pomodoro");
  }

  function setFocusMinutes(mins, autoStart = false) {
    const m = Store.clampMinutes(mins);
    state.focusMins = m;
    state.focusTotalMs = m * 60000;
    state.focusRemainMs = m * 60000;
    state.focusRunning = false;
    state.focusEndAt = 0;
    document.querySelectorAll("#focus-presets .preset-pill").forEach((b) =>
      b.setAttribute("aria-pressed", String(Number(b.dataset.mins) === m))
    );
    if (autoStart) toggleFocusTimer();
    else renderFocus();
  }

  function toggleFocusTimer() {
    if (state.focusRunning) {
      state.focusRemainMs = Math.max(0, state.focusEndAt - Date.now());
      state.focusRunning = false;
      state.focusEndAt = 0;
    } else {
      if (state.focusRemainMs <= 1000) state.focusRemainMs = state.focusTotalMs;
      state.focusEndAt = Date.now() + state.focusRemainMs;
      state.focusRunning = true;
    }
    renderFocus();
  }

  function resetFocusTimer() {
    state.focusRunning = false;
    state.focusEndAt = 0;
    state.focusRemainMs = state.focusTotalMs;
    renderFocus();
    toast("已重置计时");
  }

  function formatMMSS(ms) {
    const totalSec = Math.ceil(Math.max(0, ms) / 1000);
    const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const s = String(totalSec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function renderFocus() {
    const remain = state.focusRunning ? Math.max(0, state.focusEndAt - Date.now()) : state.focusRemainMs;
    const progress = state.focusTotalMs > 0 ? Math.min(1, Math.max(0, 1 - remain / state.focusTotalMs)) : 0;
    $("focus-ring-fg").style.strokeDashoffset = (RING_LEN * (1 - progress)).toFixed(2);
    $("focus-digits").textContent = formatMMSS(remain);
    $("focus-task-label").textContent = state.focusTaskTitle;
    $("focus-phase-label").textContent = state.focusRunning ? "专注进行中" : (remain < state.focusTotalMs && remain > 0 ? "已暂停" : "准备专注");
    $("btn-focus-toggle-text").textContent = state.focusRunning ? "暂停专注" : (remain < state.focusTotalMs && remain > 0 ? "继续专注" : "开始专注");

    // Guardian call info
    const phone = effectiveGuardianPhone();
    $("call-mom-title").textContent = phone ? `呼叫妈妈 · ${phone}` : "设置妈妈电话号码";
    $("call-mom-sub").textContent = phone ? "点击直接拨号联系妈妈" : "未配对也可在本机保存家长号码";

    // Android pin button
    const dev = Bridge.getDeviceInfo();
    $("btn-screen-pin").hidden = !Bridge.hasAndroid;
    $("screen-pin-title").textContent = dev.pinned ? "解除屏幕固定" : "固定当前专注屏幕";

    // Inline Cinema mode styling
    $("inline-cinema-stage").hidden = state.cinemaPlain;
    document.body.classList.toggle("plain-clock", state.cinemaPlain);
    $("btn-inline-pause-video").hidden = state.cinemaPlain;
    $("btn-inline-pause-video").textContent = state.cinemaVideoPaused ? "播放画面" : "暂停画面";
    $("btn-inline-mode-anime").classList.toggle("active", !state.cinemaPlain);
    $("btn-inline-mode-plain").classList.toggle("active", state.cinemaPlain);
    $("inline-cinema-tag").textContent = state.cinemaPlain ? "极简纯时钟" : (state.cinemaVideoPaused ? "画面已暂停" : "孤独摇滚！· 静音循环");

    // Update wall clock text
    const bj = Store.beijingNow();
    const hh = String(bj.getUTCHours()).padStart(2, "0");
    const mm = String(bj.getUTCMinutes()).padStart(2, "0");
    const dateLine = `${bj.getUTCFullYear()} / ${String(bj.getUTCMonth() + 1).padStart(2, "0")} / ${String(bj.getUTCDate()).padStart(2, "0")}`;
    $("inline-cinema-time").innerHTML = `${hh}<span class="colon">:</span>${mm}`;
    $("inline-cinema-date").textContent = dateLine;

    // Update Fullscreen Overlay if visible
    if (!$("cinema-overlay").hidden) {
      $("overlay-video-box").hidden = state.cinemaPlain;
      $("btn-overlay-toggle-plain").textContent = state.cinemaPlain ? "显示动画" : "纯时钟";
      const showCountdown = !state.overlayClockMode && (state.focusRunning || remain < state.focusTotalMs);
      if (showCountdown) {
        const [mStr, sStr] = formatMMSS(remain).split(":");
        $("overlay-time").innerHTML = `${mStr}<span class="colon">:</span>${sStr}`;
        $("overlay-sub").textContent = `${state.focusTaskTitle} · ${state.focusRunning ? "倒计时中" : "已暂停"}`;
        $("btn-overlay-pause-timer").hidden = false;
        $("btn-overlay-pause-timer").textContent = state.focusRunning ? "暂停计时" : "继续计时";
      } else {
        $("overlay-time").innerHTML = `${hh}<span class="colon">:</span>${mm}`;
        $("overlay-sub").textContent = `${dateLine} · 北京时间`;
        $("btn-overlay-pause-timer").hidden = !state.focusRunning;
      }
      $("btn-overlay-ai").hidden = Api.aiAccess().blocked;
    }
  }

  function syncInlineCinemaVideo() {
    const v1 = $("inline-cinema-video");
    const shouldPlay1 = state.role === "student" && state.tab === "focus" && state.focusSub === "cinema" && !state.cinemaPlain && !state.cinemaVideoPaused && $("cinema-overlay").hidden;
    if (shouldPlay1) v1.play().catch(() => {}); else v1.pause();

    const v2 = $("overlay-cinema-video");
    const shouldPlay2 = !$("cinema-overlay").hidden && !state.cinemaPlain && !state.cinemaVideoPaused;
    if (shouldPlay2) v2.play().catch(() => {}); else v2.pause();
  }

  function followMotionPreference(event) {
    state.cinemaVideoPaused = event.matches;
    renderFocus();
    syncInlineCinemaVideo();
  }
  if (motionPreference.addEventListener) motionPreference.addEventListener("change", followMotionPreference);
  else motionPreference.addListener(followMotionPreference);

  function openCinemaOverlay(preferClock = false) {
    state.overlayClockMode = preferClock;
    $("cinema-overlay").hidden = false;
    document.body.style.overflow = "hidden";
    renderFocus();
    syncInlineCinemaVideo();
  }

  function closeCinemaOverlay() {
    if ($("cinema-overlay").hidden) return;
    $("cinema-overlay").hidden = true;
    document.body.style.overflow = "";
    syncInlineCinemaVideo();
  }

  /* ==================== DeepSeek AI Tutor ==================== */
  function aiStatus(access) {
    if (access.blocked) return "作业时段 · 妈妈尚未开放问答";
    if (access.channel === "family") return "问答通过家庭服务发送";
    if (access.channel !== "none") return "家庭 DeepSeek 已就绪";
    return "从家庭安装卡开通问答";
  }

  function renderAi() {
    const access = Api.aiAccess();
    $("ai-channel-status").textContent = aiStatus(access);
    const box = $("ai-messages");
    box.innerHTML = "";
    if (!state.aiTurns.length) {
      const welcome = document.createElement("div");
      welcome.className = "ai-bubble system";
      welcome.textContent = "卡在某道题时，把题目和你的想法发给我，我会一步步提示你思路。";
      box.appendChild(welcome);
    } else {
      state.aiTurns.forEach((m) => {
        const b = document.createElement("div");
        b.className = "ai-bubble " + (m.role === "user" ? "user" : "assistant");
        b.textContent = m.content;
        box.appendChild(b);
      });
    }
    if (state.aiBusy) {
      const wait = document.createElement("div");
      wait.className = "ai-bubble system";
      wait.textContent = "DeepSeek 正在整理讲解思路…";
      box.appendChild(wait);
    }
    box.scrollTop = box.scrollHeight;
    $("ai-send-btn").disabled = state.aiBusy || access.blocked;
    $("ai-input").disabled = access.blocked;
    document.querySelectorAll("#ai-prompts button").forEach(b => { b.disabled = access.blocked || state.aiBusy; });
  }

  function openAiConfigSheet() {
    const access = Api.aiAccess();
    openSheet("学习助手", "haruhi-1", (body) => {
      const info = document.createElement("p");
      info.className = "card-meta";
      info.textContent = access.channel === "none"
        ? "用手机扫 Mac 上的「一番战家庭安装卡」。安卓下载安装包，iPhone 点「打开我的书桌」。已经与妈妈配对的手机也可以通过家庭服务提问。"
        : aiStatus(access) + "。你发送的问题和最近几轮对话会交给 DeepSeek。";
      body.appendChild(info);
      if (state.aiTurns.length) body.appendChild(makeBtn("清空这次对话", "btn btn-outline btn-block", () => {
        state.aiTurns = []; renderAi(); closeSheet();
      }));
    });
  }

  async function sendAiQuestion(text) {
    const q = String(text || "").trim();
    if (!q || state.aiBusy) return;
    const nextTurns = state.aiTurns.slice(-6).concat({ role: "user", content: q });
    state.aiTurns = nextTurns;
    state.aiBusy = true;
    $("ai-input").value = "";
    renderAi();
    try {
      const res = await Api.askDeepSeek(nextTurns);
      state.aiTurns = state.aiTurns.concat({ role: "assistant", content: res.reply });
    } catch (e) {
      state.aiTurns.pop();
      $("ai-input").value = q;
      if (e.code === "NEED_AI_CONFIG") {
        toast("打开家庭安装卡即可开通问答");
        openAiConfigSheet();
      } else {
        toast(e.message || "暂时没有收到回答，请稍后再试");
      }
    } finally {
      state.aiBusy = false;
      renderAi();
    }
  }

  /* ==================== Running & Location ==================== */
  function activeRunSnapshot() {
    // 1. Prefer Android native foreground run service if running
    const native = Bridge.getNativeRunState();
    if (native && native.active) {
      return {
        source: "native",
        active: true,
        indoor: Boolean(native.indoor),
        startedAt: native.startedAt,
        endedAt: null,
        meters: Number(native.meters) || 0,
        points: native.points || [],
        sharing: Boolean(native.sharing),
        note: native.note || ""
      };
    }
    if (state.webRun) {
      return {
        source: "web",
        active: true,
        indoor: Boolean(state.webRun.indoor),
        startedAt: state.webRun.startedAt,
        endedAt: null,
        meters: MapView.totalDistance(state.webRun.points),
        points: state.webRun.points,
        sharing: state.webSharing,
        note: state.webRun.note || ""
      };
    }
    // Otherwise view latest or selected history run (merge native + web)
    const allRuns = getCombinedRuns();
    const sel = allRuns.find((r) => r.id === state.selectedRunId) || allRuns[0] || null;
    return {
      source: "history",
      active: false,
      indoor: sel ? Boolean(sel.indoor) : false,
      startedAt: sel ? sel.startedAt : 0,
      endedAt: sel ? sel.endedAt : 0,
      meters: sel ? (sel.meters != null ? sel.meters : MapView.totalDistance(sel.points || [])) : 0,
      points: sel ? (sel.points || []) : [],
      sharing: Boolean((native && native.sharing) || state.webSharing),
      note: (native && native.note) || "",
      selected: sel
    };
  }

  function getCombinedRuns() {
    const webRuns = Store.getRuns();
    const native = Bridge.getNativeRunState();
    const nativeRuns = (native && Array.isArray(native.history)) ? native.history : [];
    const byId = new Map();
    nativeRuns.forEach((r) => byId.set(r.id, r));
    webRuns.forEach((r) => {
      const nativeRun = byId.get(r.id);
      if (!nativeRun) byId.set(r.id, r);
      else if (r.uploaded) nativeRun.uploaded = true;
    });
    return Array.from(byId.values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  }

  function renderRun() {
    const snap = activeRunSnapshot();
    const elapsedSec = snap.startedAt ? Math.max(0, Math.floor(((snap.endedAt || Date.now()) - snap.startedAt) / 1000)) : 0;
    const km = (snap.meters / 1000).toFixed(2);
    const speed = elapsedSec > 0 ? ((snap.meters / elapsedSec) * 3.6).toFixed(1) : "0.0";
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
    const ss = String(elapsedSec % 60).padStart(2, "0");

    $("run-stat-km").textContent = km;
    $("run-stat-time").textContent = `${mm}:${ss}`;
    $("run-stat-speed").textContent = speed;
    $("run-mode-badge").textContent = snap.active
      ? (snap.indoor ? "室内自由计时中" : "室外轨迹记录中")
      : "户外 GPS / 室内双模";

    $("btn-run-start-text").textContent = snap.active ? "结束并保存" : "开始户外跑";
    $("btn-run-indoor").hidden = snap.active;
    $("btn-run-start").style.gridColumn = snap.active ? "1 / -1" : "";

    $("run-status-note").textContent = snap.note || (snap.active
      ? (snap.indoor ? "正在记录室内运动时长，随时可点「结束并保存」。" : "正在采集位置点，移动后会自动勾勒路线并计算配速。")
      : "支持室外 GPS 轨迹与室内自由计时；未配对家庭服务时数据安全保存在本机。");

    const fam = Store.getFamily();
    const paired = Boolean(fam && fam.paired);
    $("btn-share-location").textContent = snap.sharing
      ? "正在向妈妈共享实时位置 · 点此停止"
      : (paired ? "向妈妈共享实时位置（当前关闭）" : "连接家庭服务后可向妈妈共享实时位置");

    MapView.render($("run-track-map"), snap.points, { id:snap.startedAt, active:snap.active, ended:!snap.active, indoor:snap.indoor });

    // History list
    const list = getCombinedRuns();
    $("run-history-count").textContent = `${list.length} 次`;
    const box = $("run-history-list");
    box.innerHTML = "";
    if (!list.length) {
      box.innerHTML = `<p class="card-meta">还没有跑步记录，点击上方按钮马上开始吧。</p>`;
    } else {
      list.slice(0, 8).forEach((run) => {
        const sec = Math.max(0, Math.floor(((run.endedAt || run.startedAt) - run.startedAt) / 1000));
        const meters = run.meters != null ? run.meters : MapView.totalDistance(run.points || []);
        const row = document.createElement("div");
        row.className = "menu-item";
        row.style.cursor = "pointer";
        const d = new Date(run.startedAt);
        const label = `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
        row.innerHTML = `
          <span class="menu-icon ${run.indoor ? "sky" : "ok"}"><svg><use href="#ic-run"/></svg></span>
          <span class="menu-copy">
            <strong class="tnum">${run.indoor ? "室内计时跑" : (meters / 1000).toFixed(2) + " 公里"} · ${Math.floor(sec / 60)}分${String(sec % 60).padStart(2, "0")}秒</strong>
            <small>${label} · ${run.points ? run.points.length : 0} 个轨迹点</small>
          </span>
        `;
        row.addEventListener("click", () => { state.selectedRunId = run.id; renderRun(); toast("已切换查看本次运动轨迹"); });
        if (paired && !run.uploaded && run.points && run.points.length) {
          const up = makeBtn("发给妈妈", "btn btn-soft btn-sm", async (e) => {
            e.stopPropagation();
            try {
              await Api.uploadRun(run);
              run.uploaded = true;
              Store.saveRun(run);
              renderRun();
              toast("本次运动轨迹已发送给妈妈");
            } catch (err) { toast(err.message); }
          });
          row.appendChild(up);
        }
        box.appendChild(row);
      });
    }
  }

  function startRunFlow(indoor) {
    const snap = activeRunSnapshot();
    if (snap.active) {
      stopRunFlow();
      return;
    }
    if (Bridge.hasAndroid) {
      Bridge.startNativeRun(indoor);
      return;
    }
    // Web / iPhone Safari flow
    const run = { id: Store.uid(), indoor, startedAt: Date.now(), endedAt: null, points: [], uploaded: false, note: "" };
    state.webRun = run;
    if (!indoor) {
      if (!navigator.geolocation) {
        run.indoor = true;
        run.note = "当前浏览器不支持定位，已自动切换为室内自由计时模式。";
      } else {
        run.note = "正在请求浏览器定位信号…";
        state.webGeoWatch = navigator.geolocation.watchPosition(
          (pos) => {
            if (!state.webRun || state.webRun.id !== run.id) return;
            const c = pos.coords;
            const pt = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy || 20, at: Date.now() };
            const prev = run.points[run.points.length - 1];
            if (!prev || pt.at - prev.at >= 2000) {
              run.points.push(pt);
              run.note = `已定位（精度约 ${Math.round(pt.accuracy)} 米）`;
              if (state.webSharing) Api.pushLocation(pt, ++state.locSeq).catch(() => {});
              renderRun();
            }
          },
          (err) => {
            if (!state.webRun) return;
            run.note = err.code === 1
              ? "未授予定位权限，已继续按计时模式记录（可在浏览器设置中允许定位）。"
              : "室内或遮挡处 GPS 信号较弱，正在继续计时并等待信号。";
            renderRun();
          },
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
        );
      }
    }
    renderRun();
  }

  function stopRunFlow() {
    if (Bridge.hasAndroid) {
      Bridge.stopNativeRun();
      return;
    }
    if (state.webGeoWatch != null) {
      navigator.geolocation.clearWatch(state.webGeoWatch);
      state.webGeoWatch = null;
    }
    if (state.webRun) {
      state.webRun.endedAt = Date.now();
      state.webRun.meters = MapView.totalDistance(state.webRun.points);
      Store.saveRun(state.webRun);
      state.selectedRunId = state.webRun.id;
      state.webRun = null;
      toast("本次运动已保存到本机");
    }
    renderRun();
  }

  /* ==================== Family & Guard & More ==================== */
  function renderGuard(dev) {
    $("android-guard-card").hidden = !Bridge.hasAndroid;
    if (!Bridge.hasAndroid) return;

    const enabled = Boolean(dev.accessibilityOn);
    const connected = enabled && dev.accessibilityRunning !== false;
    const testing = connected && dev.quickLockRemainSec > 0;
    const paused = Boolean(dev.pausedBlocking);
    const count = Number(dev.blockedAppCount) || 0;
    let status, note;
    if (!enabled) {
      status = "未开启";
      note = "点下方按钮，在系统里找到「一番战家庭版 · 学习守护」并确认开启。";
    } else if (!connected) {
      status = "等待系统连接";
      note = "系统权限已开启。服务连接后，这里会自动更新。";
    } else if (testing) {
      status = "试用中";
      note = "可以切换应用试一试。20 秒后自动结束试用，恢复原有课表。";
    } else if (paused) {
      status = "已暂停";
      note = "恢复守护后，会继续按课表限制应用。";
    } else if (!dev.strictMode && !count) {
      status = "已开启";
      note = "点「选择要限制的应用」，勾选作业时段想要限制的应用。";
    } else {
      status = dev.studyingNow ? "作业时段中" : "已开启";
      note = "作业时段打开受限应用时，守护会尝试带你回到一番战。";
    }
    const pill = $("guard-ready-pill");
    pill.textContent = status;
    pill.className = "state-tag " + (connected && (!paused || testing) ? "done" : "help");
    $("guard-note").textContent = note;

    $("btn-guard-a11y").hidden = connected;
    $("btn-guard-a11y").textContent = enabled ? "查看系统设置" : "开启学习守护";
    $("btn-guard-test-lock").hidden = !connected || (paused && !testing);
    $("btn-guard-test-lock").textContent = testing ? `结束试用（剩 ${dev.quickLockRemainSec} 秒）` : "试用 20 秒";
    $("btn-guard-pause").hidden = !connected || testing;
    $("btn-guard-pause").textContent = paused ? "恢复守护" : "暂停守护";
    $("btn-guard-pause").className = paused ? "btn btn-primary" : "btn btn-soft";

    $("guard-scope").hidden = !connected || testing;
    $("guard-strict-toggle").checked = Boolean(dev.strictMode);
    $("guard-mode-desc").textContent = dev.strictMode ? "保留一番战和系统电话。" : "只限制你选中的应用。";
    $("btn-guard-apps").hidden = Boolean(dev.strictMode);
    $("guard-apps-sub").textContent = `已选 ${count} 个应用`;

    $("btn-guard-manage-a11y").hidden = !connected;
    $("btn-guard-popup").hidden = !dev.isXiaomi;
    $("guard-overlay-sub").textContent = dev.overlayGranted ? "悬浮窗已允许" : "需要时可开启悬浮窗";
    $("btn-guard-preview-overlay").hidden = !connected || !dev.overlayGranted || paused || testing;
    $("guard-power-sub").textContent = dev.batteryExempt ? "已放宽电池优化" : "查看手机的电池策略";
    $("guard-perms-sub").textContent = `通知${dev.notifications ? "已允许" : "未允许"} · 定位${dev.location ? "已允许" : "未允许"}`;
  }

  function renderFamilyAndMore() {
    const fam = Store.getFamily();
    const srv = Api.activeServer();
    const s = Store.getSettings();
    const dev = Bridge.getDeviceInfo();

    if (fam && fam.paired) {
      $("fam-status-title").textContent = "已与妈妈手机同步";
      $("fam-status-desc").textContent = `服务地址：${srv.origin || "当前站点"} · ${Store.formatPlanSummary(fam.plan)}`;
      $("btn-fam-pair").hidden = true;
      $("btn-fam-unpair").hidden = false;
    } else if (srv.origin) {
      $("fam-status-title").textContent = "家庭服务已就绪 · 待配对";
      $("fam-status-desc").textContent = `当前服务：${srv.origin}。生成配对码发给妈妈即可实时同步课表与运动。`;
      $("btn-fam-pair").hidden = false;
      $("btn-fam-unpair").hidden = Boolean(!fam);
    } else {
      $("fam-status-title").textContent = "本机书桌";
      $("fam-status-desc").textContent = "作业和跑步记录保存在这台手机上。连接家庭服务后可以同步妈妈的课表。";
      $("btn-fam-pair").hidden = false;
      $("btn-fam-unpair").hidden = true;
    }

    renderGuard(dev);

    // More settings subtitles
    $("more-ai-sub").textContent = aiStatus(Api.aiAccess());
    const phone = effectiveGuardianPhone();
    $("more-phone-sub").textContent = phone ? `当前号码：${phone}` : "未设置（点击填写）";
    $("more-pin-sub").textContent = s.parentPin ? "已开启 4 位密码保护（防自行解锁）" : "未开启（建议开启，防锁机被自行解除）";
    $("device-footer-info").textContent = `一番战家庭版 3.2.1 · 当前环境：${dev.brand || "现代浏览器"}`;
  }

  /* ==================== Sheets: Alarm, Local Plan, Server, Pair, Phone, PIN, Gift, Credits ==================== */
  function openAlarmSheet() {
    const dev = Bridge.getDeviceInfo();
    const saved = (Bridge.hasAndroid ? dev.alarmTime : Store.getSettings().alarmTime) || "";
    openSheet("每日作业提醒", "haruhi-2", (body) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label class="field">
          <span class="field-label">每天几点提醒检查作业与收书包？</span>
          <input class="input tnum" type="time" id="sh-alarm-time" value="${saved || "19:30"}" required>
        </label>
        <p class="card-meta" style="margin-bottom:12px">${Bridge.hasAndroid
          ? "小米 / OPPO 安卓版将调用系统定时通知，到点直接推送到通知栏（点击通知直达书桌）。"
          : "iPhone Safari 在书桌打开时会准点提示；如需锁屏必达，点击下方一键加入 iOS 系统日历每日提醒！"}</p>
      `;
      const row = document.createElement("div");
      row.className = "sheet-actions";
      if (saved) row.appendChild(makeBtn("关闭提醒", "btn btn-danger btn-sm", () => { Bridge.clearDailyAlarm(); closeSheet(); renderAll(); toast("已关闭每日提醒"); }));
      const saveBtn = document.createElement("button");
      saveBtn.type = "submit";
      saveBtn.className = "btn btn-primary btn-sm";
      saveBtn.textContent = saved ? "更新提醒时间" : "开启每日提醒";
      row.appendChild(saveBtn);
      form.appendChild(row);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const t = $("sh-alarm-time").value;
        if (!t) return;
        Bridge.setDailyAlarm(t);
        closeSheet();
        renderAll();
        if (!Bridge.hasAndroid) toast(`已开启每日 ${t} 提醒`);
      });
      body.appendChild(form);
      if (!Bridge.hasAndroid) {
        body.appendChild(makeBtn("导出到 iPhone / 系统日历（.ics）", "btn btn-soft btn-block", () => {
          Bridge.downloadDailyICS($("sh-alarm-time").value || "19:30");
          toast("已生成日历日程，在手机中确认添加即可锁屏准点提醒");
        }));
      }
    });
  }

  function openServerConfigSheet(prefill = "") {
    if (Store.getFamily()?.paired) { toast("更换服务前，请先解除当前配对"); return; }
    const cur = Api.activeServer();
    const initial = prefill || (cur.origin ? cur.origin + (cur.pin ? "/#pin=" + cur.pin : "") : "");
    openSheet("配置家庭服务地址", "eupho-2", (body) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <p class="card-meta" style="margin-bottom:10px">在家庭 Mac 运行「启动家庭服务」后，粘贴局域网地址（含 #pin=...）或自家公网 HTTPS 地址。不需要远程同步时留空即可。</p>
        <label class="field">
          <span class="field-label">家庭服务地址</span>
          <input class="input" id="sh-srv-url" type="url" placeholder="https://192.168.1.10:8843/#pin=..." value="${esc(initial)}">
        </label>
        <p class="card-meta" id="sh-srv-msg" style="color:var(--accent);min-height:18px"></p>
      `;
      const row = document.createElement("div");
      row.className = "sheet-actions";
      row.appendChild(makeBtn("恢复独立本机", "btn btn-outline btn-sm", () => {
        Store.saveSettings({ serverOrigin: "", serverPin: "", ignoreHomeServer: true });
        closeSheet();
        renderAll();
        toast("已切换回独立本机模式");
      }));
      const testBtn = document.createElement("button");
      testBtn.type = "submit";
      testBtn.className = "btn btn-primary btn-sm";
      testBtn.textContent = "验证并保存";
      row.appendChild(testBtn);
      form.appendChild(row);

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const raw = $("sh-srv-url").value.trim();
        if (!raw) { toast("请输入完整地址"); return; }
        testBtn.disabled = true;
        $("sh-srv-msg").textContent = "正在连通测试…";
        try {
          const target = Api.parseServerAddress(raw);
          if (!Bridge.hasAndroid && target.origin !== location.origin) {
            if (!target.origin.startsWith("https://")) throw new Error("请使用家庭服务的 HTTPS 地址");
            location.assign(target.origin + "/#parent");
            return;
          }
          const parsed = await Api.probeServer(raw);
          Store.saveSettings({ serverOrigin: parsed.origin, serverPin: parsed.pin, ignoreHomeServer: false });
          closeSheet();
          renderAll();
          toast("家庭服务验证成功！现在可以生成配对码或登录妈妈端");
        } catch (err) {
          $("sh-srv-msg").textContent = err.message;
        } finally {
          testBtn.disabled = false;
        }
      });
      body.appendChild(form);
    });
  }

  async function openPairCodeSheet() {
    if (!Api.activeServer().origin) {
      toast("请先配置并验证家庭服务地址");
      openServerConfigSheet();
      return;
    }
    openSheet("生成给妈妈的配对码", "keion-2", (body) => {
      const status = document.createElement("p");
      status.className = "card-meta";
      status.textContent = "正在向家庭服务申请 15 分钟有效配对码…";
      body.appendChild(status);
      Api.createPairCode().then((fam) => {
        body.innerHTML = "";
        const codeBox = document.createElement("div");
        codeBox.style.cssText = "padding:14px;border-radius:12px;background:var(--surface-tint);border:1px solid var(--accent-soft-2);font-family:var(--font-mono);font-size:14px;word-break:break-all;user-select:all;color:var(--accent-deep)";
        codeBox.textContent = fam.code;
        const tip = document.createElement("p");
        tip.className = "card-meta";
        tip.textContent = `有效期至 ${Store.formatClock(fam.expires)}（北京时间）。请妈妈在「妈妈手帐 → 云端同步」中粘贴此配对码。`;
        const row = document.createElement("div");
        row.className = "sheet-actions";
        row.append(
          makeBtn("复制配对码", "btn btn-soft btn-sm", async () => {
            try { await navigator.clipboard.writeText(fam.code); toast("已复制配对码"); }
            catch (e) { toast("请长按上方配对码复制"); }
          }),
          makeBtn("分享给妈妈", "btn btn-primary btn-sm", () => {
            const link = Api.activeServer().origin + "/#pair=" + fam.code;
            if (!Bridge.shareText("一番战配对码", link)) toast("请点「复制配对码」发送给妈妈");
          }),
          makeBtn("刷新状态", "btn btn-outline btn-sm", async () => {
            try {
              const after = await Api.syncDevice();
              if (after && after.paired) { closeSheet(); renderAll(); toast("配对成功！已同步妈妈课表"); }
              else toast("妈妈尚未确认绑定，请稍后再试");
            } catch (err) { toast(err.message); }
          })
        );
        body.append(codeBox, tip, row);
      }).catch((err) => {
        status.style.color = "var(--danger)";
        status.textContent = err.message;
      });
    });
  }

  function openGuardianPhoneSheet() {
    openSheet("家长联系电话", "kirino-mom", (body) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label class="field">
          <span class="field-label">妈妈的手机号码</span>
          <input class="input tnum" id="sh-gphone" type="tel" placeholder="例如 13800138000" value="${esc(effectiveGuardianPhone())}">
        </label>
        <p class="card-meta" style="margin-bottom:12px">设置后，在专注时钟与全屏暗室界面可以一键呼叫妈妈。</p>
        <button type="submit" class="btn btn-primary btn-block">保存号码</button>
      `;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = $("sh-gphone").value.trim().replace(/[\s()-]/g, "");
        if (v && !/^\+?\d{3,20}$/.test(v)) { toast("请输入有效的电话号码"); return; }
        Store.saveSettings({ guardianPhone: v });
        const f = Store.getFamily(), sv = Api.activeServer();
        Bridge.syncPlanToNative((f && f.paired && f.plan) || Store.getSettings().localPlan, Boolean(f && f.paired), sv.origin, sv.pin, (f && f.token) || "");
        closeSheet();
        renderAll();
        toast(v ? "已保存家长电话" : "已清除家长电话");
      });
      body.appendChild(form);
    });
  }

  function openPinSetupSheet() {
    const cur = Store.getSettings().parentPin;
    openSheet("家长手帐安全锁", "eupho-2", (body) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label class="field">
          <span class="field-label">设置 4 位数字密码（留空可关闭）</span>
          <input class="input tnum" id="sh-pin" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="4 位数字，例如 1234" value="">
        </label>
        <div class="sheet-actions">
          ${cur ? '<button type="button" class="btn btn-danger btn-sm" id="sh-pin-off">关闭密码</button>' : ''}
          <button type="submit" class="btn btn-primary btn-sm">保存</button>
        </div>
      `;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = $("sh-pin").value.trim();
        if (v && !/^\d{4}$/.test(v)) { toast("请输入 4 位数字密码"); return; }
        Store.saveSettings({ parentPin: v });
        const f = Store.getFamily(), sv = Api.activeServer();
        Bridge.syncPlanToNative((f && f.paired && f.plan) || Store.getSettings().localPlan, Boolean(f && f.paired), sv.origin, sv.pin, (f && f.token) || "");
        closeSheet();
        renderAll();
        toast(v ? "已开启家长手帐密码锁" : "已关闭密码锁");
      });
      body.appendChild(form);
      if (cur) {
        $("sh-pin-off").addEventListener("click", () => {
          Store.saveSettings({ parentPin: "" });
          const f = Store.getFamily(), sv = Api.activeServer();
          Bridge.syncPlanToNative((f && f.paired && f.plan) || Store.getSettings().localPlan, Boolean(f && f.paired), sv.origin, sv.pin, (f && f.token) || "");
          closeSheet();
          renderAll();
          toast("已关闭密码锁");
        });
      }
    });
  }

  function openPinPrompt(expected, onSuccess) {
    openSheet("验证家长密码", "kirino-mom", (body) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label class="field">
          <span class="field-label">请输入 4 位家长密码</span>
          <input class="input tnum" id="sh-pin-check" type="password" inputmode="numeric" maxlength="4" placeholder="••••" autofocus required>
        </label>
        <button type="submit" class="btn btn-primary btn-block">进入妈妈手帐</button>
      `;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if ($("sh-pin-check").value.trim() === expected) {
          closeSheet();
          onSuccess();
        } else {
          toast("密码不对哦，请重新输入");
        }
      });
      body.appendChild(form);
    });
  }

  function openPowerGuideSheet() {
    const dev = Bridge.getDeviceInfo();
    openSheet("锁屏保活与系统设置", "keion-2", (body) => {
      const p = document.createElement("p");
      p.className = "card-meta";
      p.textContent = dev.isOppo
        ? "OPPO / ColorOS：可在应用信息的「耗电管理」中允许后台运行，减少锁屏时跑步轨迹和作业提醒被系统中断。"
        : "小米澎湃 OS / MIUI：建议将本应用的省电策略设为「无限制」，并按需允许后台自启动，减少熄屏时运动记录中断。";
      body.appendChild(p);
      body.appendChild(makeBtn(dev.batteryExempt ? "✓ 已放宽 Android 电池优化" : "一键申请放宽电池优化", "btn btn-primary btn-block", () => Bridge.requestBatteryExempt()));
      body.appendChild(makeBtn("打开厂商省电策略页", "btn btn-soft btn-block", () => Bridge.openPowerSettings()));
      body.appendChild(makeBtn("打开后台自启动管理", "btn btn-outline btn-block", () => Bridge.openAutostartSettings()));
      body.appendChild(makeBtn("打开本应用系统信息页", "btn btn-outline btn-block", () => Bridge.openAppSettings()));
    });
  }

  function openGiftSheet() {
    openSheet("给妈妈的生日信", "keion-1", (body) => {
      const box = document.createElement("div");
      box.className = "letter-paper";
      box.innerHTML = `
        <p><strong>妈妈，生日快乐！</strong></p>
        <p>做这本「一番战」家庭学习手帐，是想把一点晚上的时间还给你。让妹妹自己记作业、估时间、专注打卡、睡前收好书包。等她真的遇到难题需要你时，你再把椅子搬过来。</p>
        <p>等妹妹收好书包，希望你手边的那杯茶还热着。</p>
        <div class="letter-sign"><img src="brand/icon-128.png" alt="加藤惠"><span>一番战 · 家庭学习手帐</span></div>
      `;
      body.append(box, makeBtn("收下这份心意", "btn btn-primary btn-block", closeSheet));
    });
  }

  function openCreditsSheet() {
    openSheet("动画画面出处与致谢", "bocchi-2", (body) => {
      const items = [
        ["《路人女主的养成方法 Fine》", "加藤惠 · 官方角色立绘（应用图标与徽章）"],
        ["《我的妹妹哪有这么可爱！》", "第一季第 7 话 / 第二季第 1 话 · 书桌与家长刊头"],
        ["《孤独摇滚！》", "第 5、6、12 话剧照 & 官网循环动画 · 专注时钟与跑步"],
        ["《吹响吧！上低音号》", "第 3、10、12 话剧照 · 课表与家庭连接"],
        ["《凉宫春日的忧郁》", "第 1、8、27 话剧照 · 记作业、提醒与 AI 问答"],
        ["《轻音少女》", "第 2、5、12 话剧照 · 收书包打卡与成就时刻"]
      ];
      items.forEach(([title, desc]) => {
        const div = document.createElement("div");
        div.style.cssText = "padding:10px 0;border-bottom:1px solid var(--line)";
        div.innerHTML = `<strong style="display:block;font-size:14px">${esc(title)}</strong><span class="card-meta">${esc(desc)}</span>`;
        body.appendChild(div);
      });
    });
  }

  /* ==================== Parent Mode Rendering & Cloud Sync ==================== */
  function renderParent() {
    if (state.role !== "parent") return;
    const day = Store.getDay(state.date);
    const helps = day.tasks.filter((t) => t.state === "help");
    $("parent-help-count").textContent = `${helps.length} 项`;
    const list = $("parent-help-list");
    list.innerHTML = "";
    if (!helps.length) {
      list.innerHTML = `<p class="card-meta">妹妹今天没有标记卡壳求助的题目，真棒！</p>`;
    } else {
      helps.forEach((t) => {
        const card = document.createElement("div");
        card.className = "task-card";
        card.dataset.state = "help";
        card.style.marginBottom = "10px";
        card.innerHTML = `
          <div class="task-top">
            <div class="task-main">
              <div class="task-badges"><span class="chip ${Store.subjectClass(t.subject)}">${esc(t.subject)}</span></div>
              <div class="task-title-text">${esc(t.title)}</div>
            </div>
          </div>
          <div class="help-bubble">${esc(t.note || "需要一起看看")}</div>
        `;
        const btn = makeBtn("已讲解，交还给妹妹继续做", "btn btn-primary btn-sm", () => {
          mutateTask(t.id, { state: "todo", note: "" }, "已交还给妹妹");
        });
        card.appendChild(btn);
        list.appendChild(card);
      });
    }

    // Active plan in parent form (prefer cloud plan if logged in & paired, else localPlan)
    const activePlan = state.parentPlan || Store.getSettings().localPlan;
    $("parent-override-state").textContent = Store.formatPlanSummary(activePlan);
    $("pp-enabled").checked = Boolean(activePlan.enabled);
    $("pp-start").value = activePlan.start || "19:00";
    $("pp-end").value = activePlan.end || "20:00";
    $("pp-phone").value = activePlan.guardianPhone || Store.getSettings().guardianPhone || "";
    $("pp-ai").checked = Boolean(activePlan.studyAiAllowed);

    const daysBox = $("pp-days");
    daysBox.innerHTML = "";
    const selectedDays = new Set(activePlan.days || [1, 2, 3, 4, 5]);
    ["一", "二", "三", "四", "五", "六", "日"].forEach((lbl, idx) => {
      const d = idx + 1;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "day-chip";
      b.textContent = lbl;
      b.setAttribute("aria-pressed", String(selectedDays.has(d)));
      b.addEventListener("click", () => {
        b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
      });
      daysBox.appendChild(b);
    });

    renderParentCloudBox();
  }

  async function saveParentPlanPatch(nextPlan) {
    const fam = Store.getFamily();
    if (state.parentUser && state.parentDevice && Api.activeServer().origin) {
      try {
        const res = await Api.callFamily("/api/plan", {
          method: "PUT", body: {revision:state.parentRevision, plan:nextPlan}
        });
        state.parentRevision = res.revision;
        state.parentPlan = res.plan;
        state.parentDevice = res.device;
        if (fam && fam.paired) await Api.syncDevice();
        toast("家庭课表已保存，妹妹的手机将在下次联网同步时应用");
      } catch (err) {
        toast(err.message || "家庭课表未能保存");
      }
    } else if (fam && fam.paired) {
      toast("请用已绑定的妈妈账号登录后修改课表");
    } else {
      Store.saveSettings({localPlan:nextPlan, guardianPhone:nextPlan.guardianPhone || ""});
      const srv = Api.activeServer();
      Bridge.syncPlanToNative(nextPlan, false, srv.origin, srv.pin, (fam && fam.token) || "");
      toast("课表已保存到这台设备");
    }
    renderAll();
  }

  async function refreshParentCloud() {
    if (!Api.activeServer().origin) { renderParentCloudBox(); return; }
    try {
      const acc = await Api.callFamily("/api/account");
      state.parentUser = acc.username || null;
      if (state.parentUser && acc.paired) {
        const planRes = await Api.callFamily("/api/plan");
        state.parentRevision = planRes.revision;
        state.parentPlan = planRes.plan;
        state.parentDevice = planRes.device;
        try { state.parentMovement = await Api.callFamily("/api/movement"); } catch (e) { state.parentMovement = null; }
      } else {
        state.parentPlan = null;
        state.parentDevice = null;
        state.parentMovement = null;
      }
    } catch (e) {
      state.parentUser = null;
      state.parentPlan = null;
      state.parentDevice = null;
      state.parentMovement = null;
    }
    renderParent();
  }

  function appendParentMovement(box, movement) {
    const loc = movement && movement.location;
    const runs = movement && Array.isArray(movement.runs) ? movement.runs : [];
    const note = document.createElement("p");
    note.className = "card-meta";
    box.appendChild(note);
    if (!loc && !runs.length) {
      note.textContent = movement ? "妹妹还没有分享位置或跑步记录。" : "运动记录未能加载，可刷新再试。";
      return;
    }
    const picker = document.createElement("select");
    picker.className = "input";
    picker.setAttribute("aria-label", "选择位置或跑步记录");
    const field = document.createElement("label");
    field.className = "field family-run-list";
    const label = document.createElement("span");
    label.className = "field-label";
    label.textContent = "妹妹分享的运动";
    field.append(label, picker);
    box.insertBefore(field, note);
    if (loc) picker.add(new Option("最近共享的位置", ""));
    for (const run of runs) {
      const time = new Date(run.startedAt).toLocaleString("zh-CN", {month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"});
      picker.add(new Option(time + " · " + (Number(run.distanceMeters || 0)/1000).toFixed(2) + " 公里", run.id));
    }
    const holder = document.createElement("div");
    holder.className = "track-map-box family-track-map";
    holder.style.marginBottom = "10px";
    box.appendChild(holder);
    let request = 0;
    async function showSelection() {
      const ticket = ++request;
      const id = picker.value;
      if (!id && loc) {
        note.textContent = "采样时间 " + new Date(loc.at).toLocaleString("zh-CN") + " · 定位精度约 " + Math.round(loc.accuracy) + " 米";
        holder.hidden = false;
        MapView.render(holder, [loc], {id:"shared-location", ended:false, parent:true});
        return;
      }
      holder.hidden = true;
      note.textContent = "正在读取路线…";
      try {
        const run = await Api.callFamily("/api/runs/" + encodeURIComponent(id));
        if (!holder.isConnected || request !== ticket) return;
        const sec = Math.max(0, Math.floor(((run.endedAt || run.lastAt || run.startedAt) - run.startedAt) / 1000));
        const distance = Number(run.distanceMeters || 0);
        note.textContent = (distance/1000).toFixed(2) + " 公里 · " + Math.floor(sec/60) + " 分 " + (sec%60) + " 秒 · " +
          (sec ? distance/sec*3.6 : 0).toFixed(1) + " km/h";
        if (!run.points || !run.points.length) { note.textContent += " · 无定位点"; return; }
        holder.hidden = false;
        MapView.render(holder, run.points, {id:run.id, ended:!!run.endedAt, parent:true});
      } catch (err) {
        if (holder.isConnected && ticket === request) note.textContent = err.message || "路线读取失败，可刷新再试。";
      }
    }
    picker.addEventListener("change", showSelection);
    showSelection();
  }

  function renderParentCloudBox() {
    const box = $("parent-cloud-box");
    const oldMap = box.querySelector(".family-track-map");
    if (oldMap) MapView.destroy(oldMap);
    box.innerHTML = "";
    const srv = Api.activeServer();
    if (!srv.origin) {
      box.innerHTML = `

        <h2 class="card-title" style="margin:4px 0 8px">尚未连接家庭服务</h2>
        <p class="card-meta" style="margin-bottom:12px">连接家庭服务后，妈妈可在自己的手机上改课表、看妹妹分享的运动记录。</p>
      `;
      box.appendChild(makeBtn("配置家庭服务地址", "btn btn-primary btn-block", () => openServerConfigSheet()));
      return;
    }

    if (!state.parentUser) {
      let registerMode = false;
      const wrap = document.createElement("div");
      wrap.innerHTML = `

        <h2 class="card-title" style="margin:4px 0 6px" id="p-auth-title">登录家长账号</h2>
        <p class="card-meta" style="margin-bottom:12px">当前服务：${esc(srv.origin)}</p>
        <form id="p-auth-form">
          <label class="field"><span class="field-label">用户名（4-40 位字母或数字）</span><input class="input" id="p-user" autocomplete="username" autocapitalize="none" minlength="4" maxlength="40" required></label>
          <label class="field"><span class="field-label">密码</span><input class="input" id="p-pass" type="password" autocomplete="current-password" minlength="10" maxlength="128" required></label>
          <button type="submit" class="btn btn-primary btn-block" id="p-auth-submit">登录</button>
        </form>
      `;
      const toggle = makeBtn("还没有账号？注册家长账号", "btn-ghost btn-block", () => {
        registerMode = !registerMode;
        $("p-auth-title").textContent = registerMode ? "注册家长账号" : "登录家长账号";
        $("p-pass").autocomplete = registerMode ? "new-password" : "current-password";
        $("p-auth-submit").textContent = registerMode ? "注册并登录" : "登录";
        toggle.textContent = registerMode ? "已有账号？返回登录" : "还没有账号？注册家长账号";
      });
      toggle.style.marginTop = "8px";
      wrap.appendChild(toggle);
      box.appendChild(wrap);
      $("p-auth-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await Api.callFamily(registerMode ? "/api/accounts/register" : "/api/accounts/login", {
            method: "POST",
            body: { username: $("p-user").value.trim(), password: $("p-pass").value }
          });
          toast(registerMode ? "注册成功" : "登录成功");
          refreshParentCloud();
        } catch (err) { toast(err.message); }
      });
      return;
    }

    // Logged in
    const head = document.createElement("div");
    head.className = "card-head";
    head.innerHTML = `<div><h2 class="card-title">账号：${esc(state.parentUser)}</h2></div>`;
    head.appendChild(makeBtn("退出登录", "btn btn-outline btn-sm", async () => {
      try { await Api.callFamily("/api/accounts/logout", { method: "POST" }); } catch (e) {}
      state.parentUser = null; state.parentPlan = null; state.parentDevice = null;
      renderParent();
    }));
    box.appendChild(head);

    if (!state.parentDevice) {
      const pairForm = document.createElement("form");
      pairForm.innerHTML = `
        <p class="card-meta" style="margin-bottom:10px">在妹妹手机的「运动·家 → 家庭连接」点「生成给妈妈的配对码」，粘贴到下方即可完成绑定。</p>
        <label class="field"><span class="field-label">32 位配对码或分享链接</span><input class="input" id="p-pair-input" required placeholder="粘贴配对码"></label>
        <button type="submit" class="btn btn-primary btn-block">绑定妹妹手机</button>
      `;
      pairForm.querySelector("#p-pair-input").value = state.incomingPair;
      pairForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        let raw = $("p-pair-input").value.trim();
        const m = raw.match(/([a-fA-F0-9]{32})/);
        if (!m) { toast("请粘贴有效的 32 位配对码"); return; }
        try {
          await Api.callFamily("/api/pair", { method: "POST", body: { code: m[1] } });
          state.incomingPair = "";
          toast("绑定成功！");
          refreshParentCloud();
        } catch (err) { toast(err.message); }
      });
      box.appendChild(pairForm);
    } else {
      const info = document.createElement("p");
      info.className = "card-meta";
      info.style.marginBottom = "12px";
      const seen = state.parentDevice.lastSeen ? Store.formatClock(state.parentDevice.lastSeen) : "—";
      info.textContent = `妹妹设备已绑定 · 最后同步 ${seen} · 课表版本 v${state.parentRevision}`;
      box.appendChild(info);

      appendParentMovement(box, state.parentMovement);
      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "8px";
      actions.append(
        makeBtn("刷新妹妹状态", "btn btn-soft btn-sm", refreshParentCloud),
        makeBtn("解除绑定", "btn btn-danger btn-sm", () => {
          confirmSheet("解除绑定妹妹的手机？", "解除后将停止同步并清除服务端上的位置和跑步记录。", "确认解除", async () => {
            try { await Api.callFamily("/api/unpair", { method: "POST" }); toast("已解除绑定"); refreshParentCloud(); }
            catch (err) { toast(err.message); }
          }, true);
        })
      );
      box.appendChild(actions);
    }
  }

  /* ==================== Render Orchestrator & 1-Second Heartbeat ==================== */
  function renderAll() {
    updateStatusPill();
    if (state.role === "parent") {
      renderParent();
      return;
    }
    if (state.tab === "desk") renderDesk();
    if (state.tab === "tasks") renderTasksAndHabits();
    if (state.tab === "focus") { renderFocus(); renderAi(); }
    if (state.tab === "life") { renderRun(); renderFamilyAndMore(); }
  }

  let lastAlarmFired = "";
  function heartbeat() {
    // 1. Pomodoro completion check
    if (state.focusRunning) {
      const left = Math.max(0, state.focusEndAt - Date.now());
      state.focusRemainMs = left;
      if (left <= 0) {
        state.focusRunning = false;
        state.focusEndAt = 0;
        Store.addFocusMinutes(Store.dateKey(), state.focusMins);
        toast(`完成 ${state.focusMins} 分钟专注！休息一下并自查作业吧`);
        if (state.focusTaskId) {
          const day = Store.getDay(state.date);
          const task = day.tasks.find((t) => t.id === state.focusTaskId && t.state !== "done");
          if (task) {
            closeCinemaOverlay();
            openSelfCheckSheet(task);
          }
        }
        renderAll();
      } else if (state.tab === "focus" || !$("cinema-overlay").hidden) {
        renderFocus();
      }
    } else if ((state.tab === "focus" && state.focusSub === "cinema") || !$("cinema-overlay").hidden) {
      renderFocus();
    }

    // 2. Active run timer refresh
    if (state.role === "student" && state.tab === "life" && state.lifeSub === "run") {
      const snap = activeRunSnapshot();
      if (snap.active) renderRun();
    }

    if (state.tab === "focus" && state.focusSub === "ai") {
      const blocked = Boolean(Api.aiAccess().blocked);
      if ($("ai-input").disabled !== blocked) renderAi();
    }

    // 3. Web foreground daily alarm check
    if (!Bridge.hasAndroid && !document.hidden) {
      const alarm = Store.getSettings().alarmTime;
      if (alarm) {
        const now = new Date();
        const hhmm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
        const stamp = Store.dateKey(now) + "@" + hhmm;
        if (hhmm === alarm && lastAlarmFired !== stamp) {
          lastAlarmFired = stamp;
          toast("到每日提醒时间啦！核对今天的作业并收好书包。");
        }
      }
    }
  }

  /* ==================== Event Wiring ==================== */
  function bindEvents() {
    window.addEventListener("scroll", () => {
      $("topbar").classList.toggle("scrolled", window.scrollY > 8);
    }, { passive: true });

    $("role-toggle").addEventListener("click", () => setRole(state.role === "student" ? "parent" : "student"));
    $("status-pill").addEventListener("click", () => switchTab("life", "family"));

    // Bottom tabs
    document.querySelectorAll(".tabbar button").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.dataset.tab));
    });

    // Sub-tab segmented controls
    document.querySelectorAll("#view-tasks .segmented button").forEach((b) =>
      b.addEventListener("click", () => { state.tasksSub = b.dataset.sub; applySubTabs(); renderTasksAndHabits(); })
    );
    document.querySelectorAll("#view-focus .segmented button").forEach((b) =>
      b.addEventListener("click", () => { state.focusSub = b.dataset.sub; applySubTabs(); syncInlineCinemaVideo(); renderFocus(); renderAi(); })
    );
    document.querySelectorAll("#view-life .segmented button").forEach((b) =>
      b.addEventListener("click", () => { state.lifeSub = b.dataset.sub; applySubTabs(); renderRun(); renderFamilyAndMore(); })
    );
    document.querySelectorAll("#parent-tabs button").forEach((b) =>
      b.addEventListener("click", () => { state.parentTab = b.dataset.ptab; applySubTabs(); renderParent(); })
    );

    // Desk controls
    $("global-date").addEventListener("change", (e) => {
      if (e.target.value) { state.date = e.target.value; renderAll(); }
    });
    $("btn-back-today").addEventListener("click", () => { state.date = Store.dateKey(); renderAll(); });
    $("cta-add-task").addEventListener("click", () => openAddTaskSheet());
    $("cta-start-focus").addEventListener("click", () => {
      const next = Store.getDay(state.date).tasks.find((t) => t.state !== "done");
      if (next) startFocusForTask(next);
      else switchTab("focus", "pomodoro");
    });
    $("desk-plan-card").addEventListener("click", () => switchTab("life", "family"));
    $("card-goto-habits").addEventListener("click", () => switchTab("tasks", "habits"));
    $("card-open-alarm").addEventListener("click", openAlarmSheet);

    // Tasks & Habits
    $("btn-tasks-add").addEventListener("click", () => openAddTaskSheet());
    $("habit-add-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = $("habit-new-input").value.trim();
      if (!val) { toast("请先写下习惯名称"); return; }
      if (!Store.addHabit(state.date, val)) { toast("清单里已经有这个习惯了"); return; }
      $("habit-new-input").value = "";
      renderAll();
      toast("已添加新的固定习惯");
    });

    // Focus controls
    document.querySelectorAll("#focus-presets .preset-pill").forEach((b) =>
      b.addEventListener("click", () => {
        state.focusTaskId = null;
        state.focusTaskTitle = "自由专注";
        setFocusMinutes(Number(b.dataset.mins), false);
      })
    );
    $("btn-focus-toggle").addEventListener("click", toggleFocusTimer);
    $("btn-focus-reset").addEventListener("click", resetFocusTimer);
    $("btn-focus-cinema").addEventListener("click", () => openCinemaOverlay(false));
    $("btn-focus-pick-task").addEventListener("click", () => {
      const todo = Store.getDay(state.date).tasks.filter((t) => t.state !== "done");
      openSheet("选择要专注的作业", "eupho-1", (body) => {
        if (!todo.length) {
          body.appendChild(makeBtn("今天没有待完成作业，去记一项", "btn btn-primary btn-block", () => { closeSheet(); openAddTaskSheet(); }));
          return;
        }
        todo.forEach((t) => {
          body.appendChild(makeBtn(`${t.subject} · ${t.title}（${t.minutes} 分钟）`, "btn btn-outline btn-block", () => {
            closeSheet();
            startFocusForTask(t);
          }));
        });
      });
    });

    $("btn-call-mom").addEventListener("click", () => {
      const p = effectiveGuardianPhone();
      if (!p) openGuardianPhoneSheet();
      else confirmSheet("呼叫妈妈？", `将拨打号码：${p}`, "立即呼叫", () => Bridge.dialNumber(p, false));
    });
    $("btn-call-120").addEventListener("click", () => {
      confirmSheet("打开急救拨号 120？", "将跳转到系统拨号界面。", "打开拨号", () => Bridge.dialNumber("120", true));
    });
    $("btn-screen-pin").addEventListener("click", () => {
      const dev = Bridge.getDeviceInfo();
      if (dev.pinned) Bridge.stopScreenPin(); else Bridge.startScreenPin();
      setTimeout(renderFocus, 350);
    });

    // Inline Cinema controls
    $("btn-inline-pause-video").addEventListener("click", () => {
      state.cinemaVideoPaused = !state.cinemaVideoPaused;
      renderFocus(); syncInlineCinemaVideo();
    });
    $("btn-inline-mode-anime").addEventListener("click", () => {
      state.cinemaPlain = false; Store.saveSettings({ focusPlain: false }); renderFocus(); syncInlineCinemaVideo();
    });
    $("btn-inline-mode-plain").addEventListener("click", () => {
      state.cinemaPlain = true; Store.saveSettings({ focusPlain: true }); renderFocus(); syncInlineCinemaVideo();
    });
    $("btn-open-fullscreen-clock").addEventListener("click", () => openCinemaOverlay(true));

    // Overlay controls
    $("btn-close-cinema").addEventListener("click", closeCinemaOverlay);
    $("btn-overlay-display-mode").addEventListener("click", () => { state.overlayClockMode = !state.overlayClockMode; renderFocus(); });
    $("btn-overlay-toggle-plain").addEventListener("click", () => {
      state.cinemaPlain = !state.cinemaPlain; Store.saveSettings({ focusPlain: state.cinemaPlain }); renderFocus(); syncInlineCinemaVideo();
    });
    $("btn-overlay-pause-timer").addEventListener("click", toggleFocusTimer);
    $("btn-overlay-call-mom").addEventListener("click", () => {
      const p = effectiveGuardianPhone();
      if (!p) { closeCinemaOverlay(); openGuardianPhoneSheet(); }
      else Bridge.dialNumber(p, false);
    });
    $("btn-overlay-call-120").addEventListener("click", () => Bridge.dialNumber("120", true));
    $("btn-overlay-ai").addEventListener("click", () => { closeCinemaOverlay(); switchTab("focus", "ai"); });

    // AI controls
    $("btn-ai-config").addEventListener("click", openAiConfigSheet);
    $("ai-prompts").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-prompt]");
      if (!chip) return;
      sendAiQuestion(chip.dataset.prompt);
    });
    $("ai-form").addEventListener("submit", (e) => {
      e.preventDefault();
      sendAiQuestion($("ai-input").value);
    });

    // Running controls
    $("btn-run-start").addEventListener("click", () => startRunFlow(false));
    $("btn-run-indoor").addEventListener("click", () => startRunFlow(true));
    $("btn-share-location").addEventListener("click", () => {
      const fam = Store.getFamily();
      if (!fam || !fam.paired) {
        toast("请先在「家庭连接」配对妈妈手机后开启实时共享");
        switchTab("life", "family");
        return;
      }
      const snap = activeRunSnapshot();
      if (snap.sharing) {
        if (Bridge.hasAndroid) Bridge.toggleNativeShare(false);
        else { state.webSharing = false; Api.clearLocation(++state.locSeq).catch(() => {}); }
        if (!Bridge.hasAndroid) { renderRun(); toast("已停止向妈妈共享实时位置"); }
      } else {
        confirmSheet("持续向妈妈共享位置？", "开启后妈妈能在家长手帐看到你的最近位置，你可以随时一键停止。", "同意并开启", () => {
          if (Bridge.hasAndroid) Bridge.toggleNativeShare(true);
          else state.webSharing = true;
          if (!Bridge.hasAndroid) { renderRun(); toast("已开启实时位置共享"); }
        });
      }
    });

    // Family & Guard controls
    $("btn-fam-server").addEventListener("click", () => openServerConfigSheet());
    $("btn-fam-pair").addEventListener("click", openPairCodeSheet);
    $("btn-local-plan").addEventListener("click", () => { state.parentTab = "schedule"; applySubTabs(); setRole("parent"); });
    $("btn-fam-unpair").addEventListener("click", () => requireParentGuard(() => {
      confirmSheet("解除家庭配对？", "会停止与妈妈端的同步，但保留你在本机记录的所有作业和习惯。", "确认解除", async () => {
        await Api.unpairDevice();
        renderAll();
        toast("已解除配对，回到独立本机模式");
      }, true);
    }));

    function requireParentGuard(action) {
      const pin = Store.getSettings().parentPin;
      if (pin) openPinPrompt(pin, action);
      else action();
    }

    $("btn-guard-overlay").addEventListener("click", () => Bridge.openOverlayPermission());
    $("btn-guard-popup").addEventListener("click", () => Bridge.openMiBackgroundPopup());
    $("btn-guard-preview-overlay").addEventListener("click", () => Bridge.triggerOverlayPreview());
    $("btn-guard-test-lock").addEventListener("click", () => {
      const dev = Bridge.getDeviceInfo();
      if (dev.quickLockRemainSec > 0) {
        requireParentGuard(() => { Bridge.stopQuickLock(); setTimeout(renderAll, 200); toast("已解除试锁"); });
      } else if (!dev.accessibilityOn || dev.accessibilityRunning === false || dev.pausedBlocking) {
        renderGuard(dev);
        toast($("guard-note").textContent);
      } else {
        Bridge.startQuickLock(20);
        setTimeout(renderAll, 200);
      }
    });
    $("guard-strict-toggle").addEventListener("change", (e) => {
      const next = e.target.checked;
      if (!next && Store.getSettings().parentPin) {
        e.target.checked = true;
        openPinPrompt(Store.getSettings().parentPin, () => {
          Bridge.setStrictMode(false);
          setTimeout(renderFamilyAndMore, 200);
        });
        return;
      }
      Bridge.setStrictMode(next);
      setTimeout(renderFamilyAndMore, 200);
    });
    $("btn-guard-apps").addEventListener("click", () => Bridge.pickBlockedApps());
    $("btn-guard-manage-a11y").addEventListener("click", () => Bridge.openAccessibility());
    $("btn-guard-a11y").addEventListener("click", () => Bridge.openAccessibility());
    $("btn-guard-pause").addEventListener("click", () => {
      requireParentGuard(() => { Bridge.togglePauseBlocking(); setTimeout(renderFamilyAndMore, 250); });
    });
    $("btn-guard-power").addEventListener("click", openPowerGuideSheet);
    $("btn-guard-perms").addEventListener("click", () => Bridge.requestCorePermissions());

    // More controls
    $("more-open-parent").addEventListener("click", () => setRole("parent"));
    $("more-ai-key").addEventListener("click", openAiConfigSheet);
    $("more-guardian-phone").addEventListener("click", openGuardianPhoneSheet);
    $("more-parent-pin").addEventListener("click", () => requireParentGuard(openPinSetupSheet));
    $("more-export").addEventListener("click", () => {
      const json = Store.exportBackup();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `ichiban-backup-${Store.dateKey()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast("已导出作业与习惯备份文件");
    });
    $("more-gift").addEventListener("click", openGiftSheet);
    $("more-credits").addEventListener("click", openCreditsSheet);

    // Parent form & overrides
    $("parent-plan-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const days = [];
      document.querySelectorAll("#pp-days .day-chip").forEach((b, idx) => {
        if (b.getAttribute("aria-pressed") === "true") days.push(idx + 1);
      });
      const start = $("pp-start").value, end = $("pp-end").value;
      if ($("pp-enabled").checked && !days.length) { toast("请至少选择一天"); return; }
      if (start === end) { toast("开始和结束时间不能相同"); return; }
      const cur = state.parentPlan || Store.getSettings().localPlan;
      saveParentPlanPatch({
        enabled: $("pp-enabled").checked,
        days,
        start,
        end,
        guardianPhone: $("pp-phone").value.trim().replace(/[\s()-]/g, ""),
        studyAiAllowed: $("pp-ai").checked,
        override: cur.override || null
      });
    });

    function setOverride(mode) {
      const mins = Number($("parent-override-mins").value) || 30;
      const cur = Object.assign({}, state.parentPlan || Store.getSettings().localPlan);
      cur.override = mode ? { mode, until: Date.now() + mins * 60000 } : null;
      saveParentPlanPatch(cur);
    }
    $("btn-parent-force-study").addEventListener("click", () => setOverride("study"));
    $("btn-parent-force-break").addEventListener("click", () => setOverride("break"));
    $("btn-parent-restore").addEventListener("click", () => setOverride(null));

    // Sheet backdrop & close
    $("sheet-close").addEventListener("click", closeSheet);
    $("sheet-backdrop").addEventListener("click", (e) => {
      if (e.target === $("sheet-backdrop")) closeSheet();
    });

    // Visibility resume sync
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        renderAll();
        syncInlineCinemaVideo();
        if (Store.getFamily()) Api.syncDevice().then(renderAll).catch(() => {});
      }
    });
  }

  function applySetupPayload(encoded) {
    if (!encoded) return false;
    try {
      const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
      const json = decodeURIComponent(escape(atob(b64)));
      const cfg = JSON.parse(json);
      const patch = {};
      if (cfg.k && typeof cfg.k === "string") patch.deepseekKey = cfg.k.trim();
      if (cfg.m && typeof cfg.m === "string") patch.deepseekModel = cfg.m.trim();
      if (cfg.p && typeof cfg.p === "string") patch.guardianPhone = cfg.p.trim();
      if (Object.keys(patch).length) {
        Store.saveSettings(patch);
        renderAll();
        toast("家庭私密 DeepSeek 配置已自动导入本机，直接提问即可！");
        return true;
      }
    } catch (e) {}
    return false;
  }

  /* ==================== Hardware Back Button & Deep Link Hooks ==================== */
  root.IchibanApp = {
    handleBack() {
      if (!$("cinema-overlay").hidden) { closeCinemaOverlay(); return true; }
      if (!$("sheet-backdrop").hidden) { closeSheet(); return true; }
      if (state.role === "parent") { applyRole("student"); return true; }
      if (state.tab !== "desk") { switchTab("desk"); return true; }
      return false;
    },
    onNativeUpdate() { renderAll(); },
    onConnectDeepLink(url) {
      if (url) openServerConfigSheet(url);
    },
    onSetupDeepLink(encoded) {
      if (applySetupPayload(encoded)) switchTab("focus", "ai");
    },
    openSection(section) {
      if (section === "tasks") switchTab("tasks", "tasks");
      else if (section === "focus") switchTab("focus", "pomodoro");
      else if (section === "run") switchTab("life", "run");
      else if (section === "family") switchTab("life", "family");
      else if (section === "parent") setRole("parent");
    }
  };

  /* ==================== Bootstrap ==================== */
  bindEvents();
  applySubTabs();
  // Sync local plan/pin/phone into Android native PlanStore on startup
  const bootFam = Store.getFamily();
  const bootSrv = Api.activeServer();
  Bridge.syncPlanToNative((bootFam && bootFam.paired && bootFam.plan) || Store.getSettings().localPlan, Boolean(bootFam && bootFam.paired), bootSrv.origin, bootSrv.pin, (bootFam && bootFam.token) || "");
  renderAll();
  setInterval(heartbeat, 1000);
  setInterval(() => {
    if (!document.hidden && Bridge.hasAndroid && state.role === "student" && state.tab === "life" && state.lifeSub === "family") {
      renderGuard(Bridge.getDeviceInfo());
    }
  }, 1000);
  setInterval(() => {
    if (!document.hidden && Store.getFamily() && Api.activeServer().origin) {
      Api.syncDevice().then(renderAll).catch(() => {});
    }
  }, 30000);

  // Handle URL hash shortcuts (#ichiban-setup=..., #pair=..., #parent) & Android deep links
  const hash = (window.location.hash || "").slice(1);
  if (hash.startsWith("ichiban-setup=")) {
    const ok = applySetupPayload(hash.slice("ichiban-setup=".length));
    try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) {}
    if (ok) switchTab("focus", "ai");
  } else if (/^pair=[a-f0-9]{32}$/i.test(hash)) {
    state.incomingPair = hash.slice(5);
    history.replaceState(null, "", location.pathname + location.search);
    state.parentTab = "cloud";
    setRole("parent");
    applySubTabs();
  } else if (hash === "parent" || window.location.pathname.startsWith("/xiaomi")) {
    setRole("parent");
  } else if (hash === "tutor") {
    switchTab("focus", "ai");
    history.replaceState(null, "", location.pathname + location.search);
  }
  const pendingConnect = Bridge.consumePendingConnect();
  if (pendingConnect) setTimeout(() => openServerConfigSheet(pendingConnect), 300);
  const pendingSetup = Bridge.consumePendingSetup();
  if (pendingSetup && applySetupPayload(pendingSetup)) setTimeout(() => switchTab("focus", "ai"), 200);

  // Register offline Service Worker on HTTPS/localhost (skip inside Android virtual WebView)
  if (!Bridge.hasAndroid && "serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
})(window);
