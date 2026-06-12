import { Octokit } from '@octokit/rest';

interface FileCommit {
  path: string;
  content: string;
  message: string;
}

const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

const REPO = process.env.GITHUB_REPO || 'Providence-F/kai-website';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const [owner, repo] = REPO.split('/');

export async function commitMarkdown(params: {
  collection: 'writing' | 'projects';
  slug: string;
  frontmatter: Record<string, unknown>;
  content: string;
}): Promise<{ url: string; path: string }> {
  const { collection, slug, frontmatter, content } = params;
  const filePath = `src/content/${collection}/${slug}.md`;

  // Build frontmatter string
  const fmLines = ['---'];
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      fmLines.push(`${key}: [${value.map(v => `'${v}'`).join(', ')}]`);
    } else if (typeof value === 'boolean') {
      fmLines.push(`${key}: ${value}`);
    } else if (value instanceof Date) {
      fmLines.push(`${key}: ${value.toISOString().split('T')[0]}`);
    } else {
      fmLines.push(`${key}: '${String(value).replace(/'/g, "\\'")}'`);
    }
  }
  fmLines.push('---');
  fmLines.push('');

  const fileContent = fmLines.join('\n') + content;

  // Check if file exists
  let sha: string | undefined;
  try {
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: BRANCH,
    });
    if ('sha' in data) sha = data.sha;
  } catch {
    // File doesn't exist, will create
  }

  // Create or update
  const { data } = await octokit.repos.createOrUpdateFileContents({
    owner,
    repo,
    path: filePath,
    message: `content: ${frontmatter.title || slug}`,
    content: Buffer.from(fileContent).toString('base64'),
    branch: BRANCH,
    ...(sha && { sha }),
  });

  return {
    url: data.content?.html_url || '',
    path: filePath,
  };
}

export function generateSlug(title: string, date: Date): string {
  const dateStr = date.toISOString().split('T')[0];
  // Simple slug: date + pinyin-like transliteration of first few chars
  const slug = title
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 40)
    .replace(/-+$/, '');
  return `${dateStr}-${slug || 'untitled'}`;
}
