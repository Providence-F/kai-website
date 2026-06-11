import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { glob } from 'glob';

const VAULT_PATH = 'E:/obsidian/AI革命生存指南';
const OUTPUT_BASE = 'src/content';

// Folder → category mapping
const FOLDER_CATEGORY_MAP = {
  '02-世界观': '认知',
  '03-方法论': '方法论',
  '04-项目': '项目',
  '06-成长': '成长',
  '05-学习产出': '成长',
};

// Determine collection and category from file path
function classifyFile(filePath) {
  const relative = path.relative(VAULT_PATH, filePath);
  const parts = relative.split(path.sep);

  // Check top-level folder
  for (const [folder, category] of Object.entries(FOLDER_CATEGORY_MAP)) {
    if (parts[0]?.startsWith(folder)) {
      const isProject = folder === '04-项目';
      return {
        collection: isProject ? 'projects' : 'writing',
        category,
      };
    }
  }

  // Default: writing with no category
  return { collection: 'writing', category: undefined };
}

// Transform Obsidian wikilinks to plain text
function transformWikilinks(content) {
  // [[target|display]] → display
  // [[target]] → target
  return content.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
                .replace(/\[\[([^\]]+)\]\]/g, '$1');
}

// Transform Obsidian embeds: ![[...]] → remove
function transformEmbeds(content) {
  return content.replace(/!\[\[[^\]]*\]\]/g, '');
}

// Generate slug from filename
function generateSlug(filePath) {
  const basename = path.basename(filePath, '.md');
  // Remove date prefix if present (e.g., 2026-05-18-title → title)
  return basename.replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

// Clean title for use as frontmatter title
function cleanTitle(frontmatterTitle, filename) {
  if (frontmatterTitle && frontmatterTitle !== filename) {
    return frontmatterTitle;
  }
  // Use filename as fallback
  return filename.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/-/g, ' ');
}

async function main() {
  console.log('🔍 Scanning Obsidian vault...');
  console.log(`   Vault: ${VAULT_PATH}`);
  console.log(`   Output: ${OUTPUT_BASE}\n`);

  // Find all markdown files
  const files = await glob('**/*.md', {
    cwd: VAULT_PATH,
    absolute: true,
    ignore: ['**/node_modules/**', '**/.obsidian/**', '**/templates/**'],
  });

  console.log(`📁 Found ${files.length} markdown files\n`);

  let synced = 0;
  let skipped = 0;
  const results = [];

  for (const filePath of files) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const { data: frontmatter, content } = matter(raw);

      // Filter: must have publish: true and status: mature
      if (!frontmatter.publish || frontmatter.publish !== true) {
        skipped++;
        continue;
      }

      if (frontmatter.status && frontmatter.status !== 'mature') {
        skipped++;
        continue;
      }

      // Classify
      const { collection, category } = classifyFile(filePath);

      // Transform content
      let transformedContent = transformWikilinks(content);
      transformedContent = transformEmbeds(transformedContent);

      // Generate slug
      const slug = generateSlug(filePath);

      // Build new frontmatter
      const title = cleanTitle(frontmatter.title, path.basename(filePath, '.md'));
      const pubDate = frontmatter.updated || frontmatter.created || new Date().toISOString().split('T')[0];
      const tags = frontmatter.tags || [];

      const newFrontmatter = {
        title,
        pubDate: typeof pubDate === 'string' ? pubDate : pubDate.toISOString().split('T')[0],
        tags: Array.isArray(tags) ? tags : [tags],
        ...(category && { category }),
        ...(collection === 'projects' && { status: 'active' }),
      };

      // Write to content directory
      const outputDir = path.join(OUTPUT_BASE, collection);
      const outputFile = path.join(outputDir, `${slug}.md`);

      const output = matter.stringify(transformedContent, newFrontmatter);
      fs.writeFileSync(outputFile, output, 'utf-8');

      results.push({ slug, collection, category, title });
      synced++;
    } catch (err) {
      console.error(`❌ Error processing ${filePath}: ${err.message}`);
    }
  }

  // Summary
  console.log('─'.repeat(50));
  console.log(`✅ Synced: ${synced} files`);
  console.log(`⏭️  Skipped: ${skipped} files`);
  console.log('─'.repeat(50));

  if (results.length > 0) {
    console.log('\n📝 Synced files:');
    for (const r of results) {
      console.log(`   [${r.collection}] ${r.title} → ${r.slug}.md`);
    }
  }

  console.log('\n🚀 Done! Run `npm run dev` to preview.');
}

main().catch(console.error);
