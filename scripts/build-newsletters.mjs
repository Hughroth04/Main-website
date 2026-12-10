#!/usr/bin/env node
/**
 * Newsletter Build Script
 * 
 * Generates static HTML from Markdown newsletter files.
 * Run: node scripts/build-newsletters.mjs
 * 
 * Dependencies: marked (npm install marked)
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'fs';
import { join, basename } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

const CONTENT_DIR = join(ROOT, 'content', 'newsletters');
const OUTPUT_DIR = join(ROOT, 'newsletters');
const SITEMAP_PATH = join(ROOT, 'sitemap.xml');

// Parse a single image with optional title for caption
// Format: ![alt](url "title") or ![alt](url)
function parseImage(imgMatch) {
  const match = imgMatch.match(/!\[([^\]]*)\]\(([^)"]+)(?:\s+"([^"]*)")?\)/);
  if (!match) return imgMatch;
  
  const alt = match[1] || '';
  const src = match[2];
  const title = match[3] || '';
  const caption = title || alt;
  
  return `<figure class="newsletter-figure">
    <img src="${src}" alt="${alt}" loading="lazy" class="newsletter-img">
    ${caption ? `<figcaption>${caption}</figcaption>` : ''}
  </figure>`;
}

// Render images as 2-up gallery rows
// All photos display 2 side-by-side; odd/single photos render at half-width centered
function renderImageGallery(images) {
  if (images.length === 0) return '';
  
  const rows = [];
  for (let i = 0; i < images.length; i += 2) {
    const pair = images.slice(i, i + 2);
    const isSingle = pair.length === 1;
    const imgHtml = pair.map(img => 
      `<figure class="gallery-item"><img src="${img.src}" alt="${img.alt}" loading="lazy" class="newsletter-img">${img.caption ? `<figcaption>${img.caption}</figcaption>` : ''}</figure>`
    ).join('');
    const className = isSingle ? 'newsletter-gallery newsletter-gallery-single' : 'newsletter-gallery';
    rows.push(`<div class="${className}">${imgHtml}</div>`);
  }
  
  return rows.join('\n');
}

// Parse gallery block (:::gallery ... :::)
// Captions only show if explicitly provided via title syntax
function parseGallery(content) {
  const images = [];
  const imgRegex = /!\[([^\]]*)\]\(([^)"]+)(?:\s+"([^"]*)")?\)/g;
  let match;
  
  while ((match = imgRegex.exec(content)) !== null) {
    const alt = match[1] || '';
    const src = match[2];
    const title = match[3] || '';
    images.push({ src, alt, caption: title });
  }
  
  return renderImageGallery(images);
}

// Auto-group consecutive images into 2-up rows
function autoGroupImages(md) {
  const imgRegex = /!\[([^\]]*)\]\(([^)"]+)(?:\s+"([^"]*)")?\)/g;
  const lines = md.split('\n');
  const result = [];
  let imageBuffer = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    
    // Check if line is just an image (possibly with whitespace)
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)"]+)(?:\s+"([^"]*)")?\)$/);
    
    if (imgMatch) {
      imageBuffer.push({
        src: imgMatch[2],
        alt: imgMatch[1] || '',
        caption: imgMatch[3] || ''
      });
    } else {
      // Flush image buffer if we have images
      if (imageBuffer.length > 0) {
        result.push(renderImageGallery(imageBuffer));
        imageBuffer = [];
      }
      result.push(line);
    }
  }
  
  // Flush remaining images
  if (imageBuffer.length > 0) {
    result.push(renderImageGallery(imageBuffer));
  }
  
  return result.join('\n');
}

// Parse YouTube embed
// Format: {{youtube:VIDEO_ID}} or {{youtube:https://youtube.com/watch?v=VIDEO_ID}}
function parseYouTube(md) {
  return md.replace(/\{\{youtube:([^}]+)\}\}/g, (match, idOrUrl) => {
    let videoId = idOrUrl.trim();
    // Extract ID from URL if needed
    if (videoId.includes('youtube.com') || videoId.includes('youtu.be')) {
      const urlMatch = videoId.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      if (urlMatch) videoId = urlMatch[1];
    }
    return `<div class="newsletter-video">
      <iframe src="https://www.youtube.com/embed/${videoId}?rel=0" 
        title="YouTube video" 
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowfullscreen></iframe>
    </div>`;
  });
}

// Simple markdown parser - handles common markdown patterns
function parseMarkdown(md) {
  // First, process explicit gallery blocks (:::gallery ... :::)
  md = md.replace(/:::gallery\n([\s\S]*?):::/g, (match, content) => parseGallery(content));
  
  // Process YouTube embeds
  md = parseYouTube(md);
  
  // Auto-group consecutive images into 2-up rows
  md = autoGroupImages(md);
  
  let html = md
    // Escape HTML entities first (but not in already-processed HTML)
    .replace(/&(?![a-zA-Z]+;|#\d+;)/g, '&amp;')
    // Horizontal rules
    .replace(/^---+$/gm, '<hr>')
    // Headers
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    // Bold and italic
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Links (but not images)
    .replace(/(?<!!)\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Process unordered lists
  html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');

  // Process paragraphs (lines not starting with HTML tags)
  const lines = html.split('\n');
  const processed = [];
  let inParagraph = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Check if line starts with or is an HTML block element
    const isBlockStart = /^<(h[1-6]|ul|li|hr|figure|blockquote|div|iframe|section)/.test(line);
    const isBlockEnd = /^<\/(h[1-6]|ul|li|figure|blockquote|div|section)>/.test(line);
    const isHr = line === '<hr>';
    const isEmpty = line === '';
    // Also check if line contains a complete block element
    const isCompleteBlock = /^<div[^>]*>.*<\/div>$/.test(line) || /^<figure[^>]*>.*<\/figure>$/.test(line);
    
    const isTag = isBlockStart || isBlockEnd || isHr || isEmpty || isCompleteBlock;

    if (isTag) {
      if (inParagraph) {
        processed.push('</p>');
        inParagraph = false;
      }
      if (line) processed.push(line);
    } else {
      if (!inParagraph) {
        processed.push('<p>');
        inParagraph = true;
      }
      processed.push(line);
    }
  }
  if (inParagraph) processed.push('</p>');

  return processed.join('\n').replace(/<p>\s*<\/p>/g, '');
}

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
      // Remove quotes
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      meta[key] = value;
    }
  });

  return { meta, body };
}

// Get slug from filename (e.g., "2026-10-september-october.md" -> "september-october")
function getSlug(filename) {
  const name = basename(filename, '.md');
  // Remove date prefix if present (YYYY-MM-DD-)
  return name.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/^\d{4}-\d{2}-/, '');
}

// Format date for display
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
                <form class="footer-newsletter-form" action="https://hughroth.us14.list-manage.com/subscribe/post?u=0d195388e607dce3844ecf1b8&amp;id=b76b6737b6&amp;f_id=00f5b3e0f0" method="post" target="_blank">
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

// Generate newsletter signup section for post pages
function getNewsletterSignupHtml() {
  return `
    <section class="newsletter-signup-section">
        <div class="newsletter-signup-inner">
            <h2>Receive Testimonies, Devotionals &amp; Prayer Requests</h2>
            <p>A short update every other month: what God is doing on the streets, how to pray, and where we're headed next. No spam.</p>
            <form class="newsletter-signup-form" action="https://hughroth.us14.list-manage.com/subscribe/post?u=0d195388e607dce3844ecf1b8&amp;id=b76b6737b6&amp;f_id=00f5b3e0f0" method="post" target="_blank">
                <input type="email" name="EMAIL" placeholder="Your email address" required>
                <div aria-hidden="true" style="position: absolute; left: -5000px;"><input type="text" name="b_0d195388e607dce3844ecf1b8_b76b6737b6" tabindex="-1" value=""></div>
                <button type="submit">Subscribe</button>
            </form>
        </div>
    </section>`;
}

// Generate a single newsletter post HTML
function generatePostHtml(post, prevPost, nextPost) {
  const description = post.meta.excerpt || post.meta.title;
  const coverImage = post.meta.cover || '/img/logo1.png';

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${post.meta.title} | Hugh Roth Newsletter</title>
    <meta name="description" content="${description}">
    <meta property="og:title" content="${post.meta.title} | Hugh Roth Newsletter">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="https://hughroth.com${coverImage}">
    <meta property="og:url" content="https://hughroth.com/newsletters/${post.slug}.html">
    <meta property="og:type" content="article">
    <meta name="twitter:card" content="summary_large_image">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=32">
</head>
<body>
    ${getNavHtml('newsletter')}

    <article class="newsletter-post">
        <header class="newsletter-header">
            <div class="newsletter-header-inner">
                <p class="newsletter-date">${formatDate(post.meta.date)}</p>
                <h1 class="newsletter-title">${post.meta.title}</h1>
            </div>
        </header>

        <div class="newsletter-content">
            ${parseMarkdown(post.body)}
        </div>

        <nav class="newsletter-nav" aria-label="Newsletter navigation">
            ${prevPost ? `<a href="/newsletters/${prevPost.slug}.html" class="newsletter-nav-link newsletter-nav-prev" data-track="newsletter_prev">
                <span class="newsletter-nav-label">&larr; Previous</span>
                <span class="newsletter-nav-title">${prevPost.meta.title}</span>
            </a>` : '<span class="newsletter-nav-link newsletter-nav-prev newsletter-nav-disabled"></span>'}
            ${nextPost ? `<a href="/newsletters/${nextPost.slug}.html" class="newsletter-nav-link newsletter-nav-next" data-track="newsletter_next">
                <span class="newsletter-nav-label">Next &rarr;</span>
                <span class="newsletter-nav-title">${nextPost.meta.title}</span>
            </a>` : '<span class="newsletter-nav-link newsletter-nav-next newsletter-nav-disabled"></span>'}
        </nav>
    </article>

    ${getNewsletterSignupHtml()}
    ${getFooterHtml()}

    <script src="/scripts/nav.js"></script>
    <script src="/scripts/track.js"></script>
</body>
</html>`;
}

// Generate newsletter index page HTML
function generateIndexHtml(posts) {
  const postCards = posts.map(post => {
    const excerpt = post.meta.excerpt || '';
    const coverImage = post.meta.cover || '/img/logo1.png';
    
    return `
            <article class="newsletter-card">
                <a href="/newsletters/${post.slug}.html" class="newsletter-card-link" data-track="newsletter_card">
                    <div class="newsletter-card-image">
                        <img src="${coverImage}" alt="" loading="lazy">
                    </div>
                    <div class="newsletter-card-content">
                        <time class="newsletter-card-date" datetime="${post.meta.date}">${formatDate(post.meta.date)}</time>
                        <h2 class="newsletter-card-title">${post.meta.title}</h2>
                        ${excerpt ? `<p class="newsletter-card-excerpt">${excerpt}</p>` : ''}
                    </div>
                </a>
            </article>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Newsletters | Hugh Roth - South Central OBP</title>
    <meta name="description" content="Testimonies, devotionals, prayer requests, and ministry updates from Hugh Roth and the South-Central Outreach Bible Project.">
    <meta property="og:title" content="Newsletters | Hugh Roth">
    <meta property="og:description" content="Ministry updates, testimonies, and prayer requests from the South-Central Outreach Bible Project.">
    <meta property="og:image" content="https://hughroth.com/img/logo1.png">
    <meta property="og:url" content="https://hughroth.com/newsletters/">
    <meta property="og:type" content="website">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=32">
</head>
<body>
    ${getNavHtml('newsletters')}

    <section class="newsletter-index">
        <header class="newsletter-index-header">
            <h1 class="newsletter-index-title">Newsletters</h1>
            <p class="newsletter-index-subtitle">Testimonies, devotionals, and ministry updates</p>
        </header>

        <div class="newsletter-list">
${postCards}
        </div>
    </section>

    ${getNewsletterSignupHtml()}
    ${getFooterHtml()}

    <script src="/scripts/nav.js"></script>
    <script src="/scripts/track.js"></script>
</body>
</html>`;
}

// Update sitemap.xml
function updateSitemap(posts) {
  let sitemap = readFileSync(SITEMAP_PATH, 'utf8');
  
  // Remove existing newsletter entries
  sitemap = sitemap.replace(/<url>\s*<loc>https:\/\/hughroth\.com\/newsletters[^<]*<\/loc>[\s\S]*?<\/url>\n?/g, '');
  
  // Build new newsletter entries
  const newsletterEntries = [
    `  <url>\n    <loc>https://hughroth.com/newsletters/</loc>\n    <priority>0.8</priority>\n  </url>`
  ];
  
  posts.forEach(post => {
    newsletterEntries.push(
      `  <url>\n    <loc>https://hughroth.com/newsletters/${post.slug}.html</loc>\n    <priority>0.6</priority>\n  </url>`
    );
  });
  
  // Insert before closing tag
  sitemap = sitemap.replace('</urlset>', newsletterEntries.join('\n') + '\n</urlset>');
  
  writeFileSync(SITEMAP_PATH, sitemap);
  console.log('Updated sitemap.xml');
}

// Main build function
function build() {
  console.log('Building newsletters...\n');

  // Ensure output directory exists
  if (!existsSync(OUTPUT_DIR)) {
    mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Check content directory exists
  if (!existsSync(CONTENT_DIR)) {
    console.log('No content/newsletters directory found. Creating it...');
    mkdirSync(CONTENT_DIR, { recursive: true });
    console.log('Add markdown files to content/newsletters/ and run again.');
    return;
  }

  // Read all markdown files
  const files = readdirSync(CONTENT_DIR).filter(f => f.endsWith('.md'));
  
  if (files.length === 0) {
    console.log('No markdown files found in content/newsletters/');
    return;
  }

  // Parse all posts
  const posts = files.map(file => {
    const content = readFileSync(join(CONTENT_DIR, file), 'utf8');
    const { meta, body } = parseFrontMatter(content);
    const slug = getSlug(file);
    return { file, slug, meta, body };
  });

  // Sort by date (newest first)
  posts.sort((a, b) => new Date(b.meta.date) - new Date(a.meta.date));

  // Generate individual post pages
  posts.forEach((post, index) => {
    const prevPost = posts[index + 1] || null; // Older post
    const nextPost = posts[index - 1] || null; // Newer post
    
    const html = generatePostHtml(post, prevPost, nextPost);
    const outputPath = join(OUTPUT_DIR, `${post.slug}.html`);
    writeFileSync(outputPath, html);
    console.log(`Generated: newsletters/${post.slug}.html`);
  });

  // Generate index page
  const indexHtml = generateIndexHtml(posts);
  writeFileSync(join(OUTPUT_DIR, 'index.html'), indexHtml);
  console.log('Generated: newsletters/index.html');

  // Update sitemap
  updateSitemap(posts);

  console.log(`\nBuild complete! Generated ${posts.length} newsletter(s).`);
}

build();
