(async () => {
  "use strict";
  const release = "3.3";
  const encoded = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  const message = document.getElementById("message");
  const android = document.getElementById("android");
  const ios = document.getElementById("ios");
  const parent = document.getElementById("parent");
  const save = document.getElementById("save");
  const fail = () => { message.textContent = "家庭安装卡无法读取。请检查网络，再从 Mac 上的原卡重新打开。"; };
  if (!/^[A-Za-z0-9_-]{43}$/.test(encoded)) {
    message.textContent = "请扫描 Mac 上的「一番战家庭安装卡」，打开属于你们家的下载入口。";
    return;
  }
  let key;
  let localDownload = false;
  async function openPackage(name) {
    const response = await fetch(release + "/" + name + ".bin", {credentials: "omit", referrerPolicy: "no-referrer"});
    if (!response.ok) throw new Error("download");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const params = {name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode("ichiban/" + release + "/" + name)};
    return crypto.subtle.decrypt(params, key, bytes.slice(12));
  }
  try {
    const raw = Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/") + "="), c => c.charCodeAt(0));
    key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const cfg = JSON.parse(new TextDecoder().decode(await openPackage("web")));
    if (typeof cfg.deepseekKey !== "string" || !cfg.deepseekKey) throw new Error("config");
    if (cfg.familyOrigin && new URL(cfg.familyOrigin).protocol === "https:") {
      parent.href = new URL("/parent/", cfg.familyOrigin).href;
      parent.hidden = false;
      if (cfg.downloadGrant) {
        const homeOrigin = cfg.familyIpOrigin || cfg.familyOrigin;
        const grant = Uint8Array.from(atob(cfg.downloadGrant),c => c.charCodeAt(0));
        const signer = await crypto.subtle.importKey("raw", grant, {name:"HMAC",hash:"SHA-256"},false,["sign"]);
        const direct = document.getElementById("local-apk");
        localDownload = [cfg.familyOrigin,homeOrigin].includes(location.origin);
        async function renew() {
          const until = Math.floor(Date.now()/1000) + 900;
          const bytes = new Uint8Array(await crypto.subtle.sign("HMAC",signer,new TextEncoder().encode("ichiban/apk/"+release+"/"+until)));
          const ticket = Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
          const link = new URL("/install/download/ichiban-family.apk",localDownload ? location.origin : homeOrigin);
          link.search = new URLSearchParams({version:release,until:String(until),ticket}).toString();
          direct.href = link.href;
          if (localDownload) { save.href = link.href; save.hidden = false; }
        }
        await renew();
        if (!localDownload) direct.hidden = false;
        document.addEventListener("visibilitychange",() => { if (!document.hidden) renew().catch(fail); });
        setInterval(() => renew().catch(fail),300000);
      }
    }
    ios.onclick = () => {
      try {
        if (!window.IchibanStore.saveTutorSettings(cfg.deepseekKey,cfg.deepseekModel)) throw new Error("storage");
        location.replace("../student/#tutor");
      } catch { message.textContent = "浏览器未能保存家庭配置，请用系统浏览器重新打开安装卡。"; }
    };
  } catch { fail(); return; }
  const onAndroid = /Android/i.test(navigator.userAgent);
  ios.hidden = false;
  android.hidden = localDownload;
  ios.classList.add("secondary");
  if (onAndroid) {
    parent.classList.add("secondary");
    android.parentNode.append(parent);
  } else if (!parent.hidden) {
    android.classList.add("secondary");
  }
  message.textContent = onAndroid ? "妹妹在小米或 OPPO 上下载书桌，一个安装包就够了。" : "妈妈的 iPhone 连上家庭 Wi-Fi 后，在 Safari 打开管理台。学生也可以单独打开网页版书桌。";
  async function prepareAndroid() {
    android.disabled = true;
    android.textContent = "正在准备安装包…";
    try {
      const apk = await openPackage("android");
      save.href = URL.createObjectURL(new Blob([apk], {type: "application/vnd.android.package-archive"}));
      save.hidden = false;
      android.hidden = true;
      if (onAndroid) message.textContent = "安装包已就绪。下载安装后，在「专注 → AI 问答」里直接提问。";
    } catch { android.textContent = "重新准备安装包"; android.disabled = false; fail(); }
  }
  android.onclick = prepareAndroid;
  if (onAndroid && !localDownload) prepareAndroid();
})();
