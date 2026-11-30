import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';
import { httpClient } from '../client/http.js';
import { CONFIG } from '../config.js';

export function resolveSafeDirectory(dir?: string): string {
  const raw = dir?.trim() || CONFIG.defaultDownloadDir;
  const expanded = raw.startsWith('~/') || raw.startsWith('~\\')
    ? path.join(os.homedir(), raw.slice(2))
    : raw;
  const resolved = path.resolve(expanded);
  const home = path.resolve(os.homedir());
  if (!resolved.toLowerCase().startsWith(home.toLowerCase())) {
    throw new Error(`Güvenlik: İndirme klasörü kullanıcı ana dizini (${home}) içinde olmalıdır.`);
  }
  return resolved;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120) || 'datasheet';
}

export async function downloadPdfToDisk(
  url: string,
  suggestedName: string,
  directory?: string,
  overwrite = false,
): Promise<{ filePath: string; cached: boolean; sizeBytes: number }> {
  const targetDir = resolveSafeDirectory(directory);
  await fs.mkdir(targetDir, { recursive: true });

  const baseName = sanitizeFilename(suggestedName);
  const fileName = baseName.toLowerCase().endsWith('.pdf') ? baseName : `${baseName}.pdf`;
  const filePath = path.join(targetDir, fileName);

  if (!overwrite) {
    try {
      const stat = await fs.stat(filePath);
      if (stat.size > 0) {
        return { filePath, cached: true, sizeBytes: stat.size };
      }
    } catch {
      // not cached yet
    }
  }

  const { buffer } = await httpClient.fetchBuffer(url);
  await fs.writeFile(filePath, buffer);
  return { filePath, cached: false, sizeBytes: buffer.byteLength };
}

export function parsePageRange(rangeStr: string, totalPages: number): number[] {
  const pages = new Set<number>();
  for (const part of rangeStr.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const dash = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (dash) {
      const start = Math.max(1, Number.parseInt(dash[1], 10));
      const end = Math.min(totalPages, Number.parseInt(dash[2], 10));
      for (let p = start; p <= end; p++) pages.add(p);
    } else {
      const single = Number.parseInt(trimmed, 10);
      if (single >= 1 && single <= totalPages) pages.add(single);
    }
  }
  return [...pages].sort((a, b) => a - b);
}

export interface ReadDatasheetResult {
  filePath: string;
  totalPages: number;
  returnedPages: number[];
  matchedPages?: Array<{ page: number; score: number; snippet: string }>;
  text: string;
  truncated: boolean;
}

export async function readPdfText(
  filePath: string,
  options: { search?: string; pages?: string; maxChars?: number } = {},
): Promise<ReadDatasheetResult> {
  const maxChars = options.maxChars ?? 25_000;
  const data = new Uint8Array(await fs.readFile(filePath));
  const pdf = await getDocumentProxy(data);
  const { totalPages, text: pageTexts } = await extractText(pdf, { mergePages: false });

  let selectedPages: number[] = [];
  let matchedPages: Array<{ page: number; score: number; snippet: string }> | undefined;

  if (options.pages) {
    selectedPages = parsePageRange(options.pages, totalPages);
  } else if (options.search) {
    const terms = options.search
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const scored: Array<{ page: number; score: number; snippet: string }> = [];
    for (let i = 0; i < pageTexts.length; i++) {
      const content = pageTexts[i] ?? '';
      const lower = content.toLowerCase();
      let score = 0;
      let firstPos = -1;
      for (const term of terms) {
        let pos = lower.indexOf(term);
        if (pos !== -1 && (firstPos === -1 || pos < firstPos)) firstPos = pos;
        while (pos !== -1) {
          score++;
          pos = lower.indexOf(term, pos + term.length);
        }
      }
      if (score > 0) {
        const start = Math.max(0, firstPos - 80);
        const snippet = content.slice(start, start + 240).replace(/\s+/g, ' ').trim();
        scored.push({ page: i + 1, score, snippet });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.page - b.page);
    matchedPages = scored.slice(0, 15);
    selectedPages = scored.slice(0, 5).map((m) => m.page).sort((a, b) => a - b);
  } else {
    selectedPages = Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  let combined = '';
  const returnedPages: number[] = [];
  let truncated = false;

  for (const pageNum of selectedPages) {
    const chunk = `\n--- Sayfa ${pageNum}/${totalPages} ---\n${pageTexts[pageNum - 1] ?? ''}\n`;
    if (combined.length + chunk.length > maxChars) {
      const remaining = maxChars - combined.length;
      if (remaining > 200) {
        combined += chunk.slice(0, remaining);
        returnedPages.push(pageNum);
      }
      truncated = true;
      break;
    }
    combined += chunk;
    returnedPages.push(pageNum);
  }

  return {
    filePath,
    totalPages,
    returnedPages,
    matchedPages,
    text: combined.trim(),
    truncated,
  };
}
