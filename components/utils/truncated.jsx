import React, { useLayoutEffect, useRef, useState } from "react";
import { fitLines } from "@/lib/fit-lines";
import { cn } from "@/lib/utils";

// One shared canvas context for the whole app — measureText never
// touches DOM layout, so this costs nothing regardless of item count.
let ctx;
const getCtx = () =>
  (ctx ??= document.createElement("canvas").getContext("2d"));

export default function Truncated({
  value,
  className = "",
  lines = 1,
  ...props
}) {
  const isMultiline = lines > 1;
  const ref = useRef(null);
  const [fitted, setFitted] = useState(value);

  useLayoutEffect(() => {
    if (!isMultiline || !ref.current) return;
    const measure = () => {
      const context = getCtx();
      context.font = getComputedStyle(ref.current).font;
      const width = ref.current.clientWidth;
      const fits = (text) => context.measureText(text).width <= width;
      setFitted(fitLines(value, lines, fits));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [value, lines, isMultiline]);

  if (isMultiline) {
    return (
      <p
        ref={ref}
        {...props}
        className={cn(
          "leading-snug overflow-hidden whitespace-pre group-data-selected/item:text-info",
          className,
        )}
      >
        {fitted}
      </p>
    );
  }

  return (
    <p
      {...props}
      className={cn(
        "leading-snug group-data-selected/item:text-info flex max-w-full overflow-hidden whitespace-pre",
        className,
      )}
    >
      <span className="min-w-0 shrink overflow-hidden text-ellipsis flex-[0_1_auto]">
        {value.slice(0, -7)}
      </span>
      <span className="shrink-0 min-w-fit">{value.slice(-7)}</span>
    </p>
  );
}
