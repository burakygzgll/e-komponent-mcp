import * as cheerio from 'cheerio';
import type { PriceBreak, PriceInfo, ProductDetail, StockInfo } from '../types/index.js';
import { normalizeUrl, parseRawPriceText, parseTurkishNumber } from './search.js';

interface JsonLdProduct {
  '@type'?: string;
  name?: string;
  description?: string;
  sku?: string;
  mpn?: string;
  category?: string;
  image?: string | string[];
  brand?: { name?: string } | string;
  offers?: {
    price?: string | number;
    priceCurrency?: string;
    availability?: string;
    url?: string;
  };
}

function extractJsonLdProduct($: cheerio.CheerioAPI): JsonLdProduct | null {
  const scripts = $('script[type="application/ld+json"]').toArray();
  for (const script of scripts) {
    const raw = $(script).text().trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed['@type'] === 'Product') {
        return parsed as unknown as JsonLdProduct;
      }
      if (Array.isArray(parsed['@graph'])) {
        const prod = parsed['@graph'].find(
          (item: unknown) =>
            typeof item === 'object' &&
            item !== null &&
            (item as Record<string, unknown>)['@type'] === 'Product',
        );
        if (prod) return prod as JsonLdProduct;
      }
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }
  return null;
}

function parseLabeledMeta(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  const labels = [
    'ÜRETİCİ KODU',
    'ÜRETİCİ',
    'TEDARİKÇİ KODU',
    'TEDARİKÇİ',
    'TEDARİK SÜRESİ',
    'PAKETLEME TİPİ',
    'STOK DURUMU',
    'MİNİMUM SİPARİŞ',
  ];
  const clean = text.replace(/\bKOPYALA\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const pattern = new RegExp(
    `(${labels.join('|')})\\s*:\\s*(.+?)(?=(?:${labels.join('|')})\\s*:|DATASHEET|$)`,
    'gi',
  );
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(clean)) !== null) {
    const key = m[1].toUpperCase().trim();
    const val = m[2].trim();
    if (val) result[key] = val;
  }
  return result;
}

