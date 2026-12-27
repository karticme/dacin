import { expect, test } from "bun:test";
import { render } from "@testing-library/react";
import { Add01Icon, Hugeicons } from "@/components/utils/hugeicons";

test("an icon is drawn with a stroke of 2 unless told otherwise", () => {
  const { container } = render(
    <>
      <Hugeicons icon={Add01Icon} />
      <Hugeicons icon={Add01Icon} strokeWidth={1.5} />
    </>,
  );
  const [regular, thin] = container.querySelectorAll("svg");
  expect(regular.getAttribute("stroke-width")).toBe("2");
  expect(thin.getAttribute("stroke-width")).toBe("1.5");
  expect(regular.querySelector("path")).not.toBeNull();
});

test("an icon passes on the attributes it is given", () => {
  const { getByLabelText } = render(
    <Hugeicons icon={Add01Icon} aria-label="Add" role="img" />,
  );
  expect(getByLabelText("Add").tagName.toLowerCase()).toBe("svg");
});
