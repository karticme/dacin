import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardFrame,
  CardFrameAction,
  CardFrameDescription,
  CardFrameFooter,
  CardFrameHeader,
  CardFrameTitle,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@/components/ui/card";

const slots = (container) =>
  [...container.querySelectorAll("[data-slot]")].map((el) => el.dataset.slot);

test("a card renders its parts in order with their slots", () => {
  const { container } = render(
    <Card>
      <CardHeader>
        <CardTitle>Storage</CardTitle>
        <CardDescription>2 GB used</CardDescription>
        <CardAction>
          <button>Manage</button>
        </CardAction>
      </CardHeader>
      <CardPanel>Chart</CardPanel>
      <CardFooter>Footer</CardFooter>
    </Card>,
  );
  expect(slots(container)).toEqual([
    "card",
    "card-header",
    "card-title",
    "card-description",
    "card-action",
    "card-panel",
    "card-footer",
  ]);
  expect(screen.getByText("Storage").tagName).toBe("DIV");
});

test("CardContent renders the panel", () => {
  render(<CardContent>Body</CardContent>);
  expect(screen.getByText("Body").dataset.slot).toBe("card-panel");
});

test("a card frame renders its parts with their slots", () => {
  const { container } = render(
    <CardFrame>
      <CardFrameHeader>
        <CardFrameTitle>Files</CardFrameTitle>
        <CardFrameDescription>Recent</CardFrameDescription>
        <CardFrameAction>Add</CardFrameAction>
      </CardFrameHeader>
      <Card>Inner</Card>
      <CardFrameFooter>End</CardFrameFooter>
    </CardFrame>,
  );
  expect(slots(container)).toEqual([
    "card-frame",
    "card-frame-header",
    "card-frame-title",
    "card-frame-description",
    "card-frame-action",
    "card",
    "card-frame-footer",
  ]);
});

test("className is merged and a part can render as another element", () => {
  render(
    <Card className="p-2 rounded-md" render={<section aria-label="Plan" />}>
      <CardTitle render={<h2 />}>Pro</CardTitle>
    </Card>,
  );
  const card = screen.getByRole("region", { name: "Plan" });
  expect(card.dataset.slot).toBe("card");
  const classes = card.className.split(" ");
  expect(classes).toContain("p-2");
  expect(classes).toContain("rounded-md");
  expect(classes).not.toContain("rounded-2xl");
  expect(screen.getByRole("heading", { level: 2, name: "Pro" })).toBeTruthy();
});
