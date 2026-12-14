import * as cheerio from 'cheerio';
import { config } from '../config.ts';
import { assertSafeUrl, isBlockedIp } from '../ssrf.ts';
import type { SiteSnapshot } from '../types.ts';

function normalizeUrl(raw: string): string {
  let url = raw.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  return url;
}

/**
 * Fetch with SSRF protection: every hop (including redirects) is DNS-checked
 * and must resolve to a public address only.
 */
async function fetchWithTimeout(rawUrl: string): Promise<{ html: string; finalUrl: string }> {
  let current = normalizeUrl(rawUrl);
  for (let hop = 0; hop < 6; hop++) {
    const safe = await assertSafeUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.fetcher.timeoutMs);
    let res: Response;
    try {
      res = await fetch(safe.href, {
        headers: {
          'User-Agent': config.fetcher.userAgent,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const status = res.status;
    if (status >= 300 && status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`Redirect without location for ${current}`);
      current = new URL(loc, safe).href;
      await res.body?.cancel();
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${status} for ${current}`);
    const html = await res.text();
    return { html, finalUrl: current };
  }
  throw new Error('Too many redirects');
}

const INTERESTING_PATHS = [
  'about', 'contact', 'services', 'products', 'solutions',
  'pricing', 'team', 'careers', 'support', 'help', 'features',
];

function pickSubpages(links: string[], origin: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([origin]);
  for (const link of links) {
    let u: URL;
    try {
      u = new URL(link, origin);
    } catch {
      continue;
    }
    if (u.origin !== new URL(origin).origin) continue;
    if (!/^https?:$/.test(u.protocol)) continue;
    const path = u.pathname.toLowerCase().replace(/\/$/, '');
    const match = INTERESTING_PATHS.find((p) => path.includes(p));
    if (match && !seen.has(u.href)) {
      seen.add(u.href);
      out.push(u.href);
    }
    if (out.length >= config.fetcher.maxPages - 1) break;
  }
  return out;
}

function detectTech(html: string, text: string): string[] {
  const tech: string[] = [];
  const checks: [RegExp, string][] = [
    [/wp-content|wp-includes|generator["'] content=["']WordPress/i, 'WordPress'],
    [/wix\.com|X-Wix-Meta/i, 'Wix'],
    [/cdn\.shopify|shopify\.com\/s\//i, 'Shopify'],
    [/squarespace/i, 'Squarespace'],
    [/_next\/static|__NEXT_DATA__/i, 'Next.js'],
    [/(?:^|["'])react["']|data-reactroot|__react/i, 'React'],
    [/vue\.js|data-v-[a-f0-9]{6,}/i, 'Vue'],
    [/angular\.js|ng-app|ng-controller/i, 'Angular'],
    [/tailwind/i, 'Tailwind CSS'],
    [/jquery[.-]min/i, 'jQuery'],
    [/bootstrap[.-]min/i, 'Bootstrap'],
    [/js\.stripe\.com/i, 'Stripe'],
    [/js\.hs-scripts\.com|hsforms/i, 'HubSpot'],
    [/widget\.intercom\.io/i, 'Intercom'],
    [/assets\.zendesk\.com/i, 'Zendesk'],
    [/elementor/i, 'Elementor'],
    [/framer\.com/i, 'Framer'],
    [/webflow\.js/i, 'Webflow'],
    [/cloudflare/i, 'Cloudflare'],
  ];
  for (const [re, name] of checks) {
    if (re.test(html) || re.test(text)) tech.push(name);
  }
  return [...new Set(tech)];
}

function extractText($: cheerio.CheerioAPI, html: string): string {
  const $root = $.root().clone();
  $root.find('script, style, noscript, svg, canvas, iframe, form, header, footer, nav').remove();
  const text = $root
    .text()
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, config.fetcher.maxContentChars);
}

export function extractPublicEmails(html: string, sourceUrl: string) {
  const $ = cheerio.load(html);
  const candidates = new Map<string, { email: string; sourceUrl: string; evidence: string; confidence: number; method: 'mailto' | 'visible_text' }>();
  const add = (raw: string, evidence: string, confidence: number, method: 'mailto' | 'visible_text') => {
    const email = raw.trim().replace(/^mailto:/i, '').split('?')[0].toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    const domain = email.split('@')[1] || '';
    if (['example.com','example.org','example.net','domain.com','yourdomain.com','localhost'].includes(domain) ||
        domain.endsWith('.example') || domain.endsWith('.test') || domain.endsWith('.invalid')) return;
    const current = candidates.get(email);
    if (!current || confidence > current.confidence) {
      candidates.set(email, { email, sourceUrl, evidence: evidence.slice(0, 500), confidence, method });
    }
  };
  $('a[href^="mailto:"]').each((_, el) => {
    const href = String($(el).attr('href') || '').slice(7);
    add(href, 'Email address was exposed in a mailto link on the public page.', 0.95, 'mailto');
  });
  const visibleBody = $('body').clone();
  visibleBody.find('script,style,noscript,svg').remove();
  const visibleText = visibleBody.text().replace(/\s+/g, ' ');
  const pattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  for (const match of visibleText.matchAll(pattern)) {
    const email = match[0];
    const start = Math.max(0, (match.index || 0) - 90);
    const end = Math.min(visibleText.length, (match.index || 0) + email.length + 90);
    add(email, 'Visible page text: ' + visibleText.slice(start, end).trim(), 0.75, 'visible_text');
  }
  return [...candidates.values()].slice(0, 30);
}

export function extractPublicContactForms(html: string, pageUrl: string) {
  const $ = cheerio.load(html);
  const forms: Array<{
    pageUrl: string; actionUrl: string; method: 'GET' | 'POST'; sameOrigin: boolean;
    fields: Array<{ name: string | null; label: string | null; type: string; required: boolean }>;
    hasCaptcha: boolean; hasFileUpload: boolean;
  }> = [];
  let page: URL;
  try {
    page = new URL(pageUrl);
    page.search = '';
    page.hash = '';
  } catch { return forms; }
  $('form').each((_, form) => {
    const node = $(form);
    const rawAction = String(node.attr('action') || '').trim();
    let action: URL;
    try {
      action = new URL(rawAction || page.toString(), page);
      if (!['http:', 'https:'].includes(action.protocol) || action.username || action.password) return;
      action.search = '';
      action.hash = '';
    } catch { return; }
    const fields: Array<{ name: string | null; label: string | null; type: string; required: boolean }> = [];
    node.find('input,textarea,select').each((__, fieldEl) => {
      const field = $(fieldEl);
      const type = String(field.attr('type') || fieldEl.tagName || 'text').toLowerCase();
      if (['hidden','submit','button','reset','image'].includes(type)) return;
      const id = String(field.attr('id') || '');
      const name = String(field.attr('name') || id || '').trim() || null;
      const label = id ? String($('label[for]').filter((_, labelEl) => String($(labelEl).attr('for') || '') === id).first().text() || '').trim() : '';
      const accessibleLabel = label || String(field.attr('aria-label') || field.attr('placeholder') || field.closest('label').text() || '').trim() || null;
      fields.push({ name, label: accessibleLabel, type, required: field.is('[required]') });
    });
    if (!fields.length) return;
    forms.push({
      pageUrl: page.toString(),
      actionUrl: action.toString(),
      method: String(node.attr('method') || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET',
      sameOrigin: action.origin === page.origin,
      fields: fields.slice(0, 30),
      hasCaptcha: /recaptcha|hcaptcha|turnstile|captcha/i.test($.html()),
      hasFileUpload: node.find('input[type="file"]').length > 0,
    });
  });
  return forms.slice(0, 10);
}

export async function fetchSite(rawUrl: string): Promise<SiteSnapshot> {
  const url = normalizeUrl(rawUrl);
  const { html, finalUrl } = await fetchWithTimeout(url);
  const $ = cheerio.load(html);

  let title = $('title').first().text().trim() || '';
  const plainText = extractText($, html);
  let rendered = false;

  // SPA fallback: if the plain fetch yielded almost no visible text, render with a
  // real headless browser (SSRF-guarded) to capture client-side content.
  if (config.fetcher.browserFallback && plainText.length < 400) {
    try {
      const { renderWithBrowser } = await import('./browserRender.ts');
      const page = await renderWithBrowser(finalUrl, 40000);
      rendered = page.rendered;
      if (rendered && page.text.length > plainText.length) {
        // replace the top-level page content with the rendered version
        const renderedText = page.text.slice(0, config.fetcher.maxContentChars);
        $('body').empty().text(renderedText);
        if (!title && page.title) title = page.title;
      }
    } catch {
      /* browser render is best-effort; the plain fetch result still stands */
    }
  }

  const metaDescription = $('meta[name="description"]').attr('content')?.trim() || '';
  const h1s = $('h1')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter((t) => t.length > 0)
    .slice(0, 8);

  const navLinks: string[] = [];
  $('nav a, header a, footer a').each((_, el) => {
    const href = $(el).attr('href');
    if (href && href.trim()) navLinks.push(href.trim());
  });

  const allLinks = $('a[href]')
    .map((_, el) => $(el).attr('href')!)
    .get()
    .filter((h) => h && !h.startsWith('mailto:') && !h.startsWith('tel:') && !h.startsWith('#'));

  const origin = new URL(finalUrl).origin;
  const subpages = pickSubpages(allLinks, origin);

  const pages: { url: string; text: string }[] = [
    { url: finalUrl, text: extractText($, html) },
  ];
  const contactForms = extractPublicContactForms(html, finalUrl);
  const emailCandidates = extractPublicEmails(html, finalUrl);
  const contactPageLinks = new Set<string>();
  for (const link of allLinks) {
    try {
      const target = new URL(link, finalUrl);
      if (target.origin !== origin || !['http:','https:'].includes(target.protocol)) continue;
      if (/contact|support|help|quote|demo|book|appointment|get-in-touch/i.test(target.pathname)) {
        target.search = '';
        target.hash = '';
        contactPageLinks.add(target.toString());
      }
    } catch { /* Ignore invalid public links. */ }
  }

  for (const sub of subpages) {
    try {
      const { html: subHtml, finalUrl: subFinalUrl } = await fetchWithTimeout(sub);
      const sub$ = cheerio.load(subHtml);
      pages.push({ url: subFinalUrl, text: extractText(sub$, subHtml) });
      contactForms.push(...extractPublicContactForms(subHtml, subFinalUrl));
      emailCandidates.push(...extractPublicEmails(subHtml, subFinalUrl));
      if (/contact|support|help|quote|demo|book|appointment|get-in-touch/i.test(new URL(subFinalUrl).pathname)) {
        contactPageLinks.add(subFinalUrl);
      }
    } catch {
      /* skip subpage on failure */
    }
  }

  const combinedText = pages
    .map((p) => `[PAGE: ${p.url}]\n${p.text}`)
    .join('\n\n')
    .slice(0, config.fetcher.maxContentChars);

  const tech = detectTech(html, combinedText);
  const originUrl = new URL(finalUrl).origin;
  const labelTargets = new Set<string>($('label[for]').map((_, el) => String($(el).attr('for') || '')).get());
  let unlabeledFormFieldsCount = 0;
  $('form input, form textarea, form select').each((_, el) => {
    const field = $(el);
    const id = String(field.attr('id') || '');
    const hasLabel = Boolean((id && labelTargets.has(id)) || field.closest('label').length ||
      field.attr('aria-label') || field.attr('aria-labelledby'));
    if (!hasLabel && !['hidden', 'submit', 'button', 'reset'].includes(String(field.attr('type') || '').toLowerCase())) {
      unlabeledFormFieldsCount++;
    }
  });
  let internalLinksCount = 0;
  let externalLinksCount = 0;
  for (const link of allLinks) {
    try {
      const target = new URL(link, finalUrl);
      if (target.origin === originUrl) internalLinksCount++;
      else if (['http:', 'https:'].includes(target.protocol)) externalLinksCount++;
    } catch { /* Invalid links are excluded from counts. */ }
  }
  const publicEmails = [...new Map(emailCandidates.map((candidate) => [candidate.email, candidate])).values()].slice(0, 50);

  const auditSignals = {
    hasViewportMeta: Boolean($('meta[name="viewport"]').attr('content')),
    canonicalUrl: $('link[rel="canonical"]').attr('href') || null,
    robotsMeta: $('meta[name="robots"]').attr('content') || null,
    hasOpenGraphTitle: Boolean($('meta[property="og:title"]').attr('content')),
    hasOpenGraphDescription: Boolean($('meta[property="og:description"]').attr('content')),
    formsCount: $('form').length,
    formFieldsCount: $('form input, form textarea, form select').length,
    unlabeledFormFieldsCount,
    imagesCount: $('img').length,
    imagesMissingAltCount: $('img').filter((_, el) => !String($(el).attr('alt') || '').trim()).length,
    buttonsCount: $('button, input[type="submit"], [role="button"]').length,
    internalLinksCount,
    externalLinksCount,
    scriptCount: $('script[src]').length,
  };

  return {
    url: finalUrl,
    publicEmails,
    contactForms: [...new Map(contactForms.map((form) => [form.pageUrl + '|' + form.actionUrl, form])).values()].slice(0, 20),
    contactPageLinks: [...contactPageLinks].slice(0, 20),
    auditSignals,
    title,
    metaDescription,
    h1s,
    navLinks: [...new Set(navLinks)].slice(0, 20),
    text: combinedText,
    links: [...new Set(allLinks)].slice(0, 60),
    tech,
    pageCount: pages.length,
  };
}

export { isBlockedIp };
