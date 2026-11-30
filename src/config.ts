import os from 'node:os';
import path from 'node:path';

export const BASE_URL = 'https://www.e-komponent.com';

export const CONFIG = {
  baseUrl: BASE_URL,
  userAgent:
    process.env.EKOMPONENT_USER_AGENT ??
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  maxConcurrency: Number(process.env.EKOMPONENT_MAX_CONCURRENCY ?? 3),
  minDelayMs: Number(process.env.EKOMPONENT_MIN_DELAY_MS ?? 150),
  requestTimeoutMs: Number(process.env.EKOMPONENT_TIMEOUT_MS ?? 20_000),
  maxRetries: Number(process.env.EKOMPONENT_MAX_RETRIES ?? 2),
  cacheTtl: {
    categoryTreeMs: 60 * 60 * 1000, // 1 hour
    filtersMs: 15 * 60 * 1000,      // 15 minutes
    searchMs: 5 * 60 * 1000,        // 5 minutes
    productMs: 5 * 60 * 1000,       // 5 minutes
  },
  defaultDownloadDir:
    process.env.EKOMPONENT_DOWNLOAD_DIR ??
    path.join(os.homedir(), 'Downloads', 'ekomponent-datasheets'),
} as const;
