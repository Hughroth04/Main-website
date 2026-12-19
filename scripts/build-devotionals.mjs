#!/usr/bin/env node
/**
 * Evangelism Devotionals Build Script
 *
 * Generates static HTML from Markdown devotionals.
 * Run: node scripts/build-devotionals.mjs
 *
 * Index: /devotionals/
 * Posts: /devotionals/<slug>.html
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, rmSync } from 'fs';
import { join, basename } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

const CONTENT_DIR = join(ROOT, 'content', 'devotionals');
const OUTPUT_DIR = join(ROOT, 'devotionals');
const LEGACY_BLOG_DIR = join(ROOT, 'blog');
const SITEMAP_PATH = join(ROOT, 'sitemap.xml');
const REDIRECTS_PATH = join(ROOT, '_redirects');
const SITE_URL = 'https://hughroth.com';

function parseFrontMatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: content };
  }

  const meta = {};
  const frontMatter = match[1];
  const body = match[2];

  frontMatter.split('\n').forEach(line => {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      let value = line.slice(colonIdx + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      meta[key] = value;
    }
  });

  return { meta, body };
}

function getSlug(filename, meta) {
  if (meta.slug) return meta.slug;
  const name = basename(filename, '.md');
  return name.replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

function formatDateUppercase(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).toUpperCase();
}

function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

function getNavHtml() {
  return `
    <button class="hamburger" id="hamburger" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="nav">
        <span></span>
        <span></span>
        <span></span>
    </button>

    <nav class="nav" id="nav">
        <a href="/index.html">Home</a>
        <a href="/about.html">About</a>
        <a href="/library/">Newsletters &amp; Sermons</a>
        <a href="/southcentralobp.html">Outreach Bible Project</a>
        <a href="/invite.html" data-track="invite_hugh">Invite Hugh</a>
        <a href="/index.html#contact">Contact</a>
        <a href="https://alvinmbc.com/give/obp" target="_blank" rel="noopener noreferrer">Giving</a>
    </nav>`;
}

function getFooterHtml() {
  return `
    <footer class="site-footer">
        <div class="footer-content">
            <div class="footer-newsletter">
                <p class="footer-newsletter-heading">Receive Testimonies, Devotionals &amp; Prayer Requests</p>
                <p class="footer-newsletter-subtext">A short update every other month. No spam.</p>
                <form class="footer-newsletter-form" action="https://hughroth.us14.list-manage.com/subscribe/post?u=0d195388e607dce3844ecf1b8&amp;id=b76b6737b6&amp;f_id=00f5b3e0f0" method="post" target="_blank" data-newsletter-form>
                    <input type="email" name="EMAIL" placeholder="Your email" required>
                    <div aria-hidden="true" style="position: absolute; left: -5000px;"><input type="text" name="b_0d195388e607dce3844ecf1b8_b76b6737b6" tabindex="-1" value=""></div>
                    <button type="submit">Subscribe</button>
                </form>
                <a href="/library/" class="footer-newsletter-link" data-track="newsletter_archive">Browse Newsletters &amp; Sermons &rarr;</a>
            </div>
            <ul class="footer-links">
                <li><a href="/index.html">Home</a></li>
                <li><a href="/about.html">About</a></li>
                <li><a href="/library/">Newsletters &amp; Sermons</a></li>
                <li><a href="/southcentralobp.html">Outreach Bible Project</a></li>
                <li><a href="/invite.html">Invite Hugh</a></li>
                <li><a href="https://alvinmbc.com/give/obp" target="_blank" rel="noopener noreferrer">Giving</a></li>
            </ul>
            <div class="footer-social">
                <a href="https://www.instagram.com/hughspeaksjesus" target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                    <i class="fab fa-instagram"></i>
                </a>
                <a href="https://www.facebook.com/profile.php?id=100071903762860" target="_blank" rel="noopener noreferrer" aria-label="Facebook">
                    <i class="fab fa-facebook-f"></i>
                </a>
                <a href="https://www.youtube.com/@theoutreachbibleproject" target="_blank" rel="noopener noreferrer" aria-label="YouTube">
                    <i class="fab fa-youtube"></i>
                </a>
            </div>
            <p class="footer-ministry-line">A ministry of Alvin Missionary Baptist Church</p>
            <p class="footer-copyright">&copy; 2026 South Central Outreach Bible Project</p>
        </div>
    </footer>`;
}

function parseScriptureBlock(content) {
  const lines = content.trim().split('\n');
  const refLine = lines.pop().trim();
  const ref = refLine.startsWith('—') ? refLine : `— ${refLine}`;

  const paragraphs = [];
  let currentPara = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '…' || trimmed === '...') {
      if (currentPara) {
        paragraphs.push(`<p>${currentPara}</p>`);
        currentPara = '';
      }
      paragraphs.push('<p class="gap">…</p>');
    } else if (trimmed) {
      if (currentPara) currentPara += ' ';
      currentPara += trimmed;
    } else if (currentPara) {
      paragraphs.push(`<p>${currentPara}</p>`);
      currentPara = '';
    }
  }
  if (currentPara) {
    paragraphs.push(`<p>${currentPara}</p>`);
  }

  return `<blockquote class="blog-scripture">
${paragraphs.join('\n')}
<cite class="ref">${ref}</cite>
</blockquote>`;
}

function parseOutlineBlock(content) {
  const items = content.trim().split('\n').filter(l => l.trim().startsWith('-'));
  const listItems = items.map(item => {
    let text = item.replace(/^-\s*/, '');
    text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    return `<li>${text}</li>`;
  }).join('\n');

  return `<ul class="blog-outline">\n${listItems}\n</ul>`;
}

