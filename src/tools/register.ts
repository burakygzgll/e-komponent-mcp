import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { eKomponentClient } from '../client/ekomponent.js';
import type { BomItemInput } from '../types/index.js';

function jsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: 'text' as const, text: `Hata: ${message}` }],
    isError: true,
  };
}

/** Parse shorthand BOM text like "STM32F103C8T6:2, LM317:5" or newline-separated "PART qty" */
export function parseBomText(bomText: string): BomItemInput[] {
  const items: BomItemInput[] = [];
  const entries = bomText
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const entry of entries) {
    const colon = entry.match(/^(.+?)\s*[:x×]\s*(\d+)$/i);
    if (colon) {
      items.push({ part: colon[1].trim(), quantity: Math.max(1, Number.parseInt(colon[2], 10)) });
      continue;
    }
    const space = entry.match(/^(\S+)\s+(\d+)$/);
    if (space) {
      items.push({ part: space[1].trim(), quantity: Math.max(1, Number.parseInt(space[2], 10)) });
      continue;
    }
    items.push({ part: entry, quantity: 1 });
  }
  return items;
}

export function registerAllTools(server: McpServer): void {
  // 1. search_products
  server.registerTool(
    'search_products',
    {
      title: 'Ürün ara',
      description:
        "E-Komponent (e-komponent.com) kataloğunda parça kodu veya anahtar kelimeyle arama yapar (ör. 'STM32F103', 'AMS1117', 'LM317', '10uF 0805'). KDV dahil TL fiyatı, ham döviz +KDV fiyatı, marka, MPN ve kategori dağılımını döndürür.",
      inputSchema: {
        query: z.string().min(1).describe('Üretici parça kodu (MPN), kısmi kod veya anahtar kelime.'),
        category: z
          .string()
          .optional()
          .describe('Opsiyonel kategori slug, ID veya adı (search_categories / browse_categories ile bulunabilir).'),
        in_stock: z.boolean().optional().describe('Yalnızca stoktaki ürünleri getir.'),
        sort: z
          .enum(['default', 'price_asc', 'price_desc', 'newest'])
          .optional()
          .describe('Sıralama ölçütü.'),
        page: z.number().int().min(1).optional().describe('Sayfa numarası (varsayılan 1).'),
        page_size: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('Döndürülecek maksimum ürün sayısı (varsayılan sayfadaki tümü).'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.searchProducts({
          query: args.query,
          category: args.category,
          inStock: args.in_stock,
          sort: args.sort,
          page: args.page,
          pageSize: args.page_size,
        });
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 2. get_product
  server.registerTool(
    'get_product',
    {
      title: 'Ürün detayı getir',
      description:
        'Bir ürünün tüm detaylarını getirir: MPN, SKU, tedarikçi/Digi-Key kodu, KDV dahil TL + ham döviz fiyatı, adet kırılımları, yerel/yurtdışı stok ayrımı, tedarik süresi, MOQ, paketleme tipi, teknik özellikler tablosu ve doğrudan PDF datasheet bağlantısı.',
      inputSchema: {
        product: z
          .string()
          .min(1)
          .describe('Üretici parça kodu (ör. STM32F103VBT7), ürün slug (ör. stm32f103vbt7-...) veya tam e-komponent.com ürün URL adresi.'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const detail = await eKomponentClient.getProduct(args.product);
        return jsonResult(detail);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 3. browse_categories
  server.registerTool(
    'browse_categories',
    {
      title: 'Kategorileri gez',
      description:
        'E-Komponent kategori ağacını gezer. Parametre verilmezse ana kategorileri, bir kategori slug/ID/adı verilirse o kategorinin alt kategorilerini döndürür.',
      inputSchema: {
        parent: z
          .string()
          .optional()
          .describe('Alt kategorileri listelenecek üst kategori slug, ID veya adı. Boş bırakılırsa ana kategoriler döner.'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.browseCategories(args.parent);
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 4. search_categories
  server.registerTool(
    'search_categories',
    {
      title: 'Kategori ara',
      description:
        "Anahtar kelimeyle e-komponent.com kategori ağacında arama yapar (ör. 'mikrodenetleyici', 'regülatör', 'mosfet', 'sensör', 'konnektör').",
      inputSchema: {
        query: z.string().min(1).describe('Aranacak kategori adı veya anahtar kelime.'),
        limit: z.number().int().min(1).max(50).optional().describe('Maksimum sonuç sayısı (varsayılan 15).'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.searchCategories(args.query, args.limit ?? 15);
        return jsonResult({ query: args.query, matches: res });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 5. get_category_filters
  server.registerTool(
    'get_category_filters',
    {
      title: 'Kategori filtrelerini getir',
      description:
        'Belirli bir kategorideki kullanılabilir alt kategorileri, markaları (ID + ürün sayısı), tedarikçileri, özellik filtrelerini ve fiyat aralığını (min/max TL) döndürür.',
      inputSchema: {
        category: z
          .string()
          .min(1)
          .describe('Kategori slug (ör. gomulu-mikrodenetleyici), ID veya adı.'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.getCategoryFilters(args.category);
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 6. filter_products
  server.registerTool(
    'filter_products',
    {
      title: 'Kategori içinde ürün filtrele',
      description:
        'Belirli bir kategori içinde marka, stok durumu, fiyat aralığı (TL), anahtar kelime ve sıralama ölçütüyle ürünleri listeler.',
      inputSchema: {
        category: z
          .string()
          .min(1)
          .describe('Kategori slug (ör. gomulu-mikrodenetleyici), ID veya adı.'),
        brand: z
          .string()
          .optional()
          .describe('Marka adı (ör. STMicroelectronics) veya get_category_filters çıktısındaki marka ID.'),
        query: z.string().optional().describe('Sonuçlar içinde ek anahtar kelime/MPN süzgeci.'),
        in_stock: z.boolean().optional().describe('Yalnızca stoktaki ürünler.'),
        min_price: z.number().min(0).optional().describe('Minimum fiyat (TL).'),
        max_price: z.number().min(0).optional().describe('Maksimum fiyat (TL).'),
        sort: z.enum(['default', 'price_asc', 'price_desc', 'newest']).optional().describe('Sıralama.'),
        page: z.number().int().min(1).optional().describe('Sayfa numarası (varsayılan 1).'),
        page_size: z.number().int().min(1).max(50).optional().describe('Maksimum ürün sayısı.'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.filterProducts({
          category: args.category,
          brand: args.brand,
          query: args.query,
          inStock: args.in_stock,
          minPrice: args.min_price,
          maxPrice: args.max_price,
          sort: args.sort,
          page: args.page,
          pageSize: args.page_size,
        });
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 7. compare_products
  server.registerTool(
    'compare_products',
    {
      title: 'Ürünleri karşılaştır',
      description:
        '2 ila 5 ürünü yan yana karşılaştırır: fiyat (TL + ham döviz), stok miktarı ve kaynağı (yerel/yurtdışı), tedarik süresi, kılıf/paketleme, datasheet ve tüm teknik özellikler.',
      inputSchema: {
        products: z
          .array(z.string().min(1))
          .min(2)
          .max(5)
          .describe('Karşılaştırılacak 2-5 ürün (MPN, slug veya tam URL).'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.compareProducts(args.products);
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 8. check_bom
  server.registerTool(
    'check_bom',
    {
      title: 'BOM stok ve maliyet kontrolü',
      description:
        'Bir malzeme listesini (BOM) e-komponent.com üzerinde topluca sorgular. Her satır için eşleşen ürün, yerel/yurtdışı stok durumu, tedarik süresi, MOQ, birim/satır maliyeti ve toplam tahmini BOM maliyetini (KDV dahil TL) hesaplar. Özdisan BOM çıktısıyla doğrudan karşılaştırılabilir.',
      inputSchema: {
        items: z
          .array(
            z.object({
              part: z.string().min(1).describe('Üretici parça kodu (MPN) veya ürün slug/URL.'),
              quantity: z.number().int().min(1).default(1).describe('Gerekli adet.'),
              reference: z.string().optional().describe('Opsiyonel şema referansı (ör. U1, R1-R4).'),
            }),
          )
          .optional()
          .describe('Yapısal BOM listesi.'),
        bom_text: z
          .string()
          .optional()
          .describe("Alternatif kısa metin girişi (ör. 'STM32F103C8T6:2, AMS1117-3.3:5' veya satır başına 'MPN adet')."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const list: BomItemInput[] = [
          ...(args.items ?? []),
          ...(args.bom_text ? parseBomText(args.bom_text) : []),
        ];
        if (list.length === 0) {
          throw new Error("En az bir parça verilmelidir ('items' veya 'bom_text').");
        }
        const res = await eKomponentClient.checkBom(list);
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 9. download_datasheet
  server.registerTool(
    'download_datasheet',
    {
      title: 'Datasheet indir',
      description:
        'Ürünün datasheet PDF dosyasını yerel diske indirir (varsayılan: ~/Downloads/ekomponent-datasheets). Dosya zaten varsa önbellekten döner.',
      inputSchema: {
        product: z.string().optional().describe('MPN, slug veya e-komponent.com ürün URL adresi.'),
        url: z.string().url().optional().describe("Doğrudan datasheet PDF URL'si ('product' alternatifi)."),
        directory: z
          .string()
          .optional()
          .describe("Hedef klasör (kullanıcı ana dizini içinde, '~/' desteklenir)."),
        overwrite: z.boolean().optional().describe('Var olan dosyanın üzerine yaz (varsayılan false).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.downloadDatasheet({
          product: args.product,
          url: args.url,
          directory: args.directory,
          overwrite: args.overwrite,
        });
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 10. read_datasheet
  server.registerTool(
    'read_datasheet',
    {
      title: 'Datasheet oku',
      description:
        "Ürünün datasheet PDF dosyasından metin çıkarır (pinout, absolute maximum ratings, electrical characteristics, typical application vb.). Önce 'search' ile ilgili sayfaları bulup ardından 'pages' aralığıyla okuyabilirsiniz.",
      inputSchema: {
        product: z.string().optional().describe('MPN, slug veya e-komponent.com ürün URL adresi.'),
        url: z.string().url().optional().describe("Doğrudan datasheet PDF URL'si ('product' alternatifi)."),
        search: z
          .string()
          .optional()
          .describe("Sayfa bulmak için virgülle ayrılmış arama terimleri (ör. 'pin configuration, absolute maximum')."),
        pages: z.string().optional().describe("Okunacak sayfa aralığı (ör. '1-3,7')."),
        max_chars: z
          .number()
          .int()
          .min(1000)
          .max(150_000)
          .optional()
          .describe('Maksimum karakter sayısı (varsayılan 25000).'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await eKomponentClient.readDatasheet({
          product: args.product,
          url: args.url,
          search: args.search,
          pages: args.pages,
          maxChars: args.max_chars,
        });
        return jsonResult(res);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
