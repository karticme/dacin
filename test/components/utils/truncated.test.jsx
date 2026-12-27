import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, render, screen } from "@testing-library/react";
import Truncated from "@/components/utils/truncated";
import { stubTextCanvas } from "../../helpers/canvas";

// Every character is 10px wide, and a paragraph is `width` px wide.
let width = 0;
let restoreCanvas;
const resizeObservers = [];
const RealResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
  restoreCanvas = stubTextCanvas((text) => ({ width: [...text].length * 10 }));
  Object.defineProperty(HTMLParagraphElement.prototype, "clientWidth", {
    configurable: true,
    get: () => width,
  });
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
  };
});

afterEach(() => {
  restoreCanvas();
  delete HTMLParagraphElement.prototype.clientWidth;
  globalThis.ResizeObserver = RealResizeObserver;
  resizeObservers.length = 0;
});

test("a one-line name keeps its last seven characters out of the cut", () => {
  render(<Truncated value="holiday-photos-2026.jpeg" data-testid="name" />);
  const name = screen.getByTestId("name");
  expect(name.textContent).toBe("holiday-photos-2026.jpeg");
  const [start, end] = name.querySelectorAll("span");
  expect(start.textContent).toBe("holiday-photos-20");
  expect(end.textContent).toBe("26.jpeg");
});

test("a name that fits on its lines is shown whole", () => {
  width = 1000;
  render(<Truncated value="notes.txt" lines={2} data-testid="name" />);
  expect(screen.getByTestId("name").textContent).toBe("notes.txt");
});

test("a long name breaks into lines and is shortened in the middle, keeping its end", () => {
  width = 100;
  render(
    <Truncated
      value="a-very-long-file-name-here.pdf"
      lines={2}
      data-testid="name"
    />,
  );
  expect(screen.getByTestId("name").textContent).toBe("a-very-lon\ng-…ere.pdf");
});

test("a name is fitted again when its element changes size, until it is gone", () => {
  width = 100;
  const { unmount } = render(
    <Truncated value="a-very-long-file-name-here.pdf" lines={2} />,
  );
  width = 1000;
  act(() => resizeObservers.at(-1).callback([]));
  expect(screen.getByText("a-very-long-file-name-here.pdf")).toBeTruthy();
  unmount();
  expect(resizeObservers.every((observer) => observer.disconnected)).toBe(true);
});
