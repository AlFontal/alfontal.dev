#!/usr/bin/env node

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import YAML from 'yaml';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frameworkRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frameworkRoot, '..');

const sourcePostsRoot = path.join(repoRoot, 'notebooks');
const sharedNotebookQuartoConfigPath = path.join(sourcePostsRoot, '_quarto.yml');
const sharedNotebookIncludesPath = path.join(sourcePostsRoot, '_includes');
const generatedContentRoot = path.join(frameworkRoot, 'src', 'content', 'notebooks-generated');
const generatedManifestPath = path.join(frameworkRoot, 'src', 'generated', 'notebooks-manifest.json');
const generatedFragmentsRoot = path.join(frameworkRoot, 'src', 'generated', 'quarto-fragments');
const generatedPublicAssetsRoot = path.join(frameworkRoot, 'public', 'assets', 'notebooks');
const generatedPublicPostsRoot = path.join(frameworkRoot, 'public', 'posts');
// Posts built elsewhere (one folder each, already HTML), copied into public/posts/ as they are on every render.
const staticPostsRoot = path.join(frameworkRoot, 'static-posts');

const REQUIRED_FIELDS = ['title', 'description', 'date', 'categories', 'author', 'image'];

// Mirrors siteMeta.siteUrl in src/data/content.ts (this script cannot import TypeScript).
const SITE_URL = 'https://alfontal.dev';

function fail(message) {
  console.error(`\n[notebooks:render] ${message}`);
  process.exit(1);
}

function isRelativeUrl(value) {
  return !(
    value.startsWith('/') ||
    value.startsWith('#') ||
    value.startsWith('data:') ||
    value.startsWith('mailto:') ||
    value.startsWith('tel:') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)
  );
}

function rewriteUrl(rawUrl, basePath) {
  if (!rawUrl || !isRelativeUrl(rawUrl)) {
    return rawUrl;
  }

  const normalizedInput = rawUrl.replace(/\\/g, '/').replace(/^\.\//, '');
  const matchIndex = normalizedInput.search(/[?#]/);
  const filePath = matchIndex >= 0 ? normalizedInput.slice(0, matchIndex) : normalizedInput;
  const suffix = matchIndex >= 0 ? normalizedInput.slice(matchIndex) : '';

  const joined = path.posix.normalize(path.posix.join(basePath, filePath));
  if (!joined.startsWith(basePath)) {
    throw new Error(`Relative path escaped asset root: ${rawUrl}`);
  }

  return `${joined}${suffix}`;
}

function rewriteRelativeReferences(markdown, assetBasePath) {
  let transformed = markdown;

  transformed = transformed.replace(/(!?\[[^\]]*\]\()([^\)]+)(\))/g, (_match, start, target, end) => {
    const trimmed = target.trim();
    const parsed = trimmed.match(/^(\S+)(\s+.*)?$/);
    if (!parsed) {
      return _match;
    }

    const rewritten = rewriteUrl(parsed[1], assetBasePath);
    return `${start}${rewritten}${parsed[2] ?? ''}${end}`;
  });

  transformed = transformed.replace(/(<(?:img|a)\b[^>]*?\b(?:src|href)=")([^"]+)("[^>]*>)/g, (_match, start, target, end) => {
    const rewritten = rewriteUrl(target, assetBasePath);
    return `${start}${rewritten}${end}`;
  });

  transformed = transformed.replace(/(<(?:img|a)\b[^>]*?\b(?:src|href)=')([^']+)('[^>]*>)/g, (_match, start, target, end) => {
    const rewritten = rewriteUrl(target, assetBasePath);
    return `${start}${rewritten}${end}`;
  });

  transformed = transformed.replace(/(<(?:link|script)\b[^>]*?\b(?:src|href)=")([^"]+)("[^>]*>)/g, (_match, start, target, end) => {
    const rewritten = rewriteUrl(target, assetBasePath);
    return `${start}${rewritten}${end}`;
  });

  transformed = transformed.replace(/(<(?:link|script)\b[^>]*?\b(?:src|href)=')([^']+)('[^>]*>)/g, (_match, start, target, end) => {
    const rewritten = rewriteUrl(target, assetBasePath);
    return `${start}${rewritten}${end}`;
  });

  return transformed;
}

function stripQuartoPrelude(markdown, metadata) {
  const lines = markdown.split('\n');
  const expectedTitle = `# ${metadata.title}`;

  if (lines[0]?.trim() !== expectedTitle) {
    return markdown;
  }

  let cursor = 1;

  while (cursor < lines.length && lines[cursor].trim() === '') {
    cursor += 1;
  }

  if (lines[cursor]?.trim() === String(metadata.author).trim()) {
    cursor += 1;
  }

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (datePattern.test(lines[cursor]?.trim() ?? '')) {
    cursor += 1;
  }

  while (cursor < lines.length && lines[cursor].trim() === '') {
    cursor += 1;
  }

  return lines.slice(cursor).join('\n');
}

