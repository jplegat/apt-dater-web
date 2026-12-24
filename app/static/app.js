/* apt-dater web — client */
"use strict";

// ---------------------------------------------------------------- icons
const ICONS = {
  up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  power: '<path d="M12 2v9"/><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  server: '<rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><path d="M6 7h.01M6 17h.01"/>',
  pkg: '<path d="m21 8-9-5-9 5v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  rotate: '<path d="M3 12a9 9 0 0 1 15.36-6.36L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.36 6.36L3 16"/><path d="M3 21v-5h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  arrowRight: '<path d="M5 12h14M13 5l7 7-7 7"/>',
};
const icon = (name, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

function ago(ts) {
  if (!ts) return "never";
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 45) return "just now";
  if (s < 90) return "1 min ago";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 5400) return "1 hour ago";
  if (s < 86400) return `${Math.round(s / 3600)} hours ago`;
  if (s < 172800) return "yesterday";
  return `${Math.round(s / 86400)} days ago`;
}
function duration(sec) {
  if (sec == null) return "—";
  sec = Math.round(sec);
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sec % 60}s`;
  return `${sec}s`;
}
const fmtTime = (ts) => ts ? new Date(ts * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "X-ADW": "1" } };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, init);
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = typeof data === "string" ? data : (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail || data));
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return data;
}

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === "error" ? "alert" : "check")}<span>${esc(msg)}</span>`;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), kind === "error" ? 7000 : 3500);
}

async function copyText(text, btn) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      // Plain http on the LAN has no clipboard API: fall back to a hidden textarea.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    if (btn) {
      const old = btn.innerHTML;
      btn.innerHTML = icon("check", "sm");
      setTimeout(() => (btn.innerHTML = old), 1400);
    } else toast("Copied");
  } catch {
    toast("Could not copy; select the text instead", "error");
  }
}

// ---------------------------------------------------------------- state
const S = {
  hosts: [],
  info: null,
  filter: "all",
  query: "",
  drawer: null,        // host name shown in the drawer
  tab: "updates",
  selected: new Set(), // packages selected in the drawer
  history: [],
  loaded: false,
};

function osOf(h) {
  const st = h.status || {};
  const kernel = (st.kernel_version || "").toLowerCase();
  if (kernel.includes("rpi") || kernel.includes("raspi")) return { cls: "raspi", label: "Pi", name: "Raspberry Pi OS" };
  const d = (st.distro || "").toLowerCase();
  if (d.includes("ubuntu")) return { cls: "ubuntu", label: "U", name: "Ubuntu" };
  if (d.includes("debian") || d.includes("raspbian")) return { cls: "debian", label: "D", name: "Debian" };
  return { cls: "unknown", label: "?", name: st.distro || "Unknown" };
}

function derive(h) {
  const st = h.status;
  const updates = st ? st.updates.length : null;
  const security = st ? st.security_count || 0 : 0;
  const reboot = !!(st && st.reboot_required);
  const busy = h.busy || (h.session && h.session.running ? h.session.action : null);
  let tone = "unknown";
  if (h.error) tone = "error";
  else if (security) tone = "security";
  else if (updates) tone = "updates";
  else if (updates === 0) tone = "ok";
  return { st, updates, security, reboot, busy, tone };
}

const actionLabel = (a) => ({ upgrade: "update all", install: "update", reboot: "reboot" }[a] || a || "session");
const BUSY_LABEL = {
  checking: "Checking…", refreshing: "Running apt-get update…", upgrading: "Updating…",
  installing: "Updating…", rebooting: "Rebooting…", upgrade: "Updating…", install: "Updating…",
};

// ---------------------------------------------------------------- data
let pollTimer = null;
async function load() {
  try {
    const hosts = await api("/api/hosts");
    S.hosts = hosts;
    S.loaded = true;
    render();
    if (S.drawer) renderDrawer(false);
  } catch (e) {
    if (!S.loaded) $("#hosts").innerHTML = `<div class="empty"><h2>Cannot reach the server</h2><p>${esc(e.message)}</p></div>`;
  }
  schedule();
}
function schedule() {
  clearTimeout(pollTimer);
  const busy = S.hosts.some((h) => derive(h).busy);
  pollTimer = setTimeout(load, document.hidden ? 60000 : busy ? 2500 : 20000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });

function patchHost(view) {
  const i = S.hosts.findIndex((h) => h.name === view.name);
  if (i >= 0) S.hosts[i] = view; else S.hosts.push(view);
  render();
  if (S.drawer === view.name) renderDrawer(false);
}

// ---------------------------------------------------------------- render: page
function render() {
  renderStats();
  renderFilters();
  renderHosts();
  const anyBusy = S.hosts.some((h) => derive(h).busy === "refreshing");
  const ra = $("#refresh-all");
  ra.innerHTML = `${icon("refresh", anyBusy ? "spin" : "")}<span class="label-wide">Refresh all</span>`;
  ra.disabled = !S.hosts.length;
}

function renderStats() {
  const d = S.hosts.map(derive);
  const updates = d.reduce((a, x) => a + (x.updates || 0), 0);
  const security = d.reduce((a, x) => a + x.security, 0);
  const reboot = d.filter((x) => x.reboot).length;
  const pending = d.filter((x) => x.updates).length;
  const errors = S.hosts.filter((h) => h.error).length;
  const last = Math.max(0, ...S.hosts.map((h) => h.refreshed_at || 0));
  $("#stats").innerHTML = `
    <div class="stat"><div class="label">${icon("server", "sm")}Hosts</div>
      <div class="value">${S.hosts.length}${errors ? ` <small>· ${errors} unreachable</small>` : ""}</div></div>
    <div class="stat ${updates ? "" : "good"}"><div class="label">${icon("pkg", "sm")}Updates</div>
      <div class="value">${updates}${pending ? ` <small>on ${plural(pending, "host")}</small>` : ""}</div></div>
    <div class="stat ${security ? "bad" : "good"}"><div class="label">${icon("shield", "sm")}Security</div>
      <div class="value">${security}</div></div>
    <div class="stat ${reboot ? "warn" : "good"}"><div class="label">${icon("power", "sm")}Reboot<span class="label-wide">needed</span></div>
      <div class="value">${reboot}</div></div>
    <div class="stat last-refresh"><div class="label">${icon("clock", "sm")}Last apt-get update</div>
      <div class="value time" title="${esc(fmtTime(last))}">${last ? esc(ago(last)) : "never"}</div></div>`;
}

