import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { click } from "../../helpers/react";

function Details(props) {
  return (
    <Collapsible {...props}>
      <CollapsibleTrigger className="font-medium">Details</CollapsibleTrigger>
      <CollapsiblePanel className="px-2">Created today</CollapsiblePanel>
    </Collapsible>
  );
}

const trigger = () => screen.getByRole("button", { name: "Details" });

test("a collapsible starts closed with its parts' slots", () => {
  const { container } = render(<Details />);
  expect(container.firstChild.dataset.slot).toBe("collapsible");
  expect(trigger().dataset.slot).toBe("collapsible-trigger");
  expect(trigger().className).toBe("font-medium");
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Created today")).toBeNull();
});

test("the trigger opens and closes the panel", async () => {
  const changes = [];
  render(<Details onOpenChange={(open) => changes.push(open)} />);
  await click(trigger());
  const panel = screen.getByText("Created today");
  expect(panel.dataset.slot).toBe("collapsible-panel");
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  expect(trigger().getAttribute("aria-controls")).toBe(panel.id);
  expect(panel.className.split(" ")).toContain("px-2");
  expect(panel.className).toContain("overflow-hidden");
  await click(trigger());
  expect(screen.queryByText("Created today")).toBeNull();
  expect(changes).toEqual([true, false]);
});

test("a controlled collapsible follows its open prop", async () => {
  const changes = [];
  const { rerender } = render(
    <Details open onOpenChange={(open) => changes.push(open)} />,
  );
  expect(screen.getByText("Created today")).toBeTruthy();
  await click(trigger());
  expect(changes).toEqual([false]);
  expect(screen.getByText("Created today")).toBeTruthy();
  rerender(<Details open={false} onOpenChange={() => {}} />);
  expect(screen.queryByText("Created today")).toBeNull();
});

test("CollapsibleContent works as the panel", () => {
  render(
    <Collapsible defaultOpen>
      <CollapsibleContent>Body</CollapsibleContent>
    </Collapsible>,
  );
  expect(screen.getByText("Body").dataset.slot).toBe("collapsible-panel");
});
