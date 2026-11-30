import { BASE_URL } from '../config.js';
import type {
  CategoryCount,
  CategoryFiltersResult,
  CategoryNode,
  FilterGroup,
  FilterOption,
} from '../types/index.js';

interface RawTreeNode {
  ID: string | number;
  PARENT_ID: string | number;
  NAME: string;
  URL: string;
  CHILDREN?: RawTreeNode[];
}

export interface RawCategoryTreeResponse {
  TREE?: RawTreeNode[];
}

interface RawFilterCategory {
  ID: string | number;
  NAME: string;
  URL: string;
  COUNT?: number;
  SELECTED?: number;
  CHILDREN?: RawFilterCategory[];
}

interface RawFilterItem {
  ID: string | number;
  NAME: string;
  COUNT?: number;
  SELECTED?: number;
  URL?: string;
}

interface RawFilterGroup {
  ID?: string | number;
  NAME?: string;
  VALUES?: RawFilterItem[];
  OPTIONS?: RawFilterItem[];
  LIST?: RawFilterItem[];
}

export interface RawFilterResponse {
  TARGET_CURRENCY?: string;
  CATEGORIES?: RawFilterCategory[];
  BRANDS?: RawFilterItem[];
  SUPPLIERS?: RawFilterItem[];
  FILTERS?: RawFilterGroup[];
  PRICE?: {
    MIN?: number | string;
    MAX?: number | string;
    SELECTED_MIN?: number | string;
    SELECTED_MAX?: number | string;
  };
}

function mapTreeNode(raw: RawTreeNode): CategoryNode {
  const slug = String(raw.URL ?? '').replace(/^\/+/, '');
  return {
    id: String(raw.ID),
    parentId: String(raw.PARENT_ID ?? '0'),
    name: String(raw.NAME ?? '').trim(),
    slug,
    url: `${BASE_URL}/${slug}`,
    children: Array.isArray(raw.CHILDREN) ? raw.CHILDREN.map(mapTreeNode) : [],
  };
}

export function parseCategoryTree(raw: RawCategoryTreeResponse): CategoryNode[] {
  if (!Array.isArray(raw.TREE)) return [];
  return raw.TREE.map(mapTreeNode);
}

export function flattenCategories(nodes: CategoryNode[]): CategoryNode[] {
  const out: CategoryNode[] = [];
  const walk = (list: CategoryNode[]) => {
    for (const node of list) {
      out.push(node);
      if (node.children.length > 0) walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

export function findCategoryNode(
  nodes: CategoryNode[],
  identifier: string,
): CategoryNode | undefined {
  const norm = identifier.trim().toLowerCase().replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+/, '');
  const flat = flattenCategories(nodes);
  return (
    flat.find((c) => c.slug.toLowerCase() === norm) ||
    flat.find((c) => c.id === norm) ||
    flat.find((c) => c.name.toLowerCase() === norm)
  );
}

function mapCategoryCount(raw: RawFilterCategory): CategoryCount {
  return {
    id: String(raw.ID),
    name: String(raw.NAME ?? '').trim(),
    slug: String(raw.URL ?? '').replace(/^\/+/, ''),
    count: Number(raw.COUNT ?? 0),
    children: Array.isArray(raw.CHILDREN) && raw.CHILDREN.length > 0
      ? raw.CHILDREN.map(mapCategoryCount)
      : undefined,
  };
}

function mapFilterOption(raw: RawFilterItem): FilterOption {
  return {
    id: String(raw.ID),
    name: String(raw.NAME ?? '').trim(),
    count: Number(raw.COUNT ?? 0),
    selected: Boolean(raw.SELECTED),
  };
}

export function parseCategoryFilters(
  raw: RawFilterResponse,
  categorySlug: string,
): CategoryFiltersResult {
  const currency = raw.TARGET_CURRENCY === 'TL' ? 'TRY' : (raw.TARGET_CURRENCY ?? 'TRY');
  const subcategories = Array.isArray(raw.CATEGORIES)
    ? raw.CATEGORIES.map(mapCategoryCount)
    : [];
  const brands = Array.isArray(raw.BRANDS) ? raw.BRANDS.map(mapFilterOption) : [];
  const suppliers = Array.isArray(raw.SUPPLIERS) ? raw.SUPPLIERS.map(mapFilterOption) : [];

  const properties: FilterGroup[] = [];
  if (Array.isArray(raw.FILTERS)) {
    for (const grp of raw.FILTERS) {
      const items = grp.VALUES ?? grp.OPTIONS ?? grp.LIST ?? [];
      if (!grp.NAME || items.length === 0) continue;
      properties.push({
        id: String(grp.ID ?? grp.NAME),
        name: String(grp.NAME).trim(),
        type: 'property',
        options: items.map(mapFilterOption),
      });
    }
  }

  const minPrice = raw.PRICE?.MIN !== undefined ? Number(raw.PRICE.MIN) : null;
  const maxPrice = raw.PRICE?.MAX !== undefined ? Number(raw.PRICE.MAX) : null;

  return {
    categorySlug,
    currency,
    subcategories,
    brands,
    suppliers,
    properties,
    priceRange: {
      min: Number.isFinite(minPrice as number) ? minPrice : null,
      max: Number.isFinite(maxPrice as number) ? maxPrice : null,
      currency,
    },
  };
}
