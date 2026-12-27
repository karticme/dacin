import { memo } from "react";
import Truncated from "@/components/utils/truncated";
import ItemThumbnail from "@/components/view/item-thumbnail";
import ViewContextMenu from "@/components/view/view-context-menu";
import { Loader } from "@/components/ui/loader";
import { formatDate } from "@/lib/formats";
import { getItemSizeDisplay, getItemTypeDisplay } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

// Memoized: changing the selection must not redraw every item of a big folder.
const ListItem = memo(function ListItem({
  item,
  accessHash,
  opening,
  ...menu
}) {
  const formattedSize = getItemSizeDisplay(item) || "-";
  const itemTypeDisplay = getItemTypeDisplay(item);
  const formattedDate = formatDate(item.createdAt || item.created_at);

  return (
    <ViewContextMenu item={item} opening={opening} {...menu}>
      <div className="group/item grid grid-cols-[20px_repeat(13,minmax(0,1fr))] items-center gap-3 px-2 py-1.5 text-[13px] rounded-sm transition-colors ease-in-out duration-600 data-selected:bg-muted data-pressed:bg-muted data-drop-target:bg-primary/10 nth-[2]:mt-1.5 outline-none scroll-mt-10 scroll-mb-1.5 cursor-pointer select-none">
        <div data-drag-handle className="relative size-5">
          <ItemThumbnail
            item={item}
            accessHash={accessHash}
            className={cn("size-5", opening && "opacity-40")}
          />
          {opening && <Loader className="absolute inset-0 m-auto size-4" />}
        </div>
        <Truncated
          data-drag-handle
          value={item.name}
          className="col-span-5 lg:col-span-6 group-data-selected/item:text-info group-data-pressed/item:text-info break-all"
        />
        <div className="col-span-2 text-muted-foreground">{formattedSize}</div>
        <div className="col-span-2 text-muted-foreground truncate">
          {itemTypeDisplay}
        </div>
        <div className="col-span-4 lg:col-span-3 text-muted-foreground truncate">
          {formattedDate}
        </div>
      </div>
    </ViewContextMenu>
  );
});

export default function ListView({
  data = [],
  accessHash,
  selection,
  dropTargetId,
  opening,
  ...actions
}) {
  return (
    <div
      role="listbox"
      aria-label="Files and folders"
      className="flex flex-col p-1.5"
    >
      <div
        aria-hidden="true"
        className="sticky top-0 h-8 bg-background/50 grid grid-cols-[20px_repeat(13,minmax(0,1fr))] items-center gap-3 px-3.5 -mx-1.5 -mt-1.5 backdrop-blur border-b text-xs text-muted-foreground z-5 select-none"
      >
        <div className="size-5" />
        <div className="col-span-5 lg:col-span-6">Name</div>
        <div className="col-span-2">Size</div>
        <div className="col-span-2">Type</div>
        <div className="col-span-4 lg:col-span-3">Date Created</div>
      </div>
      {data.map((item) => (
        <ListItem
          key={item.id}
          item={item}
          accessHash={accessHash}
          selected={selection.ids.has(item.id)}
          tabStop={item.id === selection.tabStop}
          group={selection.ids.has(item.id) ? selection.group : null}
          dropTarget={item.id === dropTargetId}
          opening={opening.has(item.id)}
          {...actions}
        />
      ))}
    </div>
  );
}
