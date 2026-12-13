#!/usr/bin/env node
/**
 * Newsletter Build Script
 * 
 * Generates static HTML from Markdown newsletter files.
 * Run: node scripts/build-newsletters.mjs
 * 
 * Dependencies: sharp (npm install sharp)
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync } from 'fs';
import { join, basename, dirname as pathDirname, extname } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

const CONTENT_DIR = join(ROOT, 'content', 'newsletters');
const OUTPUT_DIR = join(ROOT, 'newsletters');
const SITEMAP_PATH = join(ROOT, 'sitemap.xml');
const SITE_URL = 'https://hughroth.com';

// Image optimization settings
const EMAIL_IMAGE_WIDTH = 600;  // 2x for ~290px half-width cell
const EMAIL_IMAGE_QUALITY = 82;
const WEB_IMAGE_WIDTH = 1200;
const WEB_IMAGE_QUALITY = 82;
const EMAIL_LOGO_WIDTH = 360;   // 3x of 120px display

// Track optimized images for reporting
const optimizationStats = { before: 0, after: 0, files: [] };

// Indent marker patterns
const INDENT_MARKERS = {
  indent: /^\{indent\}\s*/,
  noindent: /^\{noindent\}\s*/,
  block: /^\{block\}\s*/,
  block2: /^\{block2\}\s*/,
};

// Parse indent marker from start of text, return { marker, text }
function parseIndentMarker(text) {
  for (const [marker, regex] of Object.entries(INDENT_MARKERS)) {
    if (regex.test(text)) {
      return { marker, text: text.replace(regex, '') };
    }
  }
  return { marker: null, text };
}

// Get inline style for paragraph based on marker and global indent setting
function getParagraphStyle(marker, globalIndent, isFirstAfterHeading = false) {
  // Per-paragraph markers override global setting
  if (marker === 'noindent') return '';
  if (marker === 'indent') return 'text-indent:2em;';
  if (marker === 'block') return 'margin-left:2em;';
  if (marker === 'block2') return 'margin-left:4em;';
  
  // Global indent applies if no marker and not first after heading
  if (globalIndent && !isFirstAfterHeading) {
    return 'text-indent:2em;';
  }
  
  return '';
}

// Convert date to RFC 822 format for RSS
function toRFC822(dateStr) {
  const date = new Date(dateStr);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = days[date.getUTCDay()];
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mon = months[date.getUTCMonth()];
  const yyyy = date.getUTCFullYear();
  return `${day}, ${dd} ${mon} ${yyyy} 00:00:00 +0000`;
}

// Escape XML special characters
function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Make URL absolute
function absoluteUrl(url) {
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return SITE_URL + (url.startsWith('/') ? url : '/' + url);
}

// Convert image path to email-optimized version
function emailImageUrl(url) {
  // Only convert local newsletter images
  if (!url.includes('/img/newsletters/') || url.startsWith('http')) {
    return absoluteUrl(url);
  }
  // /img/newsletters/slug/photo.jpg -> /img/newsletters/slug/email/photo.jpg
  const match = url.match(/^(\/img\/newsletters\/[^/]+)\/([^/]+)$/);
  if (match) {
    return `${SITE_URL}${match[1]}/email/${match[2]}`;
  }
  return absoluteUrl(url);
}

// Optimize a single image for email (600px wide, progressive JPEG, q82)
async function optimizeImageForEmail(srcPath, destPath) {
  try {
    const srcStat = statSync(srcPath);
    optimizationStats.before += srcStat.size;
    
    await sharp(srcPath)
      .rotate() // Apply EXIF orientation
      .resize(EMAIL_IMAGE_WIDTH, null, { withoutEnlargement: true })
      .jpeg({ quality: EMAIL_IMAGE_QUALITY, progressive: true, mozjpeg: true })
      .toFile(destPath);
    
    const destStat = statSync(destPath);
    optimizationStats.after += destStat.size;
    optimizationStats.files.push({
      src: srcPath,
      dest: destPath,
      before: srcStat.size,
      after: destStat.size
    });
  } catch (err) {
    console.error(`  Warning: Could not optimize ${srcPath}: ${err.message}`);
  }
}

