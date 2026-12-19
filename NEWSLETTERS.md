# Newsletter System

This site includes a static newsletter/blog system. Newsletters are written in Markdown and compiled to static HTML.

## Workflow

1. **Create a new newsletter** by adding a Markdown file to `content/newsletters/`
2. **Add any images** to `img/newsletters/<slug>/`
3. **Commit and push** to main
4. The GitHub Action automatically builds the HTML and commits it

## RSS Feed

An RSS 2.0 feed is automatically generated at `/newsletters/feed.xml` for use with:
- RSS readers
- Mailchimp RSS-to-email campaigns
- Other syndication services

The feed includes:
- Full post content (HTML) with absolute image URLs
- 2-column table layout for images (email-client compatible)
- Cover image as enclosure/media:content
- RFC 822 dates for proper sorting

**Feed URL:** https://hughroth.com/newsletters/feed.xml

## File Structure

```
content/newsletters/
  2026-10-september-october.md    # Markdown source file
  
img/newsletters/
  september-october/              # Images for that post
    photo1.jpg
    photo2.jpg
    
newsletters/
  index.html                      # Generated list page
  september-october.html          # Generated post page
```

## Markdown Format

Each newsletter file should have YAML front matter:

```markdown
---
title: "September-October Newsletter"
date: 2026-10-15
cover: /img/logo1.png
excerpt: "Optional excerpt for the list page."
---

# Your Content Here

Write standard Markdown. Images use standard syntax:

![Description](/img/newsletters/your-slug/photo.jpg)
```

### Front Matter Fields

| Field | Required | Description |
|-------|----------|-------------|
| `title` | Yes | Newsletter title |
| `date` | Yes | Publication date (YYYY-MM-DD) |
| `cover` | No | Lead/cover photo used for cards and social sharing (`og:image` / `twitter:image`). Defaults to OBP logo when omitted. Prefer JPEG/PNG. |
| `excerpt` | No | Short description for the list page |
| `indent` | No | Set to `true` for first-line paragraph indentation (2em) |

### Slug Naming

The filename determines the URL slug:
- `2026-10-september-october.md` → `/newsletters/september-october.html`
- Date prefix (`YYYY-MM-` or `YYYY-MM-DD-`) is stripped from the slug

## Manual Build

If you need to build locally (without waiting for the Action):

```bash
node scripts/build-newsletters.mjs
```

This generates:
- `newsletters/*.html` - Individual post pages
- `newsletters/index.html` - List of all newsletters
- Updates `sitemap.xml` with newsletter URLs

## Adding Images

1. Create a folder: `img/newsletters/<slug>/`
2. Add images to that folder (optimize to max ~1600px wide)
3. Reference in Markdown using standard syntax

### Photo Layout Rules

**All photos display at half-width (2-column grid), never full-width, at every screen size including mobile.** Photos never stack into a single column.

- **Consecutive images** are automatically grouped into 2-up rows
- **Single or odd photos** render at half-width, centered
- **4:3 aspect ratio** with `object-fit: cover`
- **Rounded corners** and subtle shadow
- **Small gap** between photos in a row
- **Captions off by default** — only shown if explicitly added

### Basic Image Syntax

```markdown
![Alt text for accessibility](/img/newsletters/<slug>/image.jpg)
```

To add a caption (optional):

```markdown
![Alt text](/img/newsletters/<slug>/image.jpg "This caption will be displayed")
```

### Two Photos Side by Side

Just put two images on consecutive lines — they automatically form a row:

```markdown
![First photo](/img/newsletters/slug/photo1.jpg)
![Second photo](/img/newsletters/slug/photo2.jpg)
```

### Explicit Gallery Syntax

You can also use `:::gallery` to group images (renders the same as consecutive images):

```markdown
:::gallery
![First image](/img/newsletters/slug/photo1.jpg)
![Second image](/img/newsletters/slug/photo2.jpg)
:::
```

### Odd Number of Photos

