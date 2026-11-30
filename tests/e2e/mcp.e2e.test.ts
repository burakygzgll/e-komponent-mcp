import { spawn } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DIST_ENTRY = path.resolve(import.meta.dirname, '../../dist/index.js');

function sendMcpRequests(requests: Array<Record<string, unknown>>, expectedIds: number[]) {
  return new Promise<Map<number, Record<string, unknown>>>((resolve, reject) => {
    const child = spawn(process.execPath, [DIST_ENTRY], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const responses = new Map<number, Record<string, unknown>>();
    let buffer = '';

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timeout waiting for MCP responses. Got IDs: ${[...responses.keys()].join(',')}`));
    }, 18_000);

    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line) as Record<string, unknown>;
        if (typeof msg.id === 'number') {
          responses.set(msg.id, msg);
        }
        if (expectedIds.every((id) => responses.has(id))) {
          clearTimeout(timer);
          child.kill();
          resolve(responses);
        }
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    for (const req of requests) {
      child.stdin.write(`${JSON.stringify(req)}\n`);
    }
  });
}

describe('e-komponent-mcp stdio e2e', () => {
  it('completes MCP handshake, lists all 10 tools, and runs a live search + BOM check', async () => {
    const responses = await sendMcpRequests(
      [
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'vitest-e2e', version: '1.0.0' },
          },
        },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'search_products',
            arguments: { query: 'STM32F103', page_size: 3 },
          },
        },
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: {
            name: 'check_bom',
            arguments: { bom_text: 'STM32F103VBT7:2' },
          },
        },
      ],
      [1, 2, 3, 4],
    );

    const init = responses.get(1)?.result as { serverInfo: { name: string } };
    expect(init.serverInfo.name).toBe('e-komponent-mcp');

    const toolsRes = responses.get(2)?.result as { tools: Array<{ name: string }> };
    expect(toolsRes.tools.map((t) => t.name)).toHaveLength(10);

    const searchCall = responses.get(3)?.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(searchCall.isError).not.toBe(true);
    const searchData = JSON.parse(searchCall.content[0].text) as { products: unknown[] };
    expect(searchData.products.length).toBeGreaterThan(0);

    const bomCall = responses.get(4)?.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(bomCall.isError).not.toBe(true);
    const bomData = JSON.parse(bomCall.content[0].text) as {
      summary: { totalLines: number; estimatedTotalTry: number };
    };
    expect(bomData.summary.totalLines).toBe(1);
    expect(bomData.summary.estimatedTotalTry).toBeGreaterThan(0);
  });
});