const FILTERS = [
  ["all", "All", () => true],
  ["updates", "Updates", (h, d) => d.updates > 0],
  ["security", "Security", (h, d) => d.security > 0],
  ["reboot", "Reboot", (h, d) => d.reboot],
  ["error", "Problems", (h) => !!h.error],
  ["ok", "Up to date", (h, d) => d.updates === 0 && !h.error],
];

function renderFilters() {
  $("#filters").innerHTML = FILTERS.map(([key, label, fn]) => {
    const n = S.hosts.filter((h) => fn(h, derive(h))).length;
    if (key !== "all" && key !== S.filter && !n) return "";
    return `<button class="chip" role="tab" data-filter="${key}" aria-selected="${S.filter === key}">${label}<span class="n">${n}</span></button>`;
  }).join("");
}

function visibleHosts() {
  const fn = (FILTERS.find((f) => f[0] === S.filter) || FILTERS[0])[2];
  const q = S.query.trim().toLowerCase();
  return S.hosts.filter((h) => {
    const d = derive(h);
    if (!fn(h, d)) return false;
    if (!q) return true;
    if ([h.name, h.address, h.group, h.user, d.st && d.st.distro, d.st && d.st.codename].some((v) => (v || "").toLowerCase().includes(q))) return true;
    return !!(d.st && d.st.updates.some((u) => u.name.toLowerCase().includes(q)));
  });
}

function renderHosts() {
  const root = $("#hosts");
  if (!S.loaded) {
    root.innerHTML = "";
    return;
  }
  if (!S.hosts.length) {
    root.innerHTML = `
      <div class="empty">
        <div class="big-icon">${icon("server", "lg")}</div>
        <h2>No hosts yet</h2>
        <p>Add a Debian, Ubuntu or Raspberry Pi OS machine. The app gives you a one-line setup command to run on it.</p>
        <button class="btn primary" data-action="add">${icon("plus")}Add your first host</button>
      </div>`;
    return;
  }
  const list = visibleHosts();
  if (!list.length) {
    root.innerHTML = `<div class="empty"><h2>Nothing matches</h2><p>No host matches this filter${S.query ? " and search" : ""}.</p></div>`;
    return;
  }
  const groups = new Map();
  for (const h of list) {
    const g = h.group || "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(h);
  }
  const showTitles = groups.size > 1 || (groups.size === 1 && !groups.has(""));
  root.innerHTML = [...groups.entries()].map(([g, hosts]) => `
    ${showTitles ? `<h2 class="group-title">${esc(g || "Ungrouped")}<span class="count">${hosts.length}</span></h2>` : ""}
    <div class="grid">${hosts.map(card).join("")}</div>`).join("");
}

function card(h) {
  const d = derive(h);
  const os = osOf(h);
  const st = d.st;
  const badges = [];
  if (d.security) badges.push(`<span class="pill red">${icon("shield")}${d.security} security</span>`);
  if (d.reboot) badges.push(`<span class="pill amber">${icon("power")}Reboot</span>`);
  if (st && st.held.length) badges.push(`<span class="pill">${st.held.length} held</span>`);
  if (st && st.broken.length) badges.push(`<span class="pill red">${st.broken.length} broken</span>`);

  let count;
  if (d.updates === null) count = `<div class="count unknown"><span class="num">–</span><span class="lbl">not checked yet</span></div>`;
  else if (d.updates === 0) count = `<div class="count zero"><span class="num">${icon("check", "lg")}</span><span class="lbl">Up to date</span></div>`;
  else count = `<div class="count"><span class="num">${d.updates}</span><span class="lbl">${d.updates === 1 ? "update" : "updates"}</span></div>`;

  const facts = [];
  if (st) {
    facts.push(`<span><b>${esc(st.distro || "?")} ${esc(st.release || "")}</b>${st.codename ? esc(st.codename) : ""}</span>`);
    if (st.machine) facts.push(`<span>${esc(st.machine)}</span>`);
    if (st.kernel_version) facts.push(`<span class="mono">${esc(st.kernel_version)}</span>`);
    if (st.uptime_s != null) facts.push(`<span>up ${esc(duration(st.uptime_s))}</span>`);
  }

  const running = h.session && h.session.running;
  const when = d.busy
    ? `<span class="when busy">${esc(BUSY_LABEL[d.busy] || d.busy)}</span>`
    : `<span class="when" title="Last check: ${esc(fmtTime(h.checked_at))}">Checked ${esc(ago(h.checked_at))}</span>`;
  const primary = running
    ? `<button class="btn sm primary" data-action="attach" data-host="${esc(h.name)}">${icon("terminal", "sm")}Open terminal</button>`
    : `<button class="btn sm ${d.updates ? "primary" : ""}" data-action="upgrade" data-host="${esc(h.name)}" ${d.updates && !d.busy ? "" : "disabled"}>${icon("up", "sm")}Update</button>`;

  return `
  <article class="card" tabindex="0" data-tone="${d.tone}" data-open="${esc(h.name)}" aria-label="${esc(h.name)}">
    ${d.busy ? '<div class="busy-bar"></div>' : ""}
    <div class="card-head">
      <div class="os ${os.cls}" title="${esc(os.name)}">${os.label}</div>
      <div class="card-title"><h3>${esc(h.name)}</h3><span class="sub">${esc(h.user)}@${esc(h.address)}${h.port !== 22 ? ":" + h.port : ""}</span></div>
      <button class="btn ghost sm icon-only" data-action="menu" data-host="${esc(h.name)}" aria-label="More actions for ${esc(h.name)}">${icon("more")}</button>
    </div>
    <div class="card-main">${count}<div class="badges">${badges.join("")}</div></div>
    ${facts.length ? `<div class="facts">${facts.join("")}</div>` : ""}
    ${h.error ? `<div class="card-error">${icon("alert", "sm")}<span>${esc(h.error)}</span></div>` : ""}
    <div class="card-foot">
      ${when}
      <div class="card-actions">
        <button class="btn sm icon-only" data-action="refresh" data-host="${esc(h.name)}" title="Refresh (apt-get update)" aria-label="Refresh ${esc(h.name)}" ${d.busy ? "disabled" : ""}>${icon("refresh", "sm" + (d.busy === "refreshing" || d.busy === "checking" ? " spin" : ""))}</button>
        ${primary}
      </div>
    </div>
  </article>`;
}