If you have an odd number of consecutive images, the last one renders at half-width, centered:

```markdown
![Photo 1](/img/newsletters/slug/photo1.jpg)
![Photo 2](/img/newsletters/slug/photo2.jpg)
![Photo 3](/img/newsletters/slug/photo3.jpg)
```

This creates: row of 2, then 1 centered below.

### YouTube Video Embed

Embed a YouTube video with:

```markdown
{{youtube:VIDEO_ID}}
```

Or use the full URL:

```markdown
{{youtube:https://www.youtube.com/watch?v=VIDEO_ID}}
```

The video will be responsive and maintain 16:9 aspect ratio.

### Paragraph Indentation

For newsletters written in Word where paragraph indentation matters, the system supports both global and per-paragraph indentation control.

#### Global Indentation (front matter)

Add `indent: true` to the front matter to give all body paragraphs a 2em first-line indent:

```markdown
---
title: "My Newsletter"
date: 2026-01-15
indent: true
---
```

With global indent enabled:
- All paragraphs get a first-line indent of 2em
- The first paragraph after a heading is NOT indented (traditional typography)
- Headings, lists, quotes, and photo galleries are not affected

#### Per-Paragraph Markers

For fine-grained control, start any paragraph with a marker:

| Marker | Effect | Use Case |
|--------|--------|----------|
| `{indent}` | First-line indent (2em) | Force indent on a specific paragraph |
| `{noindent}` | No indent | Override global indent for one paragraph |
| `{block}` | Left margin (2em) | Quoted/indented block |
| `{block2}` | Left margin (4em) | Deeper indentation |

The markers are stripped from the output. Example:

```markdown
{noindent}This paragraph has no indent even if indent:true is set.

{block}This entire paragraph is indented 2em from the left margin,
not just the first line. Good for block quotes.

{block2}This is indented 4em for even deeper nesting.
```

#### Indented Headings

To indent a section heading, place `{indent}` after the `#` markers:

```markdown
## {indent} Testing
```

This produces `<h2 style="text-indent:2em;">Testing</h2>` in both web and email output.

#### Mapping from Word

When converting a Word document, both methods Word uses for first-line indents map to `{indent}`:

| Word Setting | Markdown Equivalent |
|--------------|---------------------|
| First Line Indent (global) | `indent: true` in front matter |
| First Line Indent (one para, `w:ind firstLine`) | `{indent}` at start of paragraph |
| Leading Tab character | `{indent}` at start of paragraph |
| No indent (one para) | `{noindent}` at start of paragraph |
| Left Indent 0.5" | `{block}` at start of paragraph |
| Left Indent 1" | `{block2}` at start of paragraph |
| Indented heading | `## {indent} Heading Text` |

**Tip:** If every body paragraph in a Word document has a first-line indent (via `w:ind firstLine` or a leading Tab), use `indent: true` in the front matter instead of marking each paragraph individually.

**Note:** Indentation applies to web posts, email HTML, email plain text (markers stripped), and RSS feed.

## Styling

Newsletter styles are in `styles/site.css` (search for "Newsletter"). The design follows Joshua Williamson's blog pattern:
- Clean single-column layout
- Large images interleaved with text
- Previous/Next navigation
- Newsletter signup at bottom

## Tracking

Links in newsletters use the existing click tracking:
- `data-track="newsletter_prev"` - Previous post link
- `data-track="newsletter_next"` - Next post link
- `data-track="newsletter_card"` - Card on index page
- `data-track="newsletter_archive"` - Archive link

## SEO

Each newsletter page includes:
- Open Graph meta tags (title, description, image)
- Twitter card meta tags (`summary_large_image` + `twitter:image`)
- `og:image` / `twitter:image` use the front-matter `cover` (lead photo), falling back to `https://hughroth.com/img/logo1.png`
- Entry in sitemap.xml

Devotionals use the same pattern with front-matter `cardImage` as the featured photo.
