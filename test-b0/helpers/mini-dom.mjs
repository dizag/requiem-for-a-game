// mini-dom.mjs — a small DOM double for view tests: parses a page's HTML
// (tags, attributes, text, comments, <template> content) into elements
// that clone, query, hold text and dispatch bubbling events. Selectors: a
// comma list of compound selectors joined by spaces (descendant), each of
// tag, #id, .class, [attr], [attr="v"] and :checked. Enough for
// admin.html's templates; not a browser.
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["style", "script"]);
const BOOL_PROPS = ["hidden", "disabled", "checked", "autofocus"];
const STR_PROPS = ["id", "name", "type", "href", "placeholder"];

class Node {
  constructor(doc){ this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  get textContent(){ return this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v){ this.replaceChildren(); if (v !== "" && v != null) this.appendChild(new Text(this.ownerDocument, String(v))); }
  get children(){ return this.childNodes.filter((c) => c instanceof Element); }
  get firstElementChild(){ return this.children[0] || null; }
  appendChild(n){
    if (n instanceof Fragment){ for (const c of [...n.childNodes]) this.appendChild(c); return n; }
    if (n.parentNode) n.remove();
    n.parentNode = this; this.childNodes.push(n); return n;
  }
  append(...ns){ for (const n of ns) this.appendChild(n); }
  replaceChildren(...ns){ for (const c of [...this.childNodes]) c.remove(); this.append(...ns); }
  remove(){
    const p = this.parentNode;
    if (!p) return;
    p.childNodes.splice(p.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }
  *walk(){ for (const c of this.children){ yield c; yield* c.walk(); } }
  querySelectorAll(sel){ return [...this.walk()].filter((el) => el.matches(sel)); }
  querySelector(sel){ for (const el of this.walk()) if (el.matches(sel)) return el; return null; }
}
class Text extends Node {
  constructor(doc, s){ super(doc); this.data = s; }
  get textContent(){ return this.data; }
  set textContent(v){ this.data = String(v); }
  cloneNode(){ return new Text(this.ownerDocument, this.data); }
}
class Fragment extends Node {
  cloneNode(deep){ const f = new Fragment(this.ownerDocument); if (deep) for (const c of this.childNodes) f.appendChild(c.cloneNode(true)); return f; }
}

// one compound selector -> a test on an element
function compound(s){
  const tests = [];
  const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|:checked/g;
  let m, at = 0;
  while ((m = re.exec(s))){
    if (m.index !== at) throw new Error("mini-dom: selector " + s);
    at = re.lastIndex;
    if (m[1]) { const tag = m[1].toUpperCase(); tests.push((el) => el.tagName === tag); }
    else if (m[2]) { const id = m[2]; tests.push((el) => el.getAttribute("id") === id); }
    else if (m[3]) { const c = m[3]; tests.push((el) => el.classList.contains(c)); }
    else if (m[4]) { const [a, v] = [m[4], m[5]]; tests.push((el) => el.hasAttribute(a) && (v === undefined || el.getAttribute(a) === v)); }
    else tests.push((el) => el.checked === true);
  }
  if (at !== s.length) throw new Error("mini-dom: selector " + s);
  return (el) => tests.every((f) => f(el));
}
function matcher(sel){
  const alts = sel.split(",").map((alt) => alt.trim().split(/\s+/).map(compound));
  return (el) => alts.some((parts) => {
    if (!parts[parts.length - 1](el)) return false;
    let i = parts.length - 2, up = el.parentNode;
    while (i >= 0 && up instanceof Element){ if (parts[i](up)) i--; up = up.parentNode; }
    return i < 0;
  });
}

class Element extends Node {
  constructor(doc, tag){
    super(doc);
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.listeners = {};
    this.value = "";
    this.open = false;
    this.returnValue = "";
    this.style = { props: {}, setProperty(k, v){ this.props[k] = v; } };
    if (this.tagName === "TEMPLATE") this.content = new Fragment(doc);
  }
  getAttribute(a){ return this.attrs.has(a) ? this.attrs.get(a) : null; }
  setAttribute(a, v){ this.attrs.set(a, String(v)); if (a === "value") this.value = String(v); }
  removeAttribute(a){ this.attrs.delete(a); }
  hasAttribute(a){ return this.attrs.has(a); }
  get classList(){
    const el = this, list = () => (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
    const put = (l) => el.setAttribute("class", l.join(" "));
    const add = (c) => { if (!list().includes(c)) put([...list(), c]); };
    const remove = (c) => put(list().filter((x) => x !== c));
    return {
      contains: (c) => list().includes(c), add, remove,
      toggle: (c, on = !list().includes(c)) => { (on ? add : remove)(c); return on; },
    };
  }
  get dataset(){
    const el = this, key = (k) => "data-" + k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
    return new Proxy({}, {
      get: (_, k) => el.getAttribute(key(k)) ?? undefined,
      set: (_, k, v) => { el.setAttribute(key(k), v); return true; },
      has: (_, k) => el.hasAttribute(key(k)),
    });
  }
  matches(sel){ return matcher(sel)(this); }
  closest(sel){ const f = matcher(sel); for (let el = this; el instanceof Element; el = el.parentNode) if (f(el)) return el; return null; }
  cloneNode(deep){
    const el = new Element(this.ownerDocument, this.tagName);
    for (const [k, v] of this.attrs) el.attrs.set(k, v);
    el.value = this.value;
    for (const p of BOOL_PROPS) if (Object.hasOwn(this, "_" + p)) el["_" + p] = this["_" + p];
    if (deep){
      for (const c of this.childNodes) el.appendChild(c.cloneNode(true));
      if (this.content) el.content = this.content.cloneNode(true);
    }
    return el;
  }
  addEventListener(type, fn){ (this.listeners[type] ||= []).push(fn); }
  dispatchEvent(ev){
    const e = { bubbles: true, defaultPrevented: false, ...ev, target: ev.target || this };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (let el = this; el; el = e.bubbles ? el.parentNode : null){
      e.currentTarget = el;
      for (const fn of el.listeners?.[e.type] || []) fn(e);
    }
    return e;
  }
  click(){ return this.dispatchEvent({ type: "click" }); }
  focus(){ this.ownerDocument.activeElement = this; }
  showModal(){ this.open = true; }
  close(rv){ if (!this.open) return; this.open = false; if (rv !== undefined) this.returnValue = rv; this.dispatchEvent({ type: "close", bubbles: false }); }
  get isConnected(){ let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.root; }
}
for (const p of BOOL_PROPS)
  Object.defineProperty(Element.prototype, p, {
    get(){ return Object.hasOwn(this, "_" + p) ? this["_" + p] : this.hasAttribute(p); },
    set(v){ this["_" + p] = !!v; if (p === "hidden") (v ? this.setAttribute("hidden", "") : this.removeAttribute("hidden")); },
  });
for (const p of STR_PROPS)
  Object.defineProperty(Element.prototype, p, {
    get(){ return this.getAttribute(p) ?? ""; },
    set(v){ this.setAttribute(p, v); },
  });

const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

// html -> a document whose root holds the parsed nodes
export function parseDocument(html){
  const doc = { activeElement: null };
  const root = new Element(doc, "html");
  doc.root = root;
  const stack = [root];
  const into = () => { const top = stack[stack.length - 1]; return top.content || top; };
  const tok = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|([^<]+)/g;
  let m;
  while ((m = tok.exec(html))){
    if (m[1]){
      const tag = m[1].toUpperCase();
      const i = stack.map((e) => e.tagName).lastIndexOf(tag);
      if (i > 0) stack.length = i;
    } else if (m[2]){
      const el = new Element(doc, m[2]);
      const ar = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let a;
      while ((a = ar.exec(m[3] || ""))) el.setAttribute(a[1], unescape(a[2] ?? a[3] ?? a[4] ?? ""));
      into().appendChild(el);
      if (RAW.has(el.tagName.toLowerCase())){
        const end = html.indexOf("</" + m[2], tok.lastIndex);
        el.appendChild(new Text(doc, html.slice(tok.lastIndex, end)));
        tok.lastIndex = end;
      } else if (!VOID.has(el.tagName.toLowerCase())) stack.push(el);
    } else if (m[4]) into().appendChild(new Text(doc, unescape(m[4])));
  }
  doc.getElementById = (id) => root.querySelector("#" + id);
  doc.querySelector = (s) => root.querySelector(s);
  doc.querySelectorAll = (s) => root.querySelectorAll(s);
  doc.body = root.querySelector("body") || root;
  return doc;
}