// ---------------------------------------------------------------- drawer
function openDrawer(name, tab = "updates") {
  S.drawer = name;
  S.tab = tab;
  S.selected = new Set();
  S.history = [];
  $("#drawer-scrim").hidden = false;
  const dr = $("#drawer");
  dr.classList.add("open");
  dr.setAttribute("aria-hidden", "false");
  renderDrawer(true);
  if (tab === "history") loadHistory();
}
function closeDrawer() {
  S.drawer = null;
  $("#drawer-scrim").hidden = true;
  const dr = $("#drawer");
  dr.classList.remove("open");
  dr.setAttribute("aria-hidden", "true");
}
async function loadHistory() {
  if (!S.drawer) return;
  try {
    S.history = await api(`/api/hosts/${encodeURIComponent(S.drawer)}/history`);
  } catch (e) {
    toast(e.message, "error");
  }
  if (S.tab === "history") renderDrawer(false);
}

function renderDrawer(focus) {
  const h = S.hosts.find((x) => x.name === S.drawer);
  if (!h) return closeDrawer();
  const d = derive(h);
  const os = osOf(h);
  const st = d.st;
  const running = h.session && h.session.running;
  const others = st ? st.held.length + st.extra.length + st.broken.length : 0;
  const scroll = $(".drawer-body") ? $(".drawer-body").scrollTop : 0;

  $("#drawer").innerHTML = `
    <div class="drawer-head">
      <div class="drawer-top">
        <div class="os ${os.cls}" title="${esc(os.name)}">${os.label}</div>
        <div class="card-title"><h3 id="drawer-title">${esc(h.name)}</h3><span class="sub">${esc(h.user)}@${esc(h.address)}${h.port !== 22 ? ":" + h.port : ""}</span></div>
        <button class="btn ghost icon-only" data-action="close-drawer" aria-label="Close">${icon("x")}</button>
      </div>
      <div class="drawer-actions">
        ${running
          ? `<button class="btn primary" data-action="attach" data-host="${esc(h.name)}">${icon("terminal")}Open terminal</button>`
          : `<button class="btn primary" data-action="upgrade" data-host="${esc(h.name)}" ${d.updates && !d.busy ? "" : "disabled"}>${icon("up")}Update all${d.updates ? ` (${d.updates})` : ""}</button>`}
        <button class="btn" data-action="refresh" data-host="${esc(h.name)}" ${d.busy ? "disabled" : ""}>${icon("refresh", d.busy === "refreshing" || d.busy === "checking" ? "spin" : "")}Refresh</button>
        <button class="btn" data-action="reboot" data-host="${esc(h.name)}" ${d.busy ? "disabled" : ""}>${icon("power")}Reboot</button>
        <button class="btn ghost icon-only" data-action="menu" data-host="${esc(h.name)}" aria-label="More">${icon("more")}</button>
      </div>
      ${d.busy ? `<div class="note" style="margin-top:10px">${icon("refresh", "sm spin")}${esc(BUSY_LABEL[d.busy] || d.busy)}</div>` : ""}
      ${h.error ? `<div class="note red" style="margin-top:10px">${icon("alert", "sm")}<span>${esc(h.error)}</span></div>` : ""}
      ${h.fix ? `<p class="muted" style="margin:10px 0 6px">Run this once on ${esc(h.name)} (it asks for your password), then press Refresh:</p>
        <div class="codebox"><span class="prompt">$ </span><span>${esc(h.fix)}</span><button class="btn sm icon-only copy" data-action="copy-fix" data-host="${esc(h.name)}" aria-label="Copy command">${icon("copy", "sm")}</button></div>` : ""}
      <div class="tabs" role="tablist">
        ${tabBtn("updates", "Updates", d.updates ?? 0)}
        ${tabBtn("other", "Held & other", others)}
        ${tabBtn("history", "History")}
        ${tabBtn("info", "Details")}
      </div>
    </div>
    <div class="drawer-body">${drawerTab(h, d)}</div>`;
  const body = $(".drawer-body");
  if (!focus && body) body.scrollTop = scroll;
  if (focus) $('[data-action="close-drawer"]').focus();
}
const tabBtn = (key, label, n) =>
  `<button class="tab" role="tab" data-tab="${key}" aria-selected="${S.tab === key}">${label}${n != null ? `<span class="n">${n}</span>` : ""}</button>`;

