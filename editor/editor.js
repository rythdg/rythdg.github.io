// Site editor front end. Talks to editor/server.py. No libraries.
//
// Each page, post or project is a file with front matter (the Details fields
// and the title) and a body (the text area). Changes save automatically; the
// preview on the right is the real site and reloads after Jekyll rebuilds.

const $ = (selector) => document.querySelector(selector);

// Fields shown under "Details" for each kind of item. A dotted key such as
// "links.website" is a nested value. Front matter not listed here is kept.
const FIELDS = {
  page: [
    { key: "description", label: "Search summary", kind: "textarea", hint: "What search engines show under the page title. About 155 characters." },
    { key: "header", label: "Header image", kind: "figure" },
  ],
  post: [
    { key: "date", label: "Date", kind: "date" },
    { key: "description", label: "Teaser on the Blog page", kind: "textarea", hint: "Also what search engines show for this post" },
    { key: "thumbnail", label: "Thumbnail", kind: "image" },
    { key: "tags", label: "Tags", kind: "tags", hint: "Separate with commas" },
    { key: "references", label: "References", kind: "references" },
  ],
  project: [
    { key: "organisation", label: "Organisation" },
    { key: "pi", label: "Lab of (PI)", hint: "Shown as “Lab of …” under the title" },
    { key: "pi_url", label: "PI’s website" },
    { key: "thumbnail", label: "Thumbnail", kind: "image" },
    { key: "post", label: "Blog post", kind: "post" },
    { key: "links.publication", label: "Publication link" },
    { key: "links.abstract", label: "Conference abstract link" },
    { key: "links.github", label: "GitHub link" },
    { key: "links.website", label: "Website link" },
    { key: "order", label: "Position", kind: "number", hint: "Lower numbers come first on the Research page" },
  ],
};

let items = []; // sidebar entries
let current = null; // the open item: { path, type, url, front, body, dirty }
let saveTimer = null;
let lastBuild = null;
const body = $("#body");

// ---------------------------------------------------------------- helpers

const api = {
  get: (name, params = {}) => request(`/_api/${name}?${new URLSearchParams(params)}`),
  post: (name, data, params = {}) =>
    request(`/_api/${name}?${new URLSearchParams(params)}`, {
      method: "POST",
      headers: { "X-Editor": "1" },
      body: data instanceof Blob ? data : JSON.stringify(data),
    }),
};

async function request(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || response.statusText);
  return data;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (["value", "checked", "selected"].includes(name) || (name in node && typeof value !== "string")) node[name] = value;
    else if (value != null && value !== false) node.setAttribute(name, value);
  }
  for (const child of [].concat(children)) if (child != null) node.append(child);
  return node;
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Show site images straight from disk so new uploads appear at once.
const thumbUrl = (src) => (src || "").replace(/^\/assets\/img\//, "/_img/");

function remember(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    return null; // storage can be unavailable; nothing depends on it
  }
}

function setSegmented(group, attr, value) {
  for (const button of $(group).querySelectorAll("button")) {
    button.classList.toggle("on", button.dataset[attr] === String(value));
  }
}

function closeOnOk(dialog) {
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
  });
}

// ---------------------------------------------------------------- sidebar

function renderSidebar() {
  const nav = $("#sidebar");
  nav.replaceChildren();
  const groups = [
    ["page", "Pages"],
    ["post", "Blog posts"],
    ["project", "Research projects"],
  ];
  for (const [type, label] of groups) {
    const head = el("div", { class: "group-head" }, el("span", {}, label));
    if (type !== "page") {
      head.append(el("button", { class: "text-btn", onclick: () => createItem(type) }, "+ New"));
    }
    nav.append(head);
    const list = items.filter((item) => item.type === type);
    if (type === "project") list.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    for (const item of list) {
      nav.append(
        el("button", { class: `item${current?.path === item.path ? " active" : ""}`, onclick: () => openItem(item.path) }, [
          el("span", { class: "item-title" }, item.title),
          item.draft ? el("span", { class: "pill" }, "Draft") : null,
        ]),
      );
    }
  }
}

async function loadItems() {
  const data = await api.get("items");
  items = data.items;
  $("#live-link").href = data.liveUrl;
  renderSidebar();
}

// ---------------------------------------------------------------- open, save, create, delete

async function openItem(path) {
  await saveNow();
  try {
    current = await api.get("item", { path });
  } catch (error) {
    alert(error.message);
    return;
  }
  remember("editor:last", path);
  history.replaceState(null, "", `#${path}`); // the address opens this item again
  $("#empty").hidden = true;
  $("#editor").hidden = false;
  $("#title").value = current.front.title || "";
  body.value = current.body;
  growBody();
  const isPage = current.type === "page";
  $("#status").hidden = isPage;
  $("#btn-delete").hidden = isPage;
  setSegmented("#status", "draft", current.front.published === false);
  renderFields();
  setSaveState("");
  showPreview(current.url);
  renderSidebar();
  $("#editor").scrollTop = 0;
}

