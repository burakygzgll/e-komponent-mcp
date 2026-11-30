import { CONFIG } from '../config.js';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache {
  private store = new Map<string, CacheEntry<unknown>>();

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export class ConcurrencyLimiter {
  private active = 0;
  private queue: Array<() => void> = [];
  private lastStartMs = 0;

  constructor(
    private readonly maxConcurrency: number,
    private readonly minDelayMs: number,
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      const now = Date.now();
      const waitMs = Math.max(0, this.lastStartMs + this.minDelayMs - now);
      this.lastStartMs = now + waitMs;
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      return await task();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export class HttpClient {
  private readonly cache = new TtlCache();
  private readonly limiter: ConcurrencyLimiter;

  constructor(
    maxConcurrency = CONFIG.maxConcurrency,
    minDelayMs = CONFIG.minDelayMs,
  ) {
    this.limiter = new ConcurrencyLimiter(maxConcurrency, minDelayMs);
  }

  async fetchText(url: string, ttlMs = 0): Promise<string> {
    if (ttlMs > 0) {
      const cached = this.cache.get<string>(url);
      if (cached !== undefined) return cached;
    }

    const text = await this.limiter.run(() => this.fetchWithRetry(url, 'text'));
    if (ttlMs > 0) {
      this.cache.set(url, text, ttlMs);
    }
    return text;
  }

  async fetchJson<T>(url: string, ttlMs = 0): Promise<T> {
    if (ttlMs > 0) {
      const cached = this.cache.get<T>(url);
      if (cached !== undefined) return cached;
    }

    const text = await this.limiter.run(() => this.fetchWithRetry(url, 'text'));
    const parsed = JSON.parse(text) as T;
    if (ttlMs > 0) {
      this.cache.set(url, parsed, ttlMs);
    }
    return parsed;
  }

  async fetchBuffer(url: string): Promise<{ buffer: Buffer; contentType: string | null }> {
    return this.limiter.run(() => this.fetchBufferWithRetry(url));
  }

  clearCache(): void {
    this.cache.clear();
  }

  private async fetchWithRetry(url: string, _mode: 'text'): Promise<string> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= CONFIG.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': CONFIG.userAgent,
            'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
            Accept: 'text/html,application/json,application/xhtml+xml,*/*;q=0.8',
          },
          signal: controller.signal,
          redirect: 'follow',
        });

        if (res.status === 429 || res.status >= 500) {
          throw new Error(`HTTP ${res.status} for ${url}`);
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} (${res.statusText}) for ${url}`);
        }
        return await res.text();
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const retryable = msg.includes('HTTP 429') || msg.includes('HTTP 5') || msg.includes('abort') || msg.includes('fetch failed');
        if (!retryable || attempt === CONFIG.maxRetries) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  private async fetchBufferWithRetry(url: string): Promise<{ buffer: Buffer; contentType: string | null }> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= CONFIG.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs * 2);
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': CONFIG.userAgent,
            Accept: 'application/pdf,*/*',
          },
          signal: controller.signal,
          redirect: 'follow',
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} (${res.statusText}) downloading ${url}`);
        }
        const arr = await res.arrayBuffer();
        return {
          buffer: Buffer.from(arr),
          contentType: res.headers.get('content-type'),
        };
      } catch (err) {
        lastError = err;
        if (attempt === CONFIG.maxRetries) throw err;
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }
}

export const httpClient = new HttpClient();
