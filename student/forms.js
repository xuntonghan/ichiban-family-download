(function (root) {
  "use strict";

  const example = "语文：朗读《春》第二段，圈出两个喜欢的词。\n数学：完成练习册第 12 页的第 1、2 题。\n英语：听课文录音，跟读两遍。";
  const selfChecks = {
    "数学": "对照题目，检查题号、计算和单位。",
    "语文": "对照要求，检查字词、朗读或背诵的段落。",
    "英语": "再读一遍，检查单词、句子或录音是否完整。"
  };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(text, className, handler) {
    const node = element("button", className, text);
    node.type = "button";
    node.addEventListener("click", handler);
    return node;
  }

  function submit(text) {
    const node = element("button", "btn", text);
    node.type = "submit";
    return node;
  }

  function field(label, input) {
    const node = element("label", "field", label);
    node.append(input);
    return node;
  }

  function form(handler) {
    const node = element("form");
    node.addEventListener("submit", event => {
      event.preventDefault();
      handler();
    });
    return node;
  }

  function actions(...buttons) {
    const node = element("div", "dialog-actions");
    node.append(...buttons);
    return node;
  }

  function textArea(value, placeholder) {
    const input = element("textarea", "dialog-input");
    input.value = value || "";
    input.placeholder = placeholder;
    return input;
  }

  function taskFields(task) {
    const section = element("div", "review-row");
    const inline = element("div", "form-inline");
    const subject = element("input", "subj");
    subject.type = "text";
    subject.value = task.subject || "其他";
    subject.required = true;
    const minutes = element("input", "mins");
    minutes.type = "number";
    minutes.inputMode = "numeric";
    minutes.min = "1";
    minutes.max = "180";
    minutes.step = "1";
    minutes.required = true;
    minutes.value = task.minutes || 15;
    const title = textArea(task.title, "例如：练习册第 12 页第 1、2 题");
    title.required = true;
    inline.append(field("科目", subject), field("预计分钟", minutes));
    section.append(inline, field("作业内容", title));
    return { section, inline, title, read() {
      const cleanSubject = subject.value.trim();
      const cleanTitle = title.value.trim();
      if (!cleanSubject || !cleanTitle) {
        const empty = cleanSubject ? title : subject;
        empty.value = "";
        empty.reportValidity();
        return null;
      }
      if (!minutes.reportValidity()) return null;
      return { subject: cleanSubject, title: cleanTitle, minutes: Number(minutes.value) };
    } };
  }

  function init(api) {
    const model = root.HomeworkModel;

    function cancel() {
      return button("取消", "btn secondary", api.close);
    }

    function finish(change, feedback) {
      if (!api.commit(change)) return;
      api.close();
      api.message(feedback());
    }

    function modify(task, values, feedback) {
      let updated = false;
      finish(day => {
        const item = day.tasks.find(row => row.id === task.id);
        if (!item) return;
        Object.assign(item, values);
        updated = true;
      }, () => updated ? feedback : "这项作业已从清单中移除。");
    }

    function add(raw = "") {
      const source = textArea(raw, example);
      source.required = true;
      const panel = form(() => review(source.value));
      panel.append(field("粘贴老师发的作业", source));
      panel.append(actions(
        button("填入示例", "text-button push-left", () => { source.value = example; source.focus(); }),
        submit("核对清单")
      ));
      api.open("添加作业", panel, "haruhi-1");
    }

    function review(raw) {
      const parsed = model.parse(raw);
      if (!parsed.length) {
        add(raw);
        api.message("先写一项作业，再核对清单。");
        return;
      }
      const container = element("div");
      const rows = new Set();
      const error = element("p", "form-error");
      error.setAttribute("role", "alert");

      function appendRow(task) {
        const row = taskFields(task);
        const remove = button("移除", "small-link remove-row", () => {
          rows.delete(row);
          row.section.remove();
          if (!rows.size) error.textContent = "清单已清空，可以补一项作业。";
        });
        row.inline.append(remove);
        rows.add(row);
        container.append(row.section);
        error.textContent = "";
        return row;
      }

      const panel = form(() => {
        if (!rows.size) { error.textContent = "请至少保留一项作业。"; return; }
        const values = [...rows].map(row => row.read());
        if (values.some(value => !value)) return;
        let added = 0;
        finish(day => {
          const key = item => JSON.stringify([item.subject.trim(), item.title.trim()]);
          const seen = new Set(day.tasks.map(key));
          for (const value of values) {
            const itemKey = key(value);
            if (seen.has(itemKey)) continue;
            day.tasks.push(model.createTask(value));
            seen.add(itemKey);
            added += 1;
          }
        }, () => {
          if (!added) return "相同作业已在当天清单里。";
          const skipped = values.length - added;
          return "已添加 " + added + " 项作业" + (skipped ? "，跳过 " + skipped + " 项重复内容。" : "。");
        });
      });

      parsed.forEach(appendRow);
      panel.append(element("p", "hint", "对照老师的通知，改一改作业内容，再估一估每项要花几分钟。"), container, error);
      panel.append(button("再加一项", "text-button", () => appendRow({}).title.focus()));
      panel.append(actions(cancel(), submit("加入当天清单")));
      api.open("核对作业清单", panel, "eupho-3", () => add(raw));
    }

    function edit(task) {
      const row = taskFields(task);
      const panel = form(() => {
        const values = row.read();
        if (values) modify(task, values, "作业已更新。");
      });
      const remove = button("删除作业", "small-link push-left", () => {
        const confirm = element("div");
        confirm.append(element("p", "hint", "确定从当天清单删除“" + task.title + "”吗？"));
        confirm.append(actions(button("保留作业", "btn secondary", () => api.open("编辑作业", panel, "eupho-1")), button("确认删除", "btn danger", () => {
          finish(day => { day.tasks = day.tasks.filter(row => row.id !== task.id); }, () => "已删除这项作业。");
        })));
        api.open("删除作业", confirm, "eupho-1", () => api.open("编辑作业", panel, "eupho-1"));
      });
      panel.append(row.section, actions(remove, cancel(), submit("保存修改")));
      api.open("编辑作业", panel, "eupho-1");
    }

    function help(task) {
      const note = textArea(task.note, "例如：第 2 题。我画了图，还是不知道该先求什么。");
      note.required = true;
      const panel = form(() => {
        const text = note.value.trim();
        if (!text) { note.value = ""; note.reportValidity(); return; }
        modify(task, { state: "help", note: text }, "问题已留在妈妈速览里，可以先做下一项。");
      });
      panel.append(element("p", "hint", task.subject + " · " + task.title), field("卡在哪儿？试过什么方法？", note), actions(cancel(), submit("留给妈妈")));
      api.open("记下我的问题", panel, "bocchi-1");
    }

    function check(task) {
      const panel = form(() => modify(task, { state: "done", note: "" }, "自查完成，已勾掉这项作业。"));
      const checks = element("div", "checks");
      for (const text of ["我核对了老师的要求，该做的都做完了。", selfChecks[task.subject] || "我重新检查了一遍，补上了遗漏的地方。"]) {
        const label = element("label");
        const input = element("input");
        input.type = "checkbox";
        input.required = true;
        label.append(input, document.createTextNode(text));
        checks.append(label);
      }
      panel.append(element("p", "hint", task.subject + " · " + task.title), checks, actions(cancel(), submit("确认完成")));
      api.open("完成前，自己检查", panel, "keion-3");
    }

    function reminder() {
      const native = Boolean(root.LampAndroid);
      const reminder = root.LampAndroid || {
        getDailyAlarm: () => localStorage.getItem("ichiban:desk-alarm"),
        setDailyAlarm: time => localStorage.setItem("ichiban:desk-alarm",time),
        clearDailyAlarm: () => localStorage.removeItem("ichiban:desk-alarm")
      };
      const saved = reminder.getDailyAlarm();
      const time = element("input");
      time.type = "time";
      time.required = true;
      time.value = saved || "19:30";
      const panel = form(() => {
        try { reminder.setDailyAlarm(time.value); } catch (error) { api.message("提醒保存失败，请检查浏览器存储空间。"); return; }
        if (!native) { root.HomeworkApp.refreshAlarm(); api.message("已保存网页内每日提醒。"); }
        api.close();
      });
      const stop = button("关闭每日提醒", "text-button push-left", () => {
        try { reminder.clearDailyAlarm(); } catch (error) { api.message("无法关闭提醒，请重试。"); return; }
        if (!native) { root.HomeworkApp.refreshAlarm(); api.message("已关闭每日提醒。"); }
        api.close();
      });
      const controls = saved ? actions(stop, cancel(), submit("保存时间")) : actions(cancel(), submit("开启每日提醒"));
      panel.append(field("几点提醒我检查作业、收好书包？", time),
        element("p", "hint", !native ? (saved ? "网页内提醒已设为每天 " + saved + "。" : "在书桌打开时，到点会弹出提醒。") : saved ? "已设为每天 " + saved + "。点通知可以回到作业本。" : "允许通知后，一番战会在本机提醒你。点通知可以回到作业本。"),
        element("p", "hint", native ? "系统会在所选时间附近送达，省电或休眠时可能延迟。" : "锁屏也要收到提醒，可将下方日程加入系统日历，并保留日历提醒。"), controls);
      if (!native) {
        panel.append(button("下载每日提醒日程", "text-button", () => {
          if (!time.reportValidity()) return;
          const now = new Date(), short = model.dateKey(now).replace(/-/g,"");
          const ics = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Ichiban//Study//ZH","BEGIN:VEVENT",
            "UID:desk-daily-" + time.value.replace(":","") + "@ichiban.local","DTSTAMP:" + now.toISOString().replace(/[-:]/g,"").slice(0,15) + "Z",
            "DTSTART:" + short + "T" + time.value.replace(":","") + "00","DURATION:PT5M","RRULE:FREQ=DAILY",
            "SUMMARY:检查作业和书包","BEGIN:VALARM","ACTION:DISPLAY","DESCRIPTION:作业提醒","TRIGGER:PT0M","END:VALARM","END:VEVENT","END:VCALENDAR",""].join("\r\n");
          const url = URL.createObjectURL(new Blob([ics],{type:"text/calendar;charset=utf-8"}));
          const a = element("a"); a.href=url; a.download="每日作业提醒.ics"; panel.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url),60000);
        }));
      }
      api.open("每天提醒我", panel, "haruhi-2");
    }

    function gift() {
      const card = element("div", "gift-copy");
      const signature = element("div", "gift-signature");
      const avatar = element("img");
      avatar.src = "brand-megumi.png";
      avatar.alt = "加藤惠头像";
      signature.append(avatar, element("span", "", "一番战"));
      card.append(element("p", "", "妈妈，生日快乐！"),
        element("p", "", "做这本「一番战」作业本，是想把一点晚上的时间还给你。让妹妹自己记作业、估时间、收书包。等她真的需要你时，你再把椅子搬过来。"),
        element("p", "", "等妹妹收好书包，希望你手边的那杯茶还热着。"),
        signature, actions(button("收下这份礼物", "btn", api.close)));
      api.open("给妈妈的生日信", card, "keion-1");
    }

    return { add, review, edit, help, check, reminder, gift };
  }

  root.HomeworkForms = { init, example };
})(globalThis);
