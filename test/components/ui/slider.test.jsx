import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Slider, SliderValue } from "@/components/ui/slider";
import { settle } from "../../helpers/react";

const key = async (target, k) => {
  await act(async () => fireEvent.keyDown(target, { key: k }));
  await settle();
};

// Thumbs stay visibility:hidden until measured, which never happens without layout,
// so they are found by label rather than by role.
test("one thumb for a single value, moved with the arrow keys", async () => {
  const changes = [];
  render(
    <Slider
      defaultValue={40}
      getAriaLabel={() => "Volume"}
      onValueChange={(v) => changes.push(v)}
    />,
  );
  await settle();
  expect(document.querySelectorAll("input[type=range]")).toHaveLength(1);
  const volume = screen.getByLabelText("Volume");
  expect(volume.getAttribute("aria-valuenow")).toBe("40");
  await key(volume, "ArrowRight");
  expect(volume.getAttribute("aria-valuenow")).toBe("41");
  await key(volume, "End");
  expect(volume.getAttribute("aria-valuenow")).toBe("100");
  expect(changes).toEqual([41, 100]);
});

test("a range gets a thumb per end", async () => {
  render(
    <Slider
      defaultValue={[20, 80]}
      getAriaLabel={(i) => (i === 0 ? "From" : "To")}
    />,
  );
  await settle();
  expect(screen.getByLabelText("From").getAttribute("aria-valuenow")).toBe(
    "20",
  );
  expect(screen.getByLabelText("To").getAttribute("aria-valuenow")).toBe("80");
});

test("without a value it starts at the minimum", async () => {
  render(<Slider min={10} max={20} getAriaLabel={() => "Level"} />);
  await settle();
  const level = screen.getByLabelText("Level");
  expect(level.getAttribute("aria-valuenow")).toBe("10");
  expect(level.getAttribute("max")).toBe("20");
});

test("a controlled slider only shows the value it is given", async () => {
  const changes = [];
  render(
    <Slider
      value={50}
      getAriaLabel={() => "Volume"}
      onValueChange={(v) => changes.push(v)}
    />,
  );
  await settle();
  const volume = screen.getByLabelText("Volume");
  await key(volume, "ArrowLeft");
  expect(changes).toEqual([49]);
  expect(volume.getAttribute("aria-valuenow")).toBe("50");
});

test("the value can be shown next to the slider", async () => {
  render(
    <Slider defaultValue={30} className="w-40">
      <SliderValue />
    </Slider>,
  );
  await settle();
  const value = document.querySelector("[data-slot=slider-value]");
  expect(value.textContent).toBe("30");
  expect(
    document
      .querySelector("[data-slot=slider-control]")
      .parentElement.classList.contains("w-40"),
  ).toBe(true);
});
