import { createHash, createDecipheriv } from 'node:crypto';
import { parseStringPromise } from 'xml2js';
import { processContent } from './services/content-processor.js';
import { commitMarkdown, generateSlug } from './services/github.js';

// Vercel Serverless Function handler
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const msgSignature = url.searchParams.get('msg_signature') || '';
  const timestamp = url.searchParams.get('timestamp') || '';
  const nonce = url.searchParams.get('nonce') || '';
  const echostr = url.searchParams.get('echostr') || '';

  // Verify and decrypt echostr
  const token = process.env.WECOM_TOKEN || '';
  const aesKey = Buffer.from(process.env.WECOM_ENCODING_AES_KEY + '=', 'base64');

  // Verify signature
  const sorted = [token, timestamp, nonce, echostr].sort().join('');
  const signature = createHash('sha1').update(sorted).digest('hex');

  if (signature !== msgSignature) {
    return new Response('Invalid signature', { status: 403 });
  }

  // Decrypt echostr
  try {
    const decipher = createDecipheriv('aes-256-cbc', aesKey.subarray(0, 32), aesKey.subarray(0, 16));
    decipher.setAutoPadding(false);
    let decrypted = decipher.update(echostr, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    // Remove PKCS7 padding
    const pad = decrypted.charCodeAt(decrypted.length - 1);
    decrypted = decrypted.slice(0, -pad);
    // Extract 16 bytes length + message
    const decryptedBuf = Buffer.from(decrypted, 'utf8');
    const msgLen = decryptedBuf.readUInt32BE(0);
    const msg = decrypted.slice(4, 4 + msgLen);
    return new Response(msg, { status: 200 });
  } catch (e) {
    return new Response('Decrypt failed', { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const msgSignature = url.searchParams.get('msg_signature') || '';
  const timestamp = url.searchParams.get('timestamp') || '';
  const nonce = url.searchParams.get('nonce') || '';

  const token = process.env.WECOM_TOKEN || '';
  const aesKey = Buffer.from(process.env.WECOM_ENCODING_AES_KEY + '=', 'base64');

  // Read body
  const body = await request.text();

  // Parse encrypted XML
  const parsed = await parseStringPromise(body);
  const encrypted = parsed.xml?.Encrypt?.[0];
  if (!encrypted) return new Response('No encrypt data', { status: 400 });

  // Verify signature
  const sorted = [token, timestamp, nonce, encrypted].sort().join('');
  const signature = createHash('sha1').update(sorted).digest('hex');
  if (signature !== msgSignature) {
    return new Response('Invalid signature', { status: 403 });
  }

  // Decrypt message
  let message: string;
  try {
    const decipher = createDecipheriv('aes-256-cbc', aesKey.subarray(0, 32), aesKey.subarray(0, 16));
    decipher.setAutoPadding(false);
    let decrypted = decipher.update(encrypted, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    const pad = decrypted.charCodeAt(decrypted.length - 1);
    decrypted = decrypted.slice(0, -pad);
    const decryptedBuf = Buffer.from(decrypted, 'utf8');
    const msgLen = decryptedBuf.readUInt32BE(0);
    message = decrypted.slice(4, 4 + msgLen);
  } catch {
    return new Response('Decrypt failed', { status: 500 });
  }

  // Parse message XML
  const msgParsed = await parseStringPromise(message);
  const msgType = msgParsed.xml?.MsgType?.[0];
  const fromUser = msgParsed.xml?.FromUserName?.[0];
  const content = msgParsed.xml?.Content?.[0];

  // Only handle text messages for now
  if (msgType !== 'text' || !content) {
    return replyToUser(fromUser, '暂时只支持文字消息哦，语音功能敬请期待！');
  }

  // Process content
  try {
    const result = await processContent(content);

    if (result.confidence < 0.3) {
      return replyToUser(fromUser, '消息太短或意思不明确，请补充更多内容，我会帮你整理成文章。');
    }

    const date = new Date();
    const slug = generateSlug(result.title, date);

    // Build frontmatter
    const frontmatter: Record<string, unknown> = {
      title: result.title,
      pubDate: date.toISOString().split('T')[0],
      tags: result.tags,
      excerpt: result.excerpt,
      draft: result.draft,
    };

    if (result.collection === 'writing' && result.category) {
      frontmatter.category = result.category;
    }
    if (result.collection === 'projects') {
      frontmatter.status = 'active';
    }

    const commitResult = await commitMarkdown({
      collection: result.collection,
      slug,
      frontmatter,
      content: result.content,
    });

    const previewUrl = `https://kai.fang/${result.collection === 'writing' ? 'writing' : 'projects'}/${slug}`;
    const draftNote = result.draft ? '（草稿状态，不会显示在网站上）' : '';

    return replyToUser(
      fromUser,
      `已发布文章《${result.title}》${draftNote}\n分类：${result.collection === 'writing' ? (result.category || '未分类') : '项目'}\n标签：${result.tags.join('、')}\n\n预计1-2分钟后上线：${previewUrl}`
    );
  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : '未知错误';
    console.error('Process error:', errMsg);
    return replyToUser(fromUser, `抱歉，处理出错了：${errMsg}。请稍后重试。`);
  }
}

function replyToUser(toUser: string, content: string): Response {
  const timestamp = Math.floor(Date.now() / 1000);
  const xml = `<xml>
<ToUserName><![CDATA[${toUser}]]></ToUserName>
<FromUserName><![CDATA[${process.env.WECOM_CORP_ID}]]></FromUserName>
<CreateTime>${timestamp}</CreateTime>
<MsgType><![CDATA[text]]></MsgType>
<Content><![CDATA[${content}]]></Content>
</xml>`;

  return new Response(xml, {
    status: 200,
    headers: { 'Content-Type': 'application/xml' },
  });
}