function drawerTab(h, d) {
  const st = d.st;
  if (S.tab === "updates") {
    if (!st) return `<p class="muted">This host has not been checked yet.</p>`;
    if (!st.updates.length) {
      return `<div class="empty" style="padding:40px 16px"><div class="big-icon" style="background:var(--green-soft);color:var(--green)">${icon("check", "lg")}</div>
        <h2>Up to date</h2><p>No upgradable packages as of ${esc(ago(h.checked_at))}. Refresh runs <code>apt-get update</code> first.</p></div>`;
    }
    const all = st.updates.every((u) => S.selected.has(u.name));
    const n = S.selected.size;
    return `
      <div class="list-head">
        <label class="muted" style="display:flex;gap:8px;align-items:center;cursor:pointer">
          <input type="checkbox" data-action="select-all" ${all ? "checked" : ""} style="accent-color:var(--accent)">Select all</label>
        <span class="muted">${plural(st.updates.length, "package")}${st.security_count ? ` · <span style="color:var(--red)">${st.security_count} security</span>` : ""}</span>
      </div>
      <ul class="pkg-list">${st.updates.map((u) => `
        <li><label>
          <input type="checkbox" data-pkg="${esc(u.name)}" ${S.selected.has(u.name) ? "checked" : ""}>
          <span class="pkg-info">
            <span class="pkg-name">${esc(u.name)}</span>
            <span class="pkg-ver">${esc(u.installed)}<span class="arrow">→</span><span class="new">${esc(u.candidate)}</span></span>
          </span>
        </label>${u.security ? `<span class="pill red">${icon("shield")}Security</span>` : ""}</li>`).join("")}
      </ul>
      <div class="sticky-actions">
        <button class="btn" data-action="install" data-host="${esc(h.name)}" ${n && !d.busy ? "" : "disabled"}>${icon("up")}Update selected${n ? ` (${n})` : ""}</button>
        <button class="btn primary" data-action="upgrade" data-host="${esc(h.name)}" ${d.busy ? "disabled" : ""}>${icon("up")}Update all</button>
      </div>`;
  }
  if (S.tab === "other") {
    if (!st) return `<p class="muted">This host has not been checked yet.</p>`;
    const sec = (title, list, note, cols) => `
      <div class="section">
        <div class="list-head"><h4>${title}</h4><span class="muted">${list.length}</span></div>
        ${note ? `<p class="muted" style="font-size:13px;margin:-4px 0 10px">${note}</p>` : ""}
        ${list.length ? `<ul class="pkg-list">${list.map((p) => `<li><span class="pkg-info"><span class="pkg-name">${esc(p.name)}</span><span class="pkg-ver">${esc(p.installed)}${cols && p.state ? ` · ${esc(p.state)}` : ""}</span></span></li>`).join("")}</ul>`
          : `<p class="muted" style="font-size:13px">None.</p>`}
      </div>`;
    return sec("Held back", st.held, "Packages on hold (<code>apt-mark hold</code>) are never updated.")
      + sec("Broken", st.broken, "", true)
      + sec("Not from any repository", st.extra, "Installed packages that no configured repository provides (obsolete, or installed from a .deb).");
  }
  if (S.tab === "history") {
    if (!S.history.length) return `<p class="muted">No updates or reboots yet from this app.</p>`;
    return `<ul class="history">${S.history.map((it) => {
      const ok = it.running ? null : it.exit_code === 0 && !it.error;
      const pill = it.running ? `<span class="pill blue">Running</span>`
        : ok ? `<span class="pill green">${icon("check")}OK</span>`
        : `<span class="pill red">${it.exit_code != null ? "Exit " + it.exit_code : "Failed"}</span>`;
      const what = it.action === "install" ? `Update ${plural(it.packages.length, "package")}` : actionLabel(it.action);
      return `<li><button data-action="log" data-id="${esc(it.id)}" data-host="${esc(h.name)}" data-title="${esc(what)}">
        ${icon(it.action === "reboot" ? "power" : "terminal")}
        <span class="h-main"><span class="h-title">${esc(what)}</span>
          <span class="h-sub" style="display:block">${esc(fmtTime(it.started_at))}${it.ended_at ? " · " + esc(duration(it.ended_at - it.started_at)) : ""}${it.packages && it.packages.length ? " · " + esc(it.packages.join(", ")) : ""}</span></span>
        ${pill}</button></li>`;
    }).join("")}</ul>`;
  }
  // info
  const rows = [];
  const add = (k, v) => rows.push(`<dt>${k}</dt><dd>${v}</dd>`);
  add("Address", `<span class="mono">${esc(h.user)}@${esc(h.address)}:${h.port}</span>`);
  add("Group", esc(h.group || "—"));
  if (st) {
    add("System", `${esc(st.distro)} ${esc(st.release)} (${esc(st.codename)})`);
    add("Hostname", esc(st.hostname || "—"));
    add("Architecture", esc(st.machine || "—"));
    add("Kernel", `<span class="mono">${esc(st.kernel_version || "—")}</span>`);
    add("Reboot needed", st.reboot_required ? `<span class="pill amber">${icon("power")}Yes</span>${st.reboot_pkgs.length ? ` <span class="muted">for ${esc(st.reboot_pkgs.join(", "))}</span>` : ""}`
      : st.reboot_required === false ? "No" : "Unknown");
    add("Uptime", esc(duration(st.uptime_s)));
    add("Virtualisation", esc(st.virt || "—"));
    add("Installed packages", st.installed_count);
    add("apt-dater protocol", esc(st.proto));
    if (st.forbid) add("Forbidden actions", `mask ${st.forbid} (set in /etc/apt-dater-host.conf)`);
  }
  add("Last check", esc(fmtTime(h.checked_at)) + (h.duration_s != null ? ` <span class="muted">(${h.duration_s}s)</span>` : ""));
  add("Last apt-get update", esc(fmtTime(h.refreshed_at)));
  const kernelNote = st && st.kernel_code === 2
    ? `<div class="note" style="margin-top:16px">${icon("info", "sm")}<span>apt-dater-host cannot read this kernel's version (common on Raspberry Pi), so “reboot needed” comes from <code>/var/run/reboot-required</code>.</span></div>` : "";
  return `<dl class="kv">${rows.join("")}</dl>${kernelNote}`;
}

// ---------------------------------------------------------------- actions
async function refreshHost(name, mode = "refresh") {
  const h = S.hosts.find((x) => x.name === name);
  if (h) { h.busy = mode === "refresh" ? "refreshing" : "checking"; render(); if (S.drawer === name) renderDrawer(false); }
  try {
    const view = await api(`/api/hosts/${encodeURIComponent(name)}/check`, { method: "POST", body: { mode } });
    patchHost(view);
    if (view.error) toast(`${name}: ${view.error}`, "error");
  } catch (e) {
    toast(e.message, "error");
    load();
  }
}

async function refreshAll() {
  try {
    const r = await api("/api/check-all", { method: "POST", body: { mode: "refresh" } });
    S.hosts = r.hosts;
    render();
    schedule();
  } catch (e) {
    toast(e.message, "error");
  }
}

function confirmDialog({ title, body, ok = "Confirm", danger = false }) {
  const dlg = $("#confirm-dialog");
  dlg.innerHTML = `
    <div class="modal-head"><div><h2>${esc(title)}</h2></div></div>
    <div class="modal-body"><p style="margin:0" class="muted">${body}</p></div>
    <div class="modal-foot"><div class="right">
      <button class="btn" value="cancel" data-r="0">Cancel</button>
      <button class="btn ${danger ? "danger" : "primary"}" data-r="1">${esc(ok)}</button></div></div>`;
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); resolve(v); };
    $$("[data-r]", dlg).forEach((b) => (b.onclick = () => done(b.dataset.r === "1")));
    dlg.oncancel = () => resolve(false);
    dlg.showModal();
    $('[data-r="1"]', dlg).focus();
  });
}

