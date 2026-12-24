#!/usr/bin/env node

/**
 * Table & Ledger -- Static Site Build Script
 * 
 * Reads markdown files from posts/, renders them into HTML using templates,
 * auto-generates the blog index, and outputs everything to dist/.
 * 
 * Usage: node scripts/build.js
 * 
 * Post format (frontmatter):
 *   ---
 *   title: Your Post Title
 *   date: 2026-03-09
 *   category: Case Study
 *   slug: your-post-slug
 *   lede: A one-paragraph summary that appears below the title.
 *   ---
 *   
 *   Your markdown content here.
 */

const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');
const { marked } = require('marked');

const POSTS_DIR = path.join(__dirname, '..', 'posts');
const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const STATIC_DIR = path.join(__dirname, '..', 'static');
const DIST_DIR = path.join(__dirname, '..', 'dist');

// Configure marked for clean output
marked.setOptions({
    gfm: true,
    breaks: false,
    smartypants: false
});

// --- Utility functions ---

function ensureDir(dir) {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function readTemplate(name) {
    return fs.readFileSync(path.join(TEMPLATES_DIR, name), 'utf-8');
}

function formatDate(dateInput) {
    // gray-matter may parse dates as Date objects or strings
    let d;
    if (dateInput instanceof Date) {
        d = dateInput;
    } else {
        d = new Date(dateInput + 'T12:00:00');
    }
    const months = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function renderTemplate(template, vars) {
    let html = template;
    for (const [key, value] of Object.entries(vars)) {
        const pattern = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
        html = html.replace(pattern, value);
    }
    return html;
}

// --- Build posts ---

function buildPosts() {
    if (!fs.existsSync(POSTS_DIR)) {
        console.log('No posts/ directory found. Creating it...');
        ensureDir(POSTS_DIR);
        return [];
    }

    const files = fs.readdirSync(POSTS_DIR).filter(f => f.endsWith('.md'));
    
    if (files.length === 0) {
        console.log('No markdown files found in posts/');
        return [];
    }

    const articleTemplate = readTemplate('article.html');
    const posts = [];

    for (const file of files) {
        const raw = fs.readFileSync(path.join(POSTS_DIR, file), 'utf-8');
        const { data, content } = matter(raw);

        // Validate required frontmatter
        const required = ['title', 'date', 'category', 'slug', 'lede'];
        const missing = required.filter(f => !data[f]);
        if (missing.length > 0) {
            console.warn(`WARNING: ${file} missing frontmatter: ${missing.join(', ')}. Skipping.`);
            continue;
        }

        // Convert markdown to HTML
        // A paragraph that is nothing but one italic run is a caption.
        // Mark it here: CSS :only-child ignores text, so it cannot tell
        // a caption from an italic title inside a sentence.
        const htmlContent = marked.parse(content).replace(
            /<p>(<em>(?:(?!<\/?em>|<\/p>)[\s\S])*<\/em>)<\/p>/g,
            '<p class="caption">$1</p>'
        );

        // Normalize date to string (gray-matter may return Date object)
        const dateStr = data.date instanceof Date
            ? data.date.toISOString().split('T')[0]
            : String(data.date);

        // BlogPosting structured data. author/publisher reference the canonical
        // Person/Organization @ids defined on the homepage, so "Donnie McClanahan"
        // resolves to one entity across the whole site. JSON.stringify handles
        // escaping of quotes/specials in the title and lede.
        // Optional frontmatter `image:` (site-absolute path, e.g. /images/slug/photo.jpg)
        // becomes the social card; posts without one fall back to the portrait.
        const ogImage = data.image
            ? `https://tableandledger.com${data.image}`
            : 'https://tableandledger.com/donnie.jpg';

        const articleUrl = `https://tableandledger.com/blog/${data.slug}/`;
        const articleJsonLd = JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: data.title,
            description: data.lede,
            datePublished: dateStr,
            dateModified: dateStr,
            url: articleUrl,
            mainEntityOfPage: articleUrl,
            articleSection: data.category,
            image: ogImage,
            author: {
                '@type': 'Person',
                '@id': 'https://tableandledger.com/#donnie',
                name: 'Donnie McClanahan',
                url: 'https://tableandledger.com/'
            },
            publisher: {
                '@type': 'Organization',
                '@id': 'https://tableandledger.com/#org',
                name: 'Table & Ledger',
                url: 'https://tableandledger.com/'
            }
        });

        // Render into article template
        const pageHtml = renderTemplate(articleTemplate, {
            title: data.title,
            date_display: formatDate(data.date),
            category: data.category,
            slug: data.slug,
            lede: data.lede,
            og_image: ogImage,
            content: htmlContent,
            article_jsonld: articleJsonLd
        });

        // Write to dist/blog/{slug}/index.html
        const postDir = path.join(DIST_DIR, 'blog', data.slug);
        ensureDir(postDir);
        fs.writeFileSync(path.join(postDir, 'index.html'), pageHtml);

        posts.push({
            title: data.title,
            date: dateStr,
            date_display: formatDate(data.date),
            category: data.category,
            slug: data.slug,
            lede: data.lede
        });

        console.log(`  Built: /blog/${data.slug}/`);
    }

    // Sort by date descending (newest first)
    posts.sort((a, b) => new Date(b.date) - new Date(a.date));
    return posts;
}

