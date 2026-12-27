import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  PreviewCard,
  PreviewCardPopup,
  PreviewCardTrigger,
} from "@/components/ui/preview-card";
import { settle } from "../../helpers/react";

function Profile(props) {
  return (
    <PreviewCard {...props}>
      <PreviewCardTrigger href="#profile" delay={0} closeDelay={0}>
        Kim
      </PreviewCardTrigger>
      <PreviewCardPopup className="w-80">Kim shares 3 folders</PreviewCardPopup>
    </PreviewCard>
  );
}

const card = () => document.querySelector("[data-slot=preview-card-content]");

const pointer = async (el, entering) => {
  await act(async () => {
    if (entering) {
      fireEvent.pointerEnter(el, { pointerType: "mouse" });
      fireEvent.mouseEnter(el);
      fireEvent.mouseMove(el);
    } else {
      fireEvent.pointerLeave(el, { pointerType: "mouse" });
      fireEvent.mouseLeave(el);
    }
  });
  await settle(10);
};

test("the trigger is a link that shows a card while hovered", async () => {
  render(<Profile />);
  const link = screen.getByRole("link", { name: "Kim" });
  expect(link.getAttribute("href")).toBe("#profile");
  expect(link.dataset.slot).toBe("preview-card-trigger");
  expect(card()).toBeNull();

  await pointer(link, true);
  expect(card().textContent).toBe("Kim shares 3 folders");
  await pointer(link, false);
  expect(card()).toBeNull();
});

test("className replaces the default width", async () => {
  render(<Profile defaultOpen />);
  await settle();
  expect(card().classList.contains("w-80")).toBe(true);
  expect(card().classList.contains("w-64")).toBe(false);
});

test("a controlled card reports hover and follows its open prop", async () => {
  const asked = [];
  render(<Profile open={false} onOpenChange={(o) => asked.push(o)} />);
  await pointer(screen.getByRole("link", { name: "Kim" }), true);
  expect(asked).toEqual([true]);
  expect(card()).toBeNull();
});
