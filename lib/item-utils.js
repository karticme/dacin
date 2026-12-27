import { formatFileSize } from "@/lib/formats";
import { itemThumbnails } from "@/lib/item-thumbnails";

/**
 * Utilities for file and folder items (type checking, thumbnails, breadcrumb calculation, sorting).
 */

/**
 * Checks whether an item is a folder.
 * @param {Object} item
 * @returns {boolean}
 */
export function isFolderItem(item) {
  if (!item) return false;
  return (
    item.itemType === "folder" ||
    item.type === "folder" ||
    item.item_type === "folder"
  );
}

/**
 * Splits a file name into the part people edit and its extension, dot included.
 * @param {string} name
 * @returns {[string, string]}
 */
export function splitFileName(name) {
  const [, base = name, extension = ""] = name.match(/^(.+)(\.[^.\s]+)$/) ?? [];
  return [base, extension];
}

function fileType(name = "") {
  return itemThumbnails[name.slice(name.lastIndexOf(".")).toLowerCase()];
}

/**
 * How to draw a file's own thumbnail, or a falsy value when it only gets an icon.
 * @param {Object} item
 * @returns {"image"|"video"|"pdf"|"font"|false|undefined}
 */
export function getThumbnailKind(item) {
  return !isFolderItem(item) && fileType(item.name)?.generate;
}

/**
 * Gets the URL of the icon for an item's type.
 * @param {Object} item
 * @returns {string}
 */
export function getItemThumbnail(item) {
  if (isFolderItem(item)) {
    return item.isEmpty
      ? "/item-thumbnails/empty_folder.webp"
      : "/item-thumbnails/folder.webp";
  }
  return `/item-thumbnails/${fileType(item?.name)?.thumbnail ?? "clean_file.webp"}`;
}

/**
 * An item's type to show: Folder, a file's extension in capitals (PNG), or File without one.
 * @param {Object} item
 * @returns {string}
 */
export function getItemTypeDisplay(item) {
  if (isFolderItem(item)) return "Folder";
  return (
    splitFileName(item?.name ?? "")[1]
      .slice(1)
      .toUpperCase() || "File"
  );
}

/**
 * An item's size to show: an empty folder is 0 KB, an empty file shows nothing.
 * @param {Object} item
 * @returns {string}
 */
export function getItemSizeDisplay(item) {
  return formatFileSize(item.size) || (isFolderItem(item) ? "0 KB" : "");
}

/**
 * Builds the breadcrumb hierarchy for a given folder in the items list.
 * @param {Array} items - List of all channel items
 * @param {string} currentFolderId - ID of current folder or empty string for root
 * @param {string} rootName - Display name of root channel
 * @returns {Array<{id: string, name: string}>}
 */
export function buildFolderBreadcrumbs(
  items = [],
  currentFolderId = "",
  rootName = "Channel",
) {
  const root = [{ id: "", name: rootName || "Channel" }];
  if (!currentFolderId) return root;

  const folderChain = [];
  let currentId = currentFolderId;
  let guard = 0;

  while (currentId && guard < 50) {
    guard++;
    const folder = items.find((i) => i.id === currentId && isFolderItem(i));
    if (!folder) break;
    folderChain.unshift({ id: folder.id, name: folder.name });
    currentId = parentOf(folder);
  }

  return [...root, ...folderChain];
}

function parentOf(item) {
  return item?.parentId || item?.parent_id || "";
}

/**
 * Gives every folder the size of all files inside it at any depth, and `isEmpty` when it holds
 * nothing at all.
 * @param {Array} items - List of all channel items
 * @returns {Array}
 */
export function withFolderDetails(items) {
  const parents = new Map(items.map((item) => [item.id, parentOf(item)]));
  const parentIds = new Set(parents.values());
  const sizes = new Map();
  for (const item of items) {
    if (isFolderItem(item)) continue;
    // Folders that contain each other would never end.
    const counted = new Set();
    let folderId = parentOf(item);
    while (folderId && !counted.has(folderId)) {
      counted.add(folderId);
      sizes.set(folderId, (sizes.get(folderId) ?? 0) + item.size);
      folderId = parents.get(folderId);
    }
  }
  return items.map((item) =>
    isFolderItem(item)
      ? {
          ...item,
          size: sizes.get(item.id) ?? 0,
          isEmpty: !parentIds.has(item.id),
        }
      : item,
  );
}

