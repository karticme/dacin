import {
  ArrowUpRight03Icon,
  Delete01Icon,
  Download01Icon,
  Edit03Icon,
  Hugeicons,
} from "@/components/utils/hugeicons";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import { isFolderItem } from "@/lib/item-utils";

// Makes `children` a selectable item with its context menu. `tabStop` marks the one item that Tab
// leads to; the arrow keys move on from there.
export default function ViewContextMenu({
  children,
  item,
  selected,
  tabStop,
  onSelect,
  onOpen,
  onRename,
  onDelete,
  onDownload,
}) {
  return (
    <ContextMenu onOpenChange={(open) => open && onSelect(item.id)}>
      <ContextMenuTrigger
        render={children}
        role="option"
        aria-selected={selected}
        data-selected={selected}
        tabIndex={tabStop ? 0 : -1}
        onFocus={() => onSelect(item.id)}
        onClick={() => onSelect(item.id)}
        onDoubleClick={() => onOpen(item)}
      />
      <ContextMenuPopup align="start">
        <ContextMenuItem onClick={() => onOpen(item)}>
          <Hugeicons icon={ArrowUpRight03Icon} /> Open
        </ContextMenuItem>
        <ContextMenuItem onClick={() => onRename(item)}>
          <Hugeicons icon={Edit03Icon} /> Rename
        </ContextMenuItem>
        {!isFolderItem(item) && (
          <ContextMenuItem onClick={() => onDownload(item)}>
            <Hugeicons icon={Download01Icon} /> Download
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onClick={() => onDelete(item)}>
          <Hugeicons icon={Delete01Icon} /> Delete
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}