// Generate optimized email logo (360px wide, palette-quantized PNG)
async function generateEmailLogo() {
  const srcPath = join(ROOT, 'img', 'logo1.png');
  const destDir = join(ROOT, 'img', 'email');
  const destPath = join(destDir, 'logo.png');
  
  if (!existsSync(srcPath)) {
    console.log('  Warning: logo1.png not found, skipping email logo generation');
    return;
  }
  
  if (!existsSync(destDir)) {
    mkdirSync(destDir, { recursive: true });
  }
  
  try {
    const srcStat = statSync(srcPath);
    
    await sharp(srcPath)
      .resize(EMAIL_LOGO_WIDTH, null, { withoutEnlargement: true })
      .png({ palette: true, quality: 80, compressionLevel: 9 })
      .toFile(destPath);
    
    const destStat = statSync(destPath);
    console.log(`  Generated email logo: ${(srcStat.size / 1024).toFixed(1)}KB -> ${(destStat.size / 1024).toFixed(1)}KB`);
  } catch (err) {
    console.error(`  Warning: Could not generate email logo: ${err.message}`);
  }
}

// Optimize all images for a newsletter slug
async function optimizeNewsletterImages(slug) {
  const srcDir = join(ROOT, 'img', 'newsletters', slug);
  const destDir = join(srcDir, 'email');
  
  if (!existsSync(srcDir)) return;
  
  // Create email subdirectory
  if (!existsSync(destDir)) {
    mkdirSync(destDir, { recursive: true });
  }
  
  const files = readdirSync(srcDir).filter(f => 
    /\.(jpg|jpeg|png|webp)$/i.test(f) && !f.startsWith('.')
  );
  
  for (const file of files) {
    const srcPath = join(srcDir, file);
    // Always output as .jpg for email
    const destName = file.replace(/\.(jpg|jpeg|png|webp)$/i, '.jpg');
    const destPath = join(destDir, destName);
    
    // Only regenerate if source is newer
    if (existsSync(destPath)) {
      const srcMtime = statSync(srcPath).mtimeMs;
      const destMtime = statSync(destPath).mtimeMs;
      if (destMtime >= srcMtime) continue;
    }
    
    await optimizeImageForEmail(srcPath, destPath);
  }
}

// Render images as email-friendly 2-column HTML table (single line to avoid paragraph wrapping)
// Images fill their cells (width:100%), cells are 50% each with small gap, photos never stack
// Uses email-optimized image URLs (600px wide progressive JPEGs)
function renderImageTableForEmail(images) {
  if (images.length === 0) return '';
  
  const imgStyle = 'display:block;width:100%;max-width:100%;height:auto;border-radius:8px;';
  const rows = [];
  for (let i = 0; i < images.length; i += 2) {
    const pair = images.slice(i, i + 2);
    if (pair.length === 2) {
      // Two images side by side, each filling half the width with small gap
      rows.push(`<tr><td style="width:50%;padding:4px;vertical-align:top;"><img src="${emailImageUrl(pair[0].src)}" alt="${escapeXml(pair[0].alt)}" width="100%" style="${imgStyle}"></td><td style="width:50%;padding:4px;vertical-align:top;"><img src="${emailImageUrl(pair[1].src)}" alt="${escapeXml(pair[1].alt)}" width="100%" style="${imgStyle}"></td></tr>`);
    } else {
      // Single/odd image: half-width centered (using nested table to maintain 50% width)
      rows.push(`<tr><td colspan="2" align="center" style="padding:4px;"><table cellpadding="0" cellspacing="0" border="0" width="50%" style="margin:0 auto;"><tr><td><img src="${emailImageUrl(pair[0].src)}" alt="${escapeXml(pair[0].alt)}" width="100%" style="${imgStyle}"></td></tr></table></td></tr>`);
    }
  }
  
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0;">${rows.join('')}</table>`;
}

// Parse gallery block for email (table layout)
function parseGalleryForEmail(content) {
  const images = [];
  const imgRegex = /!\[([^\]]*)\]\(([^)"]+)(?:\s+"([^"]*)")?\)/g;
  let match;
  
  while ((match = imgRegex.exec(content)) !== null) {
    images.push({ src: match[2], alt: match[1] || '' });
  }
  
  return renderImageTableForEmail(images);
}

// Auto-group consecutive images for email (table layout)
function autoGroupImagesForEmail(md) {
  const lines = md.split('\n');
  const result = [];
  let imageBuffer = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)"]+)(?:\s+"([^"]*)")?\)$/);
    
    if (imgMatch) {
      imageBuffer.push({ src: imgMatch[2], alt: imgMatch[1] || '' });
    } else {
      if (imageBuffer.length > 0) {
        result.push(renderImageTableForEmail(imageBuffer));
        imageBuffer = [];
      }
      result.push(line);
    }
  }
  
  if (imageBuffer.length > 0) {
    result.push(renderImageTableForEmail(imageBuffer));
  }
  
  return result.join('\n');
}

