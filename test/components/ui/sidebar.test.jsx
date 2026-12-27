import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { click, settle } from "../../helpers/react";

// useIsMobile switches below 800px; happy-dom starts at 1024 wide.
const DESKTOP = { width: 1024, height: 768 };
const MOBILE = { width: 500, height: 800 };

afterEach(() => window.happyDOM.setViewport(DESKTOP));

function App({ sidebarProps, tooltip = "Photos", ...props }) {
  return (
    <TooltipProvider delay={0}>
      <SidebarProvider {...props}>
        <Sidebar {...sidebarProps}>
          <SidebarHeader>Dacin</SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Hubs</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive tooltip={tooltip}>
                      Photos
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>Signed in</SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset>
          <SidebarTrigger />
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

// SidebarContent's scroll area settles its state after mounting.
async function show(ui) {
  render(ui);
  await settle();
}

const sidebar = () => document.querySelector("[data-slot=sidebar]");
const trigger = () =>
  screen
    .getAllByRole("button", { name: "Toggle Sidebar" })
    .find((b) => b.dataset.slot === "sidebar-trigger");
const pressKey = async (init) => {
  await act(async () => fireEvent.keyDown(window, init));
  await settle();
};
const hover = async (el) => {
  await act(async () => {
    fireEvent.pointerEnter(el, { pointerType: "mouse" });
    fireEvent.mouseEnter(el);
    fireEvent.mouseMove(el);
  });
  await settle(10);
};

test("useSidebar refuses to work outside a SidebarProvider", () => {
  const quiet = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(() => renderHook(() => useSidebar())).toThrow(
      "useSidebar must be used within a SidebarProvider.",
    );
  } finally {
    quiet.mockRestore();
  }
});

describe("on a wide window", () => {
  test("starts expanded on the left with its parts inside", async () => {
    await show(<App />);
    expect(sidebar().dataset.state).toBe("expanded");
    expect(sidebar().dataset.side).toBe("left");
    expect(sidebar().dataset.variant).toBe("sidebar");
    expect(sidebar().dataset.collapsible).toBe("");
    for (const slot of [
      "sidebar-header",
      "sidebar-content",
      "sidebar-group-label",
      "sidebar-menu-button",
      "sidebar-footer",
      "sidebar-rail",
    ]) {
      expect(sidebar().querySelector(`[data-slot=${slot}]`)).not.toBeNull();
    }
    const wrapper = document.querySelector("[data-slot=sidebar-wrapper]");
    expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe("16rem");
  });

  test("the trigger collapses and expands it, and nothing is saved", async () => {
    await show(<App />);
    await click(trigger());
    expect(sidebar().dataset.state).toBe("collapsed");
    expect(sidebar().dataset.collapsible).toBe("offcanvas");

    await click(trigger());
    expect(sidebar().dataset.state).toBe("expanded");
    expect(await cookieStore.get("sidebar_state")).toBeNull();
  });

  test("the rail toggles it too", async () => {
    await show(<App />);
    await click(screen.getByTitle("Toggle Sidebar"));
    expect(sidebar().dataset.state).toBe("collapsed");
  });

  test("no key hides it: Ctrl+B and Cmd+B leave it open", async () => {
    await show(<App />);
    await pressKey({ key: "b", ctrlKey: true });
    expect(sidebar().dataset.state).toBe("expanded");
    await pressKey({ key: "b", metaKey: true });
    expect(sidebar().dataset.state).toBe("expanded");
  });

  test("a controlled sidebar asks to change and follows its open prop", async () => {
    const asked = [];
    await show(<App open={false} onOpenChange={(o) => asked.push(o)} />);
    expect(sidebar().dataset.state).toBe("collapsed");
    await click(trigger());
    expect(asked).toEqual([true]);
    expect(sidebar().dataset.state).toBe("collapsed");
  });

  test("it can start collapsed to icons, and on the right as a floating panel", async () => {
    await show(
      <App
        defaultOpen={false}
        sidebarProps={{
          collapsible: "icon",
          side: "right",
          variant: "floating",
        }}
      />,
    );
    expect(sidebar().dataset.collapsible).toBe("icon");
    expect(sidebar().dataset.side).toBe("right");
    expect(sidebar().dataset.variant).toBe("floating");
  });

  test("a non-collapsible sidebar is a plain column without a state", async () => {
    await show(
      <App sidebarProps={{ collapsible: "none", className: "border-r" }} />,
    );
    expect(sidebar().dataset.state).toBeUndefined();
    expect(sidebar().classList.contains("border-r")).toBe(true);
    await click(trigger());
    expect(sidebar().dataset.state).toBeUndefined();
  });

  test("menu tooltips show only while the sidebar is collapsed", async () => {
    await show(<App />);
    const photos = screen.getByRole("button", { name: "Photos" });
    expect(photos.dataset.active).toBe("true");
    await hover(photos);
    const popup = () => document.querySelector("[data-slot=tooltip-popup]");
    expect(popup()?.hidden ?? true).toBe(true);

    await click(trigger());
    await hover(photos);
    expect(popup().hidden).toBe(false);
    expect(popup().textContent).toBe("Photos");
  });
});

describe("on a narrow window", () => {
  beforeEach(() => window.happyDOM.setViewport(MOBILE));

  test("stays hidden until the trigger opens it as a dialog", async () => {
    await show(<App />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(trigger());
    const dialog = screen.getByRole("dialog", { name: "Sidebar" });
    expect(dialog.dataset.mobile).toBe("true");
    expect(dialog.textContent).toContain("Photos");
  });

  test("the first Escape closes it, even with menu tooltips that can't show", async () => {
    await show(<App />);
    await click(trigger());
    // Focus lands on the menu button, whose tooltip only shows on a collapsed desktop sidebar.
    await act(async () =>
      screen.getByRole("button", { name: "Photos" }).focus(),
    );
    await settle(10);
    await act(async () =>
      fireEvent.keyDown(document.activeElement, { key: "Escape" }),
    );
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Ctrl+B doesn't open it", async () => {
    await show(<App />);
    await pressKey({ key: "b", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("menu tooltips stay hidden even when the desktop sidebar is collapsed", async () => {
    await show(<App defaultOpen={false} />);
    await click(trigger());
    await hover(screen.getByRole("button", { name: "Photos" }));
    const popup = document.querySelector("[data-slot=tooltip-popup]");
    expect(popup?.hidden ?? true).toBe(true);
  });
});

describe("menu parts", () => {
  const Menu = ({ children }) => (
    <SidebarProvider>
      <SidebarMenu>{children}</SidebarMenu>
    </SidebarProvider>
  );

  test("a menu button's size changes its height and className is merged", () => {
    render(
      <Menu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg" variant="outline" className="gap-3">
            Hub
          </SidebarMenuButton>
          <SidebarMenuAction showOnHover aria-label="More" />
          <SidebarMenuBadge>4</SidebarMenuBadge>
        </SidebarMenuItem>
      </Menu>,
    );
    const hub = screen.getByRole("button", { name: "Hub" });
    expect(hub.dataset.size).toBe("lg");
    expect(hub.dataset.active).toBe("false");
    expect(hub.classList.contains("h-12")).toBe(true);
    expect(hub.classList.contains("gap-3")).toBe(true);
    const more = screen.getByRole("button", { name: "More" });
    expect(more.dataset.slot).toBe("sidebar-menu-action");
    expect(more.classList.contains("md:opacity-0")).toBe(true);
    expect(screen.getByText("4").dataset.slot).toBe("sidebar-menu-badge");
  });

  test("a menu button can render as a link", () => {
    render(
      <Menu>
        <SidebarMenuButton render={<a href="#hub" />}>Hub</SidebarMenuButton>
      </Menu>,
    );
    expect(screen.getByRole("link", { name: "Hub" }).dataset.sidebar).toBe(
      "menu-button",
    );
  });

  test("sub-menu buttons are links that show when they are active", () => {
    render(
      <Menu>
        <SidebarMenuSub>
          <SidebarMenuSubItem>
            <SidebarMenuSubButton href="#a" isActive>
              Albums
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
          <SidebarMenuSubItem>
            <SidebarMenuSubButton href="#b" size="sm">
              Backups
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
        </SidebarMenuSub>
      </Menu>,
    );
    const albums = screen.getByRole("link", { name: "Albums" });
    const backups = screen.getByRole("link", { name: "Backups" });
    expect(albums.dataset.active).toBe("true");
    expect(albums.dataset.size).toBe("md");
    expect(backups.dataset.active).toBe("false");
    expect(backups.classList.contains("text-xs")).toBe(true);
  });

  test("a loading skeleton gets a stable width between 50% and 90%", () => {
    const { container } = render(
      <Menu>
        <SidebarMenuSkeleton showIcon />
        <SidebarMenuSkeleton />
      </Menu>,
    );
    const skeletons = container.querySelectorAll(
      "[data-slot=sidebar-menu-skeleton]",
    );
    expect(
      skeletons[0].querySelector("[data-sidebar=menu-skeleton-icon]"),
    ).not.toBeNull();
    expect(
      skeletons[1].querySelector("[data-sidebar=menu-skeleton-icon]"),
    ).toBeNull();
    for (const skeleton of skeletons) {
      const text = skeleton.querySelector("[data-sidebar=menu-skeleton-text]");
      const width = parseFloat(text.style.getPropertyValue("--skeleton-width"));
      expect(width).toBeGreaterThanOrEqual(50);
      expect(width).toBeLessThan(90);
    }
  });

  test("the group action, input and separator carry their slots", () => {
    render(
      <Menu>
        <SidebarGroupAction aria-label="Add hub" />
        <SidebarInput aria-label="Search hubs" />
        <SidebarSeparator />
      </Menu>,
    );
    expect(screen.getByRole("button", { name: "Add hub" }).dataset.slot).toBe(
      "sidebar-group-action",
    );
    expect(
      screen.getByRole("textbox", { name: "Search hubs" }).dataset.sidebar,
    ).toBe("input");
    expect(screen.getByRole("separator").dataset.sidebar).toBe("separator");
  });
});
