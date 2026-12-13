import {
  Sheet,
  SheetClose,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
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

const DONE_LABELS = {
  upload: "Uploaded",
  download: "Downloaded",
  open: "Opened",
};

export function isTransferActive(transfer) {
  return transfer.status === "queued" || transfer.status === "running";
}

export function transfersLabel(transfers) {
  const active = transfers.filter(isTransferActive);
  if (active.length === 0) return "Transfers";
  if (active.every((t) => t.kind === "upload")) return "Uploading";
  return active.some((t) => t.kind === "upload")
    ? "Transferring"
    : "Downloading";
}

export default function TransfersSheet({
  children,
  transfers,
  onCancel,
  onClear,
}) {
  const active = transfers.some(isTransferActive);
  return (
    <Sheet>
      <SheetTrigger nativeButton={false} render={children} />
      <SheetPopup showCloseButton={false}>
        <SheetHeader>
          <SheetTitle className={active ? "shimmer" : undefined}>
            {transfersLabel(transfers)}
          </SheetTitle>
          <SheetDescription>
            {active
              ? "You can keep using Dacin in the meantime."
              : "Nothing in progress."}
          </SheetDescription>
        </SheetHeader>
        <SheetPanel className="flex flex-col gap-6 py-4!">
          {transfers.map((transfer) => (
            <TransferRow
              key={transfer.id}
              transfer={transfer}
              onCancel={onCancel}
            />
          ))}
        </SheetPanel>
        <SheetFooter variant="bare">
          {!active && (
            <Button variant="ghost" onClick={onClear}>
              Clear
            </Button>
          )}
          <SheetClose render={<Button variant="outline" />}>Close</SheetClose>
        </SheetFooter>
      </SheetPopup>
    </Sheet>
  );
}

function TransferRow({ transfer, onCancel }) {
  const { id, kind, name, size, status, percent, error } = transfer;
  const running = status === "running";
  return (
    <div className="w-full flex items-center gap-3">
      <img src={getItemThumbnail({ name })} alt="" className="size-12" />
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
