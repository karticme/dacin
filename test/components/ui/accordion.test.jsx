import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { click } from "../../helpers/react";

function Faq(props) {
  return (
    <Accordion {...props}>
      <AccordionItem value="sync">
        <AccordionTrigger>How does sync work?</AccordionTrigger>
        <AccordionPanel className="pb-2">
          It runs in the background.
        </AccordionPanel>
      </AccordionItem>
      <AccordionItem value="space">
        <AccordionTrigger>How much space do I get?</AccordionTrigger>
        <AccordionContent>As much as your disk has.</AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

const trigger = (name) => screen.getByRole("button", { name });
const SYNC = "How does sync work?";
const SPACE = "How much space do I get?";

test("an accordion renders its items, triggers and indicator with their slots", () => {
  const { container } = render(<Faq />);
  expect(container.firstChild.dataset.slot).toBe("accordion");
  expect(
    container.querySelectorAll('[data-slot="accordion-item"]'),
  ).toHaveLength(2);
  const button = trigger(SYNC);
  expect(button.dataset.slot).toBe("accordion-trigger");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(button.parentElement.tagName).toBe("H3");
  expect(
    button.querySelector('[data-slot="accordion-indicator"]'),
  ).not.toBeNull();
  expect(screen.queryByText("It runs in the background.")).toBeNull();
});

test("clicking a trigger opens its panel and clicking again closes it", async () => {
  const changes = [];
  render(<Faq onValueChange={(value) => changes.push(value)} />);
  await click(trigger(SYNC));
  expect(trigger(SYNC).getAttribute("aria-expanded")).toBe("true");
  const text = screen.getByText("It runs in the background.");
  const panel = text.closest('[data-slot="accordion-panel"]');
  expect(panel.getAttribute("role")).toBe("region");
  expect(trigger(SYNC).getAttribute("aria-controls")).toBe(panel.id);
  expect(text.className.split(" ")).toContain("pb-2");
  await click(trigger(SYNC));
  expect(trigger(SYNC).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("It runs in the background.")).toBeNull();
  expect(changes).toEqual([["sync"], []]);
});

test("only one item is open at a time unless multiple is set", async () => {
  const { unmount } = render(<Faq />);
  await click(trigger(SYNC));
  await click(trigger(SPACE));
  expect(trigger(SYNC).getAttribute("aria-expanded")).toBe("false");
  expect(trigger(SPACE).getAttribute("aria-expanded")).toBe("true");
  unmount();

  render(<Faq multiple />);
  await click(trigger(SYNC));
  await click(trigger(SPACE));
  expect(trigger(SYNC).getAttribute("aria-expanded")).toBe("true");
  expect(trigger(SPACE).getAttribute("aria-expanded")).toBe("true");
});

test("a controlled accordion opens what its value says", async () => {
  const changes = [];
  const { rerender } = render(
    <Faq value={["space"]} onValueChange={(value) => changes.push(value)} />,
  );
  expect(screen.getByText("As much as your disk has.")).toBeTruthy();
  await click(trigger(SYNC));
  expect(changes).toEqual([["sync"]]);
  expect(trigger(SYNC).getAttribute("aria-expanded")).toBe("false");
  rerender(<Faq value={["sync"]} onValueChange={() => {}} />);
  expect(trigger(SYNC).getAttribute("aria-expanded")).toBe("true");
});

test("className is merged into items and triggers", () => {
  render(
    <Accordion>
      <AccordionItem className="border-0" data-testid="item">
        <AccordionTrigger className="py-2">Title</AccordionTrigger>
      </AccordionItem>
    </Accordion>,
  );
  const item = screen.getByTestId("item").className.split(" ");
  expect(item).toContain("border-0");
  expect(item).not.toContain("border-b");
  const button = trigger("Title").className.split(" ");
  expect(button).toContain("py-2");
  expect(button).not.toContain("py-4");
});
