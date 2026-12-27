import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { OpenLink } from "@/components/utils/open-link";
import { fakeRust } from "../../helpers/tauri";
import { click, settle } from "../../helpers/react";

test("a link opens its address through Rust, outside the app", async () => {
  const calls = fakeRust({ open_url: null });
  render(<OpenLink url="https://telegram.org">Telegram</OpenLink>);
  await click(screen.getByRole("button", { name: "Telegram" }));
  await settle(10);
  expect(calls).toEqual([
    { cmd: "open_url", args: { url: "https://telegram.org" } },
  ]);
});

test("a link inside a form opens its address without sending the form", async () => {
  fakeRust({ open_url: null });
  let sent = 0;
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        sent++;
      }}
    >
      <OpenLink url="https://telegram.org">Telegram</OpenLink>
    </form>,
  );
  await click(screen.getByRole("button", { name: "Telegram" }));
  expect(sent).toBe(0);
});
