# Newsletter System

This site includes a static newsletter/blog system. Newsletters are written in Markdown and compiled to static HTML.

## Workflow

1. **Create a new newsletter** by adding a Markdown file to `content/newsletters/`
2. **Add any images** to `img/newsletters/<slug>/`
3. **Commit and push** to main
4. The GitHub Action automatically builds the HTML and commits it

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
| `cover` | No | Cover image for social sharing (defaults to OBP logo) |
| `excerpt` | No | Short description for the list page |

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

### Single Image with Caption

```markdown
![Alt text](/img/newsletters/<slug>/image.jpg "Optional caption")
```

If you include a title in quotes after the URL, it becomes the caption. Otherwise the alt text is used as the caption.

Images are:
- Full-width within the content column
- Lazy-loaded for performance
- Rounded corners with subtle shadow
- Responsive on mobile

### Photo Gallery (Multiple Images in a Row)

Use the `:::gallery` syntax to display 2-4 images side by side:

```markdown
:::gallery
![First image](/img/newsletters/slug/photo1.jpg "Caption for first")
![Second image](/img/newsletters/slug/photo2.jpg "Caption for second")
:::
```

Gallery images:
- Display side-by-side on desktop (2-4 columns based on count)
- Stack vertically on mobile
- Cropped to consistent 4:3 aspect ratio
- Each can have its own caption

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
- Twitter card meta tags
- Entry in sitemap.xml
