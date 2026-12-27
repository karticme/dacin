import { useRef } from "react";
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import Truncated from "@/components/utils/truncated";
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Hugeicons,
} from "@/components/utils/hugeicons";
import { Progress } from "@/components/ui/progress";
import { formatFileSize } from "@/lib/formats";
import { getItemThumbnail } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

const DONE_LABELS = {
  upload: "Uploaded",
  download: "Downloaded",
};

export function isTransferActive(transfer) {
  return transfer.status === "queued" || transfer.status === "running";
}

// Files being downloaded to open them, as item id → transfer id, after `event` for `itemId`. The
// same map comes back when nothing changed, so progress updates don't draw the items again.
export function nextOpening(opening, itemId, event) {
  const active = isTransferActive(event);
  if (active === opening.has(itemId)) return opening;
  const next = new Map(opening);
  if (active) next.set(itemId, event.id);
  else next.delete(itemId);
  return next;
}

// Whether nothing is left to watch. A failure the user hasn't seen yet still is.
export function canHideTransfers(transfers) {
  return (
    transfers.length > 0 &&
    !transfers.some(
      (t) => isTransferActive(t) || (t.status === "failed" && !t.seen),
    )
  );
}

export function transfersLabel(transfers) {
  const active = transfers.filter(isTransferActive);
  if (active.length === 0) return "Transfers";
  if (active.every((t) => t.kind === "upload")) return "Uploading";
  return active.some((t) => t.kind === "upload")
    ? "Transferring"
    : "Downloading";
}

export default function TransfersDrawer({
  children,
  transfers,
  open,
  onOpenChange,
  onCancel,
  onClear,
}) {
  const active = transfers.some(isTransferActive);
  const closeButton = useRef(null);
  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerTrigger nativeButton={false} render={children} />
      {/* The first button would cancel an upload, and the Drawer can open by itself. */}
      <DrawerPopup showCloseButton={false} initialFocus={closeButton}>
        <DrawerHeader>
          <DrawerTitle className={active ? "shimmer" : undefined}>
            {transfersLabel(transfers)}
          </DrawerTitle>
          <DrawerDescription>
            {active
              ? "You can keep using Dacin in the meantime."
              : "Nothing in progress."}
          </DrawerDescription>
        </DrawerHeader>
        <DrawerPanel className="flex flex-col gap-6 py-4!">
          {transfers.map((transfer) => (
            <TransferRow
              key={transfer.id}
              transfer={transfer}
              onCancel={onCancel}
            />
          ))}
        </DrawerPanel>
        <DrawerFooter variant="bare">
          {!active && (
            <Button variant="ghost" onClick={onClear}>
              Clear
            </Button>
          )}
          <DrawerClose ref={closeButton} render={<Button variant="outline" />}>
            Close
          </DrawerClose>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}

function TransferRow({ transfer, onCancel }) {
  const { id, kind, name, size, status, percent, error, thumbnail } = transfer;
  const running = status === "running";
  return (
    <div className="w-full flex items-center gap-3">
      <div className="size-12 shrink-0 flex items-center justify-center">
        <img
          src={thumbnail ?? getItemThumbnail({ name })}
          alt=""
          className={cn("max-h-full max-w-full", thumbnail && "rounded-xs")}
          draggable={false}
        />
      </div>
      <div className="grid flex-1 min-w-0 gap-1">
        <Truncated
          value={name}
          className={running ? "text-sm shimmer" : "text-sm"}
        />
        {running && <Progress value={percent} aria-label={name} />}
        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
          {running && (
            <>
              <p>
                {formatFileSize((size * percent) / 100) || "0 B"} /{" "}
                {formatFileSize(size)}
              </p>
              <p>{percent}%</p>
            </>
          )}
          {status === "queued" && <p>Waiting · {formatFileSize(size)}</p>}
          {status === "done" && (
            <p>
              <span className="text-success">{DONE_LABELS[kind]}</span> ·{" "}
              {formatFileSize(size)}
            </p>
          )}
          {status === "cancelled" && <p>Cancelled</p>}
          {status === "failed" && <p className="text-destructive">{error}</p>}
        </div>
      </div>
      {isTransferActive(transfer) && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-destructive"
          aria-label={`Cancel ${name}`}
          onClick={() => onCancel(id)}
        >
          <Hugeicons icon={Cancel01Icon} />
        </Button>
      )}
      {status === "done" && (
        <div className="shrink-0 size-8 sm:size-7 flex items-center justify-center [&_svg]:size-4 [&_svg]:text-success">
          <Hugeicons icon={CheckmarkCircle02Icon} />
        </div>
      )}
    </div>
  );
}
