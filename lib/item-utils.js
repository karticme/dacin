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
 * Gets a human-readable display string for the item's type/mime.
 * @param {Object} item
 * @returns {string}
 */
export function getItemTypeDisplay(item) {
  if (isFolderItem(item)) return "Folder";
  return item?.mimeType || item?.mime_type || "File";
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

// Marks the folders in `shown` that hold nothing with `isEmpty`.
function markEmptyFolders(shown, items) {
  const parentIds = new Set(items.map(parentOf));
  return shown.map((item) =>
    isFolderItem(item) ? { ...item, isEmpty: !parentIds.has(item.id) } : item,
  );
}

/**
 * Gets the items directly inside a folder.
 * @param {Array} items - List of all channel items
 * @param {string} [folderId] - Empty for the top level
 * @returns {Array}
 */
export function getFolderItems(items, folderId = "") {
  const shown = items.filter((item) => parentOf(item) === folderId);
  return markEmptyFolders(shown, items);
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
  const found = items.filter(
    (item) =>
      item.name?.toLowerCase().includes(text) && (!folderId || isInside(item)),
  );
  return markEmptyFolders(found, items);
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
