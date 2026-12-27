"use client";

import {
  HardDriveIcon,
  KeyboardIcon,
  SquareLockPasswordIcon,
  Settings01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  Logout01Icon,
  Edit03Icon,
  Delete01Icon,
  ZzzIcon,
  Hugeicons,
  MoreVerticalIcon,
} from "@/components/utils/hugeicons";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import {
  Menu,
  MenuTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
} from "@/components/ui/menu";
import { ThemeToggle } from "@/components/theme-provider";
import {
  createChannel,
  deleteChannel,
  getCachedChannels,
  listChannels,
  renameChannel,
  signOut,
} from "@/lib/telegram";
import {
  clearProfileCache,
  fetchAndCacheProfile,
  getProfile,
} from "@/lib/profile";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useEffect, useEffectEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { Skeleton } from "@/components/ui/skeleton";
import SearchUploadTray from "@/components/search-upload-tray";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import AddChannelModal from "@/components/models/add-channel";
import ShortcutsModal from "@/components/models/shortcuts";
import { isMac } from "@/lib/utils";
import RenameModal from "@/components/models/rename-item";
import DeleteModal from "@/components/models/delete-item";
import { toastManager, toastPromise } from "@/components/ui/toast";
import { Loader } from "@/components/ui/loader";
import TransfersSheet, {
  isTransferActive,
  transfersLabel,
} from "@/components/models/transfers-sheet";
import Truncated from "@/components/utils/truncated";
import ThumbsUpIcon from "@hugeicons/core-free-icons/ThumbsUpIcon";

