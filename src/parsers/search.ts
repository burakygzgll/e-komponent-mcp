import * as cheerio from 'cheerio';
import { BASE_URL } from '../config.js';
import type { PriceInfo, ProductSummary, SearchResult } from '../types/index.js';

/** Parse Turkish formatted number like "1.234,56" -> 1234.56 */
export function parseTurkishNumber(text: string | null | undefined): number | null {
  if (!text) return null;
  const cleaned = text
    .replace(/[^\d.,-]/g, '')
    .replace(/\.(?=\d{3}(?:[.,]|$))/g, '')
    .replace(',', '.');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

/** Parse raw currency text like "13,36 USD +KDV" -> { rawPrice: 13.36, rawCurrency: "USD" } */
export function parseRawPriceText(rawText: string | null | undefined): {
  rawPrice: number | null;
  rawCurrency: string | null;
} {
  if (!rawText) return { rawPrice: null, rawCurrency: null };
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  const match = normalized.match(/([\d.,]+)\s*(USD|EUR|TL|TRY)/i);
  if (!match) return { rawPrice: null, rawCurrency: null };
  const rawPrice = parseTurkishNumber(match[1]);
  const currency = match[2].toUpperCase() === 'TL' ? 'TRY' : match[2].toUpperCase();
  return { rawPrice, rawCurrency: currency };
}

export function normalizeUrl(href: string | undefined): string {
  if (!href) return BASE_URL;
  if (href.startsWith('http://') || href.startsWith('https://')) return href;
  if (href.startsWith('//')) return `https:${href}`;
  return `${BASE_URL}${href.startsWith('/') ? '' : '/'}${href}`;
}

export function parseProductListHtml(html: string, query: string, page = 1): SearchResult {
  const $ = cheerio.load(html);
  const products: ProductSummary[] = [];

  $('.product-item').each((_, el) => {
    const card = $(el);
    const titleAnchor = card.find('a.product-title').first();
    const href = titleAnchor.attr('href') || card.find('a.image-wrapper').first().attr('href');
    if (!href) return;

    const title = (
      titleAnchor.attr('data-title') ||
      titleAnchor.text() ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    const mpn = card.find('.vitrin-product-code').first().text().replace(/\s+/g, ' ').trim() || null;

    const brandEl = card.find('a.brand-title').first();
    const brand =
      brandEl.find('img').attr('alt')?.trim() ||
      brandEl.text().replace(/\s+/g, ' ').trim() ||
      null;

    const favBtn = card.find('.add-favourite-btn').first();
    const productId = favBtn.attr('data-id')?.trim() || null;

    const imgEl = card.find('img.lazyload, picture img').first();
    const imgSrc = imgEl.attr('data-src') || imgEl.attr('src');
    const imageUrl =
      imgSrc && !imgSrc.includes('lazy_load') ? normalizeUrl(imgSrc) : null;

    const priceTryText = card.find('.current-price .product-price, .product-price').first().text().trim();
    const priceTry = parseTurkishNumber(priceTryText);

    const rawPriceText = card.find('.product-price-raw').first().text().replace(/\s+/g, ' ').trim() || null;
    const { rawPrice, rawCurrency } = parseRawPriceText(rawPriceText);

    const outOfStockText = card.find('.out-of-stock, .tukendi, .badge-danger').text().trim();
    const hasAddToCart = card.find('[onclick*="addToCart"], .add-to-cart-btn').length > 0;
    const inStock = outOfStockText ? false : hasAddToCart ? true : null;

    const price: PriceInfo = {
      priceTry,
      rawPrice,
      rawCurrency,
      rawPriceText,
      vatIncludedInTry: true,
      priceNote: null,
    };

    const slug = href.replace(/^\/+/, '').split('?')[0];
    products.push({
      productId,
      mpn,
      title,
      brand,
      url: normalizeUrl(href),
      slug,
      imageUrl,
      price,
      inStock,
    });
  });

  // Total count: "Toplam 19 ürün bulunmaktadır."
  let totalCount: number | null = null;
  const bodyText = $.root().text();
  const totalMatch = bodyText.match(/Toplam\s+([\d.]+)\s+ürün/i);
  if (totalMatch) {
    totalCount = Number.parseInt(totalMatch[1].replace(/\./g, ''), 10);
    if (!Number.isFinite(totalCount)) totalCount = null;
  }

  // Check if next page link exists in pagination
  const hasNextPage =
    $(`a[href*="pg=${page + 1}"]`).length > 0 ||
    $('.pagination .next:not(.disabled), a.next').length > 0;

  return {
    query,
    totalCount: totalCount ?? products.length,
    page,
    hasNextPage,
    products,
  };
}
