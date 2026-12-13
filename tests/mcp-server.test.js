import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer, parseArgs, result } from '../scripts/mcp-server.js';
import { loadItems, DataError } from '../scripts/lib/mcp-data.js';

const call = async (client, name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  return { ...res, data: res.structuredContent?.data, source: res.structuredContent?.source };
};

describe('MCP server (in memory)', () => {
  let client;
  beforeAll(async () => {
    const server = createServer({
      load: async (product) => {
        if (product.id === 'tea' && globalThis.failTea) throw new DataError('upstream_error', 'down');
        return loadItems(product, { dataDir: 'data' });
      },
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'test', version: '1.0.0' });
    await Promise.all([server.connect(a), client.connect(b)]);
  });
  afterAll(() => client?.close());

  it('lists read-only tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'draft_review', 'get_best_settings', 'get_item', 'get_stats', 'list_products', 'search_items',
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    }
  });

  it('answers with data and provenance for both products', async () => {
    const coffee = await call(client, 'search_items', { product: 'coffee', limit: 1 });
    expect(coffee.isError).toBeFalsy();
    expect(coffee.data.items).toHaveLength(1);
    expect(coffee.source.origin).toMatch(/coffee\.json$/);
    const tea = await call(client, 'get_stats', { product: 'tea' });
    expect(tea.data.itemCount).toBeGreaterThan(0);
    const item = await call(client, 'get_item', { product: 'tea', slug: tea.data.topRated[0].slug });
    expect(item.data.reviews.length).toBeGreaterThan(0);
  });

  it('returns prefixed tool errors instead of data', async () => {
    const notSupported = await call(client, 'get_best_settings', { product: 'tea' });
    expect(notSupported.isError).toBe(true);
    expect(notSupported.content[0].text).toMatch(/^not_supported:/);
    globalThis.failTea = true;
    const beforeLoad = await call(client, 'get_best_settings', { product: 'tea' });
    globalThis.failTea = false;
    expect(beforeLoad.content[0].text).toMatch(/^not_supported:/);
    const missing = await call(client, 'get_item', { product: 'coffee', slug: 'nope' });
    expect(missing.content[0].text).toMatch(/^not_found:/);
    globalThis.failTea = true;
    const down = await call(client, 'search_items', { product: 'tea' });
    globalThis.failTea = false;
    expect(down.content[0].text).toBe('upstream_error: down');
    const invalid = await client.callTool({ name: 'search_items', arguments: { product: 'cocoa' } });
    expect(invalid.isError).toBe(true);
    // Schema violations are the documented exception to the error prefixes.
    expect(invalid.content[0].text).toMatch(/^MCP error -32602: Input validation error/);
    const badLimit = await client.callTool({ name: 'search_items', arguments: { product: 'coffee', limit: 500 } });
    expect(badLimit.content[0].text).toMatch(/^MCP error -32602: Input validation error/);
  });

  it('drafts a review link without submitting anything', async () => {
    const draft = await call(client, 'draft_review', { product: 'coffee', fields: { name: 'Guji', rating: 3 } });
    expect(draft.data.url).toContain('template=bean-review.yml');
    expect(draft.data.prefilled).toEqual({ name: 'Guji', rating: '3.00 – Good' });
  });
});

describe('MCP server CLI', () => {
  it('limits results by UTF-8 bytes of the whole response', () => {
    const data = 'é'.repeat(300);
    expect(JSON.stringify({ data }).length).toBeLessThan(1000);
    expect(() => result(data, null, 1000)).toThrow(/^limit_exceeded/);
    expect(result('ok', null, 1000).structuredContent.data).toBe('ok');
  });

  it('parses its options', () => {
    expect(parseArgs([])).toEqual({ dataDir: null, help: false });
    expect(parseArgs(['--data-dir', 'data']).dataDir).toMatch(/data$/);
    expect(() => parseArgs(['--data-dir'])).toThrow(/^configuration/);
  });

  it('serves over stdio', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/mcp-server.js', '--data-dir', 'data'],
      stderr: 'ignore',
    });
    const client = new Client({ name: 'stdio-test', version: '1.0.0' });
    await client.connect(transport);
    try {
      const res = await call(client, 'list_products');
      expect(res.data.map((p) => p.id)).toEqual(['coffee', 'tea']);
    } finally {
      await client.close();
    }
  }, 20_000);
});