/**
 * Whether dropping `moved` on a folder changes anything and keeps every folder reachable: no
 * folder can go into itself or below itself.
 * @param {Array} items - List of all channel items
 * @param {Array} moved
 * @param {string} folderId - Empty for the top level
 * @returns {boolean}
 */
export function canMoveInto(items, moved, folderId) {
  if (moved.every((item) => parentOf(item) === folderId)) return false;
  const movedIds = new Set(moved.map((item) => item.id));
  const byId = new Map(items.map((item) => [item.id, item]));
  // No folder is deeper than there are items; folders inside each other would never end.
  for (let id = folderId, depth = 0; id && depth <= items.length; depth++) {
    if (movedIds.has(id)) return false;
    id = parentOf(byId.get(id));
  }
  return true;
}

/**
 * Where a file drag from the computer is, in CSS pixels. Tauri calls its position physical, but
 * underneath (wry) macOS reports points and Linux widget pixels, which are CSS pixels already;
 * only Windows reports physical pixels.
 * @param {{x: number, y: number}} position
 * @param {boolean} windows
 * @param {number} ratio - `devicePixelRatio`
 * @returns {[number, number]}
 */
export function fileDragPoint({ x, y }, windows, ratio) {
  const scale = windows ? ratio : 1;
  return [x / scale, y / scale];
}

/**
 * The folder that files dropped from the computer onto `element` go into: the folder item under
 * it, or the open folder. Null outside the items area, or when no folder is open (`folderId`).
 * @param {Element | null} element
 * @param {Element | null} area
 * @param {string | null} folderId - Empty for the top level
 * @returns {string | null}
 */
export function fileDropFolder(element, area, folderId) {
  if (folderId === null || !element || !area?.contains(element)) return null;
  return element.closest("[data-drop-folder]")?.dataset.dropFolder ?? folderId;
}

/**
 * Gets the items directly inside a folder.
 * @param {Array} items - List of all channel items
 * @param {string} [folderId] - Empty for the top level
 * @returns {Array}
 */
export function getFolderItems(items, folderId = "") {
  return items.filter((item) => parentOf(item) === folderId);
}

/**
 * Finds items by name inside a folder and its subfolders, or in the whole channel.
 * @param {Array} items - List of all channel items
 * @param {string} folderId - Empty for the whole channel
 * @param {string} query
 * @returns {Array}
 */
export function searchItems(items, folderId, query) {
  const text = query.trim().toLowerCase();
  const byId = new Map(items.map((item) => [item.id, item]));
  const isInside = (item) => {
    let parentId = parentOf(item);
    // No folder is deeper than there are items; folders inside each other would never end.
    for (let depth = 0; parentId && depth < items.length; depth++) {
      if (parentId === folderId) return true;
      parentId = parentOf(byId.get(parentId));
    }
    return false;
  };
  return items.filter(
    (item) =>
      item.name?.toLowerCase().includes(text) && (!folderId || isInside(item)),
  );
}

const collator = new Intl.Collator(undefined, { numeric: true });
const byName = (a, b) => collator.compare(a.name, b.name);
const COMPARATORS = {
  name: byName,
  type: (a, b) =>
    collator.compare(getItemTypeDisplay(a), getItemTypeDisplay(b)) ||
    byName(a, b),
  size: (a, b) => b.size - a.size || byName(a, b),
  // Telegram message ids only go up, so the highest one is the newest item.
  created: (a, b) => b.messageId - a.messageId,
};

/**
 * Sorts items with folders first: names and types A to Z, largest and newest first.
 * @param {Array} items
 * @param {"name"|"type"|"size"|"created"} order
 * @returns {Array}
 */
export function sortItems(items, order) {
  return [...items].sort(
    (a, b) => isFolderItem(b) - isFolderItem(a) || COMPARATORS[order](a, b),
  );
}
