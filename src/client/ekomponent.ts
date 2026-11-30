import { BASE_URL, CONFIG } from '../config.js';
import {
  findCategoryNode,
  flattenCategories,
  parseCategoryFilters,
  parseCategoryTree,
  type RawCategoryTreeResponse,
  type RawFilterResponse,
} from '../parsers/category.js';
import {
  downloadPdfToDisk,
  readPdfText,
  type ReadDatasheetResult,
} from '../parsers/datasheet.js';
import { parseProductDetailHtml } from '../parsers/product.js';
import { normalizeUrl, parseProductListHtml } from '../parsers/search.js';
import type {
  BomCheckResult,
  BomItemInput,
  BomItemResult,
  CategoryFiltersResult,
  CategoryNode,
  ProductDetail,
  SearchResult,
} from '../types/index.js';
import { httpClient } from './http.js';

export type SortOption = 'default' | 'price_asc' | 'price_desc' | 'newest';

const SORT_PARAM_MAP: Record<SortOption, string | undefined> = {
  default: undefined,
  price_asc: '3',
  price_desc: '4',
  newest: '1',
};

export class EKomponentClient {
  async getCategoryTree(): Promise<CategoryNode[]> {
    const raw = await httpClient.fetchJson<RawCategoryTreeResponse>(
      `${BASE_URL}/srv/service/category/getTree`,
      CONFIG.cacheTtl.categoryTreeMs,
    );
    return parseCategoryTree(raw);
  }

  async resolveCategory(identifier: string): Promise<CategoryNode | undefined> {
    const tree = await this.getCategoryTree();
    return findCategoryNode(tree, identifier);
  }

