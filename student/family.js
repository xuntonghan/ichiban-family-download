(function () {
  "use strict";
  const app = window.HomeworkApp;

  function showService(tool) {
    const panel = document.createElement("div");
    panel.className = "menu-panel";
    const note = document.createElement("p");
    const assistant = tool === "assistant";
    note.textContent = assistant
      ? "DeepSeek 由家庭服务提供。在家长给你的家庭服务网址打开学生书桌，按页面说明完成配对后即可提问。作业时段由妈妈决定是否开放。"
      : "妈妈可在自己的家庭服务中设置课表和设备时段。请打开家长提供的家庭服务网址。这本公开书桌中的作业、习惯和路线只保存在当前浏览器。";
    panel.append(note);
    app.open(assistant ? "DeepSeek 学习助手" : "家庭课表", panel, assistant ? "haruhi-1" : "eupho-2");
  }

  function open(tool) {
    if (tool === "movement") window.StudentRun.open();
    else if (tool === "family" || tool === "assistant") showService(tool);
  }

  function checkReminder() {
    if (document.hidden) return;
    const now = new Date();
    const day = window.HomeworkModel.dateKey(now);
    const clock = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    try {
      if (localStorage.getItem("ichiban:desk-alarm") === clock && localStorage.getItem("ichiban:desk-alarm-fired") !== day) {
        localStorage.setItem("ichiban:desk-alarm-fired", day);
        app.message("到每日提醒时间了，检查一下作业和书包。");
      }
    } catch (error) {
      // The browser can deny storage when the user opens a private session.
    }
  }

  window.StudentFamily = {
    open,
    paired: () => false,
    updateSummary: function () {},
    request: () => Promise.reject(new Error("此书桌在本机保存，联网家庭功能请到家庭服务中使用。"))
  };
  document.addEventListener("visibilitychange", checkReminder);
  window.setInterval(checkReminder, 1000);
  checkReminder();
  if (window.isSecureContext && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
})();