function markDirty() {
  if (!current) return;
  current.dirty = true;
  setSaveState("Editing…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}

async function saveNow() {
  clearTimeout(saveTimer);
  const item = current;
  if (!item?.dirty) return;
  item.dirty = false;
  try {
    const saved = await api.post("save", { path: item.path, front: item.front, body: body.value });
    Object.assign(items.find((i) => i.path === item.path) || {}, saved);
    if (item === current) setSaveState("Saved");
    renderSidebar();
  } catch (error) {
    item.dirty = true;
    setSaveState(`Not saved: ${error.message}`, true);
  }
}

function setSaveState(text, isError = false) {
  const state = $("#save-state");
  state.textContent = text;
  state.style.color = isError ? "var(--danger)" : "";
}

async function createItem(type) {
  const label = type === "post" ? "New blog post" : "New research project";
  const title = await askText(label);
  if (!title) return;
  try {
    const item = await api.post("new", { type, title });
    items.push(item);
    await openItem(item.path);
  } catch (error) {
    alert(error.message);
  }
}

async function deleteItem() {
  if (!current) return;
  const name = current.front.title || current.path;
  if (!confirm(`Delete “${name}”?\n\nThe file moves to the .trash folder inside the site, so it can be recovered.`)) return;
  clearTimeout(saveTimer);
  current.dirty = false;
  try {
    await api.post("delete", { path: current.path });
  } catch (error) {
    alert(error.message);
    return;
  }
  items = items.filter((item) => item.path !== current.path);
  current = null;
  $("#editor").hidden = true;
  $("#empty").hidden = false;
  renderSidebar();
}

function askText(heading) {
  const dialog = $("#ask-dialog");
  $("#ask-heading").textContent = heading;
  $("#ask-input").value = "";
  dialog.showModal();
  return closeOnOk(dialog).then((ok) => (ok ? $("#ask-input").value.trim() : ""));
}

// ---------------------------------------------------------------- details fields

function getField(key) {
  return key.split(".").reduce((value, part) => (value == null ? undefined : value[part]), current.front);
}

function setField(key, value) {
  const parts = key.split(".");
  let target = current.front;
  for (const part of parts.slice(0, -1)) {
    if (typeof target[part] !== "object" || target[part] === null) target[part] = {};
    target = target[part];
  }
  target[parts.at(-1)] = value;
  markDirty();
}

function renderFields() {
  const fields = FIELDS[current.type];
  const box = $("#fields");
  box.replaceChildren();
  $("#details").hidden = fields.length === 0;
  for (const field of fields) {
    const control = fieldControl(field);
    box.append(el("label", {}, field.label), el("div", {}, [control, field.hint ? el("span", { class: "hint" }, field.hint) : null]));
  }
}

function fieldControl(field) {
  const value = getField(field.key);
  const onText = (event) => setField(field.key, event.target.value);
  switch (field.kind) {
    case "textarea":
      return el("textarea", { rows: 2, value: value ?? "", oninput: onText });
    case "number":
      return el("input", {
        type: "number",
        value: value ?? "",
        oninput: (e) => setField(field.key, e.target.value === "" ? "" : Number(e.target.value)),
      });
    case "date":
      return el("input", { type: "date", value: String(value ?? "").slice(0, 10), oninput: onText });
    case "tags":
      return el("input", {
        value: (value || []).join(", "),
        oninput: (e) => setField(field.key, e.target.value.split(",").map((t) => t.trim()).filter(Boolean)),
      });
    case "post":
      return el(
        "select",
        { onchange: onText },
        [el("option", { value: "" }, "None")].concat(
          items
            .filter((i) => i.type === "post")
            .map((post) => el("option", { value: post.slug, selected: post.slug === value }, post.title)),
        ),
      );
    case "image":
      return imagePicker(field, value);
    case "figure":
      return figurePicker(field, value);
    case "references":
      return referencesEditor(field, value || []);
    default:
      return el("input", { value: value ?? "", oninput: onText });
  }
}

// A thumbnail: one image path.
function imagePicker(field, value) {
  const choose = () =>
    openImageDialog({ src: value || "" }, (chosen) => {
      setField(field.key, chosen.src);
      renderFields();
    }, true);
  const remove = () => {
    setField(field.key, "");
    renderFields();
  };
  return el("div", { class: "picker" }, [
    value ? el("img", { src: thumbUrl(value), alt: "" }) : el("span", { class: "muted" }, "None"),
    el("button", { type: "button", class: "btn", onclick: choose }, value ? "Change…" : "Choose…"),
    value ? el("button", { type: "button", class: "text-btn danger", onclick: remove }, "Remove") : null,
  ]);
}

// A page header: a whole <figure>, edited with the image dialog.
function figurePicker(field, value) {
  const figure = value ? parseFigure(value) : null;
  const edit = () =>
    openImageDialog(figure || { wide: true }, (chosen) => {
      setField(field.key, figureHtml(chosen));
      renderFields();
    });
  const remove = () => {
    setField(field.key, "");
    renderFields();
  };
  return el("div", { class: "picker" }, [
    figure
      ? el("img", { src: thumbUrl(figure.src), alt: "", style: figure.invert ? "filter: invert(1)" : null })
      : el("span", { class: "muted" }, "None"),
    el("button", { type: "button", class: "btn", onclick: edit }, figure ? "Edit…" : "Add…"),
    figure ? el("button", { type: "button", class: "text-btn danger", onclick: remove }, "Remove") : null,
  ]);
}

// A post's reference list: text plus optional link, one row each.
function referencesEditor(field, refs) {
  const update = () => setField(field.key, refs.filter((r) => r.text || r.url));
  const rows = refs.map((ref, index) =>
    el("div", { class: "reference" }, [
      el("input", { value: ref.text || "", placeholder: "Reference", oninput: (e) => ((ref.text = e.target.value), update()) }),
      el("input", { value: ref.url || "", placeholder: "https://doi.org/…", oninput: (e) => ((ref.url = e.target.value), update()) }),
      el("button", { type: "button", class: "text-btn danger", title: "Remove", onclick: () => (refs.splice(index, 1), update(), renderFields()) }, "×"),
    ]),
  );
  const add = () => {
    refs.push({ text: "", url: "" });
    current.front[field.key] = refs;
    renderFields();
  };
  return el("div", {}, [...rows, el("button", { type: "button", class: "btn", onclick: add }, "Add reference")]);
}

// ---------------------------------------------------------------- writing tools

const isHtml = () => current?.path.endsWith(".html"); // .html pages take HTML, others Markdown

// Replace part of the text in a way the browser's undo (⌘Z) understands.
function replaceRange(start, end, text, selectStart = start + text.length, selectEnd = selectStart) {
  body.focus();
  body.setSelectionRange(start, end);
  if (!document.execCommand("insertText", false, text)) body.setRangeText(text, start, end, "end");
  body.setSelectionRange(selectStart, selectEnd);
  growBody();
  markDirty();
}

function wrapSelection(before, after, placeholder = "text") {
  const { selectionStart: start, selectionEnd: end, value } = body;
  const selected = value.slice(start, end);
  const alreadyWrapped = selected && value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after;
  if (alreadyWrapped) {
    replaceRange(start - before.length, end + after.length, selected, start - before.length, end - before.length);
  } else {
    const text = selected || placeholder;
    replaceRange(start, end, before + text + after, start + before.length, start + before.length + text.length);
  }
}

// Whole lines under the selection, for headings, lists and quotes.
function selectedLines() {
  const { selectionStart: from, selectionEnd: to, value } = body;
  const start = lineStart(value, from);
  const last = to > from && value[to - 1] === "\n" ? to - 1 : to; // ignore a trailing line break
  const end = lineEnd(value, last);
  return { start, end, lines: value.slice(start, end).split("\n") };
}

const lineStart = (text, pos) => (pos === 0 ? 0 : text.lastIndexOf("\n", pos - 1) + 1);
const lineEnd = (text, pos) => (text.indexOf("\n", pos) === -1 ? text.length : text.indexOf("\n", pos));

const LINE_PREFIX = { h2: "## ", h3: "### ", ul: "- ", quote: "> " };
const ANY_PREFIX = /^(#{1,6} |> |- |\d+\. )/;

function toggleLinePrefix(cmd) {
  const { start, end, lines } = selectedLines();
  const prefixFor = (index) => (cmd === "ol" ? `${index + 1}. ` : LINE_PREFIX[cmd]);
  const hasIt = lines.every((line, i) => (cmd === "ol" ? /^\d+\. /.test(line) : line.startsWith(prefixFor(i))));
  const out = lines.map((line, i) => (hasIt ? line.replace(ANY_PREFIX, "") : prefixFor(i) + line.replace(ANY_PREFIX, "")));
  replaceRange(start, end, out.join("\n"), start, start + out.join("\n").length);
}

function toggleHtmlBlock(cmd) {
  const { start, end, lines } = selectedLines();
  const text = lines.join("\n");
  const tags = { h2: "h2", h3: "h3", quote: "blockquote" };
  let out;
  if (cmd === "ul" || cmd === "ol") {
    out = `<${cmd}>\n${lines.map((line) => `  <li>${line}</li>`).join("\n")}\n</${cmd}>`;
  } else {
    out = `<${tags[cmd]}>${text}</${tags[cmd]}>`;
  }
  replaceRange(start, end, out, start, start + out.length);
}

function runCommand(cmd, value) {
  if (!current) return;
  const html = isHtml();
  switch (cmd) {
    case "bold":
      return html ? wrapSelection("<strong>", "</strong>") : wrapSelection("**", "**");
    case "italic":
      return html ? wrapSelection("<em>", "</em>") : wrapSelection("*", "*");
    case "size":
      return value && wrapSelection(`<span style="font-size: ${value}">`, "</span>");
    case "h2":
    case "h3":
    case "ul":
    case "ol":
    case "quote":
      return html ? toggleHtmlBlock(cmd) : toggleLinePrefix(cmd);
    case "link":
      return insertLink();
    case "image":
      return insertOrEditImage();
    case "math":
      return insertOrEditMath();
  }
}

async function insertLink() {
  const { selectionStart: start, selectionEnd: end, value } = body;
  const dialog = $("#link-dialog");
  $("#link-text").value = value.slice(start, end);
  $("#link-url").value = "";
  dialog.showModal();
  $(value.slice(start, end) ? "#link-url" : "#link-text").focus();
  if (!(await closeOnOk(dialog))) return body.focus();
  const url = $("#link-url").value.trim();
  const text = $("#link-text").value.trim() || url;
  if (!url) return body.focus();
  const external = /^https?:/.test(url);
  const link = isHtml() || external
    ? `<a href="${escapeHtml(url)}"${external ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`
    : `[${text}](${url})`;
  replaceRange(start, end, link);
}

// Grow the text area with its content so the whole column scrolls as one.
function growBody() {
  const scroller = $("#editor");
  const keep = scroller.scrollTop;
  body.style.height = "auto";
  body.style.height = `${body.scrollHeight}px`;
  scroller.scrollTop = keep;
}

// ---------------------------------------------------------------- images in the text

// <figure class="img center" style="width: 60%">…</figure>  <->  { src, width, align, wide, caption, link, alt, invert }
function parseFigure(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const figure = doc.querySelector("figure");
  const img = doc.querySelector("img");
  if (!img) return null;
  const classes = figure?.classList || { contains: () => false };
  const caption = figure?.querySelector("figcaption");
  const invert = img.classList.contains("inverted");
  let captionText = caption ? caption.textContent.trim() : "";
  if (invert) captionText = captionText.replace(/\s*\(inverted\)$/, "");
  return {
    src: img.getAttribute("src") || "",
    alt: img.getAttribute("alt") || "",
    wide: classes.contains("wide"),
    align: ["left", "right"].find((a) => classes.contains(a)) || "center",
    width: parseInt(figure?.style.width, 10) || 100,
    caption: captionText,
    link: caption?.querySelector("a")?.getAttribute("href") || "",
    invert,
  };
}

function figureHtml(o) {
  const classes = o.wide ? "img wide" : `img ${o.align}`;
  const style = !o.wide && o.width < 100 ? ` style="width: ${o.width}%"` : "";
  let caption = escapeHtml(o.caption || "");
  if (caption && o.link) caption = `<a href="${escapeHtml(o.link)}" target="_blank" rel="noopener">${caption}</a>`;
  if (caption && o.invert) caption += " (inverted)";
  return [
    `<figure class="${classes}"${style}>`,
    `  <img${o.invert ? ' class="inverted"' : ""} src="${escapeHtml(o.src)}" alt="${escapeHtml(o.alt || "")}">`,
    caption ? `  <figcaption>${caption}</figcaption>` : null,
    "</figure>",
  ]
    .filter(Boolean)
    .join("\n");
}

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(([^)\s]+)\)(\{:[^}]*\})?/;

// The figure (or Markdown image) under the cursor, if any.
function imageAtCursor() {
  const { value, selectionStart: pos } = body;
  const start = value.lastIndexOf("<figure", pos);
  if (start !== -1) {
    const close = value.indexOf("</figure>", start);
    if (close !== -1 && pos <= close + 9) {
      const data = parseFigure(value.slice(start, close + 9));
      if (data) return { start, end: close + 9, data };
    }
  }
  const from = lineStart(value, pos);
  const match = value.slice(from, lineEnd(value, pos)).match(MARKDOWN_IMAGE);
  if (!match) return null;
  return {
    start: from + match.index,
    end: from + match.index + match[0].length,
    data: { src: match[2], alt: match[1], wide: /figure|wide/.test(match[3] || "") },
  };
}

// Images are blocks: give them their own lines with blank lines around.
function insertBlock(start, end, text) {
  const before = body.value.slice(0, start);
  const after = body.value.slice(end);
  const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  replaceRange(start, end, lead + text + trail);
}

function insertOrEditImage(initial = {}) {
  const found = imageAtCursor();
  const { selectionStart, selectionEnd } = body;
  openImageDialog(found ? found.data : initial, (chosen) => {
    if (found) replaceRange(found.start, found.end, figureHtml(chosen));
    else insertBlock(selectionStart, selectionEnd, figureHtml(chosen));
  });
}

function updateCursorButtons() {
  $("#btn-image").textContent = current && imageAtCursor() ? "Edit image" : "Image";
  $("#btn-math").textContent = current && mathAtCursor() ? "∑ Edit equation" : "∑ Equation";
}

// ---------------------------------------------------------------- equations

// LaTeX, typeset on the site by KaTeX (_includes/math.html). Markdown uses
// $$…$$: inline inside a sentence, centred when it is a paragraph of its own.
// .html pages use \( \) inline and \[ \] centred.
const MATH = {
  md: /\$\$([\s\S]+?)\$\$/g,
  html: /\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g,
};

const MATH_SNIPPETS = [
  String.raw`\frac{a}{b}`, "x_{i}", "x^{2}", String.raw`\sqrt{x}`, String.raw`\sum_{i=1}^{n}`,
  String.raw`\int_{a}^{b}`, String.raw`\frac{dV}{dt}`, String.raw`\partial`, String.raw`\alpha`,
  String.raw`\beta`, String.raw`\tau`, String.raw`\Delta`, String.raw`\cdot`, String.raw`\approx`,
  String.raw`\leq`, String.raw`\to`,
];

// Blank lines (or the start or end of the text) on both sides.
function isOwnParagraph(text, start, end) {
  const before = text.slice(0, start).replace(/[ \t]+$/, "");
  const after = text.slice(end).replace(/^[ \t]+/, "");
  return (!before.trim() || before.endsWith("\n\n")) && (!after.trim() || after.startsWith("\n\n"));
}

// The equation under the cursor, if any.
function mathAtCursor() {
  const { value, selectionStart: pos } = body;
  for (const match of value.matchAll(isHtml() ? MATH.html : MATH.md)) {
    const start = match.index;
    const end = start + match[0].length;
    if (start > pos) break;
    if (pos <= end) {
      const display = isHtml() ? match[0].startsWith("\\[") : isOwnParagraph(value, start, end);
      return { start, end, data: { latex: (match[1] ?? match[2]).trim(), display } };
    }
  }
  return null;
}

function mathMarkup({ latex, display }) {
  latex = latex.trim().replace(/\{(?=[{%])/g, "{ "); // Jekyll would read "{{" and "{%" as its own tags
  if (!display) latex = latex.replace(/\s*\n\s*/g, " ");
  if (isHtml()) return display ? `\\[${latex}\\]` : `\\(${latex}\\)`;
  return display ? `$$\n${latex}\n$$` : `$$${latex}$$`;
}

function renderMath(latex, target, displayMode) {
  if (!window.katex) return (target.textContent = "The preview needs an internet connection.");
  katex.render(latex, target, { displayMode, throwOnError: true });
}

function renderMathPreview() {
  const latex = $("#math-input").value.trim();
  const preview = $("#math-preview");
  preview.classList.remove("error");
  $("#math-ok").disabled = !latex;
  if (!latex) return (preview.textContent = "");
  try {
    renderMath(latex, preview, $("#math-display").checked);
  } catch (error) {
    preview.classList.add("error");
    preview.textContent = error.message.replace(/^KaTeX parse error: /, "");
  }
}

// Quick-insert buttons above the LaTeX box, each showing its typeset symbol.
function renderMathSnippets() {
  const box = $("#math-snippets");
  if (box.childElementCount) return;
  for (const snippet of MATH_SNIPPETS) {
    const button = el("button", { type: "button", title: snippet });
    try {
      renderMath(snippet, button, false);
    } catch {
      button.textContent = snippet;
    }
    button.addEventListener("click", () => {
      const input = $("#math-input");
      input.focus();
      if (!document.execCommand("insertText", false, snippet)) {
        input.setRangeText(snippet, input.selectionStart, input.selectionEnd, "end");
      }
      renderMathPreview();
    });
    box.append(button);
  }
}

async function insertOrEditMath() {
  const found = mathAtCursor();
  const { selectionStart, selectionEnd, value } = body;
  const o = found ? found.data : { latex: value.slice(selectionStart, selectionEnd), display: false };
  const dialog = $("#math-dialog");
  $("#math-heading").textContent = found ? "Edit equation" : "Insert equation";
  $("#math-ok").textContent = found ? "Update" : "Insert";
  $("#math-input").value = o.latex;
  $("#math-display").checked = o.display;
  renderMathSnippets();
  renderMathPreview();
  dialog.showModal();
  $("#math-input").focus();
  if (!(await closeOnOk(dialog))) return body.focus();
  const chosen = { latex: $("#math-input").value, display: $("#math-display").checked };
  if (!chosen.latex.trim()) return body.focus();
  const [start, end] = found ? [found.start, found.end] : [selectionStart, selectionEnd];
  if (chosen.display) insertBlock(start, end, mathMarkup(chosen));
  else replaceRange(start, end, mathMarkup(chosen));
}

// ---------------------------------------------------------------- image dialog

const imageDialog = $("#image-dialog");
let imageState = null; // { o: options, onDone, pickOnly }

async function openImageDialog(initial, onDone, pickOnly = false) {
  const o = { src: "", width: 100, align: "center", wide: false, caption: "", link: "", alt: "", invert: false, ...initial };
  imageState = { o, onDone, pickOnly };
  imageDialog.classList.toggle("pick-only", pickOnly);
  $("#image-heading").textContent = pickOnly ? "Choose an image" : initial.src ? "Edit image" : "Insert image";
  $("#image-ok").textContent = pickOnly ? "Choose" : initial.src ? "Update" : "Insert";
  $("#img-caption").value = o.caption;
  $("#img-link").value = o.link;
  $("#img-alt").value = o.alt;
  syncImageDialog();
  imageDialog.showModal();
  const closed = closeOnOk(imageDialog);
  await renderLibrary();
  if (await closed) onDone({ ...imageState.o });
  body.focus();
}

function syncImageDialog() {
  const o = imageState.o;
  $("#img-width").value = o.width;
  $("#img-width").disabled = o.wide;
  $("#img-width-out").textContent = o.wide ? "wider than the text" : `${o.width}% of the text width`;
  $("#img-wide").checked = o.wide;
  $("#img-invert").checked = o.invert;
  setSegmented("#img-align", "align", o.wide ? "" : o.align);
  for (const button of $("#img-align").querySelectorAll("button")) button.disabled = o.wide;
  const mini = $("#mini-image");
  mini.hidden = !o.src;
  mini.src = thumbUrl(o.src);
  mini.style.width = o.wide ? "110%" : `${o.width}%`;
  mini.style.marginLeft = o.wide ? "-5%" : o.align === "left" ? "0" : "auto";
  mini.style.marginRight = o.wide ? "0" : o.align === "right" ? "0" : "auto";
  mini.style.filter = o.invert ? "invert(1)" : "";
  $("#image-ok").disabled = !o.src;
  for (const button of $("#library").children) button.classList.toggle("on", button.dataset.url === o.src);
}

async function renderLibrary() {
  const images = await api.get("images");
  $("#library").replaceChildren(
    ...images.map((image) =>
      el("button", {
        type: "button",
        title: image.name,
        "data-url": image.url,
        style: `background-image: url("${thumbUrl(image.url)}")`,
        onclick: () => {
          imageState.o.src = image.url;
          syncImageDialog();
        },
        ondblclick: () => imageDialog.close("ok"),
      }),
    ),
  );
  syncImageDialog();
}

async function uploadImages(files) {
  let last = null;
  for (const file of files) {
    if (!file.type.startsWith("image/")) continue;
    try {
      last = await api.post("upload", file, { name: file.name });
    } catch (error) {
      alert(error.message);
    }
  }
  return last;
}

$("#image-upload").addEventListener("change", async (event) => {
  const uploaded = await uploadImages(event.target.files);
  event.target.value = "";
  if (uploaded) imageState.o.src = uploaded.url;
  await renderLibrary();
});

$("#img-width").addEventListener("input", (e) => ((imageState.o.width = Number(e.target.value)), syncImageDialog()));
$("#img-wide").addEventListener("change", (e) => ((imageState.o.wide = e.target.checked), syncImageDialog()));
$("#img-invert").addEventListener("change", (e) => ((imageState.o.invert = e.target.checked), syncImageDialog()));
$("#img-caption").addEventListener("input", (e) => (imageState.o.caption = e.target.value));
$("#img-link").addEventListener("input", (e) => (imageState.o.link = e.target.value.trim()));
$("#img-alt").addEventListener("input", (e) => (imageState.o.alt = e.target.value));
$("#img-align").addEventListener("click", (e) => {
  if (!e.target.dataset.align) return;
  imageState.o.align = e.target.dataset.align;
  syncImageDialog();
});

// Drop image files onto the dialog to upload them.
const layout = imageDialog.querySelector(".image-layout");
layout.addEventListener("dragover", (e) => (e.preventDefault(), layout.classList.add("dragging")));
layout.addEventListener("dragleave", () => layout.classList.remove("dragging"));
layout.addEventListener("drop", async (e) => {
  e.preventDefault();
  layout.classList.remove("dragging");
  const uploaded = await uploadImages(e.dataTransfer.files);
  if (uploaded) imageState.o.src = uploaded.url;
  await renderLibrary();
});

// Drop an image file into the text: upload it, then place it.
body.addEventListener("dragover", (e) => {
  if (![...e.dataTransfer.items].some((i) => i.kind === "file")) return;
  e.preventDefault();
  body.classList.add("drop-target");
});
body.addEventListener("dragleave", () => body.classList.remove("drop-target"));
body.addEventListener("drop", async (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  body.classList.remove("drop-target");
  const uploaded = await uploadImages(e.dataTransfer.files);
  if (uploaded) insertOrEditImage({ src: uploaded.url });
});

// ---------------------------------------------------------------- preview

function showPreview(url) {
  $("#preview").src = url;
}

function reloadPreview() {
  const frame = $("#preview");
  try {
    frame.contentWindow.location.reload(); // keeps the scroll position
  } catch {
    frame.src = frame.src;
  }
}

async function watchBuilds() {
  const state = $("#build-state");
  try {
    const build = await api.get("build");
    if (lastBuild !== null && build.builds !== lastBuild) reloadPreview();
    if (lastBuild === 0 && build.builds > 0 && current) showPreview(current.url);
    lastBuild = build.builds;
    state.textContent = build.error ? `Preview problem: ${build.error}` : build.builds ? "" : "Starting the preview…";
    state.title = build.error || "";
    state.classList.toggle("error", Boolean(build.error));
  } catch {
    state.textContent = "The editor has stopped. Run bin/editor again.";
    state.classList.add("error");
  }
  setTimeout(watchBuilds, 1000);
}

function setViewMode(mode) {
  const workspace = $("#workspace");
  workspace.classList.remove("mode-write", "mode-split", "mode-preview");
  workspace.classList.add(`mode-${mode}`);
  setSegmented("#view-mode", "mode", mode);
  remember("editor:mode", mode);
  growBody();
}

// ---------------------------------------------------------------- style

const styleDialog = $("#style-dialog");

async function openStyle() {
  const settings = await api.get("settings");
  for (const name of COLOUR_SETTINGS) $(`#style-${name}`).value = $(`#style-${name}-text`).value = settings[name];
  $("#style-size").value = parseInt(settings.textSize, 10);
  $("#style-width").value = parseInt(settings.textWidth, 10);
  $("#style-error").textContent = "";
  styleDialog.showModal();
}

const COLOUR_SETTINGS = ["accent", "linkHover", "muted"];

for (const name of COLOUR_SETTINGS) {
  $(`#style-${name}`).addEventListener("input", (e) => ($(`#style-${name}-text`).value = e.target.value));
  $(`#style-${name}-text`).addEventListener("input", (e) => {
    if (/^#[0-9a-f]{6}$/i.test(e.target.value.trim())) $(`#style-${name}`).value = e.target.value.trim();
  });
}

styleDialog.querySelector("button[value=ok]").addEventListener("click", async (event) => {
  event.preventDefault();
  try {
    const saved = await api.post("settings", {
      ...Object.fromEntries(COLOUR_SETTINGS.map((name) => [name, $(`#style-${name}-text`).value.trim()])),
      textSize: `${$("#style-size").value}px`,
      textWidth: `${$("#style-width").value}px`,
    });
    document.documentElement.style.setProperty("--accent", saved.accent);
    styleDialog.close();
  } catch (error) {
    $("#style-error").textContent = error.message;
  }
});

// ---------------------------------------------------------------- publish

const publishDialog = $("#publish-dialog");

async function openPublish() {
  await saveNow();
  const box = $("#publish-body");
  const ok = $("#publish-ok");
  box.replaceChildren(el("p", { class: "muted" }, "Checking what has changed…"));
  ok.hidden = false;
  ok.disabled = true;
  publishDialog.showModal();
  const { files, ahead } = await api.get("changes");
  if (!files.length && !ahead) {
    box.replaceChildren(el("p", {}, "Everything is already published. The live site matches your files."));
    ok.hidden = true;
    return;
  }
  const titleOf = (path) => items.find((i) => i.path === path)?.title;
  const list = el(
    "ul",
    { class: "change-list" },
    files.map((file) => {
      const big = file.size > 5_000_000;
      return el("li", {}, [
        el("input", { type: "checkbox", value: file.path, checked: !big }),
        el("span", { class: "what" }, [
          titleOf(file.path) || file.path.split("/").pop(),
          file.path.includes("/") || titleOf(file.path) ? el("span", { class: "path" }, file.path) : null,
        ]),
        big ? el("span", { class: "tag big", title: "Large files slow the site down" }, `${(file.size / 1e6).toFixed(1)} MB`) : null,
        el("span", { class: "tag" }, file.status),
      ]);
    }),
  );
  const message = el("input", { id: "publish-message", value: "Update site" });
  box.replaceChildren(
    files.length
      ? el("p", { class: "muted" }, "Tick what should go live. Drafts are included as files but stay hidden on the live site.")
      : el("p", {}, `${ahead} saved change(s) haven’t reached GitHub yet.`),
    files.length ? list : null,
    el("label", {}, ["Note for this update", message]),
  );
  ok.disabled = false;
}

$("#publish-ok").addEventListener("click", async (event) => {
  event.preventDefault();
  const ok = $("#publish-ok");
  const paths = [...publishDialog.querySelectorAll(".change-list input:checked")].map((box) => box.value);
  const message = $("#publish-message")?.value || "Update site";
  ok.disabled = true;
  ok.textContent = "Publishing…";
  try {
    const result = await api.post("publish", { paths, message });
    $("#publish-body").replaceChildren(
      el("p", {}, "Published. The live site updates in about a minute."),
      el("p", {}, el("a", { href: result.liveUrl, target: "_blank" }, "Open the live site")),
    );
    ok.hidden = true;
  } catch (error) {
    $("#publish-body").append(el("p", { class: "error" }, error.message));
    ok.disabled = false;
  }
  ok.textContent = "Publish";
});

// ---------------------------------------------------------------- wiring

for (const cancel of document.querySelectorAll("dialog button[value=cancel]")) {
  cancel.type = "button"; // so pressing Enter in a field picks the OK button
  cancel.addEventListener("click", () => cancel.closest("dialog").close("cancel"));
}

$("#title").addEventListener("input", (e) => {
  current.front.title = e.target.value;
  markDirty();
});

body.addEventListener("input", () => {
  growBody();
  markDirty();
});

for (const type of ["click", "keyup"]) body.addEventListener(type, updateCursorButtons);

$("#math-input").addEventListener("input", renderMathPreview);
$("#math-display").addEventListener("change", renderMathPreview);
$("#math-input").addEventListener("keydown", (e) => {
  // ⌘Enter inserts the equation (plain Enter starts a new line of LaTeX).
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $("#math-dialog form").requestSubmit($("#math-ok"));
});

$("#toolbar").addEventListener("click", (e) => {
  const button = e.target.closest("button[data-cmd]");
  if (button) runCommand(button.dataset.cmd);
});

$("#toolbar select").addEventListener("change", (e) => {
  runCommand("size", e.target.value);
  e.target.value = "";
});

$("#status").addEventListener("click", (e) => {
  if (!e.target.dataset.draft) return;
  if (e.target.dataset.draft === "true") current.front.published = false;
  else delete current.front.published;
  setSegmented("#status", "draft", e.target.dataset.draft);
  markDirty();
});

$("#view-mode").addEventListener("click", (e) => e.target.dataset.mode && setViewMode(e.target.dataset.mode));
$("#btn-delete").addEventListener("click", deleteItem);
$("#btn-style").addEventListener("click", openStyle);
$("#btn-publish").addEventListener("click", openPublish);

document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey)) return;
  const key = e.key.toLowerCase();
  if (key === "s") {
    e.preventDefault();
    saveNow();
  } else if (document.activeElement === body && ["b", "i", "k", "e"].includes(key)) {
    e.preventDefault();
    runCommand({ b: "bold", i: "italic", k: "link", e: "math" }[key]);
  }
});

window.addEventListener("beforeunload", (e) => {
  if (current?.dirty) e.preventDefault();
});

window.addEventListener("resize", growBody);

(async function start() {
  setViewMode(remember("editor:mode") || "split");
  const settings = await api.get("settings");
  document.documentElement.style.setProperty("--accent", settings.accent);
  await loadItems();
  const last = decodeURIComponent(location.hash.slice(1)) || remember("editor:last");
  if (last && items.some((i) => i.path === last)) await openItem(last);
  watchBuilds();
})();
