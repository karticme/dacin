import {
  SquareLockPasswordIcon,
  SquareUnlock01Icon,
  Hugeicons,
} from "@/components/utils/hugeicons";
import { useState } from "react";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

import { splitFileName } from "@/lib/item-utils";
import { cn } from "@/lib/utils";

export default function RenameModal({
  type,
  open,
  onOpenChange,
  name = "",
  encrypted = false,
  onRename,
}) {
  function handleRename(newName) {
    onOpenChange?.(false);
    onRename?.(newName);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} disablePointerDismissal>
      <DialogPopup showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Rename {type}</DialogTitle>
          <DialogDescription>
            Give your {type.toLowerCase()} a new name.
          </DialogDescription>
        </DialogHeader>
        <RenameForm
          type={type}
          name={name}
          encrypted={encrypted}
          onRename={handleRename}
        />
      </DialogPopup>
    </Dialog>
  );
}

function RenameForm({ type, name, encrypted, onRename }) {
  const [baseName, extension] =
    type === "File" ? splitFileName(name) : [name, ""];
  const [value, setValue] = useState(baseName);

  function handleSubmit(event) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onRename(trimmed + extension);
  }

  return (
    <form className="contents" onSubmit={handleSubmit}>
      <DialogPanel className="flex flex-col gap-6">
        <div className="space-y-2">
          <Label>{type} Name</Label>
          <InputGroup>
            <InputGroupInput
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            {extension && (
              <InputGroupAddon align="inline-end">
                <InputGroupText>{extension}</InputGroupText>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>
        {type === "Channel" && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Hugeicons
              icon={encrypted ? SquareLockPasswordIcon : SquareUnlock01Icon}
              className={cn(
                "size-4.5",
                encrypted ? "text-success" : "text-destructive",
              )}
            />
            {encrypted
              ? "This channel is Encrypted."
              : "This channel is not Encrypted."}
          </div>
        )}
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
        <Button type="submit" disabled={!value.trim()}>
          Rename
        </Button>
      </DialogFooter>
    </form>
  );
}
