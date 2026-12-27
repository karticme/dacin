import { afterEach, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@/components/ui/avatar";
import { settle } from "../../helpers/react";

const RealImage = window.Image;

// happy-dom never loads images, so this one loads as soon as it gets a source.
class LoadingImage {
  complete = false;
  naturalWidth = 0;
  set src(value) {
    this.source = value;
    setTimeout(() => this.onload?.());
  }
  get src() {
    return this.source;
  }
}

afterEach(() => {
  window.Image = RealImage;
});

test("the fallback shows while the image can't be shown", async () => {
  const { container } = render(
    <Avatar>
      <AvatarImage alt="Kai" src="https://example.com/kai.png" />
      <AvatarFallback>KA</AvatarFallback>
    </Avatar>,
  );
  await settle();
  expect(container.firstChild.dataset.slot).toBe("avatar");
  expect(screen.getByText("KA").dataset.slot).toBe("avatar-fallback");
  expect(screen.queryByRole("img", { name: "Kai" })).toBeNull();
});

test("a loaded image is shown instead of the fallback", async () => {
  window.Image = LoadingImage;
  render(
    <Avatar>
      <AvatarImage alt="Kai" src="https://example.com/kai.png" />
      <AvatarFallback>KA</AvatarFallback>
    </Avatar>,
  );
  await settle(5);
  const image = screen.getByRole("img", { name: "Kai" });
  expect(image.dataset.slot).toBe("avatar-image");
  expect(image.getAttribute("src")).toBe("https://example.com/kai.png");
  expect(screen.queryByText("KA")).toBeNull();
});

test("className is merged into the avatar", () => {
  const { container } = render(
    <Avatar className="size-12 rounded-md">
      <AvatarFallback>KA</AvatarFallback>
    </Avatar>,
  );
  const classes = container.firstChild.className.split(" ");
  expect(classes).toContain("size-12");
  expect(classes).toContain("rounded-md");
  expect(classes).not.toContain("rounded-full");
});

test("a group stacks avatars with the first on top unless told otherwise", () => {
  const { container, rerender } = render(
    <AvatarGroup style={{ "--avatar-size": "2rem" }}>
      <Avatar>
        <AvatarFallback>A</AvatarFallback>
      </Avatar>
      <AvatarGroupCount>+3</AvatarGroupCount>
    </AvatarGroup>,
  );
  const group = container.firstChild;
  expect(group.dataset.slot).toBe("avatar-group");
  expect(group.dataset.topmost).toBe("first");
  expect(group.className).toContain("*:not-first:mask-subtract");
  expect(group.style.getPropertyValue("--avatar-size")).toBe("2rem");
  expect(group.style.getPropertyValue("--avatar-group-cut-image")).toContain(
    "data:image/svg+xml",
  );
  rerender(
    <AvatarGroup topmost="last">
      <Avatar />
    </AvatarGroup>,
  );
  expect(container.firstChild.dataset.topmost).toBe("last");
  expect(container.firstChild.className).toContain("*:not-last:mask-subtract");
});

test("the group count shows its number as a muted avatar", () => {
  render(<AvatarGroupCount className="text-xs">+3</AvatarGroupCount>);
  const count = screen.getByText("+3");
  expect(count.dataset.slot).toBe("avatar-fallback");
  const avatar = count.parentElement;
  expect(avatar.dataset.slot).toBe("avatar-group-count");
  expect(avatar.className).toContain("text-muted-foreground");
  expect(avatar.className).toContain("text-xs");
});