// Same order as the saved channel list: by lowercase name.
function sortChannels(channels) {
  return [...channels].sort((a, b) => {
    const left = a.name.toLowerCase();
    const right = b.name.toLowerCase();
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export default function HubSidebar({
  activeChannel,
  activeChannelId: controlledActiveChannelId,
  onChannelChange,
  onCreateFolder,
  onUpload,
  transfers = [],
  transfersOpen,
  onTransfersOpenChange,
  onCancelTransfer,
  onClearTransfers,
  channelLoading = false,
  searchQuery,
  onSearchQueryChange,
  ...props
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useShortcuts({ help: () => setShortcutsOpen(true) });
  const [channels, setChannels] = useState([]);
  const [localActiveChannelId, setLocalActiveChannelId] = useState(null);
  const activeChannelId =
    controlledActiveChannelId ??
    activeChannel?.channel_id ??
    localActiveChannelId;

  function selectChannel(channel) {
    setLocalActiveChannelId(channel.channel_id);
    onChannelChange?.(channel);
  }

  // Shows a channel list and keeps the current selection while it still exists, so the
  // background refresh doesn't reload the open channel or switch away from it.
  const showChannels = useEffectEvent((items) => {
    setChannels(items);
    if (items.some((item) => item.channel_id === activeChannelId)) return;
    if (items.length > 0) {
      selectChannel(items[0]);
    } else if (activeChannelId != null) {
      setLocalActiveChannelId(null);
      onChannelChange?.(null);
    }
  });

  useEffect(() => {
    getProfile()
      .catch(() => null)
      .then(async (saved) => {
        setProfile(saved);
        setLoading(false);
        if (saved) return;
        // Usually saved at login; it's missing when that failed or its storage was cleared.
        await fetchAndCacheProfile();
        setProfile(await getProfile());
      })
      .catch((error) => console.error("[profile] loading failed:", error));
  }, []);

  const refreshChannels = useEffectEvent(() => {
    listChannels()
      .then(showChannels)
      .catch((error) =>
        toastManager.add({ type: "error", title: String(error) }),
      );
  });

  useEffect(() => {
    // Instant load from local disk cache
    getCachedChannels()
      .then((cached) => {
        if (cached?.length > 0) showChannels(cached);
      })
      .catch(() => {});

    // Background fresh network scan, repeated when the internet connection is back
    const onOnline = () => refreshChannels();
    refreshChannels();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  function handleCreateChannel(name, encrypted = true) {
    const promise = createChannel(name, encrypted).then((channel) => {
      setChannels((items) => sortChannels([...items, channel]));
      selectChannel(channel);
      return channel;
    });

    toastPromise(promise, {
      loading: {
        title: "Creating channel",
        description: `${name} : Setting up your channel.`,
        iconDirection: "up",
      },
      success: (channel) => ({
        title: "Channel created",
        description: `${channel.name} : ${
          channel.encrypted
            ? "Channel is encrypted."
            : "Channel isn't encrypted."
        }`,
      }),
      error: (error) => ({
        title: "Failed to create channel",
        description: String(error?.message || error),
      }),
    });
  }

  function handleSwitchChannel(channel) {
    selectChannel(channel);
  }

  function handleRenameChannel(channel, name) {
    const promise = renameChannel(channel.channel_id, name).then((renamed) => {
      setChannels((items) =>
        sortChannels(
          items.map((item) =>
            item.channel_id === renamed.channel_id ? renamed : item,
          ),
        ),
      );
      if (activeChannelId === channel.channel_id) {
        selectChannel(renamed);
      }
      return renamed;
    });

    toastPromise(promise, {
      loading: (renamed) => ({
        title: `Renaming channel`,
        description: `Updating channel name ${channel.name} -> ${name}`,
        iconDirection: "right",
      }),
      success: (renamed) => ({
        title: "Channel renamed",
        description: `${channel.name} -> ${renamed.name}`,
      }),
      error: (error) => ({
        title: "Failed to rename channel",
        description: String(error?.message || error),
      }),
    });
  }

  function handleDeleteChannel(channel) {
    const promise = deleteChannel(channel.channel_id).then(() => {
      setChannels((items) =>
        items.filter((item) => item.channel_id !== channel.channel_id),
      );
      if (activeChannelId === channel.channel_id) {
        setLocalActiveChannelId(null);
        onChannelChange?.(null);
      }
    });

    toastPromise(promise, {
      loading: {
        title: `Deleting ${channel.name} channel`,
        description: `Removing ${channel.name} from your channels.`,
        iconDirection: "down",
        iconClass: "[&_svg]:text-destructive",
      },
      success: () => ({
        title: `${channel.name} channel deleted.`,
        iconClass: "[&_svg]:text-destructive",
      }),
      error: (error) => ({
        title: "Failed to delete channel",
        description: String(error?.message || error),
      }),
    });
  }

  async function handleLogout() {
    try {
      await signOut();
      await clearProfileCache();
      router.replace("/");
    } catch (error) {
      toastManager.add({
        type: "error",
        title: "Could not log out",
        description: String(error?.message || error),
      });
    }
  }

  const isTrayDisabled = loading || channelLoading || !activeChannel;
  const activeTransfers = transfers.filter(isTransferActive);

  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <div className="relative flex items-center gap-2 pl-18.5">
          {loading ? (
            <>
              <Skeleton className="shrink-0 size-6" />
              <Skeleton className="w-full h-5" />
            </>
          ) : (
            <>
              {profile && profile.firstName && (
                <Avatar className="shrink-0 size-6 rounded-md border">
                  <AvatarImage src={profile?.photoUrl} draggable={false} />
                  <AvatarFallback>
                    {profile?.fullName && profile.fullName.charAt(0)}
                  </AvatarFallback>
                </Avatar>
              )}
              <div className="min-w-0">
                <p className="truncate text-sidebar-primary text-sm font-medium">
                  {profile?.firstName
                    ? `${profile.firstName}'s Dacin`
                    : "Dacin User"}
                </p>
              </div>
            </>
          )}
          <div
            className="absolute h-10 inset-x-0 z-10 tauri-drag-region"
            data-tauri-drag-region
          />
        </div>
        <SearchUploadTray
          disabled={isTrayDisabled}
          onCreateFolder={onCreateFolder}
          onUpload={onUpload}
          searchQuery={searchQuery}
          onSearchQueryChange={onSearchQueryChange}
        />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pt-0">
          <SidebarGroupLabel>Channels</SidebarGroupLabel>
          <AddChannelModal onCreate={handleCreateChannel} />
          <SidebarGroupContent className="mt-1">
            <SidebarMenu>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <SidebarMenuSkeleton key={i} showIcon={true} />
                ))
              ) : channels.length > 0 ? (
                channels.map((channel) => (
                  <SidebarMenuItem key={channel.channel_id}>
                    <SidebarMenuButton
                      isActive={activeChannelId === channel.channel_id}
                      onClick={() => handleSwitchChannel(channel)}
                      className="group-data-pressed/menu-item:bg-sidebar-accent group-data-pressed/menu-item:text-sidebar-accent-foreground"
                    >
                      <Hugeicons icon={HardDriveIcon} /> {channel.name}
                      {channel.encrypted && (
                        <SidebarMenuBadge className="opacity-60 group-hover/menu-item:hidden group-has-data-popup-open/menu-item:hidden">
                          <Hugeicons
                            icon={SquareLockPasswordIcon}
                            className="size-4"
                          />
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuButton>
                    <ChannelMenuItem
                      channel={channel}
                      onRename={handleRenameChannel}
                      onDelete={handleDeleteChannel}
                    />
                  </SidebarMenuItem>
                ))
              ) : (
                <div className="flex flex-col items-center gap-4 py-8 text-xs text-sidebar-foreground">
                  <Hugeicons icon={ZzzIcon} className="size-5 stroke-[1.5px]" />
                  No channels found.
                </div>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          {transfers.length > 0 && (
            <TransfersSheet
              transfers={transfers}
              open={transfersOpen}
              onOpenChange={onTransfersOpenChange}
              onCancel={onCancelTransfer}
              onClear={onClearTransfers}
            >
              <SidebarMenuItem className="my-2 [&_button]:px-3 [&_button]:gap-2.5">
                <SidebarMenuButton>
                  {activeTransfers.length > 0 ? (
                    <Loader
                      direction={
                        activeTransfers[0].kind === "upload" ? "up" : "down"
                      }
                    />
                  ) : (
                    <Hugeicons icon={CheckmarkCircle02Icon} />
                  )}
                  {transfersLabel(transfers)}
                </SidebarMenuButton>
                <SidebarMenuBadge>
                  {transfers.length - activeTransfers.length}/{transfers.length}
                </SidebarMenuBadge>
              </SidebarMenuItem>
            </TransfersSheet>
          )}

          {loading ? (
            <div className="flex items-center gap-2 p-0.5">
              <Skeleton className="size-10 rounded-lg" />
              <div className="space-y-1">
                <Skeleton className="w-28 h-4.5" />
                <Skeleton className="w-18 h-3" />
              </div>
              <Skeleton className="size-7 ml-auto" />
            </div>
          ) : (
            <SidebarMenuItem
              className={cn(profile && "flex items-center gap-2 p-1")}
            >
              {profile && (
                <>
                  {profile && profile.fullName && (
                    <Avatar className="size-10 rounded-lg border">
                      <AvatarImage src={profile.photoUrl} draggable={false} />
                      <AvatarFallback>
                        {profile.fullName && profile.fullName.charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                  )}
                  <div className="min-w-0 space-y-0.5 [&>p]:truncate">
                    <Truncated
                      className="text-sm font-medium text-foreground"
                      value={profile?.fullName || "Dacin User"}
                    />
                    {profile?.username && (
                      <p className="text-xs text-muted-foreground">
                        {"@" + profile.username}
                      </p>
                    )}
                  </div>
                </>
              )}
              <Menu>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <MenuTrigger
                        render={
                          <SidebarMenuButton
                            aria-label="Settings"
                            className={cn(
                              "aria-expanded:bg-sidebar-accent",
                              profile && "size-8 ml-auto",
                            )}
                            size={profile ? "sm" : "default"}
                          />
                        }
                      />
                    }
                  >
                    <Hugeicons icon={Settings01Icon} />
                    {!profile && (
                      <>
                        Settings{" "}
                        <Hugeicons
                          icon={ArrowRight01Icon}
                          className="ml-auto group-aria-expanded/menu-button:-rotate-90 transition-transform ease-in-out duration-300"
                        />
                      </>
                    )}
                  </TooltipTrigger>
                  <TooltipPopup>Settings</TooltipPopup>
                </Tooltip>
                <MenuPopup
                  sideOffset={10}
                  align="end"
                  alignOffset={profile ? -4 : 0}
                  className="w-67 md:w-59"
                >
                  {profile && profile?.phone && (
                    <>
                      <MenuGroup>
                        <MenuGroupLabel>Phone Number</MenuGroupLabel>
                        <MenuGroupLabel className="text-sm font-normal text-foreground tracking-wider -mt-2.5">
                          {"+" + profile?.phone}
                        </MenuGroupLabel>
                      </MenuGroup>
                      <MenuSeparator />
                    </>
                  )}
                  <ThemeToggle />
                  <MenuItem onClick={() => setShortcutsOpen(true)}>
                    <Hugeicons icon={KeyboardIcon} /> Shortcuts
                    <MenuShortcut>
                      {isMac ? "\u2303\u21E7/" : "Ctrl+Shift+/"}
                    </MenuShortcut>
                  </MenuItem>
                  <MenuSeparator />

                  <MenuItem>
                    <Hugeicons icon={ThumbsUpIcon} /> Feedback / Report
                  </MenuItem>
                  <MenuItem>
                    Created by
                    <img
                      src="https://avatars.githubusercontent.com/u/136328390?v=4"
                      className="size-4 -mx-0.5 rounded-[5px] border"
                      alt="Creator"
                    />
                    @kartic
                  </MenuItem>

                  <MenuSeparator />
                  <MenuItem variant="destructive" onClick={handleLogout}>
                    <Hugeicons icon={Logout01Icon} /> Logout
                  </MenuItem>
                </MenuPopup>
              </Menu>
              <ShortcutsModal
                open={shortcutsOpen}
                onOpenChange={setShortcutsOpen}
              />
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function ChannelMenuItem({ channel, onRename, onDelete }) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <SidebarMenuAction
              aria-label={`Options for ${channel.name}`}
              showOnHover
              className="data-popup-open:opacity-100"
            >
              <Hugeicons icon={MoreVerticalIcon} />
            </SidebarMenuAction>
          }
        />
        <MenuPopup align="end">
          <MenuItem onClick={() => setRenameOpen(true)}>
            <Hugeicons icon={Edit03Icon} /> Rename
          </MenuItem>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
            <Hugeicons icon={Delete01Icon} /> Delete
          </MenuItem>
        </MenuPopup>
      </Menu>
      <RenameModal
        type="Channel"
        open={renameOpen}
        onOpenChange={setRenameOpen}
        name={channel.name}
        encrypted={channel.encrypted}
        onRename={(name) => onRename(channel, name)}
      />
      <DeleteModal
        type="Channel"
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        name={channel.name}
        onDelete={() => onDelete(channel)}
      />
    </>
  );
}
