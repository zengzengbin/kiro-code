import type { KiroDesktopApi } from '../../electron/preload';

declare global {
  interface Window {
    kiroApi: KiroDesktopApi;
  }
}

export {};
