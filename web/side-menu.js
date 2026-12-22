// WP-131b (A-013 §3); WP-159 (A-039 §2): the side menu. On a laptop it starts with the four places
// (Today, Tasks, Learn and revise, Notebook); on a phone those are the bottom bar instead. Then New
// chat, Search, the subject buttons (opens on All) and his chats, grouped Today, This week and Earlier,
// at the menu's full height. A search also finds tasks and topics. The menu never changes when he opens
// something: the open item is marked. Built with textContent only (never parsed markup); every control
// is a labelled button.
import { MENU_TEXT, PLACES, menuLists, chatGroups, whenLabel, dueLabel } from "./shared/menu.js";

// Icons are plain characters, hidden from screen readers (the buttons carry words).
const ICONS = Object.freeze({ newc: "+", bin: "🗑︎" });
const PLACE_LABELS = Object.freeze({ today: MENU_TEXT.today, tasks: MENU_TEXT.tasksPlace, learn: MENU_TEXT.learnPlace, notebook: MENU_TEXT.notebook });

export function make(doc, tag, { className, text, attrs } = {}) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, v);
  return el;
}

function icon(doc, name) {
  return make(doc, "span", { className: `icon icon-${name}`, text: ICONS[name], attrs: { "aria-hidden": "true" } });
}

/**
 * root: the menu's <nav>. onOpen(kind, id) opens a chat, task or topic; onNewChat(); onPlace(place)
 * for today | tasks | learn | notebook; onFoot(kind) for week | files | settings | sign-out; onDelete(kind,
 * id, title, opener) asks before deleting a chat or task. Returns { setMenu, setCurrent, setPlace,
 * setAppName, render, state }.
 */
