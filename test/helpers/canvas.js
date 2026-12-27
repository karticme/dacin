import { spyOn } from "bun:test";

const fits = () => ({ width: 0 });
let measure = fits;

// Truncated keeps the first 2D context it gets for the whole run, across test files. Every test
// hands it this same one, so it measures text as the test running now says, whichever came first.
const textCanvas = { font: "", measureText: (text) => measure(text) };

/**
 * Gives canvases a 2D context that measures text with `measureText` (by default every text has
 * no width, so it fits anywhere). Returns what takes it away again.
 */
export function stubTextCanvas(measureText = fits) {
  measure = measureText;
  const spy = spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    textCanvas,
  );
  return () => {
    spy.mockRestore();
    measure = fits;
  };
}
