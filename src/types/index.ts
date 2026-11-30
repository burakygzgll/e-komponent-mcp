export interface PriceInfo {
  /** Final unit price displayed in TRY (includes VAT, customs, international shipping on e-komponent). */
  priceTry: number | null;
  /** Raw currency price before VAT (e.g. 13.36 USD +KDV). */
  rawPrice: number | null;
  rawCurrency: string | null;
  /** Raw string as shown on site, e.g. "13,36 USD +KDV". */
  rawPriceText: string | null;
  vatIncludedInTry: boolean;
  priceNote: string | null;
}

export interface PriceBreak {
  minQty: number;
  unitPriceTry: number | null;
  rawPrice: number | null;
  rawCurrency: string | null;
  rawText: string;
}

export interface StockInfo {
  inStock: boolean;
  quantity: number | null;
  /** 'local' | 'international' | 'out_of_stock' | 'unknown' */
  stockOrigin: 'local' | 'international' | 'out_of_stock' | 'unknown';
  rawText: string | null;
  leadTime: string | null;
  moq: number;
}

export interface ProductSummary {
  productId: string | null;
  mpn: string | null;
  title: string;
  brand: string | null;
  url: string;
  slug: string;
  imageUrl: string | null;
  price: PriceInfo;
  inStock: boolean | null;
}

export interface ProductDetail {
  productId: string | null;
  sku: string | null;
  mpn: string | null;
  supplierCode: string | null;
  supplier: string | null;
  brand: string | null;
  title: string;
  description: string | null;
  categoryPath: string | null;
  packaging: string | null;
  url: string;
  slug: string;
  imageUrl: string | null;
  datasheetUrl: string | null;
  price: PriceInfo;
  priceBreaks: PriceBreak[];
  stock: StockInfo;
  specs: Record<string, string>;
}

export interface SearchResult {
  query: string;
  totalCount: number | null;
  page: number;
  hasNextPage: boolean;
  products: ProductSummary[];
  categoryBreakdown?: CategoryCount[];
}

export interface CategoryNode {
  id: string;
  parentId: string;
  name: string;
  slug: string;
  url: string;
  children: CategoryNode[];
}

export interface CategoryCount {
  id: string;
  name: string;
  slug: string;
  count: number;
  children?: CategoryCount[];
}

export interface FilterOption {
  id: string;
  name: string;
  count: number;
  selected: boolean;
  paramKey?: string;
}

export interface FilterGroup {
  id: string;
  name: string;
  type: 'brand' | 'property' | 'subcategory' | 'supplier';
  options: FilterOption[];
}

export interface CategoryFiltersResult {
  categorySlug: string;
  currency: string;
  subcategories: CategoryCount[];
  brands: FilterOption[];
  suppliers: FilterOption[];
  properties: FilterGroup[];
  priceRange: {
    min: number | null;
    max: number | null;
    currency: string;
  };
}

export interface BomItemInput {
  part: string;
  quantity: number;
  reference?: string;
}

export interface BomItemResult {
  input: BomItemInput;
  status: 'found_in_stock' | 'found_low_stock' | 'out_of_stock' | 'not_found';
  matchedProduct: {
    mpn: string | null;
    sku: string | null;
    brand: string | null;
    title: string;
    url: string;
    stockQuantity: number | null;
    stockOrigin: StockInfo['stockOrigin'];
    leadTime: string | null;
    moq: number;
    unitPriceTry: number | null;
    rawPrice: number | null;
    rawCurrency: string | null;
    lineTotalTry: number | null;
    datasheetUrl: string | null;
  } | null;
  note?: string;
}

export interface BomCheckResult {
  summary: {
    totalLines: number;
    foundInStock: number;
    foundLowStock: number;
    outOfStock: number;
    notFound: number;
    estimatedTotalTry: number;
    vatIncludedInTry: boolean;
  };
  items: BomItemResult[];
}
