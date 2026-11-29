"use strict";

// Article sharing and privacy-first aggregate engagement signals.
(function () {
// Keep custom events off until the site owner's account and readback checks pass.
const COLLECT_ARTICLE_EVENTS = false;
const READ_THRESHOLDS = { ms: 30000, depth: 0.75 };
const SVG_NS = "http://www.w3.org/2000/svg";
const SHARE_ICONS = {
  linkedin: "M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z M2 9h4v12H2z M6 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  email: "M4 6h16v12H4z M4 7l8 6 8-6",
  link: "M10 13a4 4 0 0 0 5.7.3l3.5-3.5a4 4 0 0 0-5.7-5.7l-2 2 M14 11a4 4 0 0 0-5.7-.3l-3.5 3.5a4 4 0 0 0 5.7 5.7l2-2",
  share: "M8 10H5v10h14V10h-3 M12 15V3 M8 7l4-4 4 4",
};

function articlePath(href) {
  const m = /^https:\/\/korsakowii\.github\.io(\/posts\/[a-z0-9-]+\.html)$/.exec(href || "");
  return m ? m[1] : null;
}

function trackingAllowed(location, navigator, path, framed) {
  return !!path && !framed && location.origin === "https://korsakowii.github.io" &&
    location.pathname === path && !location.search &&
    navigator.globalPrivacyControl !== true && !["1", "yes"].includes(navigator.doNotTrack);
}

function eventPayload(path, kind) {
  const allowed = ["engaged-read", "share-linkedin", "share-email", "share-native", "copy-link-intent", "copy-link-success", "evidence-github", "evidence-reference", "related-article"];
  if (!articlePath("https://korsakowii.github.io" + path) || !allowed.includes(kind)) return null;
  return { path: "article:" + path.slice(7, -5) + ":" + kind, title: kind, event: true, referrer: "", no_session: kind !== "engaged-read" };
}

function readProgress(previous, elapsed, visible, depth, thresholds) {
  const state = { ms: previous.ms + (visible ? Math.max(0, elapsed) : 0), depth: Math.max(previous.depth, visible ? depth : 0) };
  return { ...state, ready: state.ms >= thresholds.ms && state.depth >= thresholds.depth };
}

function bootstrap() {
  const canonical = document.querySelector('link[rel="canonical"]');
  const path = articlePath(canonical?.href);
  const main = document.querySelector("main");
  if (!path || !main || main.querySelector(".article-share")) return;
  const url = "https://korsakowii.github.io" + path;
  const title = main.querySelector("h1")?.textContent.trim() || document.title;
  const allowed = () => trackingAllowed(window.location, navigator, path, window.top !== window.self);
  const optOutToggle = window.location.hash === "#toggle-goatcounter";
  const send = (kind) => {
    if (!COLLECT_ARTICLE_EVENTS || optOutToggle || !allowed() || !window.goatcounter?.count) return false;
    const payload = eventPayload(path, kind);
    if (!payload) return false;
    try {
      if (window.goatcounter.filter()) return false;
      window.goatcounter.count(payload);
      return true;
    } catch (_) { return false; }
  };
  const panel = document.createElement("section");
  panel.className = "article-share";
  panel.setAttribute("aria-label", "Share this article");
  const status = document.createElement("span");
  status.className = "article-share-status";
  status.setAttribute("role", "status");
  const links = document.createElement("div");
  links.className = "article-share-actions";
  function action(icon, text, kind, href) {
    const el = document.createElement(href ? "a" : "button");
    el.setAttribute("aria-label", text);
    el.title = text;
    const glyph = document.createElementNS(SVG_NS, "svg");
    glyph.setAttribute("viewBox", "0 0 24 24");
    glyph.setAttribute("aria-hidden", "true");
    glyph.setAttribute("focusable", "false");
    const outline = document.createElementNS(SVG_NS, "path");
    outline.setAttribute("d", SHARE_ICONS[icon]);
    glyph.append(outline);
    el.append(glyph);
    if (href) {
      el.href = href;
      if (href.startsWith("https:")) {
        el.target = "_blank";
        el.rel = "noopener noreferrer";
      }
      el.addEventListener("click", () => send(kind));
    } else { el.type = "button"; }
    links.append(el);
    return el;
  }
  action("linkedin", "LinkedIn", "share-linkedin", "https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent(url));
  action("email", "Email", "share-email", "mailto:?subject=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(url));
  const copy = action("link", "Copy link");
  let copying = false;
  copy.addEventListener("click", async () => {
    if (copying) return;
    copying = true;
    status.textContent = "";
    panel.querySelector("input")?.remove();
    send("copy-link-intent");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(url);
      send("copy-link-success");
      status.textContent = "Link copied.";
    } catch (_) {
      const field = document.createElement("input");
      field.type = "text";
      field.readOnly = true;
      field.value = url;
      field.setAttribute("aria-label", "Article link to copy");
      panel.append(field);
      field.focus();
      field.select();
      status.textContent = "Copy the selected article link manually.";
    } finally {
      copying = false;
    }
  });
  if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare({ title, url }))) {
    action("share", "Share").addEventListener("click", async () => {
      status.textContent = "";
      send("share-native");
      try { await navigator.share({ title, url }); }
      catch (error) { if (error?.name !== "AbortError") status.textContent = "Sharing unavailable. Use Copy link."; }
    });
  }
  panel.append(links, status);
  const tags = main.querySelector(".post-tags");
  if (tags) tags.after(panel); else main.append(panel);
  if (COLLECT_ARTICLE_EVENTS && allowed() && !optOutToggle) main.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || panel.contains(a) || e.defaultPrevented) return;
    let target;
    try { target = new URL(a.href, window.location.href); } catch (_) { return; }
    if (target.protocol !== "https:") return;
    if (a.hasAttribute("data-evidence-link")) send("evidence-reference");
    else if (target.hostname === "github.com" || target.hostname === "doi.org") send(target.hostname === "github.com" ? "evidence-github" : "evidence-reference");
    else if (target.origin === "https://korsakowii.github.io" && articlePath(target.origin + target.pathname) && target.pathname !== path) send("related-article");
  });
  if (!allowed()) return;
  try {
    if (!optOutToggle && window.localStorage.getItem("skipgc") === "t") return;
  } catch (_) { return; }
  // One official GoatCounter integration, only on a query-free canonical production article.
  // Its built-in browser opt-out and filters remain in effect.
  if (document.querySelector("script[data-goatcounter]")) return;
  let source = "";
  try {
    const ref = new URL(document.referrer);
    if (ref.protocol === "https:" || ref.protocol === "http:") source = ref.origin;
  } catch (_) {}
  window.goatcounter = { path, referrer: source, no_events: true, no_onload: optOutToggle };
  const script = document.createElement("script");
  script.dataset.goatcounter = "https://korsakowii.goatcounter.com/count";
  script.async = true;
  script.src = "https://gc.zgo.at/count.js";
  script.referrerPolicy = "no-referrer";
  if (COLLECT_ARTICLE_EVENTS && !optOutToggle) {
    script.addEventListener("load", startReading, { once: true });
  }
  document.head.append(script);
  function startReading() {
    // A blocked SDK or browser opt-out needs no timers or scroll listeners.
    try {
      if (!window.goatcounter?.count || window.goatcounter.filter()) return;
    } catch (_) { return; }
    let previous = { ms: 0, depth: 0 };
    let wasVisible = document.visibilityState === "visible";
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const visible = document.visibilityState === "visible";
      const rect = main.getBoundingClientRect();
      const end = (tags || panel).getBoundingClientRect().top;
      const contentHeight = Math.max(1, end - rect.top);
      const depth = Math.max(0, Math.min(1, (window.innerHeight - rect.top) / contentHeight));
      previous = readProgress(previous, now - last, wasVisible, visible ? depth : 0, READ_THRESHOLDS);
      last = now;
      wasVisible = visible;
      if (visible && previous.ready && send("engaged-read")) stopReading();
    };
    const interval = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("scroll", tick, { passive: true });
    function stopReading() {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("scroll", tick);
    };
    tick();
  }
}

if (typeof module === "object" && module.exports) {
  module.exports = { articlePath, trackingAllowed, eventPayload, readProgress };
} else {
  bootstrap();
}
})();
