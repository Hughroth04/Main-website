#!/usr/bin/env node
/**
 * Blog Build Script
 * 
 * Generates static HTML from Markdown blog post files.
 * Run: node scripts/build-blog.mjs
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'fs';
import { join, basename } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

const CONTENT_DIR = join(ROOT, 'content', 'blog');
const OUTPUT_DIR = join(ROOT, 'blog');
const SITEMAP_PATH = join(ROOT, 'sitemap.xml');
const SITE_URL = 'https://hughroth.com';

// Parse front matter from markdown file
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

// Get slug from filename or front matter
function getSlug(filename, meta) {
  if (meta.slug) return meta.slug;
  const name = basename(filename, '.md');
  return name.replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

// Format date for display (DECEMBER 13, 2026 style)
function formatDateUppercase(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  }).toUpperCase();
}

// Format date for display (December 13, 2026 style)
function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  });
}

// Generate navigation HTML
function getNavHtml(currentPage = '') {
  return `
    <button class="hamburger" id="hamburger" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="nav">
        <span></span>
        <span></span>
        <span></span>
    </button>

    <nav class="nav" id="nav">
        <a href="/index.html">Home</a>
        <a href="/about.html">About</a>
        <a href="/youtube.html">Sermons</a>
        <a href="/southcentralobp.html">Outreach Bible Project</a>
        <a href="/newsletters/">Newsletters</a>
        <a href="/blog/">Blog</a>
        <a href="/invite.html" data-track="invite_hugh">Invite Hugh</a>
        <a href="/index.html#contact">Contact</a>
        <a href="https://alvinmbc.com/give/obp" target="_blank" rel="noopener noreferrer">Giving</a>
    </nav>`;
}

// Generate footer HTML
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
                <a href="/newsletters/" class="footer-newsletter-link" data-track="newsletter_archive">Browse all newsletters &rarr;</a>
            </div>
            <ul class="footer-links">
                <li><a href="/index.html">Home</a></li>
                <li><a href="/about.html">About</a></li>
                <li><a href="/youtube.html">Sermons</a></li>
                <li><a href="/southcentralobp.html">Outreach Bible Project</a></li>
                <li><a href="/newsletters/">Newsletters</a></li>
                <li><a href="/blog/">Blog</a></li>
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

// Generate newsletter signup section
function getNewsletterSignupHtml() {
  return `
    <section class="newsletter-signup-section" data-scroll-fade>
        <div class="newsletter-signup-inner">
            <h2>Receive Testimonies, Devotionals &amp; Prayer Requests</h2>
            <p>A short update every other month: what God is doing on the streets, how to pray, and where we're headed next. No spam.</p>
            <form class="newsletter-signup-form" action="https://hughroth.us14.list-manage.com/subscribe/post?u=0d195388e607dce3844ecf1b8&amp;id=b76b6737b6&amp;f_id=00f5b3e0f0" method="post" target="_blank" data-newsletter-form>
                <input type="email" name="EMAIL" placeholder="Your email address" required>
                <div aria-hidden="true" style="position: absolute; left: -5000px;"><input type="text" name="b_0d195388e607dce3844ecf1b8_b76b6737b6" tabindex="-1" value=""></div>
                <button type="submit">Subscribe</button>
            </form>
        </div>
    </section>`;
}

// Parse scripture block (:::scripture ... :::)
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

// Parse outline block (:::outline ... :::)
function parseOutlineBlock(content) {
  const items = content.trim().split('\n').filter(l => l.trim().startsWith('-'));
  const listItems = items.map(item => {
    let text = item.replace(/^-\s*/, '');
    text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    return `<li>${text}</li>`;
  }).join('\n');
  
  return `<ul class="blog-outline">\n${listItems}\n</ul>`;
}

// Parse markdown to HTML for blog posts
function parseMarkdown(md) {
  // Mark positions of special blocks with placeholders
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

  // Process paragraphs with text-indent for body text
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
  
  // Restore scripture blocks
  scriptureBlocks.forEach((block, i) => {
    result = result.replace(`__SCRIPTURE_BLOCK_${i}__`, block);
  });
  
  // Restore outline blocks
  outlineBlocks.forEach((block, i) => {
    result = result.replace(`__OUTLINE_BLOCK_${i}__`, block);
  });

  return result;
}

