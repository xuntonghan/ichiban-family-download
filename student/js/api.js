/* 一番战 3.0 — 家庭服务 API 与 DeepSeek 学习助手通信模块 */
(function (root) {
  "use strict";

  const Store = root.IchibanStore;
  const Bridge = root.IchibanBridge;

  // 判断当前网页本身是否由家庭服务托管（非本地离线虚拟域名、非 GitHub Pages 静态站）
  function isHostedByFamilyServer() {
    const loc = root.location;
    if (!loc || !loc.protocol.startsWith("http")) return false;
    if (loc.hostname === "appassets.androidplatform.net" || loc.hostname.endsWith(".github.io")) return false;
    return true;
  }

  function parseServerAddress(raw) {
    const text = String(raw || "").trim();
    if (!text) return { origin: "", pin: "" };
    let url;
    try { url = new URL(text); } catch (e) { throw new Error("请输入完整的服务地址，例如 https://192.168.1.10:8844"); }
    if (!["https:", "http:"].includes(url.protocol)) throw new Error("仅支持 http 或 https 服务地址");
    let pin = "";
    const hash = (url.hash || "").replace(/^#/, "");
    if (hash) {
      const m = hash.match(/pin=([A-Fa-f0-9]{64})/);
      if (m) pin = m[1].toLowerCase();
    }
    return { origin: url.origin, pin };
  }

  const packagedHome = Bridge.getHomeConnection();
  if (packagedHome && packagedHome.origin && packagedHome.pin) {
    Store.saveSettings({householdService:packagedHome});
  }
  const home = packagedHome || Store.getSettings().householdService;

  function activeServer() {
    const s = Store.getSettings();
    if (s.serverOrigin) return { origin: s.serverOrigin, pin: s.serverPin || "" };
    if (home && home.origin && home.pin && !s.ignoreHomeServer) return home;
    if (isHostedByFamilyServer()) return { origin: root.location.origin, pin: "" };
    return { origin: "", pin: "" };
  }

  function hexBytes(bytes) {
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }

  function randomHex(byteCount) {
    const arr = new Uint8Array(byteCount);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(arr);
    else for (let i = 0; i < byteCount; i++) arr[i] = Math.floor(Math.random() * 256);
    return hexBytes(arr);
  }

  // 纯 JS SHA-256 兜底，彻底解决 iPhone/安卓非安全上下文下 crypto.subtle 不可用导致无法配对的死穴！
  function sha256Fallback(str) {
    const utf8 = unescape(encodeURIComponent(str));
    const K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const l = utf8.length;
    const words = [];
    for (let i = 0; i < l; i++) words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
    words[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
    words[(((l + 8) >> 6) + 1) * 16 - 1] = l * 8;
    const W = new Array(64);
    for (let i = 0; i < words.length; i += 16) {
      for (let t = 0; t < 16; t++) W[t] = words[i + t] | 0;
      for (let t = 16; t < 64; t++) {
        const s0 = ((W[t-15] >>> 7) | (W[t-15] << 25)) ^ ((W[t-15] >>> 18) | (W[t-15] << 14)) ^ (W[t-15] >>> 3);
        const s1 = ((W[t-2] >>> 17) | (W[t-2] << 15)) ^ ((W[t-2] >>> 19) | (W[t-2] << 13)) ^ (W[t-2] >>> 10);
        W[t] = (W[t-16] + s0 + W[t-7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0; d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H = [(H[0]+a)|0,(H[1]+b)|0,(H[2]+c)|0,(H[3]+d)|0,(H[4]+e)|0,(H[5]+f)|0,(H[6]+g)|0,(H[7]+h)|0];
    }
    return H.map(v => (v >>> 0).toString(16).padStart(8, "0")).join("");
  }

  async function sha256Hex(text) {
    if (root.crypto && root.crypto.subtle && root.isSecureContext) {
      try {
        const buf = await root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
        return hexBytes(new Uint8Array(buf));
      } catch (e) {}
    }
    return sha256Fallback(text);
  }

  async function callFamily(path, { method = "GET", body, token, serverOverride } = {}) {
    const srv = serverOverride || activeServer();
    if (!srv.origin) throw new Error("尚未配置家庭服务地址");
    const headers = { "Accept": "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers["Authorization"] = "Bearer " + token;
    const url = (srv.origin === root.location.origin && !Bridge.hasAndroid) ? path : srv.origin + path;
    const request = {
      url,
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
      pin: srv.pin,
      timeoutMs: path.includes("assistant") ? 42000 : 12000
    };
    let res;
    try { res = await Bridge.httpRequest(request); }
    catch (error) {
      // DNS lookup failure happens before a request can be sent. Retrying a
      // POST after a timeout could submit a question or a pairing twice.
      if (srv !== home || !home.ipOrigin || !/resolve host|UnknownHost/i.test(error.message)) throw error;
      res = await Bridge.httpRequest({...request,url:home.ipOrigin+path,pin:home.ipPin});
    }
    let data = {};
    try { data = res.body ? JSON.parse(res.body) : {}; } catch (e) {
      if (res.status === 403) throw new Error("该公网入口被防火墙拦截（403），请改用家庭电脑地址或国内可直连服务。");
      throw new Error("服务端返回格式异常（HTTP " + res.status + "）");
    }
    if (res.status < 200 || res.status >= 300) {
      const err = new Error(data.error || "服务请求失败（HTTP " + res.status + "）");
      err.status = res.status;
      err.code = data.code;
      throw err;
    }
    return data;
  }

  async function probeServer(rawAddr) {
    const srv = parseServerAddress(rawAddr);
    const data = await callFamily("/api/health", { serverOverride: srv });
    if (data.service !== "ichiban-family") throw new Error("地址可访问，但不是一番战家庭服务");
    return srv;
  }

  let syncQueue = Promise.resolve();

  function syncDevice() {
    // A late response must not replace a newer timetable or a new pairing.
    syncQueue = syncQueue.catch(() => {}).then(syncDeviceNow);
    return syncQueue;
  }

  async function syncDeviceNow() {
    const fam = Store.getFamily();
    const srv = activeServer();
    if (!fam || !fam.token || !srv.origin) return fam;
    const dev = Bridge.getDeviceInfo();
    const payload = {
      appliedRevision: fam.revision == null ? -1 : fam.revision,
      enabled: Boolean(dev.accessibilityOn && !dev.pausedBlocking),
      appCount: Number(dev.blockedAppCount) || 0
    };
    if (fam.paired && !root.document?.hidden) payload.helpRequests = Store.recentHelpRequests();
    if (!fam.paired && fam.codeHash && fam.expires > Date.now()) {
      payload.pairHash = fam.codeHash;
      payload.pairExpires = fam.expires;
    }
    try {
      const data = await callFamily("/api/sync", { method: "POST", body: payload, token: fam.token });
      const current = Store.getFamily();
      if (current?.token !== fam.token || activeServer().origin !== srv.origin) return current;
      if (typeof data.device?.paired !== "boolean" || !Number.isInteger(data.revision) || (data.device.paired && !data.plan)) {
        throw new Error("家庭服务没有返回有效课表，已保留上次的安排。");
      }
      if (current.paired && (!data.device.paired || data.revision < current.revision)) {
        throw new Error("家庭服务尚未确认当前配对，已保留上次的安排。");
      }
      const next = Object.assign({}, current, {
        revision: data.revision,
        paired: Boolean(data.device && data.device.paired),
        plan: data.plan,
        seen: Date.now()
      });
      if (next.paired) { delete next.code; delete next.codeHash; delete next.expires; }
      Store.saveFamily(next);
      if (fam.paired && next.paired) Store.acceptResolvedHelp(data.resolvedHelp);
      return next;
    } catch (e) {
      if (e.status === 410 && Store.getFamily()?.token === fam.token && activeServer().origin === srv.origin) {
        Store.saveFamily(null);
      }
      throw e;
    }
  }

  async function createPairCode() {
    const srv = activeServer();
    if (!srv.origin) throw new Error("请先在下方填写并验证家庭服务地址");
    const existing = Store.getFamily();
    if (existing?.paired) return existing;
    if (existing?.code && existing.expires > Date.now()) return syncDevice();
    const code = randomHex(16);
    const codeHash = await sha256Hex("lamp.pair.v1:" + code);
    if (Store.getFamily()?.paired) return Store.getFamily();
    const fam = Object.assign({}, existing || {}, {
      token: (existing && existing.token) || randomHex(32),
      paired: false,
      code,
      codeHash,
      expires: Date.now() + 15 * 60000
    });
    Store.saveFamily(fam);
    await syncDevice();
    return Store.getFamily();
  }

  function forgetPendingPair() {
    if (!Store.getFamily()?.paired) Store.saveFamily(null);
  }

  async function uploadRun(run) {
    const fam = Store.getFamily();
    if (!fam || !fam.paired || !fam.token) throw new Error("请先与妈妈完成家庭配对");
    const pts = run.points || [];
    // Older web runs used a timestamp-based local ID on non-secure HTTP origins.
    let serverId = run.id;
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(serverId)) {
      const digest = await sha256Hex("ichiban-run:" + run.id + ":" + run.startedAt);
      serverId = [digest.slice(0,8),digest.slice(8,12),"5"+digest.slice(13,16),"8"+digest.slice(17,20),digest.slice(20,32)].join("-");
    }
    for (let i = 0; i < Math.max(1, pts.length); i += 100) {
      await callFamily("/api/runs", {
        method: "POST",
        token: fam.token,
        body: { id: serverId, startedAt: run.startedAt, endedAt: run.endedAt, points: pts.slice(i, i + 100) }
      });
    }
  }

  async function pushLocation(point, seq) {
    const fam = Store.getFamily();
    if (!fam || !fam.paired || !fam.token) return;
    await callFamily("/api/location", {
      method: "POST",
      token: fam.token,
      body: Object.assign({ seq }, point)
    });
  }

  async function clearLocation(seq) {
    const fam = Store.getFamily();
    if (!fam || !fam.paired || !fam.token) return;
    await callFamily("/api/location", { method: "DELETE", token: fam.token, body: { seq } });
  }

  /* ==================== DeepSeek AI 学习辅导（家庭通道 + 本机直连双通） ==================== */
  const TUTOR_PROMPT = "你是一位温柔耐心的中文家庭作业辅导老师。请用清晰简洁的中文，从学生卡住的步骤开始启发式分步讲解，多给思路提示，不直接甩冗长答案，语气像鼓励人的学姐一样自然。";

  const bundledTutor = Bridge.hasFamilyTutor();

  function aiAccess() {
    const fam = Store.getFamily();
    const paired = Boolean(fam && fam.paired);
    const settings = Store.getSettings();
    const plan = paired ? fam.plan : null;
    const blocked = (paired && !plan) || (Store.isStudyWindow(plan) && plan.studyAiAllowed !== true);
    const channel = paired ? "family" : bundledTutor ? "bundled" : settings.deepseekKey ? "personal" : "none";
    return { blocked, channel };
  }

  async function askDeepSeek(messages) {
    const { blocked, channel } = aiAccess();
    if (blocked) throw new Error("妈妈尚未开放作业时段的 AI 问答。");
    if (channel === "family") {
      const fam = Store.getFamily();
      if (!fam.token || !activeServer().origin) throw new Error("请连接家庭服务以核对妈妈的课表。");
      const options = {method:"POST", token:fam.token, body:{messages}};
      let data;
      try { data = await callFamily("/api/assistant", options); }
      catch (error) {
        if (error.code !== "HOUSEHOLD_ACTIVATION_REQUIRED") throw error;
        const deviceId = await sha256Hex("lamp.device.v1:" + fam.token);
        let proof = Bridge.householdProof(deviceId);
        const localKey = Store.getSettings().deepseekKey;
        if (!proof && localKey && root.crypto.subtle) {
          const encoder = new TextEncoder();
          const key = await crypto.subtle.importKey("raw",encoder.encode(localKey),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
          proof = hexBytes(new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode("ichiban/household/v1:" + deviceId))));
        }
        if (!proof) throw error;
        await callFamily("/api/assistant/connect",{method:"POST",token:fam.token,body:{proof}});
        data = await callFamily("/api/assistant",options);
      }
      return { reply: data.reply, channel: "家庭服务 · DeepSeek" };
    }

    if (channel === "none") {
      throw Object.assign(new Error("请用家庭安装卡开通学习助手"), {code: "NEED_AI_CONFIG"});
    }
    const native = channel === "bundled";
    const settings = Store.getSettings();
    const model = native ? "deepseek-flash" : (settings.deepseekModel || "deepseek-flash");
    const headers = { "Content-Type": "application/json" };
    if (!native) headers.Authorization = "Bearer " + settings.deepseekKey;
    const res = await Bridge.httpRequest({
      url: native ? "ichiban:family-tutor" : "https://api.deepseek.com/chat/completions",
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        thinking: {type: "disabled"},
        max_tokens: 900,
        stream: false,
        messages: [{ role: "system", content: TUTOR_PROMPT }, ...messages]
      }),
      timeoutMs: 42000
    });

    let data = {};
    try { data = JSON.parse(res.body || "{}"); } catch (e) {}
    if (res.status < 200 || res.status >= 300) {
      if (res.status === 401) throw new Error("家庭 DeepSeek 凭据已失效，请联系家长更新。");
      if (res.status === 402) throw new Error("DeepSeek 账户余额不足，请充值后再试。");
      if (res.status === 429) throw new Error("提问太快啦，请稍等几秒再试。");
      throw new Error((data.error && data.error.message) || `DeepSeek 返回错误（HTTP ${res.status}）`);
    }
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!reply || !reply.trim()) throw new Error("DeepSeek 没有返回内容，请重试。");
    const now = aiAccess();
    if (now.blocked || now.channel !== channel) throw new Error("家庭连接或学习权限已改变。");
    return { reply: reply.trim(), channel: "家庭直连 · " + model };
  }

  root.IchibanApi = {
    isHostedByFamilyServer,
    parseServerAddress,
    activeServer,
    probeServer,
    getMapConfig: token => callFamily("/api/maps/config", {token}),
    getMapImage: (token, body) => callFamily("/api/maps/static?format=json", {method:"POST", token, body}),
    syncDevice,
    createPairCode,
    forgetPendingPair,
    uploadRun,
    pushLocation,
    clearLocation,
    aiAccess,
    askDeepSeek
  };
})(window);