function parseMarkdown(md) {
  const scriptureBlocks = [];
  const outlineBlocks = [];

  md = md.replace(/:::scripture\n([\s\S]*?):::/g, (match, content) => {
    const placeholder = `__SCRIPTURE_BLOCK_${scriptureBlocks.length}__`;
    scriptureBlocks.push(parseScriptureBlock(content));
    return placeholder;
  });

  md = md.replace(/:::outline\n([\s\S]*?):::/g, (match, content) => {
    const placeholder = `__OUTLINE_BLOCK_${outlineBlocks.length}__`;
    outlineBlocks.push(parseOutlineBlock(content));
    return placeholder;
  });

  let html = md
    .replace(/&(?![a-zA-Z]+;|#\d+;)/g, '&amp;')
    .replace(/^---+$/gm, '<hr>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/(?<!!)\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  const lines = html.split('\n');
  const processed = [];
  let inParagraph = false;
  let currentParagraphLines = [];

  function flushParagraph() {
    if (currentParagraphLines.length > 0) {
      processed.push('<p class="blog-body-text">' + currentParagraphLines.join(' ') + '</p>');
      currentParagraphLines = [];
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const isPlaceholder = /^__(?:SCRIPTURE|OUTLINE)_BLOCK_\d+__$/.test(line);
    const isBlockStart = /^<(h[1-6]|ul|li|hr|figure|blockquote|div|section|table)/.test(line);
    const isBlockEnd = /^<\/(h[1-6]|ul|li|figure|blockquote|div|section|table)>/.test(line);
    const isHr = line === '<hr>';
    const isEmpty = line === '';
    const isTag = isPlaceholder || isBlockStart || isBlockEnd || isHr || isEmpty;

    if (isTag) {
      flushParagraph();
      inParagraph = false;
      if (line) processed.push(line);
    } else {
      if (!inParagraph) {
        inParagraph = true;
        currentParagraphLines = [line];
      } else {
        currentParagraphLines.push(line);
      }
    }
  }

  flushParagraph();

  let result = processed.join('\n').replace(/<p[^>]*>\s*<\/p>/g, '');

  scriptureBlocks.forEach((block, i) => {
    result = result.replace(`__SCRIPTURE_BLOCK_${i}__`, block);
  });

  outlineBlocks.forEach((block, i) => {
    result = result.replace(`__OUTLINE_BLOCK_${i}__`, block);
  });

  return result;
}

/** Absolute share image URL: featured/card photo, logo fallback. Prefer JPEG/PNG for crawlers. */
function resolveShareImageUrl(imagePath) {
  if (!imagePath) {
    return 'https://hughroth.com/img/logo1.png';
  }
  if (/^https?:\/\//i.test(imagePath)) {
    return imagePath.replace(/\.webp$/i, '.jpg');
  }
  let path = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  // Social crawlers (Facebook etc.) prefer JPEG/PNG over WebP
  path = path.replace(/\.webp$/i, '.jpg');
  return `https://hughroth.com${path}`;
}

function generatePostHtml(post) {
  const description = post.meta.subtitle || post.meta.title;
  const shareImage = resolveShareImageUrl(post.meta.cardImage);

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${post.meta.title} | Evangelism Devotionals</title>
    <meta name="description" content="${description}">
    <meta property="og:title" content="${post.meta.title} | Evangelism Devotionals">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${shareImage}">
    <meta property="og:url" content="https://hughroth.com/devotionals/${post.slug}.html">
    <meta property="og:type" content="article">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${shareImage}">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=47">
</head>
<body>
    ${getNavHtml()}

    <article class="blog-post" data-scroll-fade>
        <header class="blog-post-header">
            <p class="blog-post-date">${formatDateUppercase(post.meta.date)}</p>
            <h1 class="blog-post-title">${post.meta.title}</h1>
            ${post.meta.subtitle ? `<p class="blog-post-subtitle">${post.meta.subtitle}</p>` : ''}
        </header>

        <div class="blog-post-content">
            ${parseMarkdown(post.body)}
        </div>

        <nav class="blog-nav" aria-label="Devotional navigation">
            <a href="/library/" class="blog-nav-back">&larr; Back to Library</a>
        </nav>
    </article>

    ${getFooterHtml()}

    <script src="/scripts/nav.js"></script>
    <script src="/scripts/track.js"></script>
    <script src="/scripts/newsletter-subscribe.js"></script>
    <script src="/scripts/scroll-fade.js?v=1"></script>
</body>
</html>`;
}

function generateIndexHtml(posts) {
  const cards = posts.map(post => {
    const excerpt = post.meta.subtitle || post.meta.excerpt || '';
    const cardImage = post.meta.cardImage || '';
    const hasImage = Boolean(cardImage);
    const media = hasImage
      ? `\n                <div class="blog-card-media" style="background-image: url('${cardImage}');" aria-hidden="true"></div>`
      : '';
    return `
            <article class="blog-card${hasImage ? ' blog-card--has-image' : ''}">${media}
                <a href="/devotionals/${post.slug}.html" class="blog-card-link" data-track="devotional_card">
                    <time class="blog-card-date" datetime="${post.meta.date}">${formatDate(post.meta.date)}</time>
                    <h2 class="blog-card-title">${post.meta.title}</h2>
                    ${excerpt ? `<p class="blog-card-excerpt">${excerpt}</p>` : ''}
                </a>
            </article>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Devotionals | Hugh Roth - South Central OBP</title>
    <meta name="description" content="Evangelism devotionals from Hugh Roth—an encouragement for your Christian walk.">
    <meta property="og:title" content="Devotionals | Hugh Roth">
    <meta property="og:description" content="An encouragement for your Christian walk from Hugh Roth and the South-Central Outreach Bible Project.">
    <meta property="og:image" content="https://hughroth.com/img/logo1.png">
    <meta property="og:url" content="https://hughroth.com/devotionals/">
    <meta property="og:type" content="website">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=47">
</head>
<body>
    ${getNavHtml()}

    <section class="newsletter-index" data-scroll-fade>
        <header class="newsletter-index-header">
            <nav class="section-back-nav" aria-label="Back to library">
                <a href="/library/" class="section-back-link">&larr; Back to Newsletters &amp; Sermons</a>
            </nav>
            <h1 class="newsletter-index-title">Devotionals</h1>
            <p class="newsletter-index-subtitle">An encouragement for your Christian walk</p>
        </header>

        <div class="blog-list">
${cards || '            <p class="evangelism-empty">Devotionals coming soon.</p>'}
        </div>
    </section>

    ${getFooterHtml()}

    <script src="/scripts/nav.js"></script>
    <script src="/scripts/track.js"></script>
    <script src="/scripts/newsletter-subscribe.js"></script>
    <script src="/scripts/scroll-fade.js?v=1"></script>
</body>
</html>`;
}

function updateSitemap(posts) {
  let sitemap = readFileSync(SITEMAP_PATH, 'utf8');

  // Remove old blog + devotionals entries (tolerant of odd whitespace)
  sitemap = sitemap.replace(/\s*<url>\s*<loc>https:\/\/hughroth\.com\/(?:blog|devotionals)[^<]*<\/loc>[\s\S]*?<\/url>/g, '');
  // Ensure library hub is present
  sitemap = sitemap.replace(/\s*<url>\s*<loc>https:\/\/hughroth\.com\/library\/?<\/loc>[\s\S]*?<\/url>/g, '');
  sitemap = sitemap.replace(/\n{3,}/g, '\n\n');

  const entries = [
    `  <url>\n    <loc>https://hughroth.com/library/</loc>\n    <priority>0.8</priority>\n  </url>`,
    `  <url>\n    <loc>https://hughroth.com/devotionals/</loc>\n    <priority>0.8</priority>\n  </url>`,
    ...posts.map(post =>
      `  <url>\n    <loc>https://hughroth.com/devotionals/${post.slug}.html</loc>\n    <priority>0.6</priority>\n  </url>`
    )
  ].join('\n');

  if (!sitemap.trimEnd().endsWith('</urlset>')) {
    throw new Error('sitemap.xml missing </urlset>');
  }

  sitemap = sitemap.replace(/\s*<\/urlset>\s*$/, `\n${entries}\n</urlset>\n`);
  writeFileSync(SITEMAP_PATH, sitemap);
  console.log('Updated sitemap.xml (library + devotionals)');
}

function getPreviousSlugs(meta) {
  if (!meta.previousSlugs) return [];
  return String(meta.previousSlugs)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

function updateRedirects(posts) {
  const previousSlugSet = new Set();
  posts.forEach(post => {
    getPreviousSlugs(post.meta).forEach(slug => previousSlugSet.add(slug));
  });

  let content = '';
  if (existsSync(REDIRECTS_PATH)) {
    content = readFileSync(REDIRECTS_PATH, 'utf8');
    content = content
      .replace(/^\/blog\/.*$/gm, '')
      .replace(/^\/blog\s+.*$/gm, '')
      .trim();
  }

  const redirects = [
    '/blog /devotionals/ 302',
    '/blog/ /devotionals/ 302',
    '/blog/index.html /devotionals/ 302'
  ];

  posts.forEach(post => {
    redirects.push(`/blog/${post.slug}.html /devotionals/${post.slug}.html 301`);

    getPreviousSlugs(post.meta).forEach(oldSlug => {
      redirects.push(`/blog/${oldSlug}.html /devotionals/${post.slug}.html 301`);
      redirects.push(`/devotionals/${oldSlug} /devotionals/${post.slug}.html 301`);
      redirects.push(`/devotionals/${oldSlug}.html /devotionals/${post.slug}.html 301`);
    });
  });

  const latestLine = content.match(/^\/newsletters\/latest\s+.*$/m);
  const otherLines = content
    .split('\n')
    .map(l => l.trim())
    .filter(l => {
      if (!l) return false;
      if (l.startsWith('/blog')) return false;
      if (l.startsWith('/newsletters/latest')) return false;
      // Drop prior redirects for previousSlugs; they are regenerated above
      const devotionalsMatch = l.match(/^\/devotionals\/([^\s.]+)(?:\.html)?\s+/);
      if (devotionalsMatch && previousSlugSet.has(devotionalsMatch[1])) return false;
      return true;
    });

  const lines = [];
  if (latestLine) lines.push(latestLine[0]);
  otherLines.forEach(l => lines.push(l));
  redirects.forEach(r => lines.push(r));

  writeFileSync(REDIRECTS_PATH, lines.join('\n') + '\n');
  console.log('Updated _redirects for /blog → /devotionals/ (+ previous slug redirects)');
}

function loadPosts() {
  if (!existsSync(CONTENT_DIR)) {
    mkdirSync(CONTENT_DIR, { recursive: true });
    return [];
  }

  const files = readdirSync(CONTENT_DIR).filter(f => f.endsWith('.md'));
  const posts = files.map(file => {
    const content = readFileSync(join(CONTENT_DIR, file), 'utf8');
    const { meta, body } = parseFrontMatter(content);
    const slug = getSlug(file, meta);
    return { file, slug, meta, body };
  });

  posts.sort((a, b) => new Date(b.meta.date) - new Date(a.meta.date));
  return posts;
}

async function build() {
  console.log('Building devotionals...\n');

  if (!existsSync(OUTPUT_DIR)) {
    mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  const posts = loadPosts();
  if (posts.length === 0) {
    console.log('No markdown files found in content/devotionals/');
    return [];
  }

  const activeSlugs = new Set(posts.map(post => post.slug));

  posts.forEach(post => {
    const html = generatePostHtml(post);
    writeFileSync(join(OUTPUT_DIR, `${post.slug}.html`), html);
    console.log(`Generated: devotionals/${post.slug}.html`);
  });

  // Remove generated HTML for previous slugs so old files don't linger
  posts.forEach(post => {
    getPreviousSlugs(post.meta).forEach(oldSlug => {
      const oldPath = join(OUTPUT_DIR, `${oldSlug}.html`);
      if (existsSync(oldPath) && !activeSlugs.has(oldSlug)) {
        rmSync(oldPath, { force: true });
        console.log(`Removed stale: devotionals/${oldSlug}.html`);
      }
    });
  });

  const indexHtml = generateIndexHtml(posts);
  writeFileSync(join(OUTPUT_DIR, 'index.html'), indexHtml);
  console.log('Generated: devotionals/index.html');

  // Remove legacy standalone blog index if present
  if (existsSync(LEGACY_BLOG_DIR)) {
    rmSync(LEGACY_BLOG_DIR, { recursive: true, force: true });
    console.log('Removed legacy /blog/ directory');
  }

  updateSitemap(posts);
  updateRedirects(posts);

  console.log(`\nBuild complete! Generated ${posts.length} devotional(s).`);
  return posts;
}

build().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
