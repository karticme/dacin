"use client";

import { useTheme } from "next-themes";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { toastManager } from "@/components/ui/toast";
import { useShortcuts } from "@/hooks/use-shortcuts";

export function UtilityProvider() {
  const router = useRouter();
  const pathname = usePathname();
  const { theme, systemTheme, setTheme } = useTheme();

  const handleChange = () => {
    const changeTheme = (t) =>
      t === "light" ? setTheme("dark") : setTheme("light");
    theme === "system" ? changeTheme(systemTheme) : changeTheme(theme);
  };

  useShortcuts({ theme: handleChange });

  const handleOffline = useEffectEvent(() => {
    // The hub stays open: it shows the files saved on this device and keeps its transfers.
    const inHub = pathname === "/hub";
    if (!inHub) router.push("/offline");
    toastManager.add({
      id: "internet-connection",
      type: "warning",
      title: "You are offline. Check your internet connection.",
      description: inHub ? "You can still browse your files." : undefined,
      timeout: 0,
    });
  });

  useEffect(() => {
    const onOffline = () => handleOffline();
    const onOnline = () =>
      toastManager.add({
        id: "internet-connection",
        type: "success",
        title: "Connection Restored!",
        description: "You are now online.",
        timeout: 5000,
        actionProps: {
          children: "Ok",
          onClick: () => toastManager.close("internet-connection"),
        },
      });

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  return <span className="hidden fixed" />;
}