function extractFrontMatterFromNotebook(notebookJson, sourcePath) {
  const firstCell = notebookJson.cells?.[0];
  if (!firstCell || firstCell.cell_type !== 'markdown') {
    throw new Error(`First cell must be markdown with YAML front matter in ${sourcePath}`);
  }

  const source = Array.isArray(firstCell.source) ? firstCell.source.join('') : String(firstCell.source ?? '');
  const match = source.match(/^---\n([\s\S]*?)\n---\s*$/m);

  if (!match) {
    throw new Error(`Missing YAML front matter in first markdown cell for ${sourcePath}`);
  }

  const parsed = YAML.parse(match[1]);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`Invalid YAML front matter in ${sourcePath}`);
  }

  for (const field of REQUIRED_FIELDS) {
    if (!(field in parsed)) {
      throw new Error(`Missing required metadata field '${field}' in ${sourcePath}`);
    }
  }

  if (!Array.isArray(parsed.categories)) {
    throw new Error(`Metadata field 'categories' must be an array in ${sourcePath}`);
  }

  return parsed;
}

function validateFrontMatter(parsed, sourcePath) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`Invalid YAML front matter in ${sourcePath}`);
  }

  for (const field of REQUIRED_FIELDS) {
    if (!(field in parsed)) {
      throw new Error(`Missing required metadata field '${field}' in ${sourcePath}`);
    }
  }

  if (!Array.isArray(parsed.categories)) {
    throw new Error(`Metadata field 'categories' must be an array in ${sourcePath}`);
  }

  return parsed;
}

function extractFrontMatterFromQuarto(markdown, sourcePath) {
  const match = markdown.match(/^---\n([\s\S]*?)\n---\s*/);

  if (!match) {
    throw new Error(`Missing YAML front matter in ${sourcePath}`);
  }

  return validateFrontMatter(YAML.parse(match[1]), sourcePath);
}

async function exists(pathLike) {
  try {
    await fs.access(pathLike);
    return true;
  } catch {
    return false;
  }
}

async function copyRecursive(source, destination) {
  const stats = await fs.stat(source);

  if (stats.isDirectory()) {
    await fs.mkdir(destination, { recursive: true });
    const entries = await fs.readdir(source, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      await copyRecursive(path.join(source, entry.name), path.join(destination, entry.name));
    }
    return;
  }

  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.copyFile(source, destination);
}

async function listNotebookSources() {
  const sections = await fs.readdir(sourcePostsRoot, { withFileTypes: true });
  const notebooks = [];

  for (const sectionEntry of sections.sort((a, b) => a.name.localeCompare(b.name))) {
    if (
      !sectionEntry.isDirectory() ||
      sectionEntry.name.startsWith('.') ||
      sectionEntry.name.startsWith('_')
    ) {
      continue;
    }

    const sectionDir = path.join(sourcePostsRoot, sectionEntry.name);
    const entries = await fs.readdir(sectionDir, { withFileTypes: true });

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const extension = path.extname(entry.name);
      if (!entry.isFile() || !['.ipynb', '.qmd'].includes(extension)) {
        continue;
      }

      notebooks.push({
        section: sectionEntry.name,
        notebook: path.basename(entry.name, extension),
        sourceFileName: entry.name,
        sourcePath: path.join(sectionDir, entry.name),
        sourceDir: sectionDir,
      });
    }
  }

  return notebooks;
}

async function renderNotebook(notebookPath, notebookName, sourceFileName, format, outputName) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astro-notebook-'));
  const tempNotebookPath = path.join(tmpDir, sourceFileName);
  const sourceDir = path.dirname(notebookPath);

  await fs.copyFile(notebookPath, tempNotebookPath);

  const siblingEntries = await fs.readdir(sourceDir, { withFileTypes: true });
  siblingEntries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of siblingEntries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    if (entry.name === sourceFileName) {
      continue;
    }

    await copyRecursive(path.join(sourceDir, entry.name), path.join(tmpDir, entry.name));
  }

  const tempQuartoConfigPath = path.join(tmpDir, '_quarto.yml');
  if (!(await exists(tempQuartoConfigPath)) && (await exists(sharedNotebookQuartoConfigPath))) {
    await fs.copyFile(sharedNotebookQuartoConfigPath, tempQuartoConfigPath);
  }

  const tempIncludesPath = path.join(tmpDir, '_includes');
  if (!(await exists(tempIncludesPath)) && (await exists(sharedNotebookIncludesPath))) {
    await copyRecursive(sharedNotebookIncludesPath, tempIncludesPath);
  }

  try {
    await execFileAsync(
      'quarto',
      ['render', sourceFileName, '--to', format, '--no-execute', '--output', outputName],
      {
        cwd: tmpDir,
        maxBuffer: 10 * 1024 * 1024,
      },
    );
  } catch (error) {
    const stderr = error?.stderr ? String(error.stderr) : 'Unknown Quarto error';
    throw new Error(`Quarto failed for ${notebookPath}: ${stderr}`);
  }

  const output = await fs.readFile(path.join(tmpDir, outputName), 'utf8');
  return { output, tmpDir };
}