async function rebootHost(name) {
  const ok = await confirmDialog({
    title: `Reboot ${name}?`,
    body: `The host restarts in about 5 seconds. Anything running on it stops until it is back; the app checks it again once it answers.`,
    ok: "Reboot", danger: true,
  });
  if (!ok) return;
  try {
    patchHost(await api(`/api/hosts/${encodeURIComponent(name)}/reboot`, { method: "POST" }));
    toast(`${name} is rebooting`);
    schedule();
  } catch (e) {
    toast(e.message, "error");
  }
}

async function removeHost(name) {
  const ok = await confirmDialog({
    title: `Remove ${name}?`,
    body: `It disappears from this dashboard; nothing changes on the host itself. To revoke the app's access too, delete the <code>apt-dater-web</code> line from <code>~/.ssh/authorized_keys</code> there.`,
    ok: "Remove", danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/hosts/${encodeURIComponent(name)}?forget_key=true`, { method: "DELETE" });
    S.hosts = S.hosts.filter((h) => h.name !== name);
    if (S.drawer === name) closeDrawer();
    render();
    toast(`${name} removed`);
  } catch (e) {
    toast(e.message, "error");
  }
}

let openMenuEl = null;
function closeMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
function showMenu(anchor, name) {
  closeMenu();
  const h = S.hosts.find((x) => x.name === name);
  if (!h) return;
  const d = derive(h);
  const m = document.createElement("div");
  m.className = "menu";
  m.setAttribute("role", "menu");
  m.innerHTML = `
    <button role="menuitem" data-action="refresh" data-host="${esc(name)}" ${d.busy ? "disabled" : ""}>${icon("refresh")}Refresh (apt-get update)</button>
    <button role="menuitem" data-action="check" data-host="${esc(name)}" ${d.busy ? "disabled" : ""}>${icon("rotate")}Re-check status only</button>
    <button role="menuitem" data-action="history" data-host="${esc(name)}">${icon("clock")}History</button>
    <button role="menuitem" data-action="reboot" data-host="${esc(name)}" ${d.busy ? "disabled" : ""}>${icon("power")}Reboot…</button>
    <hr>
    <button role="menuitem" data-action="edit" data-host="${esc(name)}">${icon("edit")}Edit host…</button>
    <button role="menuitem" class="danger" data-action="remove" data-host="${esc(name)}">${icon("trash")}Remove…</button>`;
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, hgt = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
  m.style.top = (r.bottom + hgt + 8 > window.innerHeight ? Math.max(8, r.top - hgt - 6) : r.bottom + 6) + "px";
  openMenuEl = m;
  $("button", m).focus();
}

// ---------------------------------------------------------------- terminal
const XTHEME = {
  background: "#0b0e14", foreground: "#dfe5f2", cursor: "#7d9bff", selectionBackground: "#2b3550",
  black: "#1b2130", red: "#ff7272", green: "#45d38f", yellow: "#f3b44a", blue: "#7d9bff", magenta: "#c792ea", cyan: "#5ccfe6", white: "#dfe5f2",
  brightBlack: "#5b6478", brightRed: "#ff9a9a", brightGreen: "#7ee2b0", brightYellow: "#ffd07a", brightBlue: "#a6bbff", brightMagenta: "#ddb3f5", brightCyan: "#8ee3f2", brightWhite: "#ffffff",
};
const T = { term: null, fit: null, ws: null, host: null, ro: null };

function ensureTerm() {
  if (T.term) return;
  T.term = new Terminal({
    fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
    fontSize: window.innerWidth < 640 ? 12 : 13, lineHeight: 1.2, cursorBlink: true,
    convertEol: false, scrollback: 10000, theme: XTHEME, allowProposedApi: false,
  });
  T.fit = new FitAddon.FitAddon();
  T.term.loadAddon(T.fit);
  T.term.open($("#term"));
  T.term.onData((data) => {
    if (T.ws && T.ws.readyState === 1) T.ws.send(JSON.stringify({ type: "input", data }));
  });
  T.ro = new ResizeObserver(() => fitTerm());
  T.ro.observe($(".term-body"));
}
function fitTerm() {
  if (!T.term || !$("#term-dialog").open) return;
  try { T.fit.fit(); } catch { return; }
  if (T.ws && T.ws.readyState === 1) T.ws.send(JSON.stringify({ type: "resize", cols: T.term.cols, rows: T.term.rows }));
}
function setTermStatus(kind, text) {
  $("#term-dot").className = `term-dot ${kind}`;
  const p = $("#term-status");
  p.className = `pill ${kind === "running" ? "blue" : kind === "ok" ? "green" : kind === "bad" ? "red" : ""}`;
  p.textContent = text;
}

function openTerminal(name, { action = "", packages = [], title } = {}) {
  const dlg = $("#term-dialog");
  $("#term-title").textContent = title || `${name} — ${actionLabel(action)}`;
  $("#term-foot").innerHTML = `${icon("info", "sm")}<span>Closing this window does not stop the update. Reopen it from the host card.</span>`;
  setTermStatus("running", "Connecting…");
  if (!dlg.open) dlg.showModal();
  ensureTerm();
  T.term.reset();
  T.term.options.disableStdin = false;
  closeSocket();
  requestAnimationFrame(async () => {
    try { T.fit.fit(); } catch {}
    const q = new URLSearchParams({ cols: T.term.cols, rows: T.term.rows });
    if (action) q.set("action", action);
    if (packages.length) q.set("packages", packages.join(","));
    try {
      // Safari sends no basic-auth credentials on WebSocket handshakes; a ticket stands in.
      q.set("ticket", (await api("/api/ws-ticket", { method: "POST" })).ticket);
    } catch (e) {
      setTermStatus("bad", "Could not connect");
      T.term.write(`\x1b[31m${e.message}\x1b[0m\r\n`);
      return;
    }
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws/hosts/${encodeURIComponent(name)}/session?${q}`);
    T.ws = ws;
    T.host = name;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "hello") {
        setTermStatus("running", "Running");
        $("#term-title").textContent = `${name} — ${actionLabel(msg.session.action)}${msg.session.packages.length ? " " + msg.session.packages.join(" ") : ""}`;
        if (msg.replay) T.term.write(msg.replay);
        T.term.focus();
        load();
      } else if (msg.type === "output") {
        T.term.write(msg.data);
      } else if (msg.type === "exit") {
        const ok = msg.code === 0 && !msg.error;
        setTermStatus(ok ? "ok" : "bad", ok ? "Finished" : msg.error ? "Disconnected" : `Exit ${msg.code}`);
        T.term.write(`\r\n\x1b[2m── ${ok ? "finished" : "ended: " + (msg.error || "exit code " + msg.code)} ──\x1b[0m\r\n`);
        T.term.options.disableStdin = true;
        $("#term-foot").innerHTML = `${icon(ok ? "check" : "alert", "sm")}<span>${ok ? "Done. The host's status is being checked again." : "The command did not finish cleanly; see the output above."}</span>`;
        setTimeout(load, 1500);
      } else if (msg.type === "error") {
        setTermStatus("bad", "Error");
        T.term.write(`\x1b[31m${msg.message}\x1b[0m\r\n`);
        toast(msg.message, "error");
      }
    };
    ws.onclose = (ev) => {
      if ($("#term-status").textContent !== "Connecting…") return;
      setTermStatus("bad", "Could not connect");
      T.term.write(`\x1b[31mThe server closed the terminal connection (code ${ev.code})${ev.code === 1008 ? ": not authorised" : ""}.\x1b[0m\r\n`);
    };
  });
}

