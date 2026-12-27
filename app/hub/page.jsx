"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import HubSidebar from "@/components/hub-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import ActionBar from "@/components/action-bar";
import { Tabs, TabsPanel } from "@/components/ui/tabs";
import CurrentPath from "@/components/current-path";
import SearchScope from "@/components/search-scope";
import GridView from "@/components/view/grid-view";
import ListView from "@/components/view/list-view";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Upload01Icon,
  FolderAddIcon,
  Hugeicons,
} from "@/components/utils/hugeicons";
import { Button } from "@/components/ui/button";
import { Loader } from "@/components/ui/loader";
import AddFolderModal from "@/components/models/add-folder";
import RenameModal from "@/components/models/rename-item";
import DeleteModal from "@/components/models/delete-item";
import {
  canHideTransfers,
  isTransferActive,
  nextOpening,
} from "@/components/models/transfers-sheet";
import { toastManager } from "@/components/ui/toast";
import {
  restoreSession,
  verifySession,
  setupStorage,
  getCachedFiles,
  listFiles,
  createFolder,
  uploadFiles,
  uploadDropped,
  forgetDropped,
  downloadFiles,
  openFile,
  cancelTransfer,
  renameItem,
  deleteItem,
  moveItems,
} from "@/lib/telegram";
import {
  isFolderItem,
  buildFolderBreadcrumbs,
  canMoveInto,
  fileDragPoint,
  fileDropFolder,
  getFolderItems,
  searchItems,
  sortItems,
  withFolderDetails,
} from "@/lib/item-utils";
import { getNextIndex } from "@/lib/shortcuts";
import { nextSelection } from "@/lib/selection";
import { isMac, isWindows } from "@/lib/utils";
import { drawUpload, loadThumbnail } from "@/lib/thumbnails";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { useItemDrag } from "@/hooks/use-item-drag";
import { useRectSelect } from "@/hooks/use-rect-select";

const HIDE_TRANSFERS_AFTER_MS = 8000;
const NO_SELECTION = { ids: [], anchor: null };
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const forgetFailed = (error) =>
  console.error("[drop] Can't forget dropped files:", error);