  async browseCategories(parentIdentifier?: string): Promise<{
    parent: { id: string; name: string; slug: string; url: string } | null;
    categories: Array<{
      id: string;
      name: string;
      slug: string;
      url: string;
      subcategoryCount: number;
    }>;
  }> {
    const tree = await this.getCategoryTree();
    if (!parentIdentifier) {
      return {
        parent: null,
        categories: tree.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          url: c.url,
          subcategoryCount: c.children.length,
        })),
      };
    }

    const node = findCategoryNode(tree, parentIdentifier);
    if (!node) {
      throw new Error(`Kategori bulunamadı: "${parentIdentifier}"`);
    }
    return {
      parent: { id: node.id, name: node.name, slug: node.slug, url: node.url },
      categories: node.children.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        url: c.url,
        subcategoryCount: c.children.length,
      })),
    };
  }

  async searchCategories(query: string, limit = 15): Promise<
    Array<{ id: string; name: string; slug: string; url: string; subcategoryCount: number }>
  > {
    const tree = await this.getCategoryTree();
    const flat = flattenCategories(tree);
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const scored = flat
      .map((cat) => {
        const hay = `${cat.name} ${cat.slug}`.toLowerCase();
        let score = 0;
        if (cat.name.toLowerCase() === query.trim().toLowerCase()) score += 100;
        for (const t of terms) {
          if (hay.includes(t)) score += 10;
        }
        return { cat, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.cat.name.length - b.cat.name.length);

    return scored.slice(0, limit).map(({ cat }) => ({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      url: cat.url,
      subcategoryCount: cat.children.length,
    }));
  }

  async getCategoryFilters(categoryIdentifier: string): Promise<CategoryFiltersResult> {
    const cat = await this.resolveCategory(categoryIdentifier);
    const slug = cat ? cat.slug : categoryIdentifier.replace(/^\/+/, '');
    const raw = await httpClient.fetchJson<RawFilterResponse>(
      `${BASE_URL}/srv/service/filter/get/categories-brands-filters-price?link=${encodeURIComponent(slug)}`,
      CONFIG.cacheTtl.filtersMs,
    );
    return parseCategoryFilters(raw, slug);
  }

  async searchProducts(params: {
    query: string;
    category?: string;
    inStock?: boolean;
    sort?: SortOption;
    page?: number;
    pageSize?: number;
    includeCategoryBreakdown?: boolean;
  }): Promise<SearchResult> {
    const page = params.page ?? 1;
    const qs = new URLSearchParams({ q: params.query });

    if (params.category) {
      const cat = await this.resolveCategory(params.category);
      qs.set('category', cat ? cat.id : params.category);
    }
    if (params.inStock) qs.set('stock', '1');
    const sortVal = params.sort ? SORT_PARAM_MAP[params.sort] : undefined;
    if (sortVal) qs.set('sort', sortVal);
    if (page > 1) qs.set('pg', String(page));

    const url = `${BASE_URL}/arama?${qs.toString()}`;
    const html = await httpClient.fetchText(url, CONFIG.cacheTtl.searchMs);
    const result = parseProductListHtml(html, params.query, page);

    if (params.pageSize && result.products.length > params.pageSize) {
      result.products = result.products.slice(0, params.pageSize);
    }

    if (params.includeCategoryBreakdown !== false) {
      try {
        const filterRaw = await httpClient.fetchJson<RawFilterResponse>(
          `${BASE_URL}/srv/service/filter/get/categories-brands-filters-price?link=arama&q=${encodeURIComponent(params.query)}`,
          CONFIG.cacheTtl.searchMs,
        );
        const parsed = parseCategoryFilters(filterRaw, 'arama');
        if (parsed.subcategories.length > 0) {
          result.categoryBreakdown = parsed.subcategories;
        }
      } catch {
        // non-fatal
      }
    }

    return result;
  }

  async filterProducts(params: {
    category: string;
    brand?: string;
    query?: string;
    inStock?: boolean;
    minPrice?: number;
    maxPrice?: number;
    sort?: SortOption;
    page?: number;
    pageSize?: number;
  }): Promise<SearchResult> {
    const page = params.page ?? 1;
    const cat = await this.resolveCategory(params.category);
    const slug = cat ? cat.slug : params.category.replace(/^\/+/, '');
    const qs = new URLSearchParams();

    if (params.brand) {
      // Allow brand name or numeric ID
      if (/^\d+$/.test(params.brand.trim())) {
        qs.set('brand', params.brand.trim());
      } else {
        const filters = await this.getCategoryFilters(slug);
        const match = filters.brands.find(
          (b) => b.name.toLowerCase().includes(params.brand!.trim().toLowerCase()),
        );
        if (match) qs.set('brand', match.id);
      }
    }
    if (params.inStock) qs.set('stock', '1');
    if (params.minPrice !== undefined || params.maxPrice !== undefined) {
      const min = params.minPrice ?? 0;
      const max = params.maxPrice ?? 9999999;
      qs.set('price', `${min}-${max}`);
    }
    const sortVal = params.sort ? SORT_PARAM_MAP[params.sort] : undefined;
    if (sortVal) qs.set('sort', sortVal);
    if (page > 1) qs.set('pg', String(page));

    const queryStr = qs.toString();
    const url = `${BASE_URL}/${slug}${queryStr ? `?${queryStr}` : ''}`;
    const html = await httpClient.fetchText(url, CONFIG.cacheTtl.searchMs);
    const result = parseProductListHtml(html, params.query ?? slug, page);

    if (params.query) {
      const q = params.query.trim().toLowerCase();
      result.products = result.products.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          (p.mpn?.toLowerCase().includes(q) ?? false) ||
          (p.brand?.toLowerCase().includes(q) ?? false),
      );
    }

    if (params.pageSize && result.products.length > params.pageSize) {
      result.products = result.products.slice(0, params.pageSize);
    }

    return result;
  }

  async getProduct(identifier: string): Promise<ProductDetail> {
    const trimmed = identifier.trim();
    let targetUrl: string;

    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      targetUrl = trimmed;
    } else if (trimmed.startsWith('/')) {
      targetUrl = normalizeUrl(trimmed);
    } else if (trimmed.includes('-') && !trimmed.includes(' ') && trimmed === trimmed.toLowerCase()) {
      // Looks like a slug, try direct first and fall back to search if 404
      try {
        const directUrl = `${BASE_URL}/${trimmed}`;
        const html = await httpClient.fetchText(directUrl, CONFIG.cacheTtl.productMs);
        const detail = parseProductDetailHtml(html, directUrl);
        if (detail.mpn || detail.sku || detail.price.priceTry !== null) {
          return detail;
        }
      } catch {
        // fall through to search
      }
      targetUrl = await this.resolveProductUrlBySearch(trimmed);
    } else {
      targetUrl = await this.resolveProductUrlBySearch(trimmed);
    }

    const html = await httpClient.fetchText(targetUrl, CONFIG.cacheTtl.productMs);
    return parseProductDetailHtml(html, targetUrl);
  }

  private async resolveProductUrlBySearch(partOrQuery: string): Promise<string> {
    const search = await this.searchProducts({
      query: partOrQuery,
      includeCategoryBreakdown: false,
    });
    if (search.products.length === 0) {
      throw new Error(`Ürün bulunamadı: "${partOrQuery}"`);
    }
    const norm = partOrQuery.trim().toLowerCase();
    const exact = search.products.find(
      (p) => p.mpn?.toLowerCase() === norm || p.slug.toLowerCase() === norm,
    );
    return (exact ?? search.products[0]).url;
  }

  async compareProducts(identifiers: string[]): Promise<{
    products: ProductDetail[];
    comparisonTable: Array<Record<string, string | number | boolean | null>>;
    specKeys: string[];
  }> {
    const details = await Promise.all(identifiers.map((id) => this.getProduct(id)));
    const allSpecKeys = new Set<string>();
    for (const d of details) {
      for (const k of Object.keys(d.specs)) allSpecKeys.add(k);
    }
    const specKeys = [...allSpecKeys];

    const comparisonTable = details.map((d) => ({
      mpn: d.mpn,
      sku: d.sku,
      brand: d.brand,
      title: d.title,
      priceTry: d.price.priceTry,
      rawPriceText: d.price.rawPriceText,
      inStock: d.stock.inStock,
      stockQuantity: d.stock.quantity,
      stockOrigin: d.stock.stockOrigin,
      leadTime: d.stock.leadTime,
      moq: d.stock.moq,
      packaging: d.packaging,
      datasheetUrl: d.datasheetUrl,
      url: d.url,
    }));

    return { products: details, comparisonTable, specKeys };
  }

  async checkBom(items: BomItemInput[]): Promise<BomCheckResult> {
    const results: BomItemResult[] = await Promise.all(
      items.map(async (input): Promise<BomItemResult> => {
        try {
          const detail = await this.getProduct(input.part);
          const effectiveQty = Math.max(input.quantity, detail.stock.moq);
          let unitPriceTry = detail.price.priceTry;

          // Apply best price break if available
          if (detail.priceBreaks.length > 0) {
            const applicable = detail.priceBreaks
              .filter((b) => b.minQty <= effectiveQty && b.unitPriceTry !== null)
              .sort((a, b) => b.minQty - a.minQty);
            if (applicable[0]?.unitPriceTry !== null && applicable[0]?.unitPriceTry !== undefined) {
              unitPriceTry = applicable[0].unitPriceTry;
            }
          }

          const lineTotalTry =
            unitPriceTry !== null ? Number((unitPriceTry * effectiveQty).toFixed(2)) : null;

          let status: BomItemResult['status'];
          let note: string | undefined;

          if (!detail.stock.inStock) {
            status = 'out_of_stock';
          } else if (
            detail.stock.quantity !== null &&
            detail.stock.quantity < input.quantity
          ) {
            status = 'found_low_stock';
            note = `İstenen adet (${input.quantity}) stoktan (${detail.stock.quantity}) fazla.`;
          } else {
            status = 'found_in_stock';
          }

          if (detail.stock.moq > input.quantity) {
            note = [note, `MOQ ${detail.stock.moq} adet üzerinden hesaplandı.`]
              .filter(Boolean)
              .join(' ');
          }

          return {
            input,
            status,
            matchedProduct: {
              mpn: detail.mpn,
              sku: detail.sku,
              brand: detail.brand,
              title: detail.title,
              url: detail.url,
              stockQuantity: detail.stock.quantity,
              stockOrigin: detail.stock.stockOrigin,
              leadTime: detail.stock.leadTime,
              moq: detail.stock.moq,
              unitPriceTry,
              rawPrice: detail.price.rawPrice,
              rawCurrency: detail.price.rawCurrency,
              lineTotalTry,
              datasheetUrl: detail.datasheetUrl,
            },
            note,
          };
        } catch (err) {
          return {
            input,
            status: 'not_found',
            matchedProduct: null,
            note: err instanceof Error ? err.message : String(err),
          };
        }
      }),
    );

    const summary = {
      totalLines: results.length,
      foundInStock: results.filter((r) => r.status === 'found_in_stock').length,
      foundLowStock: results.filter((r) => r.status === 'found_low_stock').length,
      outOfStock: results.filter((r) => r.status === 'out_of_stock').length,
      notFound: results.filter((r) => r.status === 'not_found').length,
      estimatedTotalTry: Number(
        results
          .reduce((acc, r) => acc + (r.matchedProduct?.lineTotalTry ?? 0), 0)
          .toFixed(2),
      ),
      vatIncludedInTry: true,
    };

    return { summary, items: results };
  }

  async downloadDatasheet(params: {
    product?: string;
    url?: string;
    directory?: string;
    overwrite?: boolean;
  }): Promise<{
    filePath: string;
    datasheetUrl: string;
    cached: boolean;
    sizeBytes: number;
    mpn?: string | null;
  }> {
    let datasheetUrl = params.url?.trim();
    let suggestedName = 'datasheet';
    let mpn: string | null | undefined;

    if (!datasheetUrl) {
      if (!params.product) {
        throw new Error("'product' veya 'url' parametrelerinden biri gereklidir.");
      }
      const detail = await this.getProduct(params.product);
      if (!detail.datasheetUrl) {
        throw new Error(`Bu ürün için datasheet bağlantısı bulunamadı: ${detail.mpn ?? detail.title}`);
      }
      datasheetUrl = detail.datasheetUrl;
      mpn = detail.mpn;
      suggestedName = detail.mpn || detail.sku || detail.slug;
    } else {
      const urlPart = datasheetUrl.split('/').pop()?.split('?')[0];
      if (urlPart) suggestedName = decodeURIComponent(urlPart);
    }

    const dl = await downloadPdfToDisk(
      datasheetUrl,
      suggestedName,
      params.directory,
      params.overwrite ?? false,
    );

    return {
      ...dl,
      datasheetUrl,
      mpn,
    };
  }

  async readDatasheet(params: {
    product?: string;
    url?: string;
    search?: string;
    pages?: string;
    maxChars?: number;
  }): Promise<ReadDatasheetResult & { datasheetUrl: string }> {
    const dl = await this.downloadDatasheet({
      product: params.product,
      url: params.url,
    });
    const read = await readPdfText(dl.filePath, {
      search: params.search,
      pages: params.pages,
      maxChars: params.maxChars,
    });
    return {
      ...read,
      datasheetUrl: dl.datasheetUrl,
    };
  }
}

export const eKomponentClient = new EKomponentClient();
