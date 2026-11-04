"use client";

import { WifiOff01Icon, Hugeicons } from "@/components/utils/hugeicons";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { toastManager } from "@/components/ui/toast";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

function showConnectionRestoredToast() {
  toastManager.add({
    id: "internet-connection",
    type: "success",
    title: "Connection Restored!",
    description: " You are now online.",
    actionProps: {
      children: "Ok",
      onClick: () => {
        toastManager.close("internet-connection");
      },
    },
  });
}

export default function Offline() {
  const router = useRouter();

  useEffect(() => {
    const handleOnline = () => {
      showConnectionRestoredToast();
      router.replace("/hub");
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [router]);

  function handleRefresh() {
    if (navigator.onLine) {
      showConnectionRestoredToast();
      router.replace("/hub");
    } else {
      router.refresh();
    }
  }

  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Hugeicons icon={WifiOff01Icon} className="text-warning" />
        </EmptyMedia>
        <EmptyTitle>No Internet Connection</EmptyTitle>
        <EmptyDescription>
          You are currently offline. Please check your internet connection and
          try again.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" onClick={handleRefresh}>
          Refresh
        </Button>
      </EmptyContent>
    </Empty>
  );
}