export default function Layout() {
  const router = useRouter();
  const [view, setView] = useState("grid");
  const [activeChannel, setActiveChannel] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [visitedFolderId, setVisitedFolderId] = useState("");
  const [history, setHistory] = useState([""]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState("folder");
  const [sortOrder, setSortOrder] = useState("created");
  const [transfers, setTransfers] = useState([]);
  const [transfersOpen, setTransfersOpen] = useState(false);
  // Files downloaded to open them, as item id → transfer id: a loader on their thumbnail shows
  // them, not the transfers sheet, which is for uploads and downloads.
  const [opening, setOpening] = useState(() => new Map());
  // `anchor` is the item clicked last: where Shift starts and the arrow keys move on from.
  const [selection, setSelection] = useState(NO_SELECTION);
  // Closing keeps the item, so the dialog doesn't change its text while it fades out.
  const [dialog, setDialog] = useState({ kind: null, items: [] });
  const itemsArea = useRef(null);
  // Where files dragged in from the computer would go (a folder id, empty for the top level) while
  // they are over the items; null otherwise. `dropArea` holds the items or the empty folder.
  const [fileDrop, setFileDrop] = useState(null);
  const dropArea = useRef(null);
  const openChannelId = useRef(null);
  // Counts reasons to list the channel again: the connection came back, or a move failed half-way.
  const [reloads, setReloads] = useState(0);
  const [authorized, setAuthorized] = useState(false);
  // Read once here: React Compiler may evaluate what handlers read while there is no channel yet.
  const channelId = activeChannel?.channel_id;
  const accessHash = activeChannel?.access_hash;
  const encrypted = activeChannel?.encrypted;

  // Auth guard: verify session marker on mount
  useEffect(() => {
    let active = true;
    restoreSession()
      .then((res) => {
        if (!active) return;
        if (res?.state !== "authorized") {
          router.replace("/");
          return;
        }
        setAuthorized(true);
        // The fast startup trusts the local logged-in marker; confirm with Telegram meanwhile.
        verifySession();
      })
      .catch(() => {
        if (active) router.replace("/");
      });
    return () => {
      active = false;
    };
  }, [router]);

  // Reset channel-scoped state in the same event that switches the channel
  function handleChannelChange(channel) {
    openChannelId.current = channel?.channel_id ?? null;
    setActiveChannel(channel);
    setLoading(Boolean(channel));
    setVisitedFolderId("");
    setHistory([""]);
    setHistoryIndex(0);
    setSearchQuery("");
    if (!channel) {
      setItems([]);
    }
  }

  useEffect(() => {
    const handleOnline = () => setReloads((count) => count + 1);
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  // Show the channel's saved items at once, then refresh them from Telegram in the background.
  // Runs again when the internet connection is back.
  useEffect(() => {
    if (!activeChannel) return;

    let active = true;
    const { channel_id, access_hash, encrypted } = activeChannel;

    async function loadChannelData() {
      let cached = null;
      try {
        cached = await getCachedFiles(channel_id);
      } catch (error) {
        console.error("[cache] reading saved items failed:", error);
      }
      if (!active) return;
      if (cached) {
        setItems(cached);
        setLoading(false);
      }

      try {
        await setupStorage(channel_id, access_hash, encrypted);
        if (!active) return;
        const { items: fresh, unreadable } = await listFiles(
          channel_id,
          access_hash,
          encrypted,
        );
        if (!active) return;
        setItems(fresh);
        if (unreadable > 0) {
          toastManager.add({
            id: "unreadable-items",
            type: "warning",
            title: `${unreadable} ${unreadable === 1 ? "item" : "items"} couldn't be decrypted`,
            description: "They are still in the channel but aren't shown here.",
          });
        }
      } catch (error) {
        if (!active) return;
        console.error("Failed to load files:", error);
        toastManager.add({
          type: "error",
          title: cached
            ? "Couldn't refresh channel items"
            : "Failed to load channel items",
          description: String(error?.message || error),
        });
        if (!cached) setItems([]);
      }
      // Not in a `finally`: React Compiler skips components with one, and then every selection
      // change redraws every item.
      if (active) setLoading(false);
    }

    loadChannelData();

    return () => {
      active = false;
    };
  }, [activeChannel, reloads]);

  // A folder deleted here or on another device can still be in the history; show the top level.
  const currentFolderId = items.some((i) => i.id === visitedFolderId)
    ? visitedFolderId
    : "";

  // Navigation handlers
  const navigateToFolder = useCallback(
    (folderId) => {
      setVisitedFolderId(folderId);
      setSearchQuery("");
      setHistory((prev) => {
        const newHistory = prev.slice(0, historyIndex + 1);
        return [...newHistory, folderId];
      });
      setHistoryIndex((prev) => prev + 1);
    },
    [historyIndex],
  );

  const handleGoBack = useCallback(() => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setSearchQuery("");
      setHistoryIndex(newIndex);
      setVisitedFolderId(history[newIndex]);
    }
  }, [history, historyIndex]);

  const handleGoForward = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setSearchQuery("");
      setHistoryIndex(newIndex);
      setVisitedFolderId(history[newIndex]);
    }
  }, [history, historyIndex]);

  const handleBreadcrumbNavigate = useCallback(
    (folderId) => {
      if (folderId === currentFolderId) return;
      navigateToFolder(folderId);
    },
    [currentFolderId, navigateToFolder],
  );

  // Build breadcrumb list
  const breadcrumbs = useMemo(() => {
    if (!activeChannel) return [];
    return buildFolderBreadcrumbs(items, currentFolderId, activeChannel.name);
  }, [activeChannel, currentFolderId, items]);

  // Current folder name for action bar
  const currentFolderName = useMemo(() => {
    if (!currentFolderId) return activeChannel?.name || "Folder";
    const cur = items.find((i) => i.id === currentFolderId && isFolderItem(i));
    return cur?.name || "Folder";
  }, [currentFolderId, activeChannel, items]);

  // At the top level the folder is the whole channel, so there is nothing to choose.
  const searchScopes = [
    ...(currentFolderId ? [{ id: "folder", name: currentFolderName }] : []),
    { id: "channel", name: activeChannel?.name },
  ];
  const activeScope = currentFolderId ? searchScope : "channel";
  // Drawing many results must not hold up typing. Clearing the search applies at once, so a folder
  // opened from the results never shows the old search.
  const deferredQuery = useDeferredValue(searchQuery);
  const searchText = (searchQuery && deferredQuery).trim();
  const isSearching = searchText !== "";

  // Only when the channel's items change, not for every folder opened or letter typed.
  const detailedItems = useMemo(() => withFolderDetails(items), [items]);

  // The current folder's items or the search results, in the chosen order
  const displayedItems = useMemo(() => {
    const shown = isSearching
      ? searchItems(
          detailedItems,
          activeScope === "channel" ? "" : currentFolderId,
          searchText,
        )
      : getFolderItems(detailedItems, currentFolderId);
    return sortItems(shown, sortOrder);
  }, [
    detailedItems,
    currentFolderId,
    searchText,
    isSearching,
    activeScope,
    sortOrder,
  ]);

  const isEmpty = displayedItems.length === 0;
  // Selected items that are hidden by a search or in another folder don't count.
  const selectedIds = new Set(selection.ids);
  const selectedItems = displayedItems.filter((i) => selectedIds.has(i.id));
  const selectedIndex = displayedItems.findIndex(
    (i) => i.id === selection.anchor,
  );
  // Rename and Open act on one item only.
  const selectedItem = selectedItems.length === 1 ? selectedItems[0] : null;
  const viewSelection = useMemo(
    () => ({
      ids: new Set(selectedItems.map((i) => i.id)),
      tabStop: displayedItems[Math.max(0, selectedIndex)]?.id,
      group: {
        count: selectedItems.length,
        files: selectedItems.filter((i) => !isFolderItem(i)).length,
      },
    }),
    [selectedItems, displayedItems, selectedIndex],
  );

  // The user may have switched channels while the item was being created.
  const addItem = (item) => {
    if (item.channelId !== openChannelId.current) return;
    setItems((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
  };

  // Shows an upload or download in the transfers panel and keeps it up to date.
  // `item` is the file that is downloaded; an upload has none yet.
  // `files` are the items downloaded, in the order Rust lists them; an upload has none.
  const trackTransfer = (kind, files = []) => {
    const waiting = [...files];
    return (event) =>
      trackEvent(
        kind,
        event,
        event.status === "queued" ? waiting.shift() : undefined,
      );
  };

  const trackEvent = (kind, event, item) => {
    const transfer = { ...event, kind, itemId: item?.id };
    const showThumbnail = (loading) =>
      loading
        .then((thumbnail) => {
          if (!thumbnail) return;
          setTransfers((prev) =>
            prev.map((t) => (t.id === transfer.id ? { ...t, thumbnail } : t)),
          );
        })
        .catch((error) =>
          console.warn(`[thumbnail] "${transfer.name}" keeps its icon:`, error),
        );
    setTransfers((prev) => {
      // A new transfer clears the finished ones.
      if (transfer.status === "queued")
        return [...prev.filter(isTransferActive), transfer];
      return prev.map((t) =>
        t.id === transfer.id
          ? { ...transfer, itemId: t.itemId, thumbnail: t.thumbnail }
          : t,
      );
    });
    if (transfer.status === "queued") {
      if (kind === "upload") setTransfersOpen(true);
      // For a download only one that exists: making it could download the file twice.
      showThumbnail(
        item ? loadThumbnail(item, accessHash, () => false) : drawUpload(event),
      );
    }
    if (transfer.status === "done" && transfer.item) {
      addItem(transfer.item);
      // Right away, while the uploaded file is still on this device.
      showThumbnail(loadThumbnail(transfer.item, accessHash));
    }
    if (transfer.status === "failed") {
      toastManager.add({
        type: "error",
        title: `Couldn't ${kind} "${transfer.name}"`,
        description: transfer.error,
      });
    }
  };

  const handleTransfersOpenChange = (open) => {
    setTransfersOpen(open);
    if (!open) setTransfers((prev) => prev.map((t) => ({ ...t, seen: true })));
  };

  // Transfers that ended leave the sidebar, counted from closing the sheet if it is open.
  const hideTransfers = canHideTransfers(transfers) && !transfersOpen;
  useEffect(() => {
    if (!hideTransfers) return;
    const timer = setTimeout(() => setTransfers([]), HIDE_TRANSFERS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [hideTransfers]);

  const showError = (title) => (error) =>
    toastManager.add({
      type: "error",
      title,
      description: String(error?.message || error),
    });

  const handleUpload = () => {
    uploadFiles(
      channelId,
      accessHash,
      currentFolderId,
      encrypted,
      trackTransfer("upload"),
    ).catch(showError("Couldn't upload files"));
  };

  // Files dropped from the computer, into `folderId`. Rust knows which files were dropped.
  const handleFileDrop = (folderId) =>
    uploadDropped(
      channelId,
      accessHash,
      folderId,
      encrypted,
      trackTransfer("upload"),
    )
      .then((skipped) => {
        if (skipped > 0)
          toastManager.add({
            type: "warning",
            title: `${plural(skipped, "folder")} skipped`,
            description: "Only files can be uploaded.",
          });
      })
      .catch(showError("Couldn't upload files"));

  // Tauri reports files dragged in from the computer instead of the page's own drag events.
  const onFileDrag = useEffectEvent(({ type, position }) => {
    const folder =
      type === "leave"
        ? null
        : fileDropFolder(
            document.elementFromPoint(
              ...fileDragPoint(position, isWindows, devicePixelRatio),
            ),
            dropArea.current,
            activeChannel && !loading ? currentFolderId : null,
          );
    setFileDrop(type === "drop" ? null : folder);
    if (type !== "drop") return;
    if (folder !== null) handleFileDrop(folder);
    else forgetDropped().catch(forgetFailed);
  });
  useEffect(() => {
    let unlisten;
    let ended = false;
    // Files dropped while another page was open were never meant to be uploaded.
    forgetDropped().catch(forgetFailed);
    getCurrentWebview()
      .onDragDropEvent((event) => onFileDrag(event.payload))
      .then((stop) => (ended ? stop() : (unlisten = stop)))
      .catch((error) =>
        console.error("[drop] Can't listen for dropped files:", error),
      );
    return () => {
      ended = true;
      unlisten?.();
    };
  }, []);

  // Folders can't be downloaded yet, so only the files among `chosen` are.
  const handleDownload = (chosen) => {
    const files = chosen.filter((i) => !isFolderItem(i));
    if (files.length === 0) return;
    downloadFiles(
      channelId,
      accessHash,
      files.map((i) => i.messageId),
      trackTransfer("download", files),
    ).catch(
      showError(
        files.length === 1
          ? `Couldn't download "${files[0].name}"`
          : `Couldn't download ${plural(files.length, "file")}`,
      ),
    );
  };

  const handleCancelTransfer = (id) => {
    setTransfers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status: "cancelled" } : t)),
    );
    cancelTransfer(id).catch((error) =>
      console.error("[transfer] cancel_transfer failed:", error),
    );
  };

  // Folder CRUD handlers
  const handleCreateFolder = async (folderName) => {
    if (!activeChannel) return;

    const promise = createFolder(
      channelId,
      accessHash,
      folderName,
      currentFolderId,
      encrypted,
    ).then((created) => {
      addItem(created);
      return created;
    });

    toastManager.promise(promise, {
      loading: {
        title: "Creating folder",
        description: `Adding "${folderName}" to current folder.`,
        iconDirection: "up",
      },
      success: (folder) => ({
        title: "Folder created",
        description: `Folder "${folder.name}" created successfully.`,
      }),
      error: (error) => ({
        title: "Failed to create folder",
        description: String(error?.message || error),
      }),
    });

    return promise;
  };

  const handleRenameItem = async (item, newName) => {
    if (!activeChannel) return;

    const messageId = item.messageId || item.message_id;
    const promise = renameItem(
      channelId,
      accessHash,
      messageId,
      newName,
      encrypted,
    ).then((renamed) => {
      setItems((prev) =>
        prev.map((i) => (i.id === renamed.id ? { ...i, ...renamed } : i)),
      );
      return renamed;
    });

    toastManager.promise(promise, {
      loading: {
        title: "Renaming item",
        description: `Updating "${item.name}" -> "${newName}"`,
        iconDirection: "right",
      },
      success: (renamed) => ({
        title: "Item renamed",
        description: `"${item.name}" renamed to "${renamed.name}".`,
      }),
      error: (error) => ({
        title: "Failed to rename item",
        description: String(error?.message || error),
      }),
    });

    return promise;
  };

  // One after another; an item inside a folder that is deleted first is gone by its turn.
  const handleDeleteItems = (chosen) => {
    if (chosen.length === 1) return handleDeleteItem(chosen[0]);
    const deleted = new Set();
    const removeDeleted = () =>
      setItems((prev) => prev.filter((i) => !deleted.has(i.id)));
    const promise = (async () => {
      try {
        for (const item of chosen) {
          const ids = await deleteItem(
            channelId,
            accessHash,
            item.messageId,
            encrypted,
          );
          [item.id, ...ids].forEach((id) => deleted.add(id));
        }
      } catch (error) {
        // Not in a `finally`: React Compiler skips components with one.
        removeDeleted();
        throw error;
      }
      removeDeleted();
    })();

    toastManager.promise(promise, {
      loading: {
        title: `Deleting ${plural(chosen.length, "item")}`,
        iconDirection: "down",
        iconClass: "[&_svg]:text-destructive",
      },
      success: () => ({
        title: `${plural(chosen.length, "item")} deleted`,
        iconClass: "[&_svg]:text-destructive",
      }),
      error: (error) => ({
        title: "Failed to delete all items",
        description: String(error?.message || error),
      }),
    });
    return promise;
  };

  const handleDeleteItem = async (item) => {
    if (!activeChannel) return;

    const messageId = item.messageId || item.message_id;
    const promise = deleteItem(
      channelId,
      accessHash,
      messageId,
      encrypted,
    ).then((deletedIds) => {
      const deleted = new Set([item.id, ...deletedIds]);
      setItems((prev) => prev.filter((i) => !deleted.has(i.id)));
    });

    const isFolder = isFolderItem(item);

    toastManager.promise(promise, {
      loading: {
        title: `Deleting ${isFolder ? "folder" : "file"}`,
        description: `Removing "${item.name}" from channel.`,
        iconDirection: "down",
        iconClass: "[&_svg]:text-destructive",
      },
      success: () => ({
        title: `"${item.name}" deleted`,
        iconClass: "[&_svg]:text-destructive",
      }),
      error: (error) => ({
        title: "Failed to delete item",
        description: String(error?.message || error),
      }),
    });

    return promise;
  };

  const handleOpenItem = (item) => {
    if (isFolderItem(item)) {
      navigateToFolder(item.id);
      return;
    }
    // A second double-click while the file is on its way would open it twice.
    if (
      opening.has(item.id) ||
      transfers.some((t) => t.itemId === item.id && isTransferActive(t))
    )
      return;
    openFile(channelId, accessHash, item.messageId, (event) => {
      setOpening((prev) => nextOpening(prev, item.id, event));
      if (event.status === "failed")
        toastManager.add({
          type: "error",
          title: `Couldn't open "${item.name}"`,
          description: event.error,
        });
    }).catch(showError(`Couldn't open "${item.name}"`));
  };

  // The thumbnail's loader goes when Rust reports the download cancelled.
  const handleCancelOpen = (item) =>
    cancelTransfer(opening.get(item.id)).catch((error) =>
      console.error("[transfer] cancel_transfer failed:", error),
    );

  const closeDialog = () => setDialog({ ...dialog, kind: null });

  // A click with Command (Ctrl outside macOS) or Shift works as in Finder. Without a click (the
  // context menu, or Tab) an item that is already selected keeps the whole selection.
  const handleSelect = (id, event) =>
    setSelection((current) =>
      event
        ? nextSelection(
            current,
            id,
            {
              toggle: isMac ? event.metaKey : event.ctrlKey,
              range: event.shiftKey,
            },
            displayedItems.map((i) => i.id),
          )
        : current.ids.includes(id)
          ? current
          : { ids: [id], anchor: id },
    );

  const handleMoveItems = (moved, folderId) => {
    const folderName = folderId
      ? items.find((i) => i.id === folderId)?.name
      : activeChannel.name;
    const promise = moveItems(
      channelId,
      accessHash,
      moved.map((i) => i.messageId),
      folderId,
      encrypted,
    ).then(
      (done) => {
        const byId = new Map(done.map((i) => [i.id, i]));
        setItems((prev) => prev.map((i) => byId.get(i.id) ?? i));
      },
      (error) => {
        // Some items may have moved before it failed.
        setReloads((count) => count + 1);
        throw error;
      },
    );
    toastManager.promise(promise, {
      loading: {
        title:
          moved.length === 1
            ? `Moving "${moved[0].name}"`
            : `Moving ${plural(moved.length, "item")}`,
        iconDirection: "right",
      },
      success: () => ({ title: `Moved to "${folderName}"` }),
      error: (error) => ({
        title: "Couldn't move everything",
        description: String(error?.message || error),
      }),
    });
  };

  // Dragging a selected item moves the whole selection; any other item is selected alone first.
  const {
    moving,
    target: dropTarget,
    onPointerDown: startDrag,
  } = useItemDrag({
    start: (itemId) => {
      if (latestSelection.current.some((i) => i.id === itemId))
        return latestSelection.current;
      setSelection({ ids: [itemId], anchor: itemId });
      return displayedItems.filter((i) => i.id === itemId);
    },
    canDrop: (moved, folderId) => canMoveInto(items, moved, folderId),
    drop: handleMoveItems,
  });

  // Dragging from anywhere but an item's icon or name draws a rectangle that selects.
  const { selecting, onPointerDown: startRect } = useRectSelect({
    items: displayedItems,
    base: selection,
    select: setSelection,
  });

  // The context menu acts on the whole selection when the item is part of it. Read through a ref,
  // so the menu handlers stay the same and a new selection doesn't redraw every item.
  const latestSelection = useRef([]);
  useLayoutEffect(() => {
    latestSelection.current = selectedItems;
  });
  const withSelection = (item) =>
    latestSelection.current.some((i) => i.id === item.id)
      ? latestSelection.current
      : [item];

  const handleArrowKey = (event) => {
    const options = itemsArea.current?.querySelectorAll('[role="option"]');
    if (!options?.length) return false;
    const { gridTemplateColumns } = getComputedStyle(options[0].parentElement);
    const index = getNextIndex(
      selectedIndex,
      event.key,
      options.length,
      gridTemplateColumns.split(" ").length,
    );
    if (index === selectedIndex) return false;
    const { id } = displayedItems[index];
    setSelection({ ids: [id], anchor: id });
    options[index].focus({ preventScroll: true });
    options[index].scrollIntoView({ block: "nearest" });
  };

  useShortcuts({
    move: handleArrowKey,
    open: () => {
      if (!selectedItem) return false;
      handleOpenItem(selectedItem);
    },
    parent: () => {
      if (!currentFolderId) return false;
      navigateToFolder(breadcrumbs.at(-2).id);
      setSelection({ ids: [currentFolderId], anchor: currentFolderId });
    },
    deselect: () => {
      // While dragging, Esc only cancels the drag.
      if (moving.current || selecting.current || selectedItems.length === 0)
        return false;
      setSelection(NO_SELECTION);
      document.activeElement.blur();
    },
    rename: () => {
      if (selectedItem) setDialog({ kind: "rename", items: [selectedItem] });
    },
    download: () => handleDownload(selectedItems),
    delete: () => {
      if (selectedItems.length > 0)
        setDialog({ kind: "delete", items: selectedItems });
    },
  });

  const [dialogItem] = dialog.items;
  const dialogType =
    dialog.items.length > 1
      ? plural(dialog.items.length, "Item")
      : isFolderItem(dialogItem)
        ? "Folder"
        : "File";
  const viewProps = {
    data: displayedItems,
    accessHash,
    selection: viewSelection,
    dropTargetId: dropTarget ?? fileDrop,
    opening,
    onSelect: handleSelect,
    onOpen: handleOpenItem,
    onCancelOpen: handleCancelOpen,
    onRename: (item) => setDialog({ kind: "rename", items: [item] }),
    onDelete: (item) =>
      setDialog({ kind: "delete", items: withSelection(item) }),
    onDownload: (item) => handleDownload(withSelection(item)),
  };

  // Nothing that talks to Telegram renders until the session is confirmed.
  if (!authorized) {
    return (
      <div className="flex size-full items-center justify-center">
        <Loader className="size-5" />
      </div>
    );
  }

  return (
    <SidebarProvider>
      <HubSidebar
        activeChannel={activeChannel}
        activeChannelId={activeChannel?.channel_id}
        onChannelChange={handleChannelChange}
        onCreateFolder={handleCreateFolder}
        channelLoading={loading}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        onUpload={handleUpload}
        transfers={transfers}
        onCancelTransfer={handleCancelTransfer}
        transfersOpen={transfersOpen}
        onTransfersOpenChange={handleTransfersOpenChange}
        onClearTransfers={() => {
          setTransfers([]);
          setTransfersOpen(false);
        }}
      />
      <Tabs className="flex-1 min-w-0" value={view} onValueChange={setView}>
        <SidebarInset>
          <ActionBar
            disabled={!activeChannel || loading || isEmpty}
            currentFolderName={currentFolderName}
            canGoBack={historyIndex > 0}
            canGoForward={historyIndex < history.length - 1}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            sortOrder={sortOrder}
            onSortChange={setSortOrder}
          />
          <div ref={dropArea} className="relative">
            {loading ? (
              <div className="h-[calc(100vh-80px)] flex items-center justify-center gap-3 text-foreground">
                <Loader className="size-5" />
              </div>
            ) : !activeChannel ? (
              <Empty className="h-[calc(100vh-80px)]">
                <EmptyHeader>
                  <EmptyTitle>No Channel Selected</EmptyTitle>
                  <EmptyDescription>
                    Select a channel from the sidebar to view files and folders.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : isEmpty ? (
              <Empty className="h-[calc(100vh-80px)]">
                <EmptyHeader>
                  <img
                    src="/empty-folder.webp"
                    alt="Empty folder"
                    className="h-28 rounded-sm mb-6"
                    draggable={false}
                  />
                  <EmptyTitle>
                    {isSearching ? "No Results Found" : "Folder is Empty"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {isSearching
                      ? `No items matching "${searchText}".`
                      : "No files or folders yet."}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <div className="flex gap-3">
                    <Button onClick={handleUpload}>
                      <Hugeicons icon={Upload01Icon} />
                      Upload File
                    </Button>
                    <AddFolderModal onCreate={handleCreateFolder}>
                      <Button variant="outline">
                        <Hugeicons icon={FolderAddIcon} />
                        Add Folder
                      </Button>
                    </AddFolderModal>
                  </div>
                </EmptyContent>
              </Empty>
            ) : (
              <main
                ref={itemsArea}
                onPointerDown={(event) => {
                  startDrag(event);
                  startRect(event);
                }}
                // Not the webview's own drag: it carries the page's selected text out of the app, which
                // after ⌘A spans every item, and it cuts these drags short.
                onDragStart={(event) => event.preventDefault()}
                // A click on empty space clears the selection, as in Finder. Clicks in the item menus
                // reach here too, through React, but happen outside this element.
                onClick={(event) => {
                  const { currentTarget, target } = event;
                  if (
                    currentTarget.contains(target) &&
                    !target.closest('[role="option"]')
                  )
                    setSelection(NO_SELECTION);
                }}
                className="h-[calc(100vh-80px)] overflow-auto select-none"
              >
                <TabsPanel value="grid" className="overflow-y-auto">
                  <GridView {...viewProps} />
                </TabsPanel>
                <TabsPanel value="list">
                  <ListView {...viewProps} />
                </TabsPanel>
              </main>
            )}
            {fileDrop !== null && (
              <div className="absolute inset-2 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-info/64 bg-info/8 pointer-events-none">
                <p className="flex items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-sm text-foreground shadow-sm">
                  <Hugeicons icon={Upload01Icon} className="size-4" />
                  Drop to upload to
                  <span className="font-medium text-info -ml-1">
                    {items.find((i) => i.id === fileDrop)?.name ??
                      currentFolderName}
                  </span>
                </p>
              </div>
            )}
          </div>
          {isSearching ? (
            <SearchScope
              query={searchText}
              scopes={searchScopes}
              active={activeScope}
              onChange={setSearchScope}
            />
          ) : (
            <CurrentPath
              breadcrumbs={breadcrumbs}
              onNavigate={handleBreadcrumbNavigate}
              dropTargetId={dropTarget}
            />
          )}
        </SidebarInset>
      </Tabs>
      <RenameModal
        type={dialogType}
        open={dialog.kind === "rename"}
        onOpenChange={closeDialog}
        name={dialogItem?.name}
        onRename={(newName) => handleRenameItem(dialogItem, newName)}
      />
      <DeleteModal
        type={dialogType}
        open={dialog.kind === "delete"}
        onOpenChange={closeDialog}
        name={
          dialog.items.length > 1
            ? plural(dialog.items.length, "item")
            : dialogItem?.name
        }
        hasContents={dialog.items.some((i) => isFolderItem(i) && !i.isEmpty)}
        onDelete={() => handleDeleteItems(dialog.items)}
      />
    </SidebarProvider>
  );
}