export function parseProductDetailHtml(html: string, url: string): ProductDetail {
  const $ = cheerio.load(html);
  const jsonLd = extractJsonLdProduct($);

  const fullUrl = normalizeUrl(url);
  const slug = new URL(fullUrl).pathname.replace(/^\/+/, '');

  // Product ID
  const productId =
    $('input[name="productId"], input#productId').attr('value')?.trim() ||
    $('[data-product-id]').first().attr('data-product-id')?.trim() ||
    $('.add-favourite-btn').first().attr('data-id')?.trim() ||
    null;

  // Labeled metadata block (ÜRETİCİ KODU, TEDARİKÇİ KODU, STOK DURUMU, etc.)
  const infoBlockText = $(
    '.product-info-list, #product-right, .product-detail-right, .product-code-list',
  )
    .first()
    .text();
  const meta = parseLabeledMeta(infoBlockText || $('body').text().slice(0, 20_000));

  const title =
    jsonLd?.name?.trim() ||
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
    $('title').text().replace(/\s+/g, ' ').trim();

  const brand =
    meta['ÜRETİCİ'] ||
    (typeof jsonLd?.brand === 'string' ? jsonLd.brand : jsonLd?.brand?.name) ||
    null;

  const mpn = meta['ÜRETİCİ KODU'] || jsonLd?.mpn || null;
  const sku = jsonLd?.sku || null;
  const supplierCode = meta['TEDARİKÇİ KODU'] || null;
  const supplier = meta['TEDARİKÇİ'] || null;
  const packaging = meta['PAKETLEME TİPİ'] || null;

  // Price parsing
  const priceTryEl = $('.product-current-price, .product-price').first().text().trim();
  const priceTry =
    parseTurkishNumber(priceTryEl) ??
    (jsonLd?.offers?.price !== undefined ? Number(jsonLd.offers.price) : null);

  const rawPriceText =
    $('.product-price-raw').first().text().replace(/\s+/g, ' ').trim() || null;
  const { rawPrice, rawCurrency } = parseRawPriceText(rawPriceText);

  const priceNote =
    $('.price-wrapper, .product-current-price-wrapper')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .match(/Satış fiyatına[^.0-9]+\./i)?.[0]
      ?.trim() || null;

  const price: PriceInfo = {
    priceTry: Number.isFinite(priceTry as number) ? priceTry : null,
    rawPrice,
    rawCurrency,
    rawPriceText,
    vatIncludedInTry: true,
    priceNote,
  };

  // Price breaks (if a quantity-tier table exists)
  const priceBreaks: PriceBreak[] = [];
  $('table').each((_, table) => {
    const tblText = $(table).text();
    if (!/(adet|miktar|qty)/i.test(tblText) || !/(fiyat|price|tl|usd)/i.test(tblText)) return;
    $(table)
      .find('tr')
      .each((__, tr) => {
        const cells = $(tr)
          .find('td')
          .map((___, td) => $(td).text().replace(/\s+/g, ' ').trim())
          .get();
        if (cells.length < 2) return;
        const qtyMatch = cells[0].match(/(\d+)/);
        if (!qtyMatch) return;
        const minQty = Number.parseInt(qtyMatch[1], 10);
        const rawText = cells.slice(1).join(' | ');
        const unitPriceTry = parseTurkishNumber(cells.find((c) => /tl/i.test(c)) ?? cells[1]);
        const { rawPrice: brRaw, rawCurrency: brCur } = parseRawPriceText(rawText);
        if (minQty > 0 && (unitPriceTry !== null || brRaw !== null)) {
          priceBreaks.push({
            minQty,
            unitPriceTry,
            rawPrice: brRaw,
            rawCurrency: brCur,
            rawText,
          });
        }
      });
  });

  // Stock & delivery info
  const stockRaw = meta['STOK DURUMU'] || null;
  const stockQtyMatch = stockRaw?.match(/([\d.]+)\s*Adet/i);
  const quantity = stockQtyMatch
    ? Number.parseInt(stockQtyMatch[1].replace(/\./g, ''), 10)
    : null;

  const availabilityStr = jsonLd?.offers?.availability || '';
  const isOutOfStock =
    /OutOfStock/i.test(availabilityStr) ||
    (stockRaw !== null && /tükendi|stokta yok|0\s*adet/i.test(stockRaw)) ||
    quantity === 0;

  let stockOrigin: StockInfo['stockOrigin'] = 'unknown';
  if (isOutOfStock) {
    stockOrigin = 'out_of_stock';
  } else if (stockRaw && /yurt\s*dışı|yurtdışı|digi-?key|mouser/i.test(stockRaw)) {
    stockOrigin = 'international';
  } else if (stockRaw && /yerel|türkiye|hemen|aynı\s*gün|stokta/i.test(stockRaw)) {
    stockOrigin = 'local';
  } else if (supplier && /digi-?key|mouser|farnell/i.test(supplier)) {
    stockOrigin = 'international';
  } else if (quantity !== null && quantity > 0) {
    stockOrigin = 'local';
  }

  const leadTime =
    meta['TEDARİK SÜRESİ'] ||
    $('.info-icon-delivery-2, .info-icon-delivery')
      .first()
      .text()
      .replace(/TEDARİK SÜRESİ/i, '')
      .replace(/\s+/g, ' ')
      .trim() ||
    null;

  const moqInput =
    $('input[name="ProductCount"], input[id^="ProductCount"]').first().attr('min') ||
    meta['MİNİMUM SİPARİŞ']?.match(/(\d+)/)?.[1];
  const moq = moqInput ? Math.max(1, Number.parseInt(moqInput, 10) || 1) : 1;

  const stock: StockInfo = {
    inStock: !isOutOfStock && (quantity === null ? /InStock/i.test(availabilityStr) : quantity > 0),
    quantity,
    stockOrigin,
    rawText: stockRaw,
    leadTime,
    moq,
  };

  // Datasheet URL
  const dsHref =
    $('.dataSheetButton').first().attr('href')?.trim() ||
    $('a[href$=".pdf"]').first().attr('href')?.trim() ||
    null;
  const datasheetUrl = dsHref ? normalizeUrl(dsHref) : null;

  // Technical specifications table
  const specs: Record<string, string> = {};
  $('#product-fullbody table tr, table.tablo tr, table.mceItemTable tr').each((_, tr) => {
    const cells = $(tr)
      .find('th, td')
      .map((__, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
      .get();
    if (cells.length >= 2 && cells[0] && cells[1] && cells[0] !== cells[1]) {
      specs[cells[0]] = cells[1];
    }
  });

  // Image
  const ldImg = Array.isArray(jsonLd?.image) ? jsonLd?.image[0] : jsonLd?.image;
  const imageUrl = ldImg ? normalizeUrl(ldImg) : null;

  return {
    productId,
    sku,
    mpn,
    supplierCode,
    supplier,
    brand,
    title,
    description: jsonLd?.description?.trim() || null,
    categoryPath: jsonLd?.category?.trim() || null,
    packaging,
    url: fullUrl,
    slug,
    imageUrl,
    datasheetUrl,
    price,
    priceBreaks,
    stock,
    specs,
  };
}