async function copyNotebookAssets(context, tmpRenderDirs) {
  const { sourceDir, section, notebook, sourceFileName } = context;
  const destinationRoot = path.join(generatedPublicAssetsRoot, section, notebook);

  await fs.mkdir(destinationRoot, { recursive: true });

  const siblingEntries = await fs.readdir(sourceDir, { withFileTypes: true });
  siblingEntries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of siblingEntries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    if (entry.name === sourceFileName) {
      continue;
    }

    await copyRecursive(path.join(sourceDir, entry.name), path.join(destinationRoot, entry.name));
  }

  for (const tmpRenderDir of tmpRenderDirs) {
    if (!tmpRenderDir) continue;
    const quartoAssetsDir = path.join(tmpRenderDir, `${notebook}_files`);
    if (await exists(quartoAssetsDir)) {
      await copyRecursive(quartoAssetsDir, path.join(destinationRoot, `${notebook}_files`));
    }
  }
}

function buildGeneratedFrontMatter(metadata, context) {
  const { section, notebook } = context;
  const assetBasePath = `/assets/notebooks/${section}/${notebook}`;
  const localUrl = (value) => (isRelativeUrl(String(value)) ? rewriteUrl(String(value), assetBasePath) : String(value));
  const imageValue = localUrl(metadata.image);

  return {
    title: String(metadata.title),
    description: String(metadata.description),
    date: String(metadata.date),
    categories: metadata.categories.map((value) => String(value)),
    author: String(metadata.author),
    image: imageValue,
    // Optional blog-list image (e.g. an animated WebP); `image` stays the static share image.
    ...(metadata.card ? { card: localUrl(metadata.card) } : {}),
    renderer: 'quarto',
    section,
    notebook,
    // One notebook per folder, so the folder name alone is the post's URL slug.
    routePath: `/posts/${section}`,
  };
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// Quarto is rendered as a standalone document, so it emits no canonical, Open Graph, or
// structured-data tags. Inject them so shared post links get preview cards.
function injectPostMeta(html, frontMatter) {
  const url = `${SITE_URL}${frontMatter.routePath}/`;
  const image = /^https?:/.test(frontMatter.image) ? frontMatter.image : `${SITE_URL}${frontMatter.image}`;
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: frontMatter.title,
    description: frontMatter.description,
    datePublished: frontMatter.date,
    image,
    url,
    keywords: frontMatter.categories.join(', '),
    author: { '@type': 'Person', name: frontMatter.author, url: SITE_URL },
  }).replace(/</g, '\\u003c');

  const tags = [
    `<link rel="canonical" href="${escapeAttr(url)}">`,
    // Matches the card title on the home and blog pages (src/data/title-transition.ts).
    `<style>h1.title { view-transition-name: post-title-${frontMatter.routePath.split('/').pop()}; }</style>`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="Alejandro Fontal">`,
    `<meta property="og:title" content="${escapeAttr(frontMatter.title)}">`,
    `<meta property="og:description" content="${escapeAttr(frontMatter.description)}">`,
    `<meta property="og:url" content="${escapeAttr(url)}">`,
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    `<meta property="article:published_time" content="${escapeAttr(frontMatter.date)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeAttr(frontMatter.title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(frontMatter.description)}">`,
    `<meta name="twitter:image" content="${escapeAttr(image)}">`,
    `<script type="application/ld+json">${jsonLd}</script>`,
  ].join('\n');

  if (!html.includes('</head>')) {
    throw new Error(`No </head> found in rendered HTML for ${frontMatter.routePath}`);
  }
  return html.replace('</head>', `${tags}\n</head>`);
}

async function cleanGeneratedOutputs() {
  await fs.rm(generatedContentRoot, { recursive: true, force: true });
  await fs.rm(generatedPublicAssetsRoot, { recursive: true, force: true });
  await fs.rm(generatedPublicPostsRoot, { recursive: true, force: true });
  await fs.rm(generatedManifestPath, { force: true });
  await fs.rm(generatedFragmentsRoot, { recursive: true, force: true });

  await fs.mkdir(generatedContentRoot, { recursive: true });
  await fs.mkdir(generatedPublicAssetsRoot, { recursive: true });
  await fs.mkdir(generatedPublicPostsRoot, { recursive: true });
  await fs.mkdir(path.dirname(generatedManifestPath), { recursive: true });
}

async function copyStaticPosts(seenRoutePaths) {
  const entries = await fs.readdir(staticPostsRoot, { withFileTypes: true }).catch(() => []);
  for (const entry of entries.filter((e) => e.isDirectory())) {
    const routePath = `/posts/${entry.name}`;
    if (seenRoutePaths.has(routePath)) {
      fail(`Static post ${entry.name} clashes with a notebook post at ${routePath}`);
    }
    seenRoutePaths.add(routePath);
    await fs.cp(path.join(staticPostsRoot, entry.name), path.join(generatedPublicPostsRoot, entry.name), { recursive: true });
  }
}

async function main() {
  const notebooks = await listNotebookSources();
  if (!notebooks.length) {
    fail(`No notebooks found under ${sourcePostsRoot}`);
  }

  await cleanGeneratedOutputs();

  const seenRoutePaths = new Set();
  const manifest = [];

  for (const notebookContext of notebooks) {
    const rawSource = await fs.readFile(notebookContext.sourcePath, 'utf8');
    const metadata = notebookContext.sourceFileName.endsWith('.ipynb')
      ? extractFrontMatterFromNotebook(JSON.parse(rawSource), notebookContext.sourcePath)
      : extractFrontMatterFromQuarto(rawSource, notebookContext.sourcePath);
    const generatedFrontMatter = buildGeneratedFrontMatter(metadata, notebookContext);

    if (seenRoutePaths.has(generatedFrontMatter.routePath)) {
      throw new Error(
        `Duplicate notebook route path detected: ${generatedFrontMatter.routePath} (each notebooks/ folder may hold only one notebook)`,
      );
    }
    seenRoutePaths.add(generatedFrontMatter.routePath);

    const markdownOutputName = `${notebookContext.notebook}.md`;
    const htmlOutputName = `${notebookContext.notebook}.html`;

    const { output: markdown, tmpDir: markdownTmpDir } = await renderNotebook(
      notebookContext.sourcePath,
      notebookContext.notebook,
      notebookContext.sourceFileName,
      'gfm',
      markdownOutputName,
    );

    const { output: rawHtml, tmpDir: htmlTmpDir } = await renderNotebook(
      notebookContext.sourcePath,
      notebookContext.notebook,
      notebookContext.sourceFileName,
      'html',
      htmlOutputName,
    );

    await copyNotebookAssets(notebookContext, [markdownTmpDir, htmlTmpDir]);

    const assetBasePath = `/assets/notebooks/${notebookContext.section}/${notebookContext.notebook}`;
    const strippedMarkdown = stripQuartoPrelude(markdown, generatedFrontMatter);
    const rewrittenMarkdown = rewriteRelativeReferences(strippedMarkdown, assetBasePath);
    const rewrittenHtml = injectPostMeta(rewriteRelativeReferences(rawHtml, assetBasePath), generatedFrontMatter);

    const frontMatterYaml = YAML.stringify(generatedFrontMatter).trimEnd();
    const finalMarkdown = `---\n${frontMatterYaml}\n---\n\n${rewrittenMarkdown.trimStart()}\n`;

    const targetFile = path.join(
      generatedContentRoot,
      notebookContext.section,
      `${notebookContext.notebook}.md`,
    );
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    await fs.writeFile(targetFile, finalMarkdown, 'utf8');

    const publishedPostFile = path.join(generatedPublicPostsRoot, notebookContext.section, 'index.html');
    const publishedPostDir = path.dirname(publishedPostFile);
    await fs.mkdir(publishedPostDir, { recursive: true });
    await fs.writeFile(publishedPostFile, rewrittenHtml, 'utf8');
    await fs.writeFile(path.join(publishedPostDir, 'listings.json'), '[]\n', 'utf8');

    manifest.push({
      section: notebookContext.section,
      notebook: notebookContext.notebook,
      sourcePath: path.relative(repoRoot, notebookContext.sourcePath).replace(/\\/g, '/'),
      contentPath: path.relative(frameworkRoot, targetFile).replace(/\\/g, '/'),
      routePath: generatedFrontMatter.routePath,
      image: generatedFrontMatter.image,
      date: generatedFrontMatter.date,
      categories: generatedFrontMatter.categories,
    });
  }

  manifest.sort((a, b) => a.routePath.localeCompare(b.routePath));
  await copyStaticPosts(seenRoutePaths);
  await fs.writeFile(generatedManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  console.log(`[notebooks:render] Rendered ${manifest.length} notebook(s).`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
