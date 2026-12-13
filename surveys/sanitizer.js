'use strict';

const crypto = require('crypto');

// ═══════════════════════════════════════════════════════════════
// 1. HTML Sanitizer (Admin-authored rich custom HTML, defense-in-depth)
//    Allows rich layout, typography, tables, SVG, media, data-*, aria-*, style
//    Strips scripts, frames, forms, inline event handlers, dangerous URLs
// ═══════════════════════════════════════════════════════════════

const FORBIDDEN_BLOCK_TAGS = [
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
  'applet', 'noscript', 'template', 'foreignobject', 'title', 'textarea',
  'form', 'math'
];

const FORBIDDEN_VOID_TAGS = ['base', 'meta', 'link', 'input', 'button', 'select', 'option'];

const ALLOWED_TAGS = new Set([
  'div', 'span', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup',
  'abbr', 'cite', 'q', 'kbd', 'samp', 'var', 'time', 'address',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'picture', 'source', 'figure', 'figcaption',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col',
  'details', 'summary', 'progress', 'meter',
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'defs', 'lineargradient', 'radialgradient', 'stop', 'text', 'tspan', 'clippath', 'mask', 'pattern', 'symbol', 'use'
]);

const URL_ATTRS = new Set(['href', 'src', 'srcset', 'poster', 'xlink:href']);

const ALLOWED_ATTRS = new Set([
  'class', 'id', 'style', 'title', 'role', 'lang', 'dir', 'hidden', 'tabindex',
  'href', 'target', 'rel', 'download',
  'src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding', 'media', 'type',
  'colspan', 'rowspan', 'scope', 'headers', 'span',
  'open', 'value', 'min', 'max', 'low', 'high', 'optimum', 'datetime', 'start', 'reversed',
  // SVG presentation & geometry
  'viewbox', 'preserveaspectratio', 'xmlns', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset',
  'opacity', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'points', 'transform', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform',
  'clip-path', 'clip-rule', 'mask', 'text-anchor', 'dominant-baseline', 'font-size', 'font-family', 'font-weight', 'letter-spacing',
  'dx', 'dy', 'xlink:href'
]);

function isSafeUrl(raw, attrName) {
  const val = String(raw || '').trim();
  if (!val) return true;
  if (val.startsWith('#') || val.startsWith('/') && !val.startsWith('//')) return true;
  const normalized = val.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (normalized.startsWith('javascript:') || normalized.startsWith('vbscript:')) return false;
  if (normalized.startsWith('data:')) {
    // Only allow safe raster image data URLs on img/source src
    if (attrName === 'src' || attrName === 'srcset') {
      return /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,/i.test(normalized);
    }
    return false;
  }
  return /^(?:https?:|mailto:|tel:)/i.test(normalized);
}

