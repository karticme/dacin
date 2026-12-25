"use client";

import React from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

// Folder names are places to drop dragged items on too.
export default function CurrentPath({
  breadcrumbs = [],
  onNavigate,
  dropTargetId,
}) {
  if (!breadcrumbs || breadcrumbs.length === 0) {
    return (
      <footer className="w-full h-10 bg-sidebar flex items-center justify-between border-t px-3.5" />
    );
  }

  return (
    <footer className="w-full h-10 bg-sidebar flex items-center justify-between border-t px-3.5 select-none">
      <Breadcrumb className="mb-px">
        <BreadcrumbList>
          {breadcrumbs.map((crumb, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.id || "root"}>
                <BreadcrumbItem
                  data-drop-folder={crumb.id}
                  data-drop-target={crumb.id === dropTargetId || undefined}
                  className="-mx-1 rounded-sm px-1 data-drop-target:bg-primary/10"
                >
                  {isLast ? (
                    <BreadcrumbPage>{crumb.name}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate?.(crumb.id);
                      }}
                      className="cursor-pointer"
                    >
                      {crumb.name}
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                {!isLast && <BreadcrumbSeparator />}
              </React.Fragment>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>
    </footer>
  );
}