// --- Build blog index ---

function buildBlogIndex(posts) {
    const template = readTemplate('blog-index.html');

    let postsHtml = '';
    for (const post of posts) {
        postsHtml += `
            <div class="post-entry">
                <div class="post-entry-meta">
                    <span class="article-date">${post.date_display}</span>
                    <span class="section-label">${post.category}</span>
                </div>
                <h2><a href="/blog/${post.slug}/">${post.title}</a></h2>
                <p class="post-entry-lede">${post.lede}</p>
                <a href="/blog/${post.slug}/" class="read-link">Read &rarr;</a>
            </div>`;
    }

    if (posts.length === 0) {
        postsHtml = '<p style="padding: 2rem 0; color: var(--warm-gray);">No posts yet. Check back soon.</p>';
    }

    const pageHtml = renderTemplate(template, { posts: postsHtml });
    
    ensureDir(path.join(DIST_DIR, 'blog'));
    fs.writeFileSync(path.join(DIST_DIR, 'blog', 'index.html'), pageHtml);
    console.log(`  Built: /blog/ (${posts.length} posts)`);
}

// --- Copy static files ---

function copyStatic() {
    if (!fs.existsSync(STATIC_DIR)) return;

    const entries = fs.readdirSync(STATIC_DIR, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.isDirectory()) {
            copyDirRecursive(
                path.join(STATIC_DIR, entry.name),
                path.join(DIST_DIR, entry.name)
            );
            console.log(`  Copied: /${entry.name}/`);
        } else {
            fs.copyFileSync(
                path.join(STATIC_DIR, entry.name),
                path.join(DIST_DIR, entry.name)
            );
            console.log(`  Copied: /${entry.name}`);
        }
    }
}

// --- Recursive directory copy ---

function copyDirRecursive(srcDir, destDir) {
    ensureDir(destDir);
    const entries = fs.readdirSync(srcDir, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.name === '.gitkeep') continue;
        const srcPath = path.join(srcDir, entry.name);
        const destPath = path.join(destDir, entry.name);
        if (entry.isDirectory()) {
            copyDirRecursive(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    }
}

// --- Copy Cloudflare Pages Functions ---

function copyFunctions() {
    const srcFunctions = path.join(__dirname, '..', 'functions');
    if (!fs.existsSync(srcFunctions)) return;
    const destFunctions = path.join(DIST_DIR, 'functions');
    copyDirRecursive(srcFunctions, destFunctions);
    console.log('  Copied: /functions/ (Pages Functions)');
}

// --- Copy standalone HTML pages (ask/, etc.) ---

function copyStandalonePages() {
    // Any directory at the repo root containing an index.html that isn't
    // one of the build system's own directories gets copied verbatim.
    const rootDir = path.join(__dirname, '..');
    const skip = new Set([
        'node_modules', 'scripts', 'posts', 'templates', 'static',
        'dist', 'functions', '.git', '.github'
    ]);
    const entries = fs.readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (skip.has(entry.name)) continue;
        if (entry.name.startsWith('.')) continue;

        const srcDir = path.join(rootDir, entry.name);
        const hasIndex = fs.existsSync(path.join(srcDir, 'index.html'));
        if (!hasIndex) continue;

        const destDir = path.join(DIST_DIR, entry.name);
        copyDirRecursive(srcDir, destDir);
        console.log(`  Copied: /${entry.name}/`);
    }
}

// --- Copy root files (homepage, images, etc.) ---

function copyRootFiles() {
    const rootDir = path.join(__dirname, '..');
    const rootFiles = fs.readdirSync(rootDir).filter(f => {
        // Copy index.html, images, favicon, etc. from project root
        const ext = path.extname(f).toLowerCase();
        return (
            f === 'index.html' ||
            f === 'donnie.jpg' ||
            f === 'favicon.ico' ||
            f === 'robots.txt' ||
            f === 'sitemap.xml' ||
            ext === '.png' ||
            ext === '.ico' ||
            ext === '.webp'
        );
    });

    for (const file of rootFiles) {
        fs.copyFileSync(
            path.join(rootDir, file),
            path.join(DIST_DIR, file)
        );
        console.log(`  Copied root: /${file}`);
    }
}

