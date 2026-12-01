import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { MotionGlobalConfig } from "framer-motion";
import { afterEach } from "vitest";

// Animations finish instantly in tests so enter/exit states are deterministic.
MotionGlobalConfig.skipAnimations = true;

afterEach(cleanup);

// findBy*/waitFor wait up to 1s by default. The vault hashes passwords with 600,000 PBKDF2 rounds, which
// is slow when many test files run side by side, so wait longer instead of failing at random.
configure({ asyncUtilTimeout: 8000 });

// jsdom does not implement scrolling APIs.
Element.prototype.scrollIntoView ??= function () {};
Element.prototype.scrollTo ??= function () {};

// jsdom does not implement matchMedia.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;
}

// Some Node versions ship a localStorage stub that shadows jsdom's and is unusable.
if (typeof globalThis.localStorage?.clear !== "function") {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
}