async function showLog(name, id, title) {
  const dlg = $("#term-dialog");
  $("#term-title").textContent = `${name} — ${title} (log)`;
  $("#term-foot").innerHTML = `${icon("clock", "sm")}<span>Recorded output, read-only.</span>`;
  setTermStatus("", "Log");
  if (!dlg.open) dlg.showModal();
  ensureTerm();
  closeSocket();
  T.term.reset();
  T.term.options.disableStdin = true;
  requestAnimationFrame(() => { try { T.fit.fit(); } catch {} });
  try {
    const text = await api(`/api/hosts/${encodeURIComponent(name)}/history/${encodeURIComponent(id)}`);
    T.term.write(text.replace(/\r?\n/g, "\r\n") || "(no output)");
  } catch (e) {
    T.term.write(`\x1b[31m${e.message}\x1b[0m`);
  }
}
function closeSocket() {
  if (T.ws) { T.ws.onclose = null; T.ws.close(); T.ws = null; }
}
function closeTerminal() {
  closeSocket();
  $("#term-dialog").close();
  load();
}

async function startUpgrade(name, packages = []) {
  const h = S.hosts.find((x) => x.name === name);
  const d = h ? derive(h) : null;
  const n = packages.length || (d && d.updates) || 0;
  const ok = await confirmDialog({
    title: packages.length ? `Update ${plural(n, "package")} on ${name}?` : `Update all packages on ${name}?`,
    body: packages.length
      ? `Runs <code>apt-get install ${esc(packages.join(" "))}</code> in a terminal you can watch and answer.`
      : `Runs <code>apt-get dist-upgrade</code> (${plural(n, "package")}) in a terminal you can watch and answer.`,
    ok: "Start update",
  });
  if (!ok) return;
  openTerminal(name, { action: packages.length ? "install" : "upgrade", packages });
}

// ---------------------------------------------------------------- add / edit host
const W = { step: 1, mode: "add", orig: null, data: {}, test: null, testing: false, errors: {} };

async function openHostDialog(mode, name) {
  if (!S.info) {
    try { S.info = await api("/api/info"); } catch (e) { return toast(e.message, "error"); }
  }
  W.mode = mode;
  W.step = 1;
  W.test = null;
  W.errors = {};
  W.orig = name || null;
  const h = name && S.hosts.find((x) => x.name === name);
  W.data = h ? { name: h.name, address: h.address, port: h.port, user: h.user, group: h.group || "" }
    : { name: "", address: "", port: 22, user: "", group: "" };
  renderHostDialog();
  $("#host-dialog").showModal();
  const first = $("#host-dialog input");
  if (first) first.focus();
}

function readForm() {
  const f = $("#host-form");
  if (!f) return;
  for (const k of ["name", "address", "port", "user", "group"]) {
    const el = f.elements[k];
    if (el) W.data[k] = k === "port" ? Number(el.value || 22) : el.value.trim();
  }
}

function validate() {
  const e = {};
  const d = W.data;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(d.name)) e.name = "Letters, digits, dot, dash or underscore.";
  else if (W.mode === "add" && S.hosts.some((h) => h.name === d.name)) e.name = "A host with this name exists.";
  else if (W.mode === "edit" && d.name !== W.orig && S.hosts.some((h) => h.name === d.name)) e.name = "A host with this name exists.";
  if (!/^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/.test(d.address)) e.address = "A hostname or IP address.";
  if (!(d.port >= 1 && d.port <= 65535)) e.port = "1–65535";
  if (!/^[a-z_][a-z0-9_.-]{0,31}$/.test(d.user)) e.user = "A Unix user name, e.g. pi or ubuntu.";
  W.errors = e;
  return !Object.keys(e).length;
}

function field(key, label, { type = "text", hint = "", placeholder = "", full = false, list = "" } = {}) {
  const err = W.errors[key];
  return `<div class="field ${full ? "full" : ""}">
    <label for="f-${key}">${label}</label>
    <input id="f-${key}" name="${key}" type="${type}" value="${esc(W.data[key] ?? "")}" placeholder="${esc(placeholder)}"
      autocomplete="off" autocapitalize="off" spellcheck="false" ${list ? `list="${list}"` : ""} ${err ? 'aria-invalid="true"' : ""}>
    ${err ? `<span class="err">${esc(err)}</span>` : hint ? `<span class="hint">${hint}</span>` : ""}
  </div>`;
}

