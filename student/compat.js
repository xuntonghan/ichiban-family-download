// Some vendor WebViews ship these DOM APIs later than their JavaScript engine.
(function () {
  if (typeof window.globalThis === "undefined") window.globalThis = window;
  if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function () {
    while (this.firstChild) this.removeChild(this.firstChild);
    this.append.apply(this, arguments);
  };
  Array.prototype.forEach.call(document.querySelectorAll("dialog"), function (dialog) {
    if (typeof dialog.showModal === "function") return;
    Object.defineProperty(dialog, "open", { get: function () { return this.hasAttribute("open"); } });
    dialog.showModal = function () {
      this.setAttribute("open", "");
      this.setAttribute("role","dialog");
      this.setAttribute("aria-modal","true");
      document.body.classList.add("legacy-modal");
    };
    dialog.close = function () {
      this.removeAttribute("open");
      if (!document.querySelector("dialog[open]")) document.body.classList.remove("legacy-modal");
      this.dispatchEvent(new Event("close"));
    };
  });
})();
