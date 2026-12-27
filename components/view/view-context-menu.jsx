import {
  ArrowUpRight03Icon,
  Cancel01Icon,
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

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Makes `children` a selectable item with its context menu. `tabStop` marks the one item that Tab
// leads to; the arrow keys move on from there. `group` counts the selection this item is part of.
// `opening` is true while the file is downloaded to open it.
export default function ViewContextMenu({
  children,
  item,
  selected,
  tabStop,
  group,
  dropTarget,
  opening,
  onSelect,
  onOpen,
  onCancelOpen,
  onRename,
  onDelete,
  onDownload,
}) {
  const several = group?.count > 1;
  const files = several ? group.files : Number(!isFolderItem(item));

  return (
    <ContextMenu onOpenChange={(open) => open && onSelect(item.id)}>
      <ContextMenuTrigger
        render={children}
        role="option"
        aria-selected={selected}
        data-selected={selected}
        data-item-id={item.id}
        data-drop-folder={isFolderItem(item) ? item.id : undefined}
        data-drop-target={dropTarget || undefined}
        tabIndex={tabStop ? 0 : -1}
        // A click selects by itself, with Command and Shift; this is for Tab.
        onFocus={(event) =>
          event.currentTarget.matches(":focus-visible") && onSelect(item.id)
        }
        onClick={(event) => onSelect(item.id, event)}
        onDoubleClick={() => onOpen(item)}
      />
      <ContextMenuPopup align="start">
        {!several && (
          <>
            {opening ? (
              <ContextMenuItem onClick={() => onCancelOpen(item)}>
                <Hugeicons icon={Cancel01Icon} /> Cancel opening
              </ContextMenuItem>
            ) : (
              <ContextMenuItem onClick={() => onOpen(item)}>
                <Hugeicons icon={ArrowUpRight03Icon} /> Open
              </ContextMenuItem>
            )}
            <ContextMenuItem onClick={() => onRename(item)}>
              <Hugeicons icon={Edit03Icon} /> Rename
            </ContextMenuItem>
          </>
        )}
        {files > 0 && (
          <ContextMenuItem onClick={() => onDownload(item)}>
            <Hugeicons icon={Download01Icon} />{" "}
            {several ? `Download ${plural(files, "file")}` : "Download"}
          </ContextMenuItem>
        )}
        {!several && <ContextMenuSeparator />}
        <ContextMenuItem variant="destructive" onClick={() => onDelete(item)}>
          <Hugeicons icon={Delete01Icon} />{" "}
          {several ? `Delete ${plural(group.count, "item")}` : "Delete"}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}
