// Markdown: frontmatter split/parse, safe renderer (everything is escaped; only our own tags are emitted), task toggle.
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function splitFM(t) {
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  return m ? { fm: m[1], body: t.slice(m[0].length), raw: m[0] } : { fm: '', body: t, raw: '' };
}

// Minimal YAML subset for display/tags: "key: value", "key: [a, b]", "key:\n  - a". Unknown fields are never rewritten.
export function parseFM(fm) {
  const o = {}; let key = null;
  for (const l of fm.split(/\r?\n/)) {
    let m;
    if ((m = l.match(/^([\w-]+):\s*(.*)$/))) {
      key = m[1]; let v = m[2].trim();
      if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1).split(',').map(x => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
      else v = v.replace(/^['"]|['"]$/g, '');
      o[key] = v === '' ? [] : v;
    } else if (key && (m = l.match(/^\s*-\s+(.*)$/))) {
      if (!Array.isArray(o[key])) o[key] = o[key] ? [o[key]] : [];
      o[key].push(m[1].trim().replace(/^['"]|['"]$/g, ''));
    }
  }
  return o;
}

export const WIKI = /\[\[([^\]|#\n]+)(?:#([^\]|\n]*))?(?:\|([^\]\n]*))?\]\]/g;
const stripCode = t => t.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');

export function extract(text) {
  const { fm, body } = splitFM(text), meta = parseFM(fm), clean = stripCode(body);
  const links = [...clean.matchAll(WIKI)].map(m => m[1].trim());
  const tags = new Set();
  for (const t of [].concat(meta.tags || [], meta.tag || [])) if (t) tags.add(String(t).replace(/^#/, ''));
  for (const m of clean.matchAll(/(^|[\s(])#([A-Za-z_][\w/-]*)/gm)) tags.add(m[2]);
  return { meta, links, tags: [...tags] };
}

function inline(s, ctx) {
  const codes = [];
  s = esc(s).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return '\u0001' + (codes.length - 1) + '\u0001'; });
  s = s.replace(/\[\[([^\]|#\n]+)(?:#([^\]|\n]*))?(?:\|([^\]\n]*))?\]\]/g, (_, n, h, a) => {
    const r = ctx.resolve(n.trim().replace(/&amp;/g, '&'));
    const cls = r.path ? '' : r.ambiguous ? ' amb' : ' no';
    return `<a class="wl${cls}" data-link="${n.trim()}" href="#">${a || n}</a>`;
  });
  // vault snapshots only (Assets/...png|jpg|webp); the app loads them from the bridge or GitHub. Remote images are never fetched.
  s = s.replace(/!\[([^\]]*)\]\((Assets\/[\w ./-]+\.(?:png|jpe?g|webp))\)/g, (m, a, p) => p.includes('..') ? m : `<img class="snap" data-asset="${p}" alt="${a || 'Visual Snapshot'}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/(^|[\s(])#([A-Za-z_][\w/-]*)/g, '$1<span class="tag">#$2</span>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${codes[i]}</code>`);
}

const LI = /^(\s*)([-*+]|\d+[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/;
const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

// ctx: {resolve(name)->{path,ambiguous}}, lineOffset = number of source lines before `text` (frontmatter)
export function render(text, ctx, lineOffset = 0) {
  const L = text.split(/\r?\n/), out = []; let i = 0;
  while (i < L.length) {
    const l = L[i]; let m;
    if (/^```/.test(l)) { const buf = []; i++; while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]); i++; out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { out.push(`<h${m[1].length}>${inline(m[2], ctx)}</h${m[1].length}>`); i++; continue; }
    if (/^(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = []; while (i < L.length && /^\s*>/.test(L[i])) buf.push(L[i++].replace(/^\s*>\s?/, ''));
      const c = buf[0].match(/^\[!(\w+)\]\s*(.*)$/);
      out.push(c ? `<div class="callout ${esc(c[1].toLowerCase())}"><b class="ct">${inline(c[2] || c[1], ctx)}</b>${render(buf.slice(1).join('\n'), ctx, -1e6)}</div>`
        : `<blockquote>${render(buf.join('\n'), ctx, -1e6)}</blockquote>`); continue;
    }
    if (l.includes('|') && i + 1 < L.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[i + 1])) {
      const head = cells(l); i += 2; const rows = [];
      while (i < L.length && L[i].includes('|') && L[i].trim()) rows.push(cells(L[i++]));
      out.push('<table><thead><tr>' + head.map(c => `<th>${inline(c, ctx)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + r.map(c => `<td>${inline(c, ctx)}</td>`).join('') + '</tr>').join('') + '</tbody></table>'); continue;
    }
    if (LI.test(l)) {
      const items = []; while (i < L.length && LI.test(L[i])) { const x = L[i].match(LI); items.push({ ind: x[1].replace(/\t/g, '    ').length, ord: /\d/.test(x[2]), task: x[3], txt: x[4], line: i + lineOffset }); i++; }
      let p = 0; const build = (ind) => {
        let h = ''; const ord = items[p].ord; h += ord ? '<ol>' : '<ul>';
        while (p < items.length && items[p].ind >= ind) {
          if (items[p].ind > ind) { h += build(items[p].ind); continue; }
          const it = items[p++]; h += `<li${it.task != null ? ' class="task"' : ''}>`;
          if (it.task != null) h += `<input type="checkbox" data-line="${it.line}" ${it.task !== ' ' ? 'checked' : ''}> `;
          h += inline(it.txt, ctx);
          if (p < items.length && items[p].ind > ind) h += build(items[p].ind);
          h += '</li>';
        }
        return h + (ord ? '</ol>' : '</ul>');
      };
      out.push(build(items[0].ind)); continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = []; while (i < L.length && L[i].trim() && !/^(```|#{1,6}\s|\s*>)/.test(L[i]) && !LI.test(L[i])) buf.push(L[i++]);
    out.push(`<p>${inline(buf.join('\n'), ctx).replace(/\n/g, '<br>')}</p>`);
  }
  return out.join('\n');
}

// Flip one checkbox on exactly one source line; the rest of the file is untouched.
export function toggleTask(text, line) {
  const L = text.split('\n'), m = L[line] && L[line].match(/^(\s*(?:[-*+]|\d+[.)])\s+\[)( |x|X)(\].*)$/);
  if (!m) return text;
  L[line] = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3];
  return L.join('\n');
}

export const outline = t => splitFM(t).body.split('\n').map((l, i) => [l.match(/^(#{1,6})\s+(.*)$/), i]).filter(([m]) => m).map(([m, i]) => ({ lvl: m[1].length, text: m[2], line: i }));
