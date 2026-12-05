(function (root) {
  "use strict";

  const preferenceKey = "mi-homework-focus:pause-picture:v1";
  const reduce = root.matchMedia("(prefers-reduced-motion: reduce)");
  let pausedByUser = false;
  let choseMotion = false;
  let active = null;
  try { pausedByUser = root.localStorage.getItem(preferenceKey) === "true"; } catch (error) {}

  function savePreference(paused) {
    pausedByUser = paused;
    choseMotion = !paused && reduce.matches;
    try {
      if (paused) root.localStorage.setItem(preferenceKey, "true");
      else root.localStorage.removeItem(preferenceKey);
    } catch (error) {}
  }

  function sync() {
    const clip = active;
    if (!clip) return;
    const visible = clip.visible && !document.hidden && !document.querySelector("#dialog[open]");
    const allowed = !pausedByUser && (!reduce.matches || choseMotion);
    if (!visible || !allowed || clip.blocked || clip.failed || !clip.video.isConnected) {
      clip.video.pause();
      return;
    }
    if (!clip.video.paused || clip.playingRequest) return;
    clip.playingRequest = true;
    const attempt = clip.video.play();
    if (attempt) {
      attempt.catch(error => {
        if (active === clip && error.name !== "AbortError") {
          clip.blocked = true;
          clip.toggle.textContent = "播放画面";
        }
      }).then(() => { clip.playingRequest = false; });
    } else clip.playingRequest = false;
  }

  function release() {
    if (!active) return;
    const clip = active;
    active = null;
    if (clip.observer) clip.observer.disconnect();
    clip.video.pause();
    clip.video.removeAttribute("src");
    clip.video.load();
  }

  function mount(key, state) {
    // A timer refresh can move the same film back into the panel without
    // losing the viewer's playback position or buffering another copy.
    if (state === "running" && active && active.key === key) return active.figure;
    release();
    const figure = document.createElement("figure");
    figure.className = "focus-reel";
    if (state !== "running") {
      figure.classList.add("still-reel");
      figure.append(root.HomeworkScenes.picture(state === "finished" ? "bocchi-3" : "eupho-1", "reel-poster", false));
      return figure;
    }
    const video = document.createElement("video");
    video.className = "reel-movie";
    video.setAttribute("aria-label", "《孤独摇滚！》静音循环片段");
    video.poster = "art/bocchi-2.jpg";
    video.muted = true;
    video.defaultMuted = true;
    video.setAttribute("muted", "");
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.loop = true;
    video.preload = "none";
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "reel-toggle";
    toggle.textContent = "播放画面";
    const clip = {key, figure, video, toggle, visible:false, blocked:false, failed:false, playingRequest:false, observer:null};
    active = clip;
    const poster = root.HomeworkScenes.picture("bocchi-2", "reel-poster fallback", false);
    poster.hidden = true;
    figure.append(video, poster, toggle);
    video.addEventListener("playing", () => {
      if (active !== clip) return;
      toggle.textContent = "暂停画面";
      toggle.dataset.playing = "true";
    });
    video.addEventListener("pause", () => {
      if (active !== clip) return;
      toggle.textContent = "播放画面";
      toggle.dataset.playing = "false";
    });
    video.addEventListener("error", () => {
      if (active !== clip) return;
      clip.failed = true;
      poster.hidden = false;
      video.hidden = true;
      toggle.textContent = "重试播放";
    });
    toggle.addEventListener("click", () => {
      if (video.paused || clip.failed) {
        savePreference(false);
        clip.blocked = false;
        if (clip.failed) {
          clip.failed = false;
          poster.hidden = true;
          video.hidden = false;
          video.load();
        }
        clip.visible = true;
        sync();
      } else {
        savePreference(true);
        video.pause();
      }
    });
    video.src = "art/study-loop.mp4";
    if ("IntersectionObserver" in root) {
      clip.observer = new IntersectionObserver(entries => {
        if (active !== clip) return;
        clip.visible = entries[entries.length - 1].isIntersecting;
        sync();
      });
      clip.observer.observe(figure);
    } else clip.visible = true;
    return figure;
  }

  const motionChanged = () => { choseMotion = false; sync(); };
  if (reduce.addEventListener) reduce.addEventListener("change", motionChanged);
  else reduce.addListener(motionChanged);
  document.addEventListener("visibilitychange", sync);
  root.addEventListener("pagehide", () => { if (active) active.video.pause(); });
  root.addEventListener("pageshow", sync);
  root.addEventListener("storage", e => {
    if (e.key === preferenceKey || e.key === null) { pausedByUser = e.newValue === "true"; choseMotion = false; sync(); }
  });
  root.HomeworkFilm = {mount, release, sync};
})(globalThis);
