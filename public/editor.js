// Click-to-edit for the live preview. The preview runs in a sandboxed iframe,
// so the page talks to a tiny script injected into it via postMessage. The
// source of truth is a parsed copy of the HTML here; every element gets a
// data-pl id so a click inside the preview maps back to the source.

// Goes into every preview frame (never into stored HTML). A photo that has no
// source or fails to load becomes transparent, so the design's own background
// shows instead of a broken-image icon and alt text.
export const PHOTO_GUARD = `<style data-pl-ed>img[data-photo]{color:transparent}</style><script data-pl-ed>(function(){var blank="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",seen=new WeakSet();function fix(i){i.alt="";i.src=blank}function watch(i){if(seen.has(i))return;seen.add(i);if(!i.getAttribute("src"))return fix(i);i.addEventListener("error",function(){fix(i)},{once:true});if(i.complete&&!i.naturalWidth)fix(i)}function scan(){document.querySelectorAll("img[data-photo]").forEach(watch)}document.addEventListener("DOMContentLoaded",scan);addEventListener("load",scan)})()</script>`;

// Put the guard first in <head> (or at the top when there is none).
export const withGuard = (html, extra = "") => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + extra + PHOTO_GUARD) : extra + PHOTO_GUARD + html);

export const EDITOR_SCRIPT = `<script data-pl-ed>(function(){
var on=true,hov=null,sel=null;
var st=document.createElement('style');st.setAttribute('data-pl-ed','');
st.textContent='.pl-hov{outline:2px dashed #E4442B!important;outline-offset:3px!important;cursor:pointer!important}.pl-sel{outline:2px solid #E4442B!important;outline-offset:3px!important}[contenteditable=true]{cursor:text!important;outline:2px solid #E4442B!important;outline-offset:3px!important}';
document.head.appendChild(st);
function T(el){return el&&el.closest?el.closest('[data-pl]'):null}
function info(el){var cs=getComputedStyle(el),r=el.getBoundingClientRect(),txt=(el.innerText||'').trim();
return{id:el.getAttribute('data-pl'),tag:el.tagName.toLowerCase(),text:txt.slice(0,140),hasText:txt.length>0&&el.querySelectorAll('*').length<=6,
color:cs.color,bg:cs.backgroundColor,font:cs.fontFamily.split(',')[0].replace(/["']/g,''),size:parseFloat(cs.fontSize),
rect:{x:r.left,y:r.top,w:r.width,h:r.height}}}
function clear(){if(sel)sel.classList.remove('pl-sel');if(hov)hov.classList.remove('pl-hov');sel=hov=null}
document.addEventListener('mouseover',function(e){if(!on)return;var t=T(e.target);if(hov&&hov!==t)hov.classList.remove('pl-hov');hov=t;if(t&&t!==sel)t.classList.add('pl-hov')},true);
document.addEventListener('click',function(e){if(!on)return;var t=T(e.target);if(!t||t.isContentEditable)return;e.preventDefault();e.stopPropagation();
if(sel)sel.classList.remove('pl-sel');sel=t;t.classList.remove('pl-hov');t.classList.add('pl-sel');parent.postMessage({pl:'select',info:info(t)},'*')},true);
function byId(id){return document.querySelector('[data-pl="'+id+'"]')}
addEventListener('message',function(e){var m=e.data||{};if(!m.pl)return;
if(m.pl==='mode'){on=m.on;if(!on)clear()}
if(m.pl==='addcss'){var a=document.createElement('style');a.textContent=m.css;document.head.appendChild(a)}
if(m.pl==='deselect'){if(sel)sel.classList.remove('pl-sel');sel=null}
if(m.pl==='style'){var el=byId(m.id);if(el)for(var k in m.css)el.style.setProperty(k,m.css[k],'important')}
if(m.pl==='text'){var el=byId(m.id);if(!el)return;el.classList.remove('pl-sel');el.contentEditable='true';el.focus();
var rg=document.createRange();rg.selectNodeContents(el);var s=getSelection();s.removeAllRanges();s.addRange(rg);
var done=function(){el.removeAttribute('contenteditable');el.removeEventListener('blur',done);
parent.postMessage({pl:'text',id:m.id,html:el.innerHTML,text:(el.innerText||'').trim()},'*')};
el.addEventListener('blur',done);
el.addEventListener('keydown',function(k){if((k.key==='Enter'&&!k.shiftKey)||k.key==='Escape'){k.preventDefault();el.blur()}})}
});
parent.postMessage({pl:'ready'},'*');
})();<\/script>`;

