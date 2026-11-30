import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConcurrencyLimiter, TtlCache } from '../../src/client/http.js';
import {
  findCategoryNode,
  flattenCategories,
  parseCategoryFilters,
  parseCategoryTree,
  type RawCategoryTreeResponse,
  type RawFilterResponse,
} from '../../src/parsers/category.js';
import { parsePageRange, sanitizeFilename } from '../../src/parsers/datasheet.js';
import { parseProductDetailHtml } from '../../src/parsers/product.js';
import {
  parseProductListHtml,
  parseRawPriceText,
  parseTurkishNumber,
} from '../../src/parsers/search.js';

const FIX_DIR = path.resolve(import.meta.dirname, '../fixtures');
const readFix = (name: string) => fs.readFileSync(path.join(FIX_DIR, name), 'utf8');

describe('number & price helpers', () => {
  it('parses Turkish formatted numbers', () => {
    expect(parseTurkishNumber('812,51')).toBe(812.51);
    expect(parseTurkishNumber('2.341,89 TL')).toBe(2341.89);
    expect(parseTurkishNumber('13,36')).toBe(13.36);
    expect(parseTurkishNumber('')).toBeNull();
  });

  it('parses raw currency strings', () => {
    expect(parseRawPriceText('13,36 USD +KDV')).toEqual({
      rawPrice: 13.36,
      rawCurrency: 'USD',
    });
    expect(parseRawPriceText('1.250,00 TL +KDV')).toEqual({
      rawPrice: 1250,
      rawCurrency: 'TRY',
    });
  });
});

describe('search parser (fixture: search-stm32.html)', () => {
  it('extracts product cards, total count, prices, and MPNs', () => {
    const html = readFix('search-stm32.html');
    const result = parseProductListHtml(html, 'STM32F103', 1);

    expect(result.totalCount).toBe(19);
    expect(result.products.length).toBeGreaterThan(10);

    const first = result.products[0];
    expect(first.mpn).toBe('STM32F103VBT7');
    expect(first.brand).toBe('STMicroelectronics');
    expect(first.price.priceTry).toBeGreaterThan(0);
    expect(first.price.rawCurrency).toBe('USD');
    expect(first.url).toContain('https://www.e-komponent.com/');
  });
});

describe('product detail parser (fixture: product-stm32.html)', () => {
  it('extracts JSON-LD, specs, stock origin, lead time, prices, and datasheet URL', () => {
    const html = readFix('product-stm32.html');
    const detail = parseProductDetailHtml(
      html,
      'https://www.e-komponent.com/stm32f103vbt7-stmicroelectronics-mikrodenetleyici-ic',
    );

    expect(detail.mpn).toBe('STM32F103VBT7');
    expect(detail.sku).toBe('T48533');
    expect(detail.brand).toBe('STMicroelectronics');
    expect(detail.supplierCode).toBe('497-11536-ND');
    expect(detail.packaging).toBe('Tray');
    expect(detail.price.priceTry).toBeCloseTo(812.51, 2);
    expect(detail.price.rawPrice).toBeCloseTo(13.36, 2);
    expect(detail.price.rawCurrency).toBe('USD');
    expect(detail.stock.inStock).toBe(true);
    expect(detail.stock.quantity).toBe(496);
    expect(detail.stock.stockOrigin).toBe('international');
    expect(detail.stock.leadTime).toContain('7 - 10');
    expect(detail.datasheetUrl).toContain('.pdf');
    expect(detail.specs['Çekirdek İşlemcisi']).toContain('Cortex');
    expect(detail.specs['Hız']).toBe('72MHz');
  });
});

describe('category & filter parsers (fixtures: category-tree.json, filter-mcu.json)', () => {
  it('parses category tree and resolves nodes by slug, id, or name', () => {
    const raw = JSON.parse(readFix('category-tree.json')) as RawCategoryTreeResponse;
    const tree = parseCategoryTree(raw);
    expect(tree.length).toBeGreaterThan(5);

    const flat = flattenCategories(tree);
    expect(flat.length).toBeGreaterThan(50);

    const mcu = findCategoryNode(tree, 'gomulu-mikrodenetleyici');
    expect(mcu).toBeDefined();
    expect(mcu?.name).toContain('Mikrodenetleyici');
  });

  it('parses category filter JSON response', () => {
    const raw = JSON.parse(readFix('filter-mcu.json')) as RawFilterResponse;
    const filters = parseCategoryFilters(raw, 'gomulu-mikrodenetleyici');

    expect(filters.currency).toBe('TRY');
    expect(filters.brands.length).toBeGreaterThan(0);
    expect(filters.priceRange.min).toBe(27);
    expect(filters.priceRange.max).toBe(9259);
  });
});

describe('datasheet & cache utilities', () => {
  it('parses page ranges safely', () => {
    expect(parsePageRange('1-3, 7, 100', 10)).toEqual([1, 2, 3, 7]);
    expect(sanitizeFilename('STM32F103x8,B.pdf')).toBe('STM32F103x8_B.pdf');
  });

  it('expires TTL cache entries', async () => {
    const cache = new TtlCache();
    cache.set('k', 'v', 30);
    expect(cache.get('k')).toBe('v');
    await new Promise((r) => setTimeout(r, 45));
    expect(cache.get('k')).toBeUndefined();
  });

  it('limits concurrency', async () => {
    const limiter = new ConcurrencyLimiter(2, 0);
    let current = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        limiter.run(async () => {
          current++;
          peak = Math.max(peak, current);
          await new Promise((r) => setTimeout(r, 15));
          current--;
        }),
      ),
    );
    expect(peak).toBeLessThanOrEqual(2);
  });
});
