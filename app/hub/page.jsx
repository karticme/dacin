"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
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
  downloadFile,
  openFile,
  cancelTransfer,
  renameItem,
  deleteItem,
} from "@/lib/telegram";
import {
  isFolderItem,
  buildFolderBreadcrumbs,
  getFolderItems,
  searchItems,
  sortItems,
  withFolderDetails,
} from "@/lib/item-utils";
import { getNextIndex } from "@/lib/shortcuts";
import { drawUpload, loadThumbnail } from "@/lib/thumbnails";
import { useShortcuts } from "@/hooks/use-shortcuts";

const HIDE_TRANSFERS_AFTER_MS = 8000;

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
  const [selectedId, setSelectedId] = useState(null);
  // Closing keeps the item, so the dialog doesn't change its text while it fades out.
  const [dialog, setDialog] = useState({ kind: null, item: null });
  const itemsArea = useRef(null);
  const openChannelId = useRef(null);
  const [reconnects, setReconnects] = useState(0);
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
    const handleOnline = () => setReconnects((count) => count + 1);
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
  }, [activeChannel, reconnects]);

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
  const selectedIndex = displayedItems.findIndex((i) => i.id === selectedId);
  const selectedItem = displayedItems[selectedIndex];

  // The user may have switched channels while the item was being created.
  const addItem = (item) => {
    if (item.channelId !== openChannelId.current) return;
    setItems((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
  };

  // Shows an upload or download in the transfers panel and keeps it up to date.
  // `item` is the file that is downloaded or opened; an upload has none yet.
  const trackTransfer = (kind, item) => (event) => {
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
        t.id === transfer.id ? { ...transfer, thumbnail: t.thumbnail } : t,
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

  const handleDownload = (item) => {
    downloadFile(
      channelId,
      accessHash,
      item.messageId,
      trackTransfer("download", item),
    ).catch(showError(`Couldn't download "${item.name}"`));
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
    if (transfers.some((t) => t.itemId === item.id && isTransferActive(t)))
      return;
    openFile(
      channelId,
      accessHash,
      item.messageId,
      trackTransfer("open", item),
    ).catch(showError(`Couldn't open "${item.name}"`));
  };

  const closeDialog = () => setDialog({ ...dialog, kind: null });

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
    // Focusing an item selects it.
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
      setSelectedId(currentFolderId);
    },
    deselect: () => {
      if (!selectedItem) return false;
      setSelectedId(null);
      document.activeElement.blur();
    },
    rename: () => {
      if (selectedItem) setDialog({ kind: "rename", item: selectedItem });
    },
    download: () => {
      if (selectedItem && !isFolderItem(selectedItem))
        handleDownload(selectedItem);
    },
    delete: () => {
      if (selectedItem) setDialog({ kind: "delete", item: selectedItem });
    },
  });

  const dialogType = isFolderItem(dialog.item) ? "Folder" : "File";
  const viewProps = {
    data: displayedItems,
    accessHash,
    selectedId: selectedItem?.id,
    onSelect: setSelectedId,
    onOpen: handleOpenItem,
    onRename: (item) => setDialog({ kind: "rename", item }),
    onDelete: (item) => setDialog({ kind: "delete", item }),
    onDownload: handleDownload,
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
              className="h-[calc(100vh-80px)] overflow-auto"
            >
              <TabsPanel value="grid" className="overflow-y-auto">
                <GridView {...viewProps} />
              </TabsPanel>
              <TabsPanel value="list">
                <ListView {...viewProps} />
              </TabsPanel>
            </main>
          )}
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
            />
          )}
        </SidebarInset>
      </Tabs>
      <RenameModal
        type={dialogType}
        open={dialog.kind === "rename"}
        onOpenChange={closeDialog}
        name={dialog.item?.name}
        onRename={(newName) => handleRenameItem(dialog.item, newName)}
      />
      <DeleteModal
        type={dialogType}
        open={dialog.kind === "delete"}
        onOpenChange={closeDialog}
        name={dialog.item?.name}
        hasContents={dialogType === "Folder" && !dialog.item.isEmpty}
        onDelete={() => handleDeleteItem(dialog.item)}
      />
    </SidebarProvider>
  );
}
