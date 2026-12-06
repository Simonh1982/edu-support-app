// WP-122 (build spec §32.2; owner's choices A1, B1, C2, D1): one confirmation for every Delete. A
// <dialog> says what goes (and what stays), then the server deletes and the page shows the §32.2
// wording. No undo: asking first is the safety net, with the copy in the app's history.
export const DELETE_TEXT = Object.freeze({
  heading: Object.freeze({
    chat: "Delete this chat?", task: "Delete this task?", note: "Delete this note?",
    source: "Delete this source?", draft: "Delete this draft?", upload: "Delete this photo or file?",
    flashcard: "Delete this card?",
  }),
  what: (name) => (name ? `“${name}” will be removed from the app.` : "It will be removed from the app."),
  extra: Object.freeze({
    chat: "The chat and the tutor's replies go. Your answers to its questions stay, for revision.",
    task: "Its plan, drafts, feedback and chats go too. Your notes and saved sources stay in your notebook.",
    note: "",
    source: "Its summaries and attached copies go too. Quotes you took from it stay.",
    draft: "Its feedback goes too.",
    upload: "The text read from it goes too. A task made from it stays.",
    flashcard: "A tutor's card is hidden from your cards; one of yours is removed.",
  }),
  confirm: "Delete",
  cancel: "Keep it",
  deleting: "Deleting…",
  failed: "That couldn't be deleted. Please try again.",
});

/**
 * doc: the page; api: { deleteItem(body) }. onDeleted({ type, id, taskId, message }) after a delete;
 * failed(result) gives the wording for an error (and signs out on "auth"). Returns { ask(item) } where
 * item is { type, id, taskId?, name?, opener? }, or null when the page has no dialog.
 */
export function createDeleter({ api, doc = document, onDeleted = () => {}, failed = () => "" }) {
  const byId = (id) => doc.getElementById(id);
  const els = { dialog: byId("delete-dialog"), heading: byId("delete-heading"), what: byId("delete-what"), extra: byId("delete-extra"), status: byId("delete-status"), ok: byId("delete-confirm"), cancel: byId("delete-cancel") };
  if (Object.values(els).some((el) => !el)) return null;
  let pending = null;
  let busy = false;

  function close() {
    if (els.dialog.open) els.dialog.close();
    const opener = pending?.opener;
    pending = null;
    opener?.focus?.();
  }

  els.cancel.addEventListener("click", () => { if (!busy) close(); });
  els.dialog.addEventListener("cancel", (e) => { if (busy) e.preventDefault(); else { e.preventDefault(); close(); } });
  els.ok.addEventListener("click", async () => {
    if (!pending || busy) return;
    const item = pending;
    busy = true;
    els.ok.disabled = true;
    els.cancel.disabled = true;
    els.status.textContent = DELETE_TEXT.deleting;
    const body = { type: item.type, id: item.id, ...(item.taskId ? { taskId: item.taskId } : {}) };
    const r = await api.deleteItem(body);
    busy = false;
    els.ok.disabled = false;
    els.cancel.disabled = false;
    if (r.kind === "ok") {
      els.status.textContent = "";
      pending = null;
      if (els.dialog.open) els.dialog.close();
      onDeleted({ type: item.type, id: item.id, taskId: item.taskId ?? null, message: typeof r.body?.message === "string" ? r.body.message : "" });
    } else {
      els.status.textContent = failed(r) || (typeof r.body?.error === "string" ? r.body.error : DELETE_TEXT.failed);
    }
  });

  return {
    ask(item) {
      if (!item || !DELETE_TEXT.heading[item.type] || busy) return;
      pending = item;
      els.heading.textContent = DELETE_TEXT.heading[item.type];
      els.what.textContent = DELETE_TEXT.what(item.name ?? "");
      els.extra.textContent = DELETE_TEXT.extra[item.type] ?? "";
      els.extra.hidden = !els.extra.textContent;
      els.status.textContent = "";
      els.dialog.showModal();
      els.cancel.focus();
    },
  };
}

/** Asks the page to confirm a delete (chat-app listens for "app:delete"). item: as for ask(). */
export function askDelete(doc, item) {
  if (typeof doc?.dispatchEvent !== "function" || typeof globalThis.CustomEvent !== "function") return false;
  return doc.dispatchEvent(new globalThis.CustomEvent("app:delete", { detail: item }));
}
