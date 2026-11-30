#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAllTools } from './tools/register.js';

const SERVER_NAME = 'e-komponent-mcp';
const SERVER_VERSION = '0.1.0';

const server = new McpServer(
  {
    name: SERVER_NAME,
    version: SERVER_VERSION,
  },
  {
    instructions: [
      "E-Komponent (e-komponent.com — Ekom Elektrik Elektronik A.Ş. / Digi-Key Türkiye partneri) elektronik komponent kataloğu için salt-okunur MCP sunucusu.",
      'Önerilen iş akışları:',
      '- Bilinen parça kodu -> get_product (kısmi kod için search_products).',
      '- Kategori bazlı seçim -> search_categories -> get_category_filters -> filter_products -> get_product -> read_datasheet.',
      '- Aday karşılaştırma -> compare_products.',
      '- Toplu BOM maliyet & stok kontrolü -> check_bom.',
      'Not: TL fiyatları site üzerinde KDV, gümrük ve yurtdışı kargo dahil birim fiyattır; ham döviz +KDV bilgisi ve yerel/yurtdışı stok ayrımı ayrı alanlarda döndürülür.',
    ].join('\n'),
  },
);

registerAllTools(server);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${SERVER_NAME} ${SERVER_VERSION} hazır (e-komponent.com)`);
}

main().catch((err) => {
  console.error(`${SERVER_NAME} başlatma hatası:`, err);
  process.exit(1);
});