export class EditableDoc {
  constructor(html) {
    this.doc = new DOMParser().parseFromString(html, "text/html");
    const ids = [...this.doc.querySelectorAll("[data-pl]")].map((el) => Number(el.getAttribute("data-pl")) || 0);
    this.next = ids.length ? Math.max(...ids) + 1 : 0;
    this.tag(this.doc.body);
  }

  tag(root) {
    for (const el of root.querySelectorAll("*")) {
      if (el.matches("script, style") || el.hasAttribute("data-pl")) continue;
      el.setAttribute("data-pl", String(this.next++));
    }
  }

  el(id) {
    return this.doc.querySelector(`[data-pl="${id}"]`);
  }

  // HTML for the iframe: tagged, with the editor script.
  render() {
    return "<!doctype html>\n" + this.doc.documentElement.outerHTML.replace(/<\/body>/i, EDITOR_SCRIPT + "</body>");
  }

  // Clean HTML for storage, prompts and the full-size view.
  clean() {
    const copy = this.doc.documentElement.cloneNode(true);
    for (const el of copy.querySelectorAll("[data-pl]")) el.removeAttribute("data-pl");
    for (const el of copy.querySelectorAll("[data-pl-ed]")) el.remove();
    for (const el of copy.querySelectorAll(".pl-hov, .pl-sel")) {
      el.classList.remove("pl-hov", "pl-sel");
      if (!el.classList.length) el.removeAttribute("class");
    }
    return "<!doctype html>\n" + copy.outerHTML;
  }

  snippet(id) {
    const el = this.el(id);
    if (!el) return "";
    const c = el.cloneNode(true);
    c.removeAttribute("data-pl");
    for (const x of c.querySelectorAll("[data-pl]")) x.removeAttribute("data-pl");
    return c.outerHTML;
  }

  css() {
    return [...this.doc.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  }

  setStyle(id, css) {
    const el = this.el(id);
    if (el) for (const [k, v] of Object.entries(css)) el.style.setProperty(k, v, "important");
  }

  setHTML(id, html) {
    const el = this.el(id);
    if (!el) return;
    el.innerHTML = html;
    for (const x of el.querySelectorAll(".pl-hov, .pl-sel")) x.classList.remove("pl-hov", "pl-sel");
    this.tag(el);
  }

  replace(id, html) {
    const el = this.el(id);
    if (!el) return false;
    const t = this.doc.createElement("template");
    t.innerHTML = html.trim();
    const fresh = t.content.firstElementChild;
    if (!fresh) return false;
    el.replaceWith(t.content);
    this.tag(this.doc.body);
    return true;
  }
}

const LABELS = { h1: "Headline", h2: "Heading", h3: "Heading", h4: "Heading", p: "Text", a: "Link", button: "Button", nav: "Navigation", header: "Header", footer: "Footer", svg: "Graphic", li: "List item", ul: "List", input: "Field", img: "Image", span: "Text", em: "Text", strong: "Text", section: "Section", article: "Card" };

export function describeEl(info) {
  return LABELS[info.tag] || (info.hasText && info.text.length < 60 ? "Text" : "Block");
}

export function kindOf(info) {
  const l = describeEl(info);
  if (l === "Button" || l === "Link") return "action";
  if (l === "Graphic" || l === "Image") return "graphic";
  if (["Headline", "Heading", "Text", "List item"].includes(l)) return "text";
  return "block";
}

export const AI_CHIPS = {
  text: ["Rewrite it punchier", "Set it in italic", "Color one key word", "Make it huge"],
  action: ["Make it bolder", "Outline style", "Add an arrow", "Add a hover animation"],
  graphic: ["Make it bolder", "Animate it", "Try a different shape", "Add texture"],
  block: ["More breathing room", "Turn it into cards", "Add a subtle animation", "Make it denser"],
};