// Generate a single blog post HTML
function generatePostHtml(post) {
  const description = post.meta.subtitle || post.meta.title;

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${post.meta.title} | Hugh Roth Blog</title>
    <meta name="description" content="${description}">
    <meta property="og:title" content="${post.meta.title} | Hugh Roth Blog">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="https://hughroth.com/img/logo1.png">
    <meta property="og:url" content="https://hughroth.com/blog/${post.slug}.html">
    <meta property="og:type" content="article">
    <meta name="twitter:card" content="summary_large_image">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=37">
</head>
<body>
    ${getNavHtml('blog')}

    <article class="blog-post" data-scroll-fade>
        <header class="blog-post-header">
            <p class="blog-post-date">${formatDateUppercase(post.meta.date)}</p>
            <h1 class="blog-post-title">${post.meta.title}</h1>
            ${post.meta.subtitle ? `<p class="blog-post-subtitle">${post.meta.subtitle}</p>` : ''}
        </header>

        <div class="blog-post-content">
            ${parseMarkdown(post.body)}
        </div>

        <nav class="blog-nav" aria-label="Blog navigation">
            <a href="/blog/" class="blog-nav-back">&larr; All Blog Posts</a>
        </nav>
    </article>

    ${getNewsletterSignupHtml()}
    ${getFooterHtml()}

    <script src="/scripts/nav.js"></script>
    <script src="/scripts/track.js"></script>
    <script src="/scripts/newsletter-subscribe.js"></script>
    <script src="/scripts/scroll-fade.js?v=1"></script>
</body>
</html>`;
}

// Generate blog index page HTML
function generateIndexHtml(posts) {
  const postCards = posts.map(post => {
    const excerpt = post.meta.subtitle || '';
    
    return `
            <article class="blog-card">
                <a href="/blog/${post.slug}.html" class="blog-card-link" data-track="blog_card">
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
    <title>Blog | Hugh Roth - South Central OBP</title>
    <meta name="description" content="Thoughts, devotionals, and reflections from Hugh Roth on sharing the Gospel and walking with Christ.">
    <meta property="og:title" content="Blog | Hugh Roth">
    <meta property="og:description" content="Thoughts, devotionals, and reflections on sharing the Gospel and walking with Christ.">
    <meta property="og:image" content="https://hughroth.com/img/logo1.png">
    <meta property="og:url" content="https://hughroth.com/blog/">
    <meta property="og:type" content="website">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=37">
</head>
<body>
    ${getNavHtml('blog')}

    <section class="blog-index" data-scroll-fade>
        <header class="blog-index-header">
            <h1 class="blog-index-title">Blog</h1>
            <p class="blog-index-subtitle">Thoughts, devotionals, and reflections</p>
        </header>

        <div class="blog-list">
${postCards}
        </div>
    </section>

    ${getNewsletterSignupHtml()}
    ${getFooterHtml()}

    <script src="/scripts/nav.js"></script>
    <script src="/scripts/track.js"></script>
    <script src="/scripts/newsletter-subscribe.js"></script>
    <script src="/scripts/scroll-fade.js?v=1"></script>
</body>
</html>`;
}

// Update sitemap.xml
function updateSitemap(posts) {
  let sitemap = readFileSync(SITEMAP_PATH, 'utf8');
  
  // Remove existing blog entries
  sitemap = sitemap.replace(/<url>\s*<loc>https:\/\/hughroth\.com\/blog[^<]*<\/loc>[\s\S]*?<\/url>\n?/g, '');
  
  // Build new blog entries
  const blogEntries = [
    `  <url>\n    <loc>https://hughroth.com/blog/</loc>\n    <priority>0.8</priority>\n  </url>`
  ];
  
  posts.forEach(post => {
    blogEntries.push(
      `  <url>\n    <loc>https://hughroth.com/blog/${post.slug}.html</loc>\n    <priority>0.6</priority>\n  </url>`
    );
  });
  
  // Insert before closing tag
  sitemap = sitemap.replace('</urlset>', blogEntries.join('\n') + '\n</urlset>');
  
  writeFileSync(SITEMAP_PATH, sitemap);
  console.log('Updated sitemap.xml');
}

// Main build function
async function build() {
  console.log('Building blog...\n');

  // Ensure output directory exists
  if (!existsSync(OUTPUT_DIR)) {
    mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Check content directory exists
  if (!existsSync(CONTENT_DIR)) {
    console.log('No content/blog directory found. Creating it...');
    mkdirSync(CONTENT_DIR, { recursive: true });
    console.log('Add markdown files to content/blog/ and run again.');
    return;
  }

  // Read all markdown files
  const files = readdirSync(CONTENT_DIR).filter(f => f.endsWith('.md'));
  
  if (files.length === 0) {
    console.log('No markdown files found in content/blog/');
    return;
  }

  // Parse all posts
  const posts = files.map(file => {
    const content = readFileSync(join(CONTENT_DIR, file), 'utf8');
    const { meta, body } = parseFrontMatter(content);
    const slug = getSlug(file, meta);
    return { file, slug, meta, body };
  });

  // Sort by date (newest first)
  posts.sort((a, b) => new Date(b.meta.date) - new Date(a.meta.date));

  // Generate individual post pages
  posts.forEach(post => {
    const html = generatePostHtml(post);
    const outputPath = join(OUTPUT_DIR, `${post.slug}.html`);
    writeFileSync(outputPath, html);
    console.log(`Generated: blog/${post.slug}.html`);
  });

  // Generate index page
  const indexHtml = generateIndexHtml(posts);
  writeFileSync(join(OUTPUT_DIR, 'index.html'), indexHtml);
  console.log('Generated: blog/index.html');

  // Update sitemap
  updateSitemap(posts);

  console.log(`\nBuild complete! Generated ${posts.length} blog post(s).`);
}

build().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