function renderHostDialog() {
  const dlg = $("#host-dialog");
  const d = W.data;
  const target = `${esc(d.user || "user")}@${esc(d.address || "host")}`;
  const groups = [...new Set(S.hosts.map((h) => h.group).filter(Boolean))];
  const stepNames = ["Details", "Prepare host", "Test & save"];
  const stepsBar = W.mode === "add"
    ? `<div class="steps">${stepNames.map((s, i) => `<div class="s ${i + 1 < W.step ? "done" : i + 1 === W.step ? "on" : ""}">${i + 1}. ${s}</div>`).join("")}</div>` : "";

  let head, body, foot;
  if (W.step === 1) {
    head = W.mode === "add" ? ["Add a host", "Any Debian, Ubuntu or Raspberry Pi OS machine this server can reach over SSH."]
      : [`Edit ${esc(W.orig)}`, "Change how the app reaches this host."];
    body = `<form id="host-form" class="form" autocomplete="off" onsubmit="return false">
        ${field("name", "Name", { placeholder: "redtail", hint: "Shown on the dashboard." })}
        ${field("group", "Group", { placeholder: "Raspberry Pis", hint: "Optional, groups cards together.", list: "group-list" })}
        ${field("address", "Address", { placeholder: "192.168.1.35 or pi.local" })}
        ${field("port", "SSH port", { type: "number" })}
        ${field("user", "SSH user", { placeholder: "pi", full: true, hint: "The account the app logs in as. It needs sudo; the setup runs as this user." })}
        <datalist id="group-list">${groups.map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
      </form>`;
    foot = W.mode === "add"
      ? `<button class="btn" data-w="cancel">Cancel</button><div class="right"><button class="btn primary" data-w="next">Next${icon("arrowRight", "sm")}</button></div>`
      : `<button class="btn" data-w="cancel">Cancel</button><div class="right"><button class="btn" data-w="edit-test">Test connection</button><button class="btn primary" data-w="save">Save</button></div>`;
    if (W.mode === "edit" && W.test) body += `<div style="margin-top:18px">${testResults()}</div>`;
  } else if (W.step === 2) {
    head = ["Prepare the host", `Log in to <b class="mono">${target}</b> and run this one command.`];
    const cmd = S.info.setup_command;
    body = `
      <div class="codebox"><span class="prompt">$ </span><span id="setup-cmd">${esc(cmd)}</span><button class="btn sm icon-only copy" data-w="copy-cmd" aria-label="Copy command">${icon("copy", "sm")}</button></div>
      <ul class="bullets">
        <li>Installs Debian's <code>apt-dater-host</code> package, so it updates with the rest of the system.</li>
        <li>Adds this app's SSH key, restricted to a small gate script: it can check and update packages and reboot, nothing else.</li>
        <li>Never removes other keys; backs up <code>authorized_keys</code> first. Safe to run again.</li>
        <li>You may be asked for your sudo password.</li>
      </ul>
      <details class="more"><summary>No curl, or rather do it by hand?</summary>
        <p class="muted" style="font-size:13px;margin:0 0 8px">Install the package with <code>sudo apt install apt-dater-host</code>, copy the gate from
          <a href="${esc(S.info.setup_url)}" target="_blank" rel="noopener">the setup script</a> to <code>/usr/local/sbin/adw-gate</code>, and add this line to <code>~/.ssh/authorized_keys</code>:</p>
        <div class="codebox"><span id="ak-line">restrict,pty,command="/usr/local/sbin/adw-gate" ${esc(S.info.public_key)}</span><button class="btn sm icon-only copy" data-w="copy-ak" aria-label="Copy line">${icon("copy", "sm")}</button></div>
      </details>`;
    foot = `<button class="btn" data-w="back">Back</button><div class="right"><button class="btn primary" data-w="to-test">I ran it — test${icon("arrowRight", "sm")}</button></div>`;
  } else {
    head = ["Test the connection", `Checking that the app can reach <b class="mono">${target}</b>.`];
    body = testResults();
    const ok = W.test && W.test.ok;
    foot = `<button class="btn" data-w="back">Back</button><div class="right">
      <button class="btn" data-w="retest" ${W.testing ? "disabled" : ""}>${icon("refresh", W.testing ? "sm spin" : "sm")}Test again</button>
      <button class="btn primary" data-w="save" ${ok && !W.testing ? "" : "disabled"}>${icon("check", "sm")}Add host</button></div>`;
  }
  dlg.innerHTML = `
    <div class="modal-head"><div><h2 id="host-dialog-title">${head[0]}</h2><p>${head[1]}</p></div>
      <button class="btn ghost icon-only" data-w="cancel" aria-label="Close">${icon("x")}</button></div>
    ${stepsBar}
    <div class="modal-body">${body}</div>
    <div class="modal-foot">${foot}</div>`;
}

function testResults() {
  if (W.testing) {
    return `<ul class="checks"><li><span class="ic">${icon("refresh", "spin")}</span><div><div class="t">Testing…</div><div class="d">Connecting and running <code>apt-dater-host status</code>.</div></div></li></ul>`;
  }
  if (!W.test) return "";
  const t = W.test;
  const items = t.steps.map((s) => {
    const cls = s.ok ? (s.warn ? "warn" : "ok") : s.warn ? "warn" : "bad";
    return `<li class="${cls}"><span class="ic">${icon(cls === "ok" ? "check" : cls === "warn" ? "alert" : "x")}</span>
      <div><div class="t">${esc(s.step)}</div><div class="d">${esc(s.detail)}</div></div></li>`;
  }).join("");
  let extra = "";
  if (t.host_key && !t.host_key.known) {
    extra += `<div class="note" style="margin-top:12px">${icon("shield", "sm")}<span>New host key <code>${esc(t.host_key.type)} ${esc(t.host_key.fingerprint)}</code>. Saving trusts it; the app refuses the host if this key ever changes.</span></div>`;
  }
  if (t.ok && t.summary) {
    extra += `<div class="note" style="margin-top:12px;background:var(--green-soft);color:var(--green)">${icon("check", "sm")}<span>${esc(t.summary.hostname || "")} · ${esc(t.summary.distro)} ${esc(t.summary.release)} ${esc(t.summary.machine || "")} · ${plural(t.summary.updates, "update")} available</span></div>`;
  }
  if (!t.ok) {
    const failed = t.steps.find((s) => !s.ok);
    let tip = "";
    if (failed && failed.step === "login") tip = "Run the setup command on the host (step 2) as the same user, then test again.";
    else if (failed && failed.step === "reach") tip = "Check the address and port, and that SSH is running on the host.";
    else if (failed) tip = "Run the setup command again; it fixes a missing package or gate.";
    if (tip) extra += `<div class="note amber" style="margin-top:12px">${icon("info", "sm")}<span>${esc(tip)}</span></div>`;
  }
  return `<ul class="checks">${items}</ul>${extra}`;
}

