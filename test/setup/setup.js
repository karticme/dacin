import "fake-indexeddb/auto";
import { afterEach, beforeEach, mock } from "bun:test";
import { cleanup } from "@testing-library/react";
import { clearMocks } from "@tauri-apps/api/mocks";
import { IDBFactory } from "fake-indexeddb";
import { resetRouter, router } from "../helpers/next";
import { fakeRust } from "../helpers/tauri";

// Bun shares module mocks between test files, so this is the only mock of next/navigation.
mock.module("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => router.pathname,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: (url) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

beforeEach(() => {
  resetRouter();
  globalThis.indexedDB = new IDBFactory();
  fakeRust();
});

afterEach(() => {
  cleanup();
  clearMocks();
  localStorage.clear();
  sessionStorage.clear();
});
