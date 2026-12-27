import {
  Cancel01Icon,
  Eraser01Icon,
  FolderAddIcon,
  Search01Icon,
  Upload01Icon,
  Hugeicons,
} from "@/components/utils/hugeicons";
import { Button } from "@/components/ui/button";

import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipTrigger,
  TooltipPopup,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { useRef, useState } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import AddFolderModal from "@/components/models/add-folder";
import { useShortcuts } from "@/hooks/use-shortcuts";

export default function SearchUploadTray({
  disabled = false,
  onCreateFolder,
  onUpload,
  searchQuery: controlledSearchQuery,
  onSearchQueryChange,
}) {
  const [searchOn, setSearchOn] = useState(false);
  const [internalSearchQuery, setInternalSearchQuery] = useState("");
  const searchInput = useRef(null);

  const searchQuery = controlledSearchQuery ?? internalSearchQuery;
  const setSearchQuery = onSearchQueryChange ?? setInternalSearchQuery;

  function openSearch() {
    if (disabled) return;
    setSearchOn(true);
    searchInput.current?.focus();
  }

  function handleSearchKeyDown(event) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    setSearchQuery("");
    setSearchOn(false);
    event.currentTarget.blur();
  }

  useShortcuts({ search: openSearch });

  return (
    <div className="relative flex justify-end p-1 *:transform-gpu">
      <TooltipProvider>
        <div
          className={cn(
            "absolute left-1 right-13 flex gap-2 transition-transform duration-400 ease-in-out",
            searchOn && "-translate-x-[calc(100%+1rem)] pointer-events-none",
            !searchOn && "",
          )}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="Upload Files"
                  className="flex-1"
                  size="xl"
                  disabled={disabled}
                  onClick={onUpload}
                />
              }
            >
              <Hugeicons icon={Upload01Icon} />
            </TooltipTrigger>
            <TooltipPopup>Upload Files</TooltipPopup>
          </Tooltip>
          <Tooltip>
            <AddFolderModal onCreate={onCreateFolder}>
              <TooltipTrigger
                render={
                  <Button
                    aria-label="Create New Folder"
                    className="flex-1"
                    size="xl"
                    variant="outline"
                    disabled={disabled}
                  />
                }
              >
                <Hugeicons icon={FolderAddIcon} />
              </TooltipTrigger>
            </AddFolderModal>
            <TooltipPopup>Create New Folder</TooltipPopup>
          </Tooltip>
        </div>
        <InputGroup
          className={cn(
            "overflow-hidden transition-all duration-300 ease-in-out",
            searchOn ? "w-full" : "p-0! m-0! size-11 sm:size-10 border-input",
          )}
        >
          <InputGroupAddon
            className={cn("transition-discrete", !searchOn && "ps-1.5")}
          >
            {!searchOn ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      aria-label="Search"
                      size="icon-xl"
                      variant="ghost"
                      disabled={disabled}
                      onClick={openSearch}
                      className="pl-0.5"
                    />
                  }
                >
                  <Hugeicons className="size-4.75!" icon={Search01Icon} />
                </TooltipTrigger>
                <TooltipPopup>Search</TooltipPopup>
              </Tooltip>
            ) : (
              <Hugeicons className="size-4.75!" icon={Search01Icon} />
            )}
          </InputGroupAddon>
          <InputGroupInput
            ref={searchInput}
            className="*:data-[slot=input]:h-10.5 *:data-[slot=input]:leading-10.5 sm:*:data-[slot=input]:h-9.5 sm:*:data-[slot=input]:leading-9.5"
            placeholder="Search items"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
          <InputGroupAddon align="inline-end">
            <Button
              aria-label={searchQuery ? "Clear search" : "Close search"}
              size="icon-sm"
              variant="secondary"
              className="relative rounded-sm overflow-hidden mr-0.5"
              onClick={() =>
                searchQuery ? setSearchQuery("") : setSearchOn(false)
              }
              disabled={!searchOn}
            >
              <Hugeicons
                icon={Cancel01Icon}
                className={cn(
                  "absolute transition-transform duration-300 ease-in-out",
                  searchQuery && "-translate-x-6 zoom-75",
                )}
              />
              <Hugeicons
                icon={Eraser01Icon}
                className={cn(
                  "absolute transition-transform duration-300 ease-in-out",
                  "rotate-180",
                  !searchQuery && "translate-x-6 zoom-75",
                )}
              />
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </TooltipProvider>
    </div>
  );
}