export function createSideMenu({ doc = document, root, onOpen = () => {}, onNewChat = () => {}, onPlace = () => {}, onFoot = () => {}, onDelete = null, now = () => new Date() }) {
  if (!root) return null;
  let menu = { subjects: [], chats: [], tasks: [], topics: [] };
  let subject = null; // A-013: always opens on All
  let search = "";
  let current = null; // { kind, id } open in the main window
  let place = null; // which of the four places is open, if any
  let brandName = MENU_TEXT.appName; // the name he chose (private settings), once the snapshot gives it

  const isCurrent = (kind, id) => (current?.kind === kind && current?.id === id ? "page" : null);

  function item(kind, id, title, sub, { soon = false } = {}) {
    const b = make(doc, "button", { className: "menu-item", attrs: { type: "button", "aria-current": isCurrent(kind, id) } });
    b.dataset.kind = kind;
    b.dataset.id = id;
    b.append(make(doc, "span", { className: "menu-item-title", text: title }), make(doc, "span", { className: `menu-item-sub${soon ? " due-soon" : ""}`, text: sub }));
    b.addEventListener("click", () => onOpen(kind, id));
    // WP-122 (owner's choice C2); WP-159 (owner's choice 4B): the bins stay beside chats and tasks
    if (!onDelete || !["chat", "task"].includes(kind)) return b;
    const row = make(doc, "div", { className: "menu-row" });
    const del = make(doc, "button", { className: "menu-delete", attrs: { type: "button", "aria-label": `${MENU_TEXT.deleteLabel} ${title}` } });
    del.append(icon(doc, "bin"));
    del.addEventListener("click", () => onDelete(kind, id, title, del));
    row.append(b, del);
    return row;
  }
  // a chat says which kind of help it is when it has no task (the group heading already says when)
  const chatItem = (c) => item("chat", c.id, c.name, MENU_TEXT.kindWord[c.route] ?? (c.taskId ? "" : MENU_TEXT.noTask));
  const taskItem = (t) => { const due = dueLabel(t.deadline, now()); return item("task", t.id, t.title, `${t.subject ? `${t.subject} · ` : ""}${due.text}`, { soon: due.soon && !["submitted", "done"].includes(t.stage) }); };
  const subjectLabel = (qualId) => menu.subjects.find((s) => s.id === qualId)?.label ?? "";
  const topicItem = (t) => item("topic", t.id, t.title, [subjectLabel(t.qualId), whenLabel(t.lastWorked, now())].filter(Boolean).join(" · "));

  function group(label, els) {
    const box = make(doc, "div", { className: "menu-section" });
    box.append(make(doc, "p", { className: "menu-label", text: label }));
    const ul = make(doc, "ul", { className: "menu-list" });
    for (const el of els) { const li = make(doc, "li"); li.append(el); ul.append(li); }
    box.append(ul);
    return box;
  }

  function places() {
    const row = make(doc, "div", { className: "menu-places", attrs: { role: "group", "aria-label": MENU_TEXT.places } });
    for (const p of PLACES) {
      const b = make(doc, "button", { className: "menu-place", text: PLACE_LABELS[p], attrs: { type: "button", "aria-current": place === p ? "page" : null } });
      b.dataset.place = p;
      b.addEventListener("click", () => onPlace(p));
      row.append(b);
    }
    return row;
  }

  function lists() {
    const l = menuLists(menu, { subject, search });
    const parts = [];
    if (menu.subjects.length > 1) {
      const row = make(doc, "div", { className: "menu-subjects", attrs: { role: "group", "aria-label": MENU_TEXT.subjectsLabel } });
      for (const s of [{ id: null, label: MENU_TEXT.allSubjects }, ...menu.subjects]) {
        const b = make(doc, "button", { className: "menu-subject", text: s.label, attrs: { type: "button", "aria-pressed": String(subject === s.id) } });
        b.addEventListener("click", () => { subject = s.id; render(); });
        row.append(b);
      }
      parts.push(row);
    }
    if (search) {
      // a search finds chats, tasks (open and done) and topics
      const found = [
        [MENU_TEXT.searchGroups.chats, l.chats.map(chatItem)],
        [MENU_TEXT.searchGroups.tasks, [...l.open, ...l.done].map(taskItem)],
        [MENU_TEXT.searchGroups.topics, l.topics.map(topicItem)],
      ].filter(([, els]) => els.length);
      if (!found.length) parts.push(make(doc, "p", { className: "menu-empty", text: MENU_TEXT.noResults }));
      for (const [label, els] of found) parts.push(group(label, els));
      return parts;
    }
    for (const g of chatGroups(l.chats, now())) parts.push(group(g.label, g.chats.map(chatItem)));
    if (!l.chats.length) parts.push(make(doc, "p", { className: "menu-empty", text: menu.chats.length ? MENU_TEXT.noChats : MENU_TEXT.menuEmpty }));
    return parts;
  }

  function render() {
    const active = doc.activeElement;
    const hadSearch = active?.classList?.contains?.("menu-search");
    const brand = make(doc, "button", { className: "menu-brand", attrs: { type: "button", "aria-label": `${brandName}: ${MENU_TEXT.today}` } });
    brand.addEventListener("click", () => onPlace("today"));
    brand.append(make(doc, "span", { className: "menu-brand-mark", attrs: { "aria-hidden": "true" } }), make(doc, "span", { text: brandName }));
    const newChat = make(doc, "button", { className: "menu-new", attrs: { type: "button" } });
    newChat.append(icon(doc, "newc"), make(doc, "span", { text: MENU_TEXT.newChat }));
    newChat.addEventListener("click", () => onNewChat());
    const find = make(doc, "input", { className: "menu-search", attrs: { type: "search", "aria-label": MENU_TEXT.search, placeholder: MENU_TEXT.search, autocomplete: "off" } });
    find.value = search;
    find.addEventListener("input", () => { search = find.value; render(); });
    const body = make(doc, "div", { className: "menu-body" });
    body.append(...lists());
    const foot = make(doc, "div", { className: "menu-foot" });
    for (const [kind, label] of [["week", MENU_TEXT.week], ["files", MENU_TEXT.files], ["settings", MENU_TEXT.settings], ["sign-out", MENU_TEXT.signOut]]) {
      const b = make(doc, "button", { className: "menu-foot-item", text: label, attrs: { type: "button" } });
      b.dataset.foot = kind;
      b.addEventListener("click", () => onFoot(kind));
      foot.append(b);
    }
    root.replaceChildren(brand, places(), newChat, find, body, foot);
    if (hadSearch) { const s = root.querySelector?.(".menu-search"); s?.focus(); s?.setSelectionRange?.(s.value.length, s.value.length); }
  }

  return {
    setMenu(next) { menu = next; render(); },
    /** The app's display name from private settings (co-design, C1); the public name stays "Study". */
    setAppName(name) { if (typeof name === "string" && name.trim() && name.trim() !== brandName) { brandName = name.trim().slice(0, 40); render(); } },
    /** What is open in the main window, marked in the menu. */
    setCurrent(view) { current = view; render(); },
    /** Which of the four places is open (null for anything else), marked at the top of the menu. */
    setPlace(next) { place = next; render(); },
    render,
    state: () => ({ subject, search, place }),
  };
}
