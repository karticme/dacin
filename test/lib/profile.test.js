import { afterEach, expect, spyOn, test } from "bun:test";
import {
  clearProfileCache,
  fetchAndCacheProfile,
  getProfile,
} from "@/lib/profile";
import { fakeRust } from "../helpers/tauri";

const details = { firstName: "Ada", lastName: "Lovelace", username: "ada" };
const spies = [];

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
});

// WebKit's IndexedDB stores Blobs; Bun's structuredClone, which the fake IndexedDB uses, can't
// copy them. Blobs never change, so keeping the same one is a faithful copy.
function keepBlobsInIndexedDB() {
  const clone = structuredClone;
  const copy = (value) => {
    if (value instanceof Blob) return value;
    if (Array.isArray(value)) return value.map(copy);
    if (value && Object.getPrototypeOf(value) === Object.prototype)
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, copy(inner)]),
      );
    return clone(value);
  };
  spies.push(spyOn(globalThis, "structuredClone").mockImplementation(copy));
}

test("there is no profile before one was fetched", async () => {
  expect(await getProfile()).toBeNull();
});

test("a fetched profile is kept with its photo as a JPEG", async () => {
  keepBlobsInIndexedDB();
  const photos = [];
  spies.push(
    spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      photos.push(blob);
      return "blob:photo";
    }),
  );
  const calls = fakeRust({
    get_profile: { ...details, photoBytes: [255, 216, 255, 0] },
  });

  await fetchAndCacheProfile();

  expect(calls.map(({ cmd }) => cmd)).toEqual(["get_profile"]);
  expect(await getProfile()).toEqual({ ...details, photoUrl: "blob:photo" });
  expect(photos[0].type).toBe("image/jpeg");
  expect([...new Uint8Array(await photos[0].arrayBuffer())]).toEqual([
    255, 216, 255, 0,
  ]);
});

test("a profile without a photo has no photo URL", async () => {
  for (const photoBytes of [[], null, undefined]) {
    fakeRust({ get_profile: { ...details, photoBytes } });
    await fetchAndCacheProfile();
    expect(await getProfile()).toEqual({ ...details, photoUrl: null });
  }
});

test("a profile fetched again replaces the old one", async () => {
  fakeRust({ get_profile: { ...details, photoBytes: [] } });
  await fetchAndCacheProfile();
  fakeRust({ get_profile: { firstName: "Grace", photoBytes: [] } });
  await fetchAndCacheProfile();
  expect(await getProfile()).toEqual({ firstName: "Grace", photoUrl: null });
});

test("a failed fetch keeps the profile already saved", async () => {
  fakeRust({ get_profile: { ...details, photoBytes: [] } });
  await fetchAndCacheProfile();
  fakeRust({
    get_profile: () => Promise.reject("network unreachable"),
  });
  await expect(fetchAndCacheProfile()).rejects.toBe("network unreachable");
  expect(await getProfile()).toEqual({ ...details, photoUrl: null });
});

test("clearing the cache forgets the profile", async () => {
  fakeRust({ get_profile: { ...details, photoBytes: [] } });
  await fetchAndCacheProfile();
  await clearProfileCache();
  expect(await getProfile()).toBeNull();
});
