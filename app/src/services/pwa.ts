import { Capacitor } from '@capacitor/core';

export interface OfflineCacheStatus {
  supported: boolean;
  cachedCount: number;
  totalExpected: number;
}

export function isWebPwaEnvironment(): boolean {
  return !Capacitor.isNativePlatform() && typeof window !== 'undefined';
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function registerPwaServiceWorker(onUpdateAvailable?: () => void): void {
  if (!isWebPwaEnvironment() || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              onUpdateAvailable?.();
            }
          });
        });
      })
      .catch(() => {
        // Silently ignore in unsupported preview contexts
      });
  });
}

export async function getOfflineCacheStatus(): Promise<OfflineCacheStatus> {
  if (!isWebPwaEnvironment() || !('serviceWorker' in navigator)) {
    return { supported: false, cachedCount: 0, totalExpected: 0 };
  }
  const reg = await navigator.serviceWorker.getRegistration('./');
  const worker = reg?.active;
  if (!worker) {
    return { supported: true, cachedCount: 0, totalExpected: 0 };
  }
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      resolve({ supported: true, cachedCount: 0, totalExpected: 0 });
    }, 3000);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      const data = event.data as { cachedCount?: number; totalExpected?: number };
      resolve({
        supported: true,
        cachedCount: data.cachedCount ?? 0,
        totalExpected: data.totalExpected ?? 0,
      });
    };
    worker.postMessage({ type: 'GET_CACHE_STATUS' }, [channel.port2]);
  });
}

export async function precacheAllOfflineAssets(
  onProgress?: (cached: number, total: number) => void,
): Promise<{ cached: number; total: number }> {
  if (!isWebPwaEnvironment() || !('serviceWorker' in navigator)) {
    throw new Error('当前环境不支持离线缓存');
  }
  const reg = await navigator.serviceWorker.ready;
  const worker = reg.active;
  if (!worker) {
    throw new Error('离线服务尚未就绪，请刷新页面后重试');
  }
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      reject(new Error('缓存超时，请检查网络后重试'));
    }, 120_000);
    channel.port1.onmessage = (event) => {
      const data = event.data as {
        type?: string;
        cached?: number;
        total?: number;
        done?: boolean;
      };
      if (data.type === 'PRECACHE_PROGRESS') {
        onProgress?.(data.cached ?? 0, data.total ?? 0);
        if (data.done) {
          window.clearTimeout(timer);
          resolve({ cached: data.cached ?? 0, total: data.total ?? 0 });
        }
      }
    };
    worker.postMessage({ type: 'PRECACHE_ALL' }, [channel.port2]);
  });
}