async function runTest() {
  W.testing = true;
  W.test = null;
  renderHostDialog();
  try {
    W.test = await api("/api/test", { method: "POST", body: { address: W.data.address, port: W.data.port, user: W.data.user } });
  } catch (e) {
    W.test = { ok: false, steps: [{ step: "request", ok: false, detail: e.message }] };
  }
  W.testing = false;
  renderHostDialog();
}

async function saveHost() {
  try {
    let view;
    if (W.mode === "add") view = await api("/api/hosts", { method: "POST", body: W.data });
    else view = await api(`/api/hosts/${encodeURIComponent(W.orig)}`, { method: "PUT", body: W.data });
    $("#host-dialog").close();
    if (W.mode === "edit" && W.orig !== view.name) {
      S.hosts = S.hosts.filter((h) => h.name !== W.orig);
      if (S.drawer === W.orig) S.drawer = view.name;
    }
    patchHost(view);
    toast(W.mode === "add" ? `${view.name} added — checking it now` : `${view.name} saved`);
    setTimeout(load, 1500);
  } catch (e) {
    toast(e.message, "error");
  }
}

$("#host-dialog").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-w]");
  if (!b) return;
  const w = b.dataset.w;
  if (w === "cancel") return $("#host-dialog").close();
  if (w === "copy-cmd") return copyText(S.info.setup_command, b);
  if (w === "copy-ak") return copyText($("#ak-line").textContent, b);
  if (w === "back") { W.step = Math.max(1, W.step - 1); return renderHostDialog(); }
  if (w === "next" || w === "edit-test" || (w === "save" && W.step === 1)) {
    readForm();
    if (!validate()) return renderHostDialog();
  }
  if (w === "next") { W.step = 2; return renderHostDialog(); }
  if (w === "to-test") { W.step = 3; return runTest(); }
  if (w === "retest" || w === "edit-test") return runTest();
  if (w === "save") return saveHost();
});
$("#host-dialog").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && ev.target.tagName === "INPUT") {
    ev.preventDefault();
    const btn = $('[data-w="next"], [data-w="save"]', $("#host-dialog"));
    if (btn) btn.click();
  }
});

// ---------------------------------------------------------------- events
document.addEventListener("click", (ev) => {
  const t = ev.target;
  if (openMenuEl && !t.closest(".menu") && !t.closest('[data-action="menu"]')) closeMenu();

  const f = t.closest("[data-filter]");
  if (f) { S.filter = f.dataset.filter; return render(); }

  const tab = t.closest("[data-tab]");
  if (tab) {
    S.tab = tab.dataset.tab;
    renderDrawer(false);
    if (S.tab === "history") loadHistory();
    return;
  }

  const a = t.closest("[data-action]");
  if (a) {
    const name = a.dataset.host;
    const act = a.dataset.action;
    if (act === "menu") { ev.stopPropagation(); return openMenuEl ? closeMenu() : showMenu(a, name); }
    if (act === "select-all") return;
    closeMenu();
    switch (act) {
      case "add": return openHostDialog("add");
      case "edit": return openHostDialog("edit", name);
      case "remove": return removeHost(name);
      case "refresh": return refreshHost(name, "refresh");
      case "check": return refreshHost(name, "status");
      case "reboot": return rebootHost(name);
      case "upgrade": return startUpgrade(name);
      case "install": return startUpgrade(name, [...S.selected]);
      case "attach": return openTerminal(name);
      case "history": return openDrawer(name, "history");
      case "close-drawer": return closeDrawer();
      case "copy-fix": return copyText(S.hosts.find((x) => x.name === name)?.fix || "", a);
      case "log": return showLog(name, a.dataset.id, a.dataset.title);
    }
    return;
  }
  const c = t.closest("[data-open]");
  if (c) openDrawer(c.dataset.open);
});

document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.matches("[data-pkg]")) {
    t.checked ? S.selected.add(t.dataset.pkg) : S.selected.delete(t.dataset.pkg);
    renderDrawer(false);
  } else if (t.matches('[data-action="select-all"]')) {
    const h = S.hosts.find((x) => x.name === S.drawer);
    S.selected = t.checked && h && h.status ? new Set(h.status.updates.map((u) => u.name)) : new Set();
    renderDrawer(false);
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    if (openMenuEl) return closeMenu();
    if (S.drawer && !document.querySelector("dialog[open]")) return closeDrawer();
  }
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches(".card")) {
    ev.preventDefault();
    openDrawer(ev.target.dataset.open);
  }
  if (ev.key === "/" && !ev.target.closest("input, textarea, dialog, .xterm")) {
    ev.preventDefault();
    $("#search").focus();
  }
});

$("#drawer-scrim").addEventListener("click", closeDrawer);
$("#search").addEventListener("input", (ev) => { S.query = ev.target.value; renderHosts(); });
$("#refresh-all").addEventListener("click", refreshAll);
$("#add-host").addEventListener("click", () => openHostDialog("add"));
$("[data-close-term]").addEventListener("click", closeTerminal);
$("#term-dialog").addEventListener("cancel", (ev) => { ev.preventDefault(); closeTerminal(); });
window.addEventListener("resize", () => closeMenu());

// ---------------------------------------------------------------- theme
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  const dark = t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  $("#theme-toggle").innerHTML = icon(dark ? "sun" : "moon");
}
$("#theme-toggle").addEventListener("click", () => {
  const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = cur === "dark" ? "light" : "dark";
  localStorage.setItem("adw-theme", next);
  applyTheme(next);
});
applyTheme(localStorage.getItem("adw-theme"));

// ---------------------------------------------------------------- start
$(".logo").innerHTML = icon("up");
$(".search-icon").innerHTML = icon("search", "sm");
$("[data-close-term]").innerHTML = icon("x");
$("#add-host").innerHTML = `${icon("plus")}<span class="label-wide">Add host</span>`;
render();
load();
api("/api/info").then((i) => (S.info = i)).catch(() => {});
setInterval(() => { if (!document.hidden && !S.hosts.some((h) => derive(h).busy)) { renderStats(); renderHosts(); } }, 30000);