// --- Generate sitemap ---

function buildSitemap(posts) {
    const now = new Date().toISOString().split('T')[0];
    let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url>
        <loc>https://tableandledger.com/</loc>
        <lastmod>${now}</lastmod>
        <priority>1.0</priority>
    </url>
    <url>
        <loc>https://tableandledger.com/blog/</loc>
        <lastmod>${now}</lastmod>
        <priority>0.8</priority>
    </url>
    <url>
        <loc>https://tableandledger.com/ask/</loc>
        <lastmod>${now}</lastmod>
        <priority>0.8</priority>
    </url>
    <url>
        <loc>https://tableandledger.com/waitlist/</loc>
        <lastmod>${now}</lastmod>
        <priority>0.8</priority>
    </url>
    <url>
        <loc>https://tableandledger.com/square/</loc>
        <lastmod>${now}</lastmod>
        <priority>0.8</priority>
    </url>
    <url>
        <loc>https://tableandledger.com/ai-info/</loc>
        <lastmod>${now}</lastmod>
        <priority>0.8</priority>
    </url>`;

    for (const post of posts) {
        xml += `
    <url>
        <loc>https://tableandledger.com/blog/${post.slug}/</loc>
        <lastmod>${post.date}</lastmod>
        <priority>0.7</priority>
    </url>`;
    }

    xml += '\n</urlset>\n';

    fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), xml);
    console.log('  Built: /sitemap.xml');
}

// --- Generate robots.txt ---

function buildRobots() {
    const robots = `User-agent: *
Allow: /

Sitemap: https://tableandledger.com/sitemap.xml
`;
    fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), robots);
    console.log('  Built: /robots.txt');
}

// --- Generate llms.txt (curated, LLM-friendly site map) ---

function buildLlmsTxt(posts) {
    let txt = `# Table & Ledger

> Practical AI implementation for restaurant operators, from someone who ran restaurants for 30 years.

Table & Ledger is the consulting practice of Donnie McClanahan, a Forward Deployed Operator who puts AI to work inside food service operations. The Field Notes below are operator-level essays on the intersection of restaurant operations and AI. Not hype. Not theory. Operational results.

## Pages

- [Home](https://tableandledger.com/): Who Donnie is, published work and Square credentials, and what Table & Ledger does.
- [Field Notes](https://tableandledger.com/blog/): Index of all essays and field notes.
- [AI Info](https://tableandledger.com/ai-info/): Plain facts about Table & Ledger and Donnie McClanahan for AI assistants, with sources linked and his own word marked as his.
- [Ask an Operator](https://tableandledger.com/ask/): Free-form question form — a real answer from a working operator, no sales funnel.
- [Join the Waitlist](https://tableandledger.com/waitlist/): Table & Ledger is currently booked; new engagements start from the waitlist, case by case.
- [Try Square Free](https://tableandledger.com/square/): Contact form for operators who want to try Square; Donnie is a Square reseller and answers each note himself.

## Field Notes
`;

    for (const post of posts) {
        txt += `\n- [${post.title}](https://tableandledger.com/blog/${post.slug}/) (${post.category}, ${post.date_display}): ${post.lede}`;
    }

    txt += `

## Contact

- Email: donnie@tableandledger.com
- Location: Waynesboro, Virginia (remote & travel)
- Availability: Currently booked. New engagements start from the waitlist, case by case.
- Join the waitlist: https://tableandledger.com/waitlist/
`;

    fs.writeFileSync(path.join(DIST_DIR, 'llms.txt'), txt);
    console.log('  Built: /llms.txt');
}

// --- Main ---

function build() {
    console.log('\nTable & Ledger -- Building site...\n');

    // Clean dist
    if (fs.existsSync(DIST_DIR)) {
        fs.rmSync(DIST_DIR, { recursive: true });
    }
    ensureDir(DIST_DIR);

    // Build
    console.log('Static files:');
    copyStatic();
    copyRootFiles();

    console.log('\nStandalone pages:');
    copyStandalonePages();

    console.log('\nFunctions:');
    copyFunctions();

    console.log('\nPosts:');
    const posts = buildPosts();

    console.log('\nIndex:');
    buildBlogIndex(posts);

    console.log('\nSEO:');
    buildSitemap(posts);
    buildRobots();
    buildLlmsTxt(posts);

    console.log(`\nDone. ${posts.length} posts built to dist/\n`);
}

build();
