interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

export class AICache {
  private static cache = new Map<string, CacheEntry<any>>();
  private static DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour TTL for static/public AI responses
  private static STORAGE_PREFIX = 'gotrip_aicache_';

  private static getStorageKey(key: string): string {
    return `${this.STORAGE_PREFIX}${key}`;
  }

  public static get<T>(key: string, ttlMs: number = AICache.DEFAULT_TTL_MS): T | null {
    // 1. Check in-memory cache first (0ms)
    const entry = this.cache.get(key);
    if (entry) {
      if (Date.now() - entry.timestamp <= ttlMs) {
        return entry.data as T;
      }
      this.cache.delete(key);
    }

    // 2. Check persistent session storage if available
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const item = window.sessionStorage.getItem(this.getStorageKey(key));
        if (item) {
          const stored: CacheEntry<T> = JSON.parse(item);
          if (Date.now() - stored.timestamp <= ttlMs) {
            this.cache.set(key, stored); // Promote to memory
            return stored.data;
          }
          window.sessionStorage.removeItem(this.getStorageKey(key));
        }
      }
    } catch {
      // Storage unavailable or invalid JSON
    }

    return null;
  }

  public static set<T>(key: string, data: T): void {
    const entry: CacheEntry<T> = {
      data,
      timestamp: Date.now(),
    };

    // 1. In-memory
    this.cache.set(key, entry);

    // 2. Session storage for tab persistence
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(this.getStorageKey(key), JSON.stringify(entry));
      }
    } catch {
      // Quota exceeded or disabled
    }
  }

  public static clear(): void {
    this.cache.clear();
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const toRemove: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i++) {
          const k = window.sessionStorage.key(i);
          if (k && k.startsWith(this.STORAGE_PREFIX)) {
            toRemove.push(k);
          }
        }
        toRemove.forEach(k => window.sessionStorage.removeItem(k));
      }
    } catch {
      // Storage unavailable
    }
  }
}
