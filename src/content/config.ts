import { defineCollection, z } from 'astro:content';

const writing = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    category: z.enum(['认知', '方法论', '产品', '成长']).optional(),
    excerpt: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

const projects = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    status: z.enum(['active', 'completed', 'paused']).default('active'),
    excerpt: z.string().optional(),
    link: z.string().url().optional(),
  }),
});

export const collections = { writing, projects };