function sanitizeInlineStyle(styleStr) {
  if (!styleStr) return '';
  let clean = String(styleStr)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/expression\s*\(/gi, 'blocked(')
    .replace(/javascript\s*:/gi, 'blocked:')
    .replace(/vbscript\s*:/gi, 'blocked:')
    .replace(/behavior\s*:/gi, 'blocked:')
    .replace(/-moz-binding\s*:/gi, 'blocked:')
    .replace(/url\s*\(\s*(['"]?)\s*(?:javascript:|vbscript:|data:(?!image\/(?:png|jpeg|jpg|webp|gif)))/gi, 'url($1blocked:');
  return clean.trim();
}

function sanitizeTagAttributes(tagName, attrChunk) {
  if (!attrChunk || !attrChunk.trim()) return '';
  const attrs = [];
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  let hasTargetBlank = false;
  let hasRel = false;

  while ((match = attrRe.exec(attrChunk)) !== null) {
    const rawName = match[1];
    const lowerName = rawName.toLowerCase();
    const rawVal = match[2] !== undefined ? match[2] : (match[3] !== undefined ? match[3] : (match[4] !== undefined ? match[4] : ''));

    // Strip all event handlers & srcdoc
    if (lowerName.startsWith('on') || lowerName === 'srcdoc' || lowerName === 'formaction') continue;

    const isDataOrAria = lowerName.startsWith('data-') || lowerName.startsWith('aria-');
    if (!isDataOrAria && !ALLOWED_ATTRS.has(lowerName)) continue;

    if (lowerName === 'id') {
      // Namespace custom HTML ids so they cannot collide with host page DOM ids
      const safeId = rawVal.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) continue;
      attrs.push(`id="${safeId.startsWith('svx-') ? safeId : 'svx-' + safeId}"`);
      continue;
    }

    if (URL_ATTRS.has(lowerName)) {
      if (lowerName === 'xlink:href') {
        if (!rawVal.trim().startsWith('#')) continue;
      } else if (!isSafeUrl(rawVal, lowerName)) {
        continue;
      }
    }

    if (lowerName === 'style') {
      const safeStyle = sanitizeInlineStyle(rawVal);
      if (!safeStyle) continue;
      attrs.push(`style="${escapeAttr(safeStyle)}"`);
      continue;
    }

    if (lowerName === 'target' && rawVal.toLowerCase() === '_blank') {
      hasTargetBlank = true;
    }
    if (lowerName === 'rel') {
      hasRel = true;
    }

    if (match[2] === undefined && match[3] === undefined && match[4] === undefined) {
      attrs.push(lowerName);
    } else {
      // Preserve SVG camelCase attribute names like viewBox, preserveAspectRatio
      const outName = tagName === 'svg' || lowerName === 'viewbox' ? preserveSvgAttrCase(rawName) : lowerName;
      attrs.push(`${outName}="${escapeAttr(rawVal)}"`);
    }
  }

  if (tagName === 'a' && hasTargetBlank && !hasRel) {
    attrs.push('rel="noopener noreferrer"');
  }

  return attrs.length ? ' ' + attrs.join(' ') : '';
}

function preserveSvgAttrCase(name) {
  const map = {
    viewbox: 'viewBox',
    preserveaspectratio: 'preserveAspectRatio',
    gradientunits: 'gradientUnits',
    gradienttransform: 'gradientTransform',
    patternunits: 'patternUnits'
  };
  return map[name.toLowerCase()] || name.toLowerCase();
}

function escapeAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeCustomHtml(rawHtml) {
  if (typeof rawHtml !== 'string' || !rawHtml.trim()) return '';
  let html = rawHtml.slice(0, 120000);

  // Strip HTML comments to prevent parser differentials
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // Strip forbidden paired tags along with their bodies
  for (const tag of FORBIDDEN_BLOCK_TAGS) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    html = html.replace(re, '');
    const openOnly = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    html = html.replace(openOnly, '');
  }

  // Strip forbidden void/interactive tags
  for (const tag of FORBIDDEN_VOID_TAGS) {
    const re = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    html = html.replace(re, '');
  }

  // Walk every remaining tag and allowlist tag + attributes
  html = html.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g, (full, slash, rawTag, rest) => {
    const lowerTag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(lowerTag)) return '';
    if (slash) return `</${preserveSvgTagCase(rawTag)}>`;
    const selfClosing = /\/\s*$/.test(rest);
    const attrPart = selfClosing ? rest.replace(/\/\s*$/, '') : rest;
    const cleanAttrs = sanitizeTagAttributes(lowerTag, attrPart);
    return `<${preserveSvgTagCase(rawTag)}${cleanAttrs}${selfClosing ? ' /' : ''}>`;
  });

  return html.trim();
}

function preserveSvgTagCase(tag) {
  const map = {
    lineargradient: 'linearGradient',
    radialgradient: 'radialGradient',
    clippath: 'clipPath'
  };
  return map[tag.toLowerCase()] || tag.toLowerCase();
}

// ═══════════════════════════════════════════════════════════════
// 2. Structural CSS Scoper (Full complex CSS support + strict isolation)
//    Supports @media, @supports, @container, @layer, @keyframes,
//    CSS variables (:root -> scope), pseudo-elements, :has/:is/:not,
//    theme-aware selectors ([data-theme="light"]), Grid/Flexbox.
// ═══════════════════════════════════════════════════════════════

function stripCssComments(css) {
  let out = '';
  let i = 0;
  let inStr = null;
  while (i < css.length) {
    const ch = css[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += css[++i];
      } else if (ch === inStr) {
        inStr = null;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function sanitizeCssDeclarations(declBlock, keyframeMap) {
  let out = String(declBlock || '')
    .replace(/expression\s*\(/gi, '/*blocked*/(')
    .replace(/behavior\s*:[^;]+;?/gi, '')
    .replace(/-moz-binding\s*:[^;]+;?/gi, '')
    .replace(/javascript\s*:/gi, 'blocked:')
    .replace(/vbscript\s*:/gi, 'blocked:')
    .replace(/url\s*\(\s*(['"]?)\s*(?:javascript:|vbscript:|data:text\/html)/gi, 'url($1blocked:');

  // Rewrite animation / animation-name references to namespaced keyframes
  if (keyframeMap && keyframeMap.size > 0) {
    out = out.replace(/(animation(?:-name)?\s*:\s*)([^;]+)/gi, (full, prefix, val) => {
      let replaced = val;
      for (const [origName, scopedName] of keyframeMap.entries()) {
        const nameRe = new RegExp(`(^|[\\s,])${escapeRegExp(origName)}(?=$|[\\s,;])`, 'g');
        replaced = replaced.replace(nameRe, `$1${scopedName}`);
      }
      return prefix + replaced;
    });
  }
  return out;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitTopLevelCommas(selectorList) {
  const parts = [];
  let current = '';
  let paren = 0;
  let bracket = 0;
  let inStr = null;

  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i];
    if (inStr) {
      current += ch;
      if (ch === '\\' && i + 1 < selectorList.length) current += selectorList[++i];
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      current += ch;
    } else if (ch === '(') {
      paren++;
      current += ch;
    } else if (ch === ')') {
      paren = Math.max(0, paren - 1);
      current += ch;
    } else if (ch === '[') {
      bracket++;
      current += ch;
    } else if (ch === ']') {
      bracket = Math.max(0, bracket - 1);
      current += ch;
    } else if (ch === ',' && paren === 0 && bracket === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function scopeSingleSelector(sel, scopeSelector) {
  const s = sel.trim();
  if (!s) return '';

  // Already prefixed with this exact scopeSelector
  if (s === scopeSelector || s.startsWith(scopeSelector + ' ') || s.startsWith(scopeSelector + '>') || s.startsWith(scopeSelector + ':') || s.startsWith(scopeSelector + '.') || s.startsWith(scopeSelector + '[')) {
    return s;
  }

  // Theme selector targeting html/root: html[data-theme="light"] .foo  ->  html[data-theme="light"] <scope> .foo
  const themeRootMatch = s.match(/^(?:html|:root)(\[data-theme=["']?(?:light|dark)["']?\]|\.dark)(.*)$/i);
  if (themeRootMatch) {
    const themeCond = 'html' + themeRootMatch[1];
    const rest = (themeRootMatch[2] || '').trim();
    if (!rest) return `${themeCond} ${scopeSelector}`;
    return `${themeCond} ${scopeSelector} ${rest.replace(/^(?:body|:root|:host|:scope)\b/i, '').trim()}`.trim();
  }

  // Pure [data-theme="light"] ... -> html[data-theme="light"] <scope> ...
  const attrThemeMatch = s.match(/^(\[data-theme=["']?(?:light|dark)["']?\])(.*)$/i);
  if (attrThemeMatch) {
    const themeCond = 'html' + attrThemeMatch[1];
    const rest = (attrThemeMatch[2] || '').trim();
    if (!rest) return `${themeCond} ${scopeSelector}`;
    return `${themeCond} ${scopeSelector} ${rest}`;
  }

  // :root, :host, :scope, html, body -> mapped directly to scopeSelector
  if (/^(?::root|:host|:scope|html|body)$/i.test(s)) {
    return scopeSelector;
  }

  // Leading :root / :host / :scope / html / body followed by combinator or pseudo
  const leadingRoot = s.match(/^(?::root|:host|:scope|html|body)([\s>+~.:[#].*)$/i);
  if (leadingRoot) {
    const rest = leadingRoot[1];
    if (/^[\s>+~]/.test(rest)) return `${scopeSelector}${rest}`;
    return `${scopeSelector}${rest}`;
  }

  // Normal selector -> descendant of scopeSelector
  return `${scopeSelector} ${s}`;
}

function scopeSelectorList(selectorText, scopeSelector) {
  return splitTopLevelCommas(selectorText)
    .map(sel => scopeSingleSelector(sel, scopeSelector))
    .filter(Boolean)
    .join(', ');
}

function findMatchingBrace(css, openIndex) {
  let depth = 0;
  let inStr = null;
  for (let i = openIndex; i < css.length; i++) {
    const ch = css[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return css.length - 1;
}

function collectKeyframes(css, keyframePrefix, map) {
  const re = /@(?:-(?:webkit|moz|o)-)?keyframes\s+([a-zA-Z0-9_-]+)/gi;
  let m;
  while ((m = re.exec(css)) !== null) {
    const orig = m[1];
    if (!map.has(orig)) {
      map.set(orig, `${keyframePrefix}_${orig}`);
    }
  }
}

function transformCssBlock(css, scopeSelector, keyframeMap) {
  let out = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(css[i])) i++;
    if (i >= len) break;

    // Handle at-rules
    if (css[i] === '@') {
      // Find next '{' or ';' outside strings
      let j = i;
      let inStr = null;
      while (j < len) {
        const ch = css[j];
        if (inStr) {
          if (ch === '\\') j++;
          else if (ch === inStr) inStr = null;
        } else if (ch === '"' || ch === "'") {
          inStr = ch;
        } else if (ch === '{' || ch === ';') {
          break;
        }
        j++;
      }

      const prelude = css.slice(i, j).trim();
      const lowerPrelude = prelude.toLowerCase();

      if (j >= len || css[j] === ';') {
        // Statement at-rule (e.g. @import, @charset, @namespace)
        // Block @import for security & CSP hygiene
        if (!lowerPrelude.startsWith('@import') && !lowerPrelude.startsWith('@charset')) {
          out += prelude + ';\n';
        }
        i = j + 1;
        continue;
      }

      // Block at-rule
      const closeIdx = findMatchingBrace(css, j);
      const inner = css.slice(j + 1, closeIdx);

      if (/^@(?:-(?:webkit|moz|o)-)?keyframes\b/i.test(prelude)) {
        // Namespace keyframe name, keep stops untouched, sanitize declarations
        const rewrittenPrelude = prelude.replace(
          /^(@(?:-(?:webkit|moz|o)-)?keyframes\s+)([a-zA-Z0-9_-]+)/i,
          (_, p1, name) => p1 + (keyframeMap.get(name) || name)
        );
        const cleanInner = sanitizeCssDeclarations(inner, keyframeMap);
        out += `${rewrittenPrelude} {\n${cleanInner}\n}\n`;
      } else if (/^@(?:media|supports|container|layer|document|scope)\b/i.test(prelude)) {
        const scopedInner = transformCssBlock(inner, scopeSelector, keyframeMap);
        out += `${prelude} {\n${scopedInner}}\n`;
      } else if (/^@property\b/i.test(prelude)) {
        out += `${prelude} {\n${sanitizeCssDeclarations(inner, null)}\n}\n`;
      }
      // Drop @font-face / unknown unsafe at-rules (CSP font-src is 'self')
      i = closeIdx + 1;
      continue;
    }

    // Regular qualified rule: selector { declarations }
    let braceIdx = i;
    let inStr = null;
    while (braceIdx < len) {
      const ch = css[braceIdx];
      if (inStr) {
        if (ch === '\\') braceIdx++;
        else if (ch === inStr) inStr = null;
      } else if (ch === '"' || ch === "'") {
        inStr = ch;
      } else if (ch === '{') {
        break;
      }
      braceIdx++;
    }
    if (braceIdx >= len) break;

    const rawSelector = css.slice(i, braceIdx).trim();
    const closeIdx = findMatchingBrace(css, braceIdx);
    const body = css.slice(braceIdx + 1, closeIdx);

    if (rawSelector) {
      const scopedSel = scopeSelectorList(rawSelector, scopeSelector);
      const cleanBody = sanitizeCssDeclarations(body, keyframeMap);
      if (scopedSel) {
        out += `${scopedSel} {\n${cleanBody}\n}\n`;
      }
    }
    i = closeIdx + 1;
  }

  return out;
}

function scopeCustomCss(rawCss, scopeSelector, namespaceKey) {
  if (typeof rawCss !== 'string' || !rawCss.trim()) return '';
  const bounded = rawCss.slice(0, 120000);
  const noComments = stripCssComments(bounded);
  const hash = crypto.createHash('sha1').update(String(namespaceKey || scopeSelector)).digest('hex').slice(0, 8);
  const keyframePrefix = 'yqsv_' + hash;
  const keyframeMap = new Map();
  collectKeyframes(noComments, keyframePrefix, keyframeMap);
  return transformCssBlock(noComments, scopeSelector, keyframeMap).trim();
}

function compileSurveyPresentation(survey, rootScope = '#yqSurveyRoot') {
  const safeHeaderHtml = sanitizeCustomHtml(survey.header_html || '');
  const safeFooterHtml = sanitizeCustomHtml(survey.footer_html || '');
  const safeThankYouHtml = sanitizeCustomHtml(survey.thank_you_html || '');

  const cssParts = [];
  if (survey.custom_css && survey.custom_css.trim()) {
    cssParts.push(scopeCustomCss(survey.custom_css, rootScope, (survey.id || 'preview') + '_root'));
  }

  const questions = Array.isArray(survey.questions) ? survey.questions : [];
  const compiledQuestions = questions.map(q => {
    const safeBlockHtml = sanitizeCustomHtml(q.custom_html || '');
    if (q.custom_css && q.custom_css.trim()) {
      const safeBlockId = String(q.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeBlockId) {
        const blockScope = `${rootScope} [data-block-id="${safeBlockId}"]`;
        cssParts.push(scopeCustomCss(q.custom_css, blockScope, (survey.id || 'preview') + '_' + safeBlockId));
      }
    }
    return {
      ...q,
      custom_html_safe: safeBlockHtml
    };
  });

  return {
    scoped_css: cssParts.filter(Boolean).join('\n\n'),
    header_html_safe: safeHeaderHtml,
    footer_html_safe: safeFooterHtml,
    thank_you_html_safe: safeThankYouHtml,
    questions: compiledQuestions
  };
}

module.exports = {
  sanitizeCustomHtml,
  scopeCustomCss,
  compileSurveyPresentation
};
