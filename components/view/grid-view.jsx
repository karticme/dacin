import { memo } from "react";
import Truncated from "@/components/utils/truncated";
import ItemThumbnail from "@/components/view/item-thumbnail";
import ViewContextMenu from "@/components/view/view-context-menu";
import { formatFileSize } from "@/lib/formats";
import { isFolderItem } from "@/lib/item-utils";

// Memoized: changing the selection must not redraw every item of a big folder.
const GridItem = memo(function GridItem({ item, accessHash, ...menu }) {
  const isFolder = isFolderItem(item);
  const formattedSize = isFolder ? "" : formatFileSize(item.size);

  return (
    <ViewContextMenu item={item} {...menu}>
      <div className="group/item flex flex-col items-center gap-2 outline-none scroll-my-4 transition-colors ease-in-out cursor-pointer select-none">
        <div className="w-3/5 aspect-square p-1 rounded-sm group-data-selected/item:bg-muted group-data-pressed/item:bg-muted overflow-hidden transition-colors ease-in-out duration-600 flex items-center justify-center">
          <ItemThumbnail
            item={item}
            accessHash={accessHash}
            className="select-none max-h-full max-w-full"
          />
        </div>
        <div className="relative flex flex-col pb-2 w-full px-1">
          <Truncated
            value={item.name}
            lines={2}
            className="text-muted-foreground text-[13px] text-center group-data-selected/item:text-info group-data-pressed/item:text-info transition-colors ease-in-out break-all"
          />
          {formattedSize && (
            <div className="absolute hidden group-data-selected/item:block group-data-pressed/item:hidden -bottom-1 left-1/2 -translate-x-1/2 text-muted-foreground text-[10px] leading-none text-center text-nowrap transition-[display] ease-in-out">
              {formattedSize}
            </div>
          )}
        </div>
      </div>
    </ViewContextMenu>
  );
});

export default function GridView({
  data = [],
  accessHash,
  selectedId,
  ...actions
}) {
  return (
    <div
      role="listbox"
      aria-label="Files and folders"
      className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8 gap-4 p-4 py-6"
    >
      {data.map((item) => (
        <GridItem
          key={item.id}
          item={item}
          accessHash={accessHash}
          selected={item.id === selectedId}
          tabStop={item.id === (selectedId ?? data[0].id)}
          {...actions}
        />
      ))}
    </div>
  );
}
