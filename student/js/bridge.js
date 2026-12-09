/* 一番战 3.0 — 跨平台桥接层（小米/OPPO 原生 APK + iPhone Safari PWA） */
(function (root) {
  "use strict";

  const ua = navigator.userAgent || "";
  const hasAndroid = Boolean(root.IchibanAndroid);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isXiaomi = /Xiaomi|MIUI|HyperOS|Redmi|POCO/i.test(ua);
  const isOppo = /OPPO|ColorOS|OnePlus|realme|PCH|PEX|PHN/i.test(ua);

  const pendingHttp = new Map();
  let reqSeq = 0;

  // 原生层回调入口
  root.__ichibanHttpCallback = function (id, ok, status, body, error) {
    const entry = pendingHttp.get(id);
    if (!entry) return;
    pendingHttp.delete(id);
    clearTimeout(entry.timer);
    if (ok) entry.resolve({ status: Number(status) || 200, body: String(body || "") });
    else entry.reject(new Error(error || "网络请求失败"));
  };

  root.__ichibanApplyInsets = function (top, bottom, left, right) {
    const r = document.documentElement.style;
    r.setProperty("--android-safe-top", (Number(top) || 0) + "px");
    r.setProperty("--android-safe-bottom", (Number(bottom) || 0) + "px");
    r.setProperty("--android-safe-left", (Number(left) || 0) + "px");
    r.setProperty("--android-safe-right", (Number(right) || 0) + "px");
  };

  function safeCall(fnName, ...args) {
    if (!hasAndroid || typeof root.IchibanAndroid[fnName] !== "function") return null;
    try { return root.IchibanAndroid[fnName](...args); }
    catch (e) { return null; }
  }

  function safeJson(fnName, fallback, ...args) {
    const raw = safeCall(fnName, ...args);
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  // 统一 HTTP 请求：在安卓 APK 内走原生通道（支持自签 Pin + 绕过 WebView CORS），Web 走标准 fetch
  async function httpRequest({ url, method = "GET", headers = {}, body = null, pin = "", timeoutMs = 20000 }) {
    if (hasAndroid && typeof root.IchibanAndroid.httpRequest === "function") {
      return new Promise((resolve, reject) => {
        const id = "req_" + (++reqSeq);
        const timer = setTimeout(() => {
          pendingHttp.delete(id);
          reject(new Error("请求超时，请检查网络连接"));
        }, timeoutMs + 2000);
        pendingHttp.set(id, { resolve, reject, timer });
        try {
          root.IchibanAndroid.httpRequest(id, url, method, JSON.stringify(headers || {}), body == null ? "" : String(body), String(pin || ""), timeoutMs);
        } catch (e) {
          clearTimeout(timer);
          pendingHttp.delete(id);
          reject(new Error("原生网络组件调用失败"));
        }
      });
    }

    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, {
        method,
        headers,
        body: body == null ? undefined : body,
        credentials: url.startsWith("/") ? "same-origin" : "omit",
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined
      });
      const text = await resp.text();
      return { status: resp.status, body: text };
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("请求超时，请稍后再试");
      throw new Error("无法连接到目标服务，请检查网络或服务地址");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // 导出 iOS / 通用日历 .ics 文件（解决苹果 Safari 无后台定时通知）
  function downloadDailyICS(timeStr) {
    const [hh, mm] = (timeStr || "19:30").split(":");
    const now = new Date();
    const ymd = root.IchibanStore.dateKey(now).replace(/-/g, "");
    const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Ichiban//FamilyStudy//ZH",
      "BEGIN:VEVENT",
      `UID:ichiban-daily-${hh}${mm}@ichiban.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${ymd}T${hh}${mm}00`,
      "DURATION:PT5M",
      "RRULE:FREQ=DAILY",
      "SUMMARY:一番战 · 检查作业与收书包",
      "DESCRIPTION:打开一番战核对今天的作业，整理明天要带的学习用品。",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:一番战每日作业提醒",
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
      ""
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "一番战每日作业提醒.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function dialNumber(number, emergency = false) {
    if (hasAndroid) {
      if (emergency) safeCall("dialEmergency");
      else safeCall("dialGuardian", String(number || ""));
      return;
    }
    const clean = String(emergency ? "120" : number || "").replace(/[\s()-]/g, "");
    if (!clean) return;
    window.location.href = "tel:" + clean;
  }

  function getDeviceInfo() {
    if (hasAndroid) {
      return safeJson("getDeviceInfo", {
        platform: "android",
        brand: "Android",
        isXiaomi: false,
        isOppo: false,
        notifications: true,
        location: false,
        overlayGranted: false,
        batteryExempt: false,
        accessibilityOn: false,
        strictMode: true,
        studyingNow: false,
        quickLockRemainSec: 0,
        blockedAppCount: 0,
        pausedBlocking: false,
        pinned: false,
        alarmTime: ""
      });
    }
    return {
      platform: isIOS ? "ios" : "web",
      brand: isIOS ? "iPhone / iPad" : isXiaomi ? "小米浏览器" : isOppo ? "OPPO 浏览器" : "浏览器",
      isXiaomi,
      isOppo,
      notifications: typeof Notification !== "undefined" && Notification.permission === "granted",
      location: "geolocation" in navigator,
      overlayGranted: false,
      batteryExempt: true,
      accessibilityOn: false,
      strictMode: true,
      studyingNow: false,
      quickLockRemainSec: 0,
      blockedAppCount: 0,
      pausedBlocking: false,
      pinned: false,
      alarmTime: root.IchibanStore.getSettings().alarmTime || ""
    };
  }

  function getNativeRunState() {
    if (!hasAndroid) return null;
    return safeJson("getRunState", null);
  }

  function setDailyAlarm(timeStr) {
    if (hasAndroid) safeCall("setDailyAlarm", timeStr);
    else root.IchibanStore.saveSettings({ alarmTime: timeStr });
  }

  function clearDailyAlarm() {
    root.IchibanStore.saveSettings({ alarmTime: "" });
    if (hasAndroid) safeCall("clearDailyAlarm");
  }

  function syncPlanToNative(plan, paired, origin, pin, deviceKey) {
    if (!hasAndroid) return;
    const s = root.IchibanStore.getSettings();
    safeCall("syncFamilySnapshot", JSON.stringify({
      paired: Boolean(paired),
      origin: origin || "",
      pin: pin || "",
      deviceKey: deviceKey || "",
      parentPin: s.parentPin || "",
      guardianPhone: (plan && plan.guardianPhone) || s.guardianPhone || "",
      plan: plan || s.localPlan || null
    }));
  }

  root.IchibanBridge = {
    hasAndroid,
    isIOS,
    isXiaomi,
    isOppo,
    httpRequest,
    downloadDailyICS,
    dialNumber,
    getDeviceInfo,
    getHomeConnection: () => safeJson("getHomeConnection", null),
    householdProof: (id) => safeCall("householdProof", id),
    hasFamilyTutor: () => Boolean(safeCall("hasFamilyTutor")),
    getNativeRunState,
    setDailyAlarm,
    clearDailyAlarm,
    syncPlanToNative,
    startNativeRun: (indoor) => safeCall("startRun", Boolean(indoor)),
    stopNativeRun: () => safeCall("stopRun"),
    toggleNativeShare: (enable) => safeCall("setLocationShare", Boolean(enable)),
    startScreenPin: () => safeCall("startScreenPin"),
    stopScreenPin: () => safeCall("stopScreenPin"),
    pickBlockedApps: () => safeCall("pickBlockedApps"),
    openAccessibility: () => safeCall("openAccessibility"),
    openOverlayPermission: () => safeCall("openOverlayPermission"),
    openMiBackgroundPopup: () => safeCall("openMiBackgroundPopup"),
    setStrictMode: (strict) => safeCall("setStrictMode", Boolean(strict)),
    startQuickLock: (sec) => safeCall("startQuickLock", Number(sec) || 20),
    stopQuickLock: () => safeCall("stopQuickLock"),
    triggerOverlayPreview: () => safeCall("triggerOverlayPreview"),
    togglePauseBlocking: () => safeCall("togglePauseBlocking"),
    openPowerSettings: () => safeCall("openPowerSettings"),
    openAutostartSettings: () => safeCall("openAutostartSettings"),
    requestBatteryExempt: () => safeCall("requestBatteryExempt"),
    openAppSettings: () => safeCall("openAppSettings"),
    requestCorePermissions: () => safeCall("requestCorePermissions"),
    consumePendingConnect: () => safeCall("consumePendingConnect") || "",
    consumePendingSetup: () => safeCall("consumePendingSetup") || "",
    shareText: (title, text) => {
      if (hasAndroid) { safeCall("shareText", title, text); return true; }
      if (navigator.share) { navigator.share({ title, text }).catch(() => {}); return true; }
      return false;
    }
  };
})(window);