// Parse markdown for email/RSS (uses tables for images, absolute URLs)
// Accepts optional globalIndent flag for first-line indentation
function parseMarkdownForEmail(md, globalIndent = false) {
  // Process gallery blocks with table layout
  md = md.replace(/:::gallery\n([\s\S]*?):::/g, (match, content) => parseGalleryForEmail(content));
  
  // Process YouTube embeds as links (can't embed in email)
  md = md.replace(/\{\{youtube:([^}]+)\}\}/g, (match, idOrUrl) => {
    let videoId = idOrUrl.trim();
    if (videoId.includes('youtube.com') || videoId.includes('youtu.be')) {
      const urlMatch = videoId.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      if (urlMatch) videoId = urlMatch[1];
    }
    return `<p><a href="https://www.youtube.com/watch?v=${videoId}">Watch video on YouTube</a></p>`;
  });
  
  // Auto-group consecutive images with table layout
  md = autoGroupImagesForEmail(md);
  
  let html = md
    .replace(/&(?![a-zA-Z]+;|#\d+;)/g, '&amp;')
    .replace(/^---+$/gm, '<hr>')
    // Headers with optional {indent} marker - small bottom margin for ~10px gap to following content
    .replace(/^### \{indent\}\s*(.+)$/gm, '<h3 style="margin:20px 0 6px;line-height:1.1;text-indent:2em;">$1</h3>')
    .replace(/^### (.+)$/gm, '<h3 style="margin:20px 0 6px;line-height:1.1;">$1</h3>')
    .replace(/^## \{indent\}\s*(.+)$/gm, '<h2 style="margin:24px 0 10px;line-height:1.1;text-indent:2em;">$1</h2>')
    .replace(/^## (.+)$/gm, '<h2 style="margin:24px 0 10px;line-height:1.1;">$1</h2>')
    .replace(/^# \{indent\}\s*(.+)$/gm, '<h1 style="margin:32px 0 10px;line-height:1.1;text-indent:2em;">$1</h1>')
    .replace(/^# (.+)$/gm, '<h1 style="margin:32px 0 10px;line-height:1.1;">$1</h1>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/(?<!!)\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');

  // Process lists
  html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');

  // Process paragraphs with indent support (inline styles for email)
  const lines = html.split('\n');
  const processed = [];
  let inParagraph = false;
  let lastWasHeading = false;
  let currentParagraphLines = [];
  let currentMarker = null;

  function flushParagraph() {
    if (currentParagraphLines.length > 0) {
      const indentStyle = getParagraphStyle(currentMarker, globalIndent, lastWasHeading);
      // Email paragraphs: margin:0 0 16px removes browser default top margin
      const baseStyle = 'margin:0 0 16px;';
      const fullStyle = indentStyle ? baseStyle + indentStyle : baseStyle;
      const pTag = `<p style="${fullStyle}">`;
      processed.push(pTag + currentParagraphLines.join('\n') + '</p>');
      currentParagraphLines = [];
      currentMarker = null;
      // Reset lastWasHeading after first paragraph uses it
      lastWasHeading = false;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const isHeading = /^<h[1-6]>/.test(line);
    const isBlockStart = /^<(h[1-6]|ul|li|hr|figure|blockquote|div|table|iframe|section)/.test(line);
    const isBlockEnd = /^<\/(h[1-6]|ul|li|figure|blockquote|div|table|section)>/.test(line);
    const isHr = line === '<hr>';
    const isEmpty = line === '';
    const isCompleteBlock = /^<(div|figure|table)[^>]*>[\s\S]*<\/(div|figure|table)>$/.test(line);
    
    const isTag = isBlockStart || isBlockEnd || isHr || isEmpty || isCompleteBlock;

    if (isTag) {
      flushParagraph();
      inParagraph = false;
      if (line) processed.push(line);
      // Only update lastWasHeading for non-empty lines (don't let blank lines reset it)
      if (!isEmpty) {
        lastWasHeading = isHeading || /^<\/h[1-6]>/.test(line);
      }
    } else {
      // Check for indent marker at start of paragraph
      const { marker, text } = inParagraph ? { marker: null, text: line } : parseIndentMarker(line);
      
      if (!inParagraph) {
        inParagraph = true;
        currentMarker = marker;
        currentParagraphLines = [text];
      } else {
        currentParagraphLines.push(line);
      }
    }
  }
  
  flushParagraph();

  return processed.join('\n').replace(/<p>\s*<\/p>/g, '');
}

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
// parseMarkdown accepts optional globalIndent flag for first-line indentation
function parseMarkdown(md, globalIndent = false) {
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
    // Headers with optional {indent} marker
    .replace(/^### \{indent\}\s*(.+)$/gm, '<h3 style="text-indent:2em;">$1</h3>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## \{indent\}\s*(.+)$/gm, '<h2 style="text-indent:2em;">$1</h2>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# \{indent\}\s*(.+)$/gm, '<h1 style="text-indent:2em;">$1</h1>')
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

  // Process paragraphs with indent support
  const lines = html.split('\n');
  const processed = [];
  let inParagraph = false;
  let lastWasHeading = false;
  let currentParagraphLines = [];
  let currentMarker = null;

  function flushParagraph() {
    if (currentParagraphLines.length > 0) {
      const style = getParagraphStyle(currentMarker, globalIndent, lastWasHeading);
      const pTag = style ? `<p style="${style}">` : '<p>';
      processed.push(pTag + currentParagraphLines.join('\n') + '</p>');
      currentParagraphLines = [];
      currentMarker = null;
      // Reset lastWasHeading after first paragraph uses it
      lastWasHeading = false;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Check if line starts with or is an HTML block element
    const isHeading = /^<h[1-6]>/.test(line);
    const isBlockStart = /^<(h[1-6]|ul|li|hr|figure|blockquote|div|iframe|section)/.test(line);
    const isBlockEnd = /^<\/(h[1-6]|ul|li|figure|blockquote|div|section)>/.test(line);
    const isHr = line === '<hr>';
    const isEmpty = line === '';
    // Also check if line contains a complete block element
    const isCompleteBlock = /^<div[^>]*>.*<\/div>$/.test(line) || /^<figure[^>]*>.*<\/figure>$/.test(line);
    
    const isTag = isBlockStart || isBlockEnd || isHr || isEmpty || isCompleteBlock;

    if (isTag) {
      flushParagraph();
      inParagraph = false;
      if (line) processed.push(line);
      // Only update lastWasHeading for non-empty lines (don't let blank lines reset it)
      if (!isEmpty) {
        lastWasHeading = isHeading || /^<\/h[1-6]>/.test(line);
      }
    } else {
      // Check for indent marker at start of paragraph
      const { marker, text } = inParagraph ? { marker: null, text: line } : parseIndentMarker(line);
      
      if (!inParagraph) {
        inParagraph = true;
        currentMarker = marker;
        currentParagraphLines = [text];
      } else {
        currentParagraphLines.push(line);
      }
    }
  }
  
  flushParagraph();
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
        <a href="/newsletters/">Newsletter</a>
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
                <a href="/newsletters/" class="footer-newsletter-link" data-track="newsletter_archive">Browse Evangelism Newsletter &rarr;</a>
            </div>
            <ul class="footer-links">
                <li><a href="/index.html">Home</a></li>
                <li><a href="/about.html">About</a></li>
                <li><a href="/youtube.html">Sermons</a></li>
                <li><a href="/southcentralobp.html">Outreach Bible Project</a></li>
                <li><a href="/newsletters/">Newsletter</a></li>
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
    <link rel="stylesheet" href="/styles/site.css?v=38">
    <link rel="alternate" type="application/rss+xml" title="Hugh Roth Newsletter RSS Feed" href="/newsletters/feed.xml">
</head>
<body>
    ${getNavHtml('newsletter')}

    <article class="newsletter-post" data-scroll-fade>
        <header class="newsletter-header">
            <div class="newsletter-header-inner">
                <p class="newsletter-date">${formatDate(post.meta.date)}</p>
                <h1 class="newsletter-title">${post.meta.title}</h1>
            </div>
        </header>

        <div class="newsletter-content">
            ${parseMarkdown(post.body, post.meta.indent === 'true' || post.meta.indent === true)}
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
    <script src="/scripts/newsletter-subscribe.js"></script>
    <script src="/scripts/scroll-fade.js?v=1"></script>
</body>
</html>`;
}

// Load evangelism devotionals for the combined index page
function loadDevotionals() {
  const devotionalsDir = join(ROOT, 'content', 'devotionals');
  if (!existsSync(devotionalsDir)) return [];

  const files = readdirSync(devotionalsDir).filter(f => f.endsWith('.md'));
  const posts = files.map(file => {
    const content = readFileSync(join(devotionalsDir, file), 'utf8');
    const { meta } = parseFrontMatter(content);
    const slug = meta.slug || getSlug(file);
    return { slug, meta };
  });

  posts.sort((a, b) => new Date(b.meta.date) - new Date(a.meta.date));
  return posts;
}

// Generate combined Evangelism Newsletter index page HTML
function generateIndexHtml(posts, devotionals = []) {
  const newsletterCards = posts.map(post => {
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

  const devotionalCards = devotionals.map(post => {
    const excerpt = post.meta.subtitle || post.meta.excerpt || '';
    return `
            <article class="blog-card">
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
    <title>Evangelism Newsletter | Hugh Roth - South Central OBP</title>
    <meta name="description" content="Evangelism devotionals and ministry newsletters from Hugh Roth and the South-Central Outreach Bible Project.">
    <meta property="og:title" content="Evangelism Newsletter | Hugh Roth">
    <meta property="og:description" content="Evangelism devotionals and ministry updates from the South-Central Outreach Bible Project.">
    <meta property="og:image" content="https://hughroth.com/img/logo1.png">
    <meta property="og:url" content="https://hughroth.com/newsletters/">
    <meta property="og:type" content="website">
    <link rel="icon" href="/img/favicon-32x32.png?v=2" type="image/png" sizes="32x32">
    <link rel="icon" href="/img/favicon-16x16.png?v=2" type="image/png" sizes="16x16">
    <link rel="apple-touch-icon" href="/img/apple-touch-icon.png?v=2">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.15.3/css/all.min.css">
    <link rel="stylesheet" href="/styles/site.css?v=38">
    <link rel="alternate" type="application/rss+xml" title="Hugh Roth Newsletter RSS Feed" href="/newsletters/feed.xml">
</head>
<body>
    ${getNavHtml('newsletters')}

    <div id="subscription-banner" style="display:none;max-width:700px;margin:20px auto;padding:15px 20px;border-radius:8px;text-align:center;"></div>
    <script>
    (function() {
      var params = new URLSearchParams(window.location.search);
      var status = params.get('subscribed');
      if (!status) return;
      var banner = document.getElementById('subscription-banner');
      var messages = {
        '1': { text: 'Thanks for confirming! You\\'re now subscribed to the newsletter.', bg: '#d4edda', color: '#155724' },
        'already': { text: 'You\\'re already subscribed to the newsletter.', bg: '#d1ecf1', color: '#0c5460' },
        'resubscribed': { text: 'Welcome back! You\\'ve been resubscribed to the newsletter.', bg: '#d4edda', color: '#155724' },
        'invalid': { text: 'That confirmation link is invalid or expired.', bg: '#f8d7da', color: '#721c24' },
        'error': { text: 'Something went wrong. Please try again or contact us.', bg: '#f8d7da', color: '#721c24' }
      };
      var msg = messages[status];
      if (msg) {
        banner.textContent = msg.text;
        banner.style.background = msg.bg;
        banner.style.color = msg.color;
        banner.style.display = 'block';
        history.replaceState(null, '', window.location.pathname);
      }
    })();
    </script>

    <section class="newsletter-index evangelism-newsletter" data-scroll-fade>
        <header class="newsletter-index-header">
            <h1 class="newsletter-index-title">Evangelism Newsletter</h1>
            <p class="newsletter-index-subtitle">Devotionals for your walk with Christ, plus ministry updates and prayer requests</p>
            <nav class="evangelism-jump-nav" aria-label="Page sections">
                <a href="#devotionals" class="evangelism-jump-link">Evangelism Devotionals</a>
                <a href="#newsletters" class="evangelism-jump-link">Newsletters</a>
            </nav>
        </header>

        <section id="devotionals" class="evangelism-section">
            <header class="evangelism-section-header">
                <h2 class="evangelism-section-title">Evangelism Devotionals</h2>
                <p class="evangelism-section-subtitle">An encouragement for your Christian walk</p>
            </header>
            <div class="blog-list">
${devotionalCards || '            <p class="evangelism-empty">Devotionals coming soon.</p>'}
            </div>
        </section>

        <section id="newsletters" class="evangelism-section">
            <header class="evangelism-section-header">
                <h2 class="evangelism-section-title">Newsletters</h2>
                <p class="evangelism-section-subtitle">Ministry updates, testimonies, and prayer requests</p>
                <a href="/newsletters/latest" class="evangelism-latest-link" data-track="newsletter_latest">Read the Latest Issue &rarr;</a>
            </header>
            <div class="newsletter-list">
${newsletterCards}
            </div>
        </section>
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

// Update _redirects file with latest newsletter redirect (preserve /blog redirects)
function updateRedirects(newestSlug) {
  const redirectsPath = join(ROOT, '_redirects');
  
  let content = '';
  if (existsSync(redirectsPath)) {
    content = readFileSync(redirectsPath, 'utf8');
  }

  const preserved = content
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('/newsletters/latest'));

  const latestRedirect = `/newsletters/latest /newsletters/${newestSlug}.html 302`;
  writeFileSync(redirectsPath, [latestRedirect, ...preserved].join('\n') + '\n');
  console.log(`Updated _redirects: /newsletters/latest -> /newsletters/${newestSlug}.html`);
}

// Update "Read the latest issue" links in HTML files to use internal URL
function updateLatestIssueLinks() {
  const htmlFiles = [
    'index.html',
    'about.html', 
    'youtube.html',
    'southcentralobp.html',
    'invite.html',
    '404.html'
  ];
  
  // Pattern to match Mailchimp "latest issue" links
  const mailchimpPattern = /href="https:\/\/(mailchi\.mp|us\d+\.campaign-archive\.com)[^"]*"([^>]*data-track="newsletter_pdf")/g;
  
  let updated = 0;
  htmlFiles.forEach(file => {
    const filePath = join(ROOT, file);
    if (!existsSync(filePath)) return;
    
    let content = readFileSync(filePath, 'utf8');
    const originalContent = content;
    
    // Replace Mailchimp links with internal /newsletters/latest
    // Also update data-track from newsletter_pdf to newsletter_latest
    content = content.replace(
      mailchimpPattern,
      'href="/newsletters/latest"$2'
    );
    
    // Update data-track attribute
    content = content.replace(
      /data-track="newsletter_pdf"/g,
      'data-track="newsletter_latest"'
    );
    
    // Remove target="_blank" rel="noopener noreferrer" from these links since they're now internal
    content = content.replace(
      /href="\/newsletters\/latest"([^>]*) target="_blank" rel="noopener noreferrer"/g,
      'href="/newsletters/latest"$1'
    );
    
    if (content !== originalContent) {
      writeFileSync(filePath, content);
      updated++;
    }
  });
  
  if (updated > 0) {
    console.log(`Updated "Read the latest issue" links in ${updated} file(s)`);
  }
}

// Update sitemap.xml
function updateSitemap(posts) {
  let sitemap = readFileSync(SITEMAP_PATH, 'utf8');
  
  // Remove existing newsletter entries (tolerant of odd whitespace)
  sitemap = sitemap.replace(/\s*<url>\s*<loc>https:\/\/hughroth\.com\/newsletters[^<]*<\/loc>[\s\S]*?<\/url>/g, '');
  sitemap = sitemap.replace(/\n{3,}/g, '\n\n');
  
  const newsletterEntries = [
    `  <url>\n    <loc>https://hughroth.com/newsletters/</loc>\n    <priority>0.8</priority>\n  </url>`
  ];
  
  posts.forEach(post => {
    newsletterEntries.push(
      `  <url>\n    <loc>https://hughroth.com/newsletters/${post.slug}.html</loc>\n    <priority>0.6</priority>\n  </url>`
    );
  });
  
  sitemap = sitemap.replace(/\s*<\/urlset>\s*$/, `\n${newsletterEntries.join('\n')}\n</urlset>\n`);
  
  writeFileSync(SITEMAP_PATH, sitemap);
  console.log('Updated sitemap.xml');
}

// Generate RSS 2.0 feed
function generateRssFeed(posts) {
  const items = posts.map(post => {
    const postUrl = `${SITE_URL}/newsletters/${post.slug}.html`;
    // Use email-optimized images in RSS feed
    const coverUrl = post.meta.cover ? emailImageUrl(post.meta.cover) : null;
    const globalIndent = post.meta.indent === 'true' || post.meta.indent === true;
    const contentHtml = parseMarkdownForEmail(post.body, globalIndent);
    
    // Build item XML
    let item = `    <item>
      <title>${escapeXml(post.meta.title)}</title>
      <link>${postUrl}</link>
      <guid isPermaLink="true">${postUrl}</guid>
      <pubDate>${toRFC822(post.meta.date)}</pubDate>
      <description>${escapeXml(post.meta.excerpt || post.meta.title)}</description>
      <content:encoded><![CDATA[${contentHtml}]]></content:encoded>`;
    
    // Add enclosure for cover image if present
    if (coverUrl) {
      item += `
      <enclosure url="${coverUrl}" type="image/jpeg" length="0" />
      <media:content url="${coverUrl}" medium="image" />`;
    }
    
    item += `
    </item>`;
    return item;
  }).join('\n');

  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" 
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:media="http://search.yahoo.com/mrss/"
  xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Outreach Bible Project - Hugh Roth Newsletter</title>
    <link>${SITE_URL}/newsletters/</link>
    <description>Testimonies, devotionals, prayer requests, and ministry updates from Hugh Roth and the South-Central Outreach Bible Project.</description>
    <language>en-us</language>
    <lastBuildDate>${toRFC822(new Date().toISOString())}</lastBuildDate>
    <atom:link href="${SITE_URL}/newsletters/feed.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;

  writeFileSync(join(OUTPUT_DIR, 'feed.xml'), rss);
  console.log('Generated: newsletters/feed.xml');
}

// Generate email-safe HTML and plain text files for Resend sending
function generateEmailFiles(posts) {
  const emailDir = join(OUTPUT_DIR, 'email');
  if (!existsSync(emailDir)) {
    mkdirSync(emailDir, { recursive: true });
  }

  posts.forEach(post => {
    const postUrl = `${SITE_URL}/newsletters/${post.slug}.html`;
    const globalIndent = post.meta.indent === 'true' || post.meta.indent === true;
    const contentHtml = parseMarkdownForEmail(post.body, globalIndent);
    
    // Email HTML with full styling
    const emailHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeXml(post.meta.title)}</title>
</head>
<body style="margin:0;padding:0;font-family:Georgia,'Times New Roman',serif;background:#f5f5f5;">
  <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f5f5f5;padding:20px 0;">
    <tr>
      <td align="center">
        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;width:100%;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background:#B2E0F0;padding:30px;text-align:center;">
              <a href="${SITE_URL}">
                <img src="${SITE_URL}/img/email/logo.png" alt="Outreach Bible Project" width="120" style="max-width:120px;">
              </a>
            </td>
          </tr>
          <!-- Title -->
          <tr>
            <td style="padding:30px 30px 10px;text-align:center;">
              <h1 style="font-family:Lora,Georgia,serif;color:#333;margin:0;font-size:28px;line-height:1.3;">${escapeXml(post.meta.title)}</h1>
              <p style="color:#888;font-size:14px;margin:10px 0 0;">${formatDate(post.meta.date)}</p>
            </td>
          </tr>
          <!-- View on web link -->
          <tr>
            <td style="padding:0 30px 20px;text-align:center;">
              <a href="${postUrl}" style="color:#4682B4;font-size:14px;">View on the web &rarr;</a>
            </td>
          </tr>
          <!-- Content -->
          <tr>
            <td style="padding:0 30px 30px;color:#333;font-size:16px;line-height:1.7;word-break:break-word;overflow-wrap:anywhere;">
              ${contentHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background:#f9f9f9;padding:30px;text-align:center;border-top:1px solid #eee;">
              <p style="color:#555;font-size:14px;margin:0 0 15px;line-height:1.5;">
                <strong>Outreach Bible Project</strong><br>
                A ministry of Alvin Missionary Baptist Church
              </p>
              <p style="color:#888;font-size:12px;margin:0 0 10px;">
                Alvin Missionary Baptist Church<br>
                Alvin, TX 77511
              </p>
              <p style="color:#888;font-size:12px;margin:0 0 15px;line-height:1.5;">
                You're receiving this because you subscribed to updates from Hugh Roth and the Outreach Bible Project.
              </p>
              <p style="margin:0;">
                <a href="{{UNSUBSCRIBE_URL}}" style="color:#888;font-size:12px;">Unsubscribe</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    // Plain text version
    const plainText = generatePlainText(post);

    writeFileSync(join(emailDir, `${post.slug}.html`), emailHtml);
    writeFileSync(join(emailDir, `${post.slug}.txt`), plainText);
    console.log(`Generated: newsletters/email/${post.slug}.html + .txt`);
  });
}

// Generate plain text version of newsletter
function generatePlainText(post) {
  const postUrl = `${SITE_URL}/newsletters/${post.slug}.html`;
  let text = post.body;
  
  // Remove gallery blocks, keep image references
  text = text.replace(/:::gallery\n([\s\S]*?):::/g, (match, content) => {
    const imgs = content.match(/!\[([^\]]*)\]\(([^)]+)\)/g) || [];
    return imgs.map(img => {
      const m = img.match(/!\[([^\]]*)\]\(([^)]+)\)/);
      return m ? `[Image: ${m[1] || 'Photo'}] ${absoluteUrl(m[2])}` : '';
    }).join('\n');
  });
  
  // Convert YouTube embeds to links
  text = text.replace(/\{\{youtube:([^}]+)\}\}/g, (match, idOrUrl) => {
    let videoId = idOrUrl.trim();
    if (videoId.includes('youtube.com') || videoId.includes('youtu.be')) {
      const urlMatch = videoId.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      if (urlMatch) videoId = urlMatch[1];
    }
    return `Watch video: https://www.youtube.com/watch?v=${videoId}`;
  });
  
  // Convert markdown images to text
  text = text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (match, alt, url) => {
    return `[Image: ${alt || 'Photo'}] ${absoluteUrl(url)}`;
  });
  
  // Convert links to text with URLs
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
  
  // Remove markdown formatting
  text = text.replace(/\*\*\*(.+?)\*\*\*/g, '$1');
  text = text.replace(/\*\*(.+?)\*\*/g, '$1');
  text = text.replace(/\*(.+?)\*/g, '$1');
  // Strip heading markers (and any {indent} that follows them)
  text = text.replace(/^#{1,6}\s+(\{indent\}\s*)?/gm, '');
  text = text.replace(/^-{3,}$/gm, '---');
  text = text.replace(/^- /gm, '• ');
  
  // Strip indent markers from paragraphs (they don't apply to plain text)
  text = text.replace(/^\{(indent|noindent|block|block2)\}\s*/gm, '');
  
  return `${post.meta.title}
${formatDate(post.meta.date)}

View on the web: ${postUrl}

${'='.repeat(50)}

${text.trim()}

${'='.repeat(50)}

Outreach Bible Project
A ministry of Alvin Missionary Baptist Church

Alvin Missionary Baptist Church
Alvin, TX 77511

You're receiving this because you subscribed to updates from Hugh Roth and the Outreach Bible Project.

Unsubscribe: {{UNSUBSCRIBE_URL}}`;
}

// Main build function
async function build() {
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

  // Optimize images for email (600px wide, progressive JPEG, q82)
  console.log('Optimizing images for email...');
  await generateEmailLogo();
  for (const post of posts) {
    await optimizeNewsletterImages(post.slug);
  }
  if (optimizationStats.files.length > 0) {
    const beforeKB = (optimizationStats.before / 1024).toFixed(1);
    const afterKB = (optimizationStats.after / 1024).toFixed(1);
    const savings = ((1 - optimizationStats.after / optimizationStats.before) * 100).toFixed(0);
    console.log(`  Optimized ${optimizationStats.files.length} images: ${beforeKB}KB -> ${afterKB}KB (${savings}% smaller)\n`);
  } else {
    console.log('  No new images to optimize\n');
  }

  // Generate individual post pages
  posts.forEach((post, index) => {
    const prevPost = posts[index + 1] || null; // Older post
    const nextPost = posts[index - 1] || null; // Newer post
    
    const html = generatePostHtml(post, prevPost, nextPost);
    const outputPath = join(OUTPUT_DIR, `${post.slug}.html`);
    writeFileSync(outputPath, html);
    console.log(`Generated: newsletters/${post.slug}.html`);
  });

  // Generate combined Evangelism Newsletter index (newsletters + devotionals)
  const devotionals = loadDevotionals();
  const indexHtml = generateIndexHtml(posts, devotionals);
  writeFileSync(join(OUTPUT_DIR, 'index.html'), indexHtml);
  console.log(`Generated: newsletters/index.html (${devotionals.length} devotionals, ${posts.length} newsletters)`);

  // Update sitemap
  updateSitemap(posts);

  // Update _redirects with latest newsletter
  if (posts.length > 0) {
    updateRedirects(posts[0].slug);
    updateLatestIssueLinks();
  }

  // Generate RSS feed
  generateRssFeed(posts);

  // Generate email-safe HTML and plain text files
  generateEmailFiles(posts);

  console.log(`\nBuild complete! Generated ${posts.length} newsletter(s).`);
}

build().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
