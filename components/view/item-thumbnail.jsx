import { useEffect, useRef, useState } from "react";
import { getItemThumbnail } from "@/lib/item-utils";
import { loadThumbnail } from "@/lib/thumbnails";
import { cn } from "@/lib/utils";

// An item's own thumbnail, or its icon until there is one. Thumbnails are only made for items on
// screen, since that can mean downloading the file.
export default function ItemThumbnail({
  item,
  accessHash,
  className,
  ...props
}) {
  const ref = useRef(null);
  const [thumbnail, setThumbnail] = useState(null);

  useEffect(() => {
    if (thumbnail) return;

    let visible = false;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) return;
      loadThumbnail(item, accessHash, () => visible)
        .then(setThumbnail)
        .catch((error) =>
          console.warn(`[thumbnail] "${item.name}" keeps its icon:`, error),
        );
    });
    observer.observe(ref.current);
    return () => {
      visible = false;
      observer.disconnect();
    };
  }, [item, accessHash, thumbnail]);

  return (
    <img
      ref={ref}
      {...props}
      src={thumbnail ?? getItemThumbnail(item)}
      alt={item.name}
      className={cn(
        "drop-shadow-sm/8 object-contain",
        thumbnail && "rounded-xs",
        className,
      )}
      draggable={false}
    />
  );
}
