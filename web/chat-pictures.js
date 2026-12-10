// WP-153j (A-038): photos from the checked picture library, shown under a tutor reply with the library's own
// caption and credit (photographer, site, licence). The image is fetched once per picture as base64 JSON
// and kept for the session; Enlarge opens it full size in a <dialog>. Built with textContent only.
import { make } from "./side-menu.js";

export const PICTURE_TEXT = Object.freeze({
  loading: "Loading the picture…",
  failed: "The picture couldn't be loaded.",
  enlarge: "Enlarge",
  close: "Close",
  photo: "Photo",
  unnamed: "photographer not named",
  via: "via",
  label: "Pictures",
});

/** The credit line's parts: [{ text }, { text, href }]. */
export function creditParts(credit) {
  if (!credit) return [];
  const parts = [{ text: `${PICTURE_TEXT.photo}: ${credit.author ?? PICTURE_TEXT.unnamed}, ${PICTURE_TEXT.via} ` }];
  parts.push(/^https:\/\//.test(credit.url ?? "") ? { text: credit.site, href: credit.url } : { text: credit.site });
  parts.push({ text: ", " });
  parts.push(/^https:\/\//.test(credit.licenceUrl ?? "") ? { text: credit.licence, href: credit.licenceUrl } : { text: credit.licence });
  return parts;
}

export function createChatPictures({ doc, api, onChange = () => {} }) {
  const images = new Map(); // id → data URL; null while loading; "" when it failed

  async function load(id) {
    if (images.has(id)) return;
    images.set(id, null);
    const r = await api.picture(id).catch(() => null);
    const ok = r?.kind === "ok" && /^image\/(jpeg|png)$/.test(r.body?.type ?? "") && typeof r.body?.data === "string";
    images.set(id, ok ? `data:${r.body.type};base64,${r.body.data}` : "");
    onChange();
  }

  function enlarge(src, title, opener) {
    const dlg = make(doc, "dialog", { className: "exam-zoom", attrs: { "aria-label": title } });
    const close = make(doc, "button", { className: "secondary", text: PICTURE_TEXT.close, attrs: { type: "button" } });
    const scroll = make(doc, "div", { className: "exam-zoom-scroll", attrs: { tabindex: "0", role: "region", "aria-label": title } });
    scroll.append(make(doc, "img", { attrs: { src, alt: title } }));
    const row = make(doc, "div", { className: "dialog-actions" });
    row.append(close);
    dlg.append(scroll, row);
    close.addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => { dlg.remove(); opener?.focus?.(); });
    doc.body.append(dlg);
    if (typeof dlg.showModal === "function") { dlg.showModal(); close.focus(); }
  }

  function figure(p) {
    const box = make(doc, "figure", { className: "chat-picture" });
    const src = images.get(p.id);
    if (src === undefined) load(p.id);
    if (src) {
      box.append(make(doc, "img", { className: "exam-picture", attrs: { src, alt: p.title } }));
    } else {
      box.append(make(doc, "p", { className: "hint", text: src === "" ? PICTURE_TEXT.failed : PICTURE_TEXT.loading, attrs: { role: "status" } }));
    }
    const cap = make(doc, "figcaption");
    cap.append(make(doc, "span", { className: "chat-picture-title", text: p.title }));
    const credit = make(doc, "small", { className: "chat-picture-credit" });
    for (const part of creditParts(p.credit)) {
      credit.append(part.href
        ? make(doc, "a", { text: part.text, attrs: { href: part.href, target: "_blank", rel: "noopener noreferrer" } })
        : doc.createTextNode(part.text));
    }
    cap.append(credit);
    box.append(cap);
    if (src) {
      const b = make(doc, "button", { className: "link-button", text: PICTURE_TEXT.enlarge, attrs: { type: "button", "aria-label": `${PICTURE_TEXT.enlarge}: ${p.title}` } });
      b.addEventListener("click", () => enlarge(src, p.title, b));
      box.append(b);
    }
    return box;
  }

  /** The pictures for one turn, or null when it has none. */
  function render(turn) {
    const list = Array.isArray(turn?.pictures) ? turn.pictures.filter((p) => p && typeof p.id === "string" && typeof p.title === "string") : [];
    if (!list.length) return null;
    const box = make(doc, "div", { className: "chat-pictures", attrs: { role: "group", "aria-label": PICTURE_TEXT.label } });
    for (const p of list.slice(0, 2)) box.append(figure(p));
    return box;
  }

  return { render };
}
