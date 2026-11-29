import type { ApiClient } from "./create-api-client";

export interface AppIcon {
  /** A data: URL. The CSP allows images from the app itself and data:, nothing else. */
  url: string;
  /** Nearly all white, so it needs a dark tile to be visible at all. */
  isLight: boolean;
}

const RETRY_MS = 30_000;

/**
 * Every app's logo, fetched once per app and shared by all tiles.
 *
 * An <img src> pointing at core wouldn't work: it can't send the token. So the
 * image is fetched like any other data and shown from a data: URL.
 *
 * Shaped for useSyncExternalStore: peek() is a snapshot, subscribe() listens.
 */
export class AppIconCache {
  readonly #api: ApiClient;
  /** Null: the app has no icon. Missing: not known yet. */
  readonly #icons = new Map<string, AppIcon | null>();
  readonly #loading = new Set<string>();
  readonly #listeners = new Set<() => void>();

  constructor(api: ApiClient) {
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  peek(app: string): AppIcon | null {
    return this.#icons.get(app) ?? null;
  }

  /** Starts loading unless it is already known or on its way. */
  request(app: string): void {
    if (this.#icons.has(app) || this.#loading.has(app)) return;
    this.#loading.add(app);
    this.#load(app)
      .then((icon) => {
        this.#icons.set(app, icon);
        for (const listener of this.#listeners) listener();
      })
      .catch(() => {
        // Initials until then. Core being unreachable is reported by the sidebar.
        window.setTimeout(() => this.request(app), RETRY_MS);
      })
      .finally(() => this.#loading.delete(app));
  }

  async #load(app: string): Promise<AppIcon | null> {
    const png = await this.#api.fetchAppIcon(app);
    if (png === null) return null;
    const url = await toDataUrl(png);
    const image = new Image();
    image.src = url;
    await image.decode();
    return { url, isLight: isNearlyWhite(image) };
  }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("icon was not read as text"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("icon could not be read"));
    reader.readAsDataURL(blob);
  });
}

const SAMPLE_SIZE = 16;

/** Whether the visible part of the image would disappear on a light tile. */
function isNearlyWhite(image: HTMLImageElement): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext("2d");
  if (context === null) return false;
  context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  const { data } = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  let weight = 0;
  let darkest = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] ?? 0;
    const channel = Math.min(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    weight += alpha;
    darkest += alpha * channel;
  }
  return weight > 0 && darkest / weight > 235;
}
