interface ProcessedContent {
  intent: 'new_article' | 'edit' | 'unknown';
  collection: 'writing' | 'projects';
  title: string;
  tags: string[];
  category: '认知' | '方法论' | '产品' | '成长' | null;
  excerpt: string;
  content: string;
  draft: boolean;
  confidence: number;
}

const SYSTEM_PROMPT = `你是一个内容整理助手。用户通过微信发送了一段文字，请判断意图并整理成结构化内容。

请返回纯JSON格式（不要包含markdown代码块标记）：
{
  "intent": "new_article" | "edit" | "unknown",
  "collection": "writing" | "projects",
  "title": "文章标题",
  "tags": ["tag1", "tag2"],
  "category": "认知" | "方法论" | "产品" | "成长" | null,
  "excerpt": "一句话摘要",
  "content": "整理后的Markdown正文（不含frontmatter）",
  "draft": false,
  "confidence": 0.0-1.0
}

规则：
1. 如果消息少于20字或意思不明确，intent设为"unknown"，confidence设为0.3以下
2. tags从内容中自动提取2-4个关键词
3. category根据内容判断，默认"认知"。必须是以下之一：认知、方法论、产品、成长
4. 保留用户原始表达风格，不要过度润色
5. 如果用户说"草稿"或"待办"，draft设为true
6. content应该是完整的Markdown正文，可以包含标题、段落、列表等
7. 如果内容是关于某个项目的进展或更新，collection设为"projects"，category设为null
8. 标题要简洁有力，不超过30字`;

export async function processContent(message: string): Promise<ProcessedContent> {
  if (message.length < 20) {
    return {
      intent: 'unknown',
      collection: 'writing',
      title: '',
      tags: [],
      category: null,
      excerpt: '',
      content: '',
      draft: false,
      confidence: 0.1,
    };
  }

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY not set');

  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: message },
      ],
      temperature: 0.3,
      max_tokens: 2000,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`DeepSeek API error: ${response.status} ${err}`);
  }

  const data = await response.json();
  const text = data.choices?.[0]?.message?.content || '';

  // Parse JSON from response (handle potential markdown code block wrapping)
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('Failed to parse LLM response as JSON');

  const parsed = JSON.parse(jsonMatch[0]);

  // Validate and normalize
  return {
    intent: parsed.intent || 'unknown',
    collection: parsed.collection === 'projects' ? 'projects' : 'writing',
    title: String(parsed.title || '').slice(0, 50),
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : [],
    category: ['认知', '方法论', '产品', '成长'].includes(parsed.category)
      ? parsed.category
      : null,
    excerpt: String(parsed.excerpt || '').slice(0, 200),
    content: String(parsed.content || ''),
    draft: Boolean(parsed.draft),
    confidence: Math.min(1, Math.max(0, Number(parsed.confidence) || 0.5)),
  };
}
