import type { SiteSnapshot } from '../types.ts';

export type AuditFinding = {
  category: 'seo' | 'accessibility' | 'lead_capture' | 'mobile' | 'security' | 'content' | 'technical';
  severity: 'info' | 'low' | 'medium' | 'high';
  title: string;
  evidence: string;
  recommendation: string;
  confidence: number;
};

export type WebsiteAudit = {
  score: number;
  findings: AuditFinding[];
  checks: Array<{ key: string; status: 'pass' | 'warning' | 'not_tested'; detail: string }>;
  limitations: string[];
};

export function auditSiteSnapshot(snapshot: SiteSnapshot): WebsiteAudit {
  const signals = snapshot.auditSignals;
  const findings: AuditFinding[] = [];
  const checks: WebsiteAudit['checks'] = [];
  let deductions = 0;
  const add = (finding: AuditFinding, penalty: number) => {
    findings.push(finding);
    deductions += penalty;
  };
  const pass = (key: string, detail: string) => checks.push({ key, status: 'pass', detail });
  const warning = (key: string, detail: string) => checks.push({ key, status: 'warning', detail });

  const title = String(snapshot.title || '').trim();
  if (!title) {
    warning('title', 'No document title was present in the fetched homepage HTML.');
    add({ category: 'seo', severity: 'high', title: 'Homepage title is missing',
      evidence: 'The fetched homepage HTML did not contain a non-empty title element.',
      recommendation: 'Add a unique, descriptive title that explains the page and the business.', confidence: 1 }, 10);
  } else if (title.length < 20 || title.length > 70) {
    warning('title', 'The homepage title contains ' + title.length + ' characters.');
    add({ category: 'seo', severity: 'low', title: 'Homepage title length may need review',
      evidence: 'The observed title is ' + title.length + ' characters long.',
      recommendation: 'Review the title for clarity and useful search-result wording. Avoid forcing a fixed character count.', confidence: 1 }, 3);
  } else pass('title', 'A homepage title was found with ' + title.length + ' characters.');

  const description = String(snapshot.metaDescription || '').trim();
  if (!description) {
    warning('meta_description', 'No meta description was present in the fetched homepage HTML.');
    add({ category: 'seo', severity: 'medium', title: 'Homepage meta description is missing',
      evidence: 'The fetched homepage HTML did not contain a non-empty meta description.',
      recommendation: 'Write a clear page-specific description that accurately summarizes the business and page.', confidence: 1 }, 7);
  } else if (description.length < 60 || description.length > 180) {
    warning('meta_description', 'The observed meta description contains ' + description.length + ' characters.');
    add({ category: 'seo', severity: 'low', title: 'Homepage meta description may need editing',
      evidence: 'The observed description is ' + description.length + ' characters long.',
      recommendation: 'Review the description for completeness, accuracy and a clear reason to visit.', confidence: 1 }, 2);
  } else pass('meta_description', 'A homepage meta description was found.');

  if (!signals?.hasViewportMeta) {
    warning('viewport', 'No viewport meta tag was detected in the fetched homepage HTML.');
    add({ category: 'mobile', severity: 'high', title: 'Mobile viewport configuration was not detected',
      evidence: 'The homepage HTML did not include a meta viewport tag.',
      recommendation: 'Add a responsive viewport declaration and verify layouts on real mobile screen sizes.', confidence: 1 }, 9);
  } else pass('viewport', 'A viewport meta tag was detected.');

  if (!snapshot.h1s.length) {
    warning('h1', 'No H1 heading was extracted from the fetched homepage.');
    add({ category: 'content', severity: 'medium', title: 'Homepage has no detected H1 heading',
      evidence: 'The crawler did not extract an H1 element from the homepage.',
      recommendation: 'Add a clear primary heading that describes the page purpose.', confidence: 1 }, 5);
  } else if (snapshot.h1s.length > 1) {
    warning('h1', 'The crawler extracted ' + snapshot.h1s.length + ' H1 headings.');
    add({ category: 'content', severity: 'low', title: 'Multiple H1 headings were detected',
      evidence: 'The crawler extracted ' + snapshot.h1s.length + ' H1 headings from the homepage.',
      recommendation: 'Review heading hierarchy so the main page topic is clear and sections use appropriate heading levels.', confidence: 1 }, 2);
  } else pass('h1', 'One H1 heading was extracted.');

  if (signals) {
    if (signals.imagesMissingAltCount > 0) {
      warning('image_alt', signals.imagesMissingAltCount + ' of ' + signals.imagesCount + ' images have no non-empty alt attribute.');
      add({ category: 'accessibility', severity: signals.imagesMissingAltCount > 5 ? 'high' : 'medium',
        title: 'Some homepage images lack alternative text',
        evidence: signals.imagesMissingAltCount + ' of ' + signals.imagesCount + ' image elements had no non-empty alt attribute in the fetched HTML.',
        recommendation: 'Add useful alt text to informative images and empty alt attributes to decorative images.', confidence: 1 },
        Math.min(8, signals.imagesMissingAltCount * 2));
    } else pass('image_alt', signals.imagesCount ? 'All extracted homepage images have an alt attribute.' : 'No homepage image elements were detected.');

    if (signals.formsCount > 0 && signals.unlabeledFormFieldsCount > 0) {
      warning('form_labels', signals.unlabeledFormFieldsCount + ' form fields had no associated label or accessible name.');
      add({ category: 'accessibility', severity: 'medium', title: 'Some form fields lack accessible labels',
        evidence: signals.unlabeledFormFieldsCount + ' of ' + signals.formFieldsCount + ' form fields had no associated label, aria-label or aria-labelledby attribute.',
        recommendation: 'Give each interactive form field a programmatic label and test keyboard and screen-reader use.', confidence: 1 },
        Math.min(8, signals.unlabeledFormFieldsCount * 2));
    } else if (signals.formsCount > 0) pass('form_labels', 'No unlabeled form fields were detected by the static check.');

    if (signals.formsCount === 0 && !snapshot.links.some((link) => /contact|quote|demo|book|appointment/i.test(link))) {
      warning('lead_capture', 'No homepage form or obvious contact, quote, demo or booking link was detected.');
      add({ category: 'lead_capture', severity: 'medium', title: 'A clear lead-capture path was not detected',
        evidence: 'The fetched homepage contained no form elements and no extracted link whose URL suggests contact, quote, demo or booking.',
        recommendation: 'Confirm the intended enquiry path and make it easy to find. This check does not inspect scripts or third-party form embeds.', confidence: 0.9 }, 5);
    } else pass('lead_capture', signals.formsCount > 0 ? 'At least one homepage form was detected.' : 'A likely contact or booking link was detected.');

    if (!signals.canonicalUrl) {
      warning('canonical', 'No canonical link was detected in the homepage HTML.');
      add({ category: 'seo', severity: 'low', title: 'Canonical URL was not detected',
        evidence: 'The fetched homepage HTML did not include a link rel=canonical element.',
        recommendation: 'Set a canonical URL where the site has duplicate or alternate URL versions.', confidence: 1 }, 2);
    } else pass('canonical', 'A canonical link was detected.');

    if (!signals.hasOpenGraphTitle || !signals.hasOpenGraphDescription) {
      warning('open_graph', 'One or more basic Open Graph title or description fields were not detected.');
      add({ category: 'content', severity: 'low', title: 'Social sharing metadata is incomplete',
        evidence: 'The homepage HTML is missing an Open Graph title or description field.',
        recommendation: 'Add accurate Open Graph title and description metadata for link previews.', confidence: 1 }, 2);
    } else pass('open_graph', 'Open Graph title and description were detected.');

    if (signals.formsCount > 0) pass('forms', signals.formsCount + ' form elements were detected on the homepage.');
    else checks.push({ key: 'forms', status: 'warning', detail: 'No form elements were detected in the homepage HTML. Embedded or script-rendered forms may be missed.' });
  } else {
    checks.push({ key: 'static_signals', status: 'not_tested', detail: 'The crawler version did not provide structured HTML signals for this page.' });
  }

  let parsed: URL | null = null;
  try { parsed = new URL(snapshot.url); } catch { /* URL is already expected to be validated upstream. */ }
  if (parsed && parsed.protocol !== 'https:') {
    warning('https', 'The final homepage URL uses ' + parsed.protocol);
    add({ category: 'security', severity: 'high', title: 'Homepage is not served over HTTPS',
      evidence: 'The final URL after redirects uses ' + parsed.protocol,
      recommendation: 'Serve the website over HTTPS and redirect HTTP traffic to the secure canonical URL.', confidence: 1 }, 12);
  } else if (parsed) pass('https', 'The final homepage URL uses HTTPS.');

  checks.push({ key: 'performance', status: 'not_tested', detail: 'Core Web Vitals, Lighthouse performance and real-device load time were not measured.' });
  checks.push({ key: 'broken_links', status: 'not_tested', detail: 'Internal and external links were counted but not requested individually, so broken-link status is unknown.' });
  checks.push({ key: 'checkout', status: 'not_tested', detail: 'Authentication-gated checkout, payment completion and booking flows were not submitted or tested.' });
  checks.push({ key: 'security_headers', status: 'not_tested', detail: 'This HTML-only audit does not assess the complete HTTP security-header policy or application vulnerabilities.' });

  return {
    score: Math.max(0, Math.min(100, 100 - deductions)),
    findings,
    checks,
    limitations: [
      'This is a static public-page audit, not a full penetration test or Lighthouse run.',
      'Only the homepage HTML and crawler-extracted links were assessed for these checks.',
      'JavaScript-only widgets, authenticated areas, checkout and booking flows may not be visible.',
      'Performance and Core Web Vitals were not measured. Broken links were not verified.',
      'A missing feature signal means it was not detected in the inspected HTML, not that the business never offers it.',
    ],
  };
}
