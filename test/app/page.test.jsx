import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Page from "@/app/page";
import { ToastProvider } from "@/components/ui/toast";
import { getProfile } from "@/lib/profile";
import { setItem } from "@/lib/indexdb-utils";
import { router } from "../helpers/next";
import { click, pick, settle, type } from "../helpers/react";
import { fakeRust } from "../helpers/tauri";

// Answers as Rust sends them (src-tauri/src/auth.rs, types.rs, login.rs).
const noSession = {
  state: "missing_credentials",
  message:
    "No saved Telegram session found. Enter your phone number to sign in.",
};
const authorized = {
  state: "authorized",
  message: "Telegram session is active.",
};
const needsPassword = {
  state: "needs_password",
  message:
    "Two-factor authentication is enabled. Enter your Telegram password.",
};
const ready = {
  state: "ready",
  message: "Credentials saved. Send a login code to continue.",
};
const codeSent = (code = {}, message = "Telegram sent the code by SMS.") => ({
  state: "code_sent",
  message,
  code: {
    delivery: { kind: "sms" },
    length: 5,
    resend: null,
    timeout: null,
    ...code,
  },
});
const qrReady = (generation) => ({
  state: "qr_ready",
  message: "Scan the QR code with Telegram on your phone.",
  qr: {
    svg: `<svg data-code="${generation}"></svg>`,
    expires: 1700000000 + generation,
    generation,
  },
});
const profile = {
  id: 42,
  firstName: "Ada",
  lastName: null,
  fullName: "Ada",
  username: "ada",
  phone: "919876543210",
  photoBytes: null,
};
const never = () => new Promise(() => {});

let consoleError;
beforeEach(() => {
  // The page logs every failed command; the tests check what the user sees instead.
  consoleError = spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
  window.history.replaceState(null, "", "/");
});

/** Opens the login page with Rust answering `answers` (a phone build without a session by default). */
async function openPage(answers = {}) {
  const calls = fakeRust({
    restore_session: noSession,
    login_method: "phone",
    ...answers,
  });
  // The app's toasts are already listening when the page opens.
  const { rerender } = render(<ToastProvider />);
  rerender(
    <ToastProvider>
      <Page />
    </ToastProvider>,
  );
  await settle();
  return calls;
}

const commands = (calls) => calls.map((call) => call.cmd);
const phoneInput = () => screen.getByLabelText("Phone Number");
const sendButton = () => screen.getByRole("button", { name: "Send OTP" });
const verifyButton = () => screen.getByRole("button", { name: "Verify" });
const passwordInput = () => screen.getByLabelText("Enter Password");
const continueButton = () => screen.getByRole("button", { name: "Continue" });

async function sendNumber(number = "9876543210") {
  await type(phoneInput(), number);
  await click(sendButton());
}

async function enterCode(code) {
  await act(async () =>
    fireEvent.change(screen.getByRole("textbox", { name: "Enter OTP" }), {
      target: { value: code },
    }),
  );
}

describe("restoring the session", () => {
  test("the session is checked before any login step shows", async () => {
    await openPage({ restore_session: never });
    expect(screen.getByText("Checking your session...")).toBeTruthy();
    expect(screen.queryByLabelText("Phone Number")).toBeNull();
  });

  test("a saved session opens the hub without asking how to log in", async () => {
    const calls = await openPage({ restore_session: authorized });
    expect(router.visited).toEqual(["/hub"]);
    expect(commands(calls)).not.toContain("login_method");
  });

  test("a phone build without a session asks for the phone number", async () => {
    await openPage();
    expect(screen.getByText("Login with your Telegram account.")).toBeTruthy();
    expect(phoneInput()).toBeTruthy();
    expect(router.visited).toEqual([]);
  });

  test("a code sent before the app closed can still be entered", async () => {
    await openPage({
      restore_session: codeSent({}, "Telegram sent the code by SMS."),
    });
    expect(screen.getByText(/Telegram sent the code by SMS\./)).toBeTruthy();
    expect(verifyButton()).toBeTruthy();
  });

  test("a password Telegram asked for before is asked for again", async () => {
    await openPage({
      restore_session: {
        state: "needs_password",
        message: "Enter your Telegram password to finish signing in.",
      },
    });
    expect(
      screen.getByText("Two-factor authentication is enabled."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(passwordInput());
  });

  test("a session that can't be checked shows why", async () => {
    await openPage({
      restore_session: () =>
        Promise.reject(
          "Unable to reach Telegram. Check your internet connection and try again.",
        ),
    });
    expect(
      await screen.findByText(
        "Unable to reach Telegram. Check your internet connection and try again.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Checking your session...")).toBeNull();
  });

  test("a desktop build whose session can't be checked still shows the QR code", async () => {
    const calls = await openPage({
      restore_session: () => Promise.reject("Connection reset by peer"),
      login_method: "qr",
      start_qr_login: qrReady(1),
      wait_qr_login: never,
    });
    expect(
      await screen.findByText(
        "Unable to reach Telegram. Check your internet connection and try again.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "QR code for logging in with Telegram" }),
    ).toBeTruthy();
    expect(commands(calls)).toContain("start_qr_login");
    expect(screen.queryByLabelText("Phone Number")).toBeNull();
  });

  test("after the session ended elsewhere, the page says so and forgets the profile", async () => {
    await setItem("dacin-profile", "current", {
      details: { id: 1 },
      photo: null,
    });
    window.history.replaceState(null, "", "/?session=ended");
    await openPage();
    expect(
      await screen.findByText("Your Telegram session has ended. Log in again."),
    ).toBeTruthy();
    expect(router.visited).toEqual(["/"]);
    expect(await getProfile()).toBeNull();
  });

  test("the session-ended message shows when the page opens with the toasts, as after the reload", async () => {
    fakeRust({ restore_session: noSession, login_method: "phone" });
    window.history.replaceState(null, "", "/?session=ended");
    // As app/layout renders them: the page inside the toasts, both mounting at once.
    render(
      <ToastProvider>
        <Page />
      </ToastProvider>,
    );
    expect(
      await screen.findByText("Your Telegram session has ended. Log in again."),
    ).toBeTruthy();
  });

  test("without the session-ended mark nothing is said and the profile stays", async () => {
    await setItem("dacin-profile", "current", {
      details: { id: 1 },
      photo: null,
    });
    await openPage();
    expect(
      screen.queryByText("Your Telegram session has ended. Log in again."),
    ).toBeNull();
    expect(await getProfile()).toEqual({ id: 1, photoUrl: null });
  });
});

describe("logging in by phone number", () => {
  test("an empty number isn't sent", async () => {
    const calls = await openPage();
    await sendNumber("  - ");
    expect(
      await screen.findByText(
        "Enter the phone number linked to your Telegram account.",
      ),
    ).toBeTruthy();
    expect(commands(calls)).not.toContain("set_credentials");
    expect(document.activeElement).toBe(phoneInput());
  });

  test("the number is sent with the country code and only its digits, then the code is asked for", async () => {
    const calls = await openPage({
      set_credentials: ready,
      start_auth: codeSent(),
    });
    await sendNumber("98765 43210");
    expect(calls.find((call) => call.cmd === "set_credentials").args).toEqual({
      phone: "+919876543210",
    });
    expect(commands(calls)).toContain("start_auth");
    expect(screen.getByText(/Telegram sent the code by SMS\./)).toBeTruthy();
    expect(screen.getByText("Enter OTP")).toBeTruthy();
  });

  test("another country code can be picked", async () => {
    const calls = await openPage({
      set_credentials: ready,
      start_auth: codeSent(),
    });
    await pick(screen.getByRole("combobox"), /Germany/);
    expect(screen.getByRole("combobox").textContent).toContain("+49");
    await sendNumber("15123456789");
    expect(calls.find((call) => call.cmd === "set_credentials").args).toEqual({
      phone: "+4915123456789",
    });
  });

  test("a number that is already logged in opens the hub", async () => {
    const calls = await openPage({ set_credentials: authorized });
    await sendNumber();
    expect(router.visited).toEqual(["/hub"]);
    expect(commands(calls)).not.toContain("start_auth");
  });

  test("a login Telegram accepts without a code opens the hub", async () => {
    await openPage({ set_credentials: ready, start_auth: authorized });
    await sendNumber();
    expect(router.visited).toEqual(["/hub"]);
  });

  test("an account with two-factor authentication goes to the password step", async () => {
    await openPage({ set_credentials: ready, start_auth: needsPassword });
    await sendNumber();
    expect(await screen.findByText(needsPassword.message)).toBeTruthy();
    expect(passwordInput()).toBeTruthy();
  });

  test("an answer the page doesn't expect keeps the number and says it failed", async () => {
    await openPage({ set_credentials: ready, start_auth: ready });
    await sendNumber();
    expect(
      await screen.findByText(
        "Unable to complete this request. Please try again.",
      ),
    ).toBeTruthy();
    expect(phoneInput().value).toBe("9876543210");
  });

  // Rust's messages (auth.rs) and Telegram's raw error names, as the user reads them.
  test.each([
    [
      "Enter a valid phone number with the correct country code.",
      "Enter a valid phone number with the correct country code.",
    ],
    [
      "Account with this number does not exist. Make sure you entered the correct number.",
      "Account with this number does not exist. Make sure you entered the correct number.",
    ],
    [
      "rpc error 400: PHONE_NUMBER_BANNED",
      "This phone number cannot be used to sign in to Telegram.",
    ],
    [
      "Too many attempts. Please wait a while before trying again.",
      "Too many attempts. Please wait a while before trying again.",
    ],
    [
      "FLOOD_WAIT_120",
      "Too many attempts. Please wait a while before trying again.",
    ],
    [
      "Telegram sign-up must be completed in an official client first.",
      "Telegram sign-up must be completed in an official client first.",
    ],
    [
      "Unable to reach Telegram. Check your internet connection and try again.",
      "Unable to reach Telegram. Check your internet connection and try again.",
    ],
    [
      "something else broke",
      "Unable to complete this request. Please try again.",
    ],
  ])("the error %p reads as %p", async (error, shown) => {
    await openPage({ set_credentials: () => Promise.reject(error) });
    await sendNumber();
    expect(await screen.findByText(shown)).toBeTruthy();
    expect(sendButton().disabled).toBe(false);
  });

  test("an error object is read by its message, like a text error", async () => {
    await openPage({
      set_credentials: () => Promise.reject(new Error("PHONE_NUMBER_INVALID")),
    });
    await sendNumber();
    expect(
      await screen.findByText(
        "Enter a valid phone number with the correct country code.",
      ),
    ).toBeTruthy();
  });
});

describe("entering the code", () => {
  test("a code with too few digits isn't sent", async () => {
    const calls = await openPage({ restore_session: codeSent({ length: 5 }) });
    await enterCode("123");
    await click(verifyButton());
    await settle();
    expect(commands(calls)).not.toContain("submit_code");
    expect(verifyButton()).toBeTruthy();
  });

  test("the code field has as many boxes as Telegram's code has digits", async () => {
    await openPage({ restore_session: codeSent({ length: 6 }) });
    expect(screen.getByLabelText("Character 6 of 6")).toBeTruthy();
    expect(screen.queryByLabelText("Character 7 of 6")).toBeNull();
  });

  test("a code without a known length expects 5 digits", async () => {
    await openPage({ restore_session: codeSent({ length: null }) });
    expect(screen.getByLabelText("Character 5 of 5")).toBeTruthy();
  });

  test("the right code saves the profile and opens the hub", async () => {
    const calls = await openPage({
      restore_session: codeSent(),
      submit_code: authorized,
      get_profile: profile,
    });
    await enterCode("12345");
    await click(verifyButton());
    await settle();
    expect(calls.find((call) => call.cmd === "submit_code").args).toEqual({
      code: "12345",
    });
    expect(router.visited).toEqual(["/hub"]);
    expect(await getProfile()).toEqual({
      id: 42,
      firstName: "Ada",
      lastName: null,
      fullName: "Ada",
      username: "ada",
      phone: "919876543210",
      photoUrl: null,
    });
  });

  test("a wrong code says so and lets the user try again", async () => {
    await openPage({
      restore_session: codeSent(),
      submit_code: () => Promise.reject("That login code is not valid."),
    });
    await enterCode("12345");
    await click(verifyButton());
    expect(
      await screen.findByText(
        "That login code is incorrect. Please enter the correct code.",
      ),
    ).toBeTruthy();
    expect(verifyButton().disabled).toBe(false);
    expect(router.visited).toEqual([]);
  });

  test("an expired code asks for a new one", async () => {
    await openPage({
      restore_session: codeSent(),
      submit_code: () =>
        Promise.reject(
          "That login code has expired. Request a new code and try again.",
        ),
    });
    await enterCode("12345");
    await click(verifyButton());
    expect(
      await screen.findByText(
        "That login code has expired. Request a new code and try again.",
      ),
    ).toBeTruthy();
  });

  test("a code for an account with two-factor authentication goes to the password step", async () => {
    await openPage({ restore_session: codeSent(), submit_code: needsPassword });
    await enterCode("12345");
    await click(verifyButton());
    expect(await screen.findByText(needsPassword.message)).toBeTruthy();
    expect(passwordInput()).toBeTruthy();
  });

  test("an answer the page doesn't expect says it failed", async () => {
    await openPage({ restore_session: codeSent(), submit_code: ready });
    await enterCode("12345");
    await click(verifyButton());
    expect(
      await screen.findByText(
        "Unable to complete this request. Please try again.",
      ),
    ).toBeTruthy();
    expect(router.visited).toEqual([]);
  });

  test.each([["sms_word"], ["sms_phrase"]])(
    "a %s code is typed as text of any length",
    async (kind) => {
      const calls = await openPage({
        restore_session: codeSent({ delivery: { kind }, length: null }),
        submit_code: authorized,
        get_profile: profile,
      });
      const input = screen.getByLabelText("Enter the word or phrase");
      await click(verifyButton());
      expect(
        await screen.findByText("Enter the code from Telegram."),
      ).toBeTruthy();
      expect(commands(calls)).not.toContain("submit_code");

      await type(input, "  apple tree  ");
      await click(verifyButton());
      await settle();
      expect(calls.find((call) => call.cmd === "submit_code").args).toEqual({
        code: "apple tree",
      });
      expect(router.visited).toEqual(["/hub"]);
    },
  );

  test.each([["firebase_sms"], ["set_up_email_required"]])(
    "a %s code Dacin can't receive shows Telegram's message without a code field",
    async (kind) => {
      const message =
        "Telegram only sends this code to its official mobile apps, so Dacin can't receive it.";
      await openPage({
        restore_session: codeSent(
          { delivery: { kind }, length: null },
          message,
        ),
      });
      expect(screen.getByText(new RegExp(message))).toBeTruthy();
      expect(screen.queryByText("Enter OTP")).toBeNull();
      expect(screen.queryByRole("button", { name: "Verify" })).toBeNull();
    },
  );

  test("the phone number can be changed", async () => {
    const calls = await openPage({
      set_credentials: ready,
      start_auth: codeSent(),
    });
    await sendNumber();
    await click(screen.getByRole("button", { name: "Change phone number" }));
    expect(phoneInput().value).toBe("");
    expect(sendButton()).toBeTruthy();
    expect(commands(calls).filter((cmd) => cmd === "start_auth")).toHaveLength(
      1,
    );
  });
});

describe("sending the code again", () => {
  test("there is no resend button when Telegram offers no other way", async () => {
    await openPage({ restore_session: codeSent({ resend: null }) });
    expect(screen.queryByRole("button", { name: /^Send by/ })).toBeNull();
  });

  test("the resend button waits for Telegram's timeout, then sends the code again", async () => {
    const calls = await openPage({
      restore_session: codeSent({ resend: "call", timeout: 1 }),
      resend_code: codeSent(
        { delivery: { kind: "call" }, resend: null },
        "Telegram is calling you with the code.",
      ),
    });
    const resend = screen.getByRole("button", {
      name: "Send by phone call in 1s",
    });
    expect(resend.disabled).toBe(true);

    await settle(1100);
    const ready = screen.getByRole("button", {
      name: "Send by phone call instead",
    });
    expect(ready.disabled).toBe(false);

    await click(ready);
    expect(commands(calls)).toContain("resend_code");
    expect(
      screen.getByText(/Telegram is calling you with the code\./),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Send by/ })).toBeNull();
  });

  test.each([
    ["sms", "SMS"],
    ["flash_call", "phone call"],
    ["missed_call", "phone call"],
    ["fragment_sms", "Fragment"],
  ])("a %s resend is offered as %p", async (resend, label) => {
    await openPage({ restore_session: codeSent({ resend }) });
    expect(
      screen.getByRole("button", { name: `Send by ${label} instead` }),
    ).toBeTruthy();
  });

  test("a failed resend says why and keeps the code step", async () => {
    await openPage({
      restore_session: codeSent({ resend: "sms" }),
      resend_code: () =>
        Promise.reject("Request a login code before asking for another one"),
    });
    await click(screen.getByRole("button", { name: "Send by SMS instead" }));
    expect(
      await screen.findByText("Request a new login code and try again."),
    ).toBeTruthy();
    expect(verifyButton()).toBeTruthy();
  });

  test("a resend answer the page doesn't expect says it failed", async () => {
    await openPage({
      restore_session: codeSent({ resend: "sms" }),
      resend_code: ready,
    });
    await click(screen.getByRole("button", { name: "Send by SMS instead" }));
    expect(
      await screen.findByText(
        "Unable to complete this request. Please try again.",
      ),
    ).toBeTruthy();
  });
});

describe("the two-factor password", () => {
  const openPasswordStep = (answers) =>
    openPage({ restore_session: needsPassword, ...answers });

  test("an empty password isn't checked", async () => {
    const calls = await openPasswordStep();
    await click(continueButton());
    expect(
      await screen.findByText("Enter your Telegram password."),
    ).toBeTruthy();
    expect(commands(calls)).not.toContain("check_password");
  });

  test("the password is hidden until the user shows it", async () => {
    await openPasswordStep();
    expect(passwordInput().type).toBe("password");
    await click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordInput().type).toBe("text");
    await click(screen.getByRole("button", { name: "Hide password" }));
    expect(passwordInput().type).toBe("password");
  });

  test("the right password saves the profile and opens the hub", async () => {
    const calls = await openPasswordStep({
      check_password: authorized,
      get_profile: profile,
    });
    await type(passwordInput(), "correct horse");
    await click(continueButton());
    await settle();
    expect(calls.find((call) => call.cmd === "check_password").args).toEqual({
      password: "correct horse",
    });
    expect(router.visited).toEqual(["/hub"]);
    expect((await getProfile()).fullName).toBe("Ada");
  });

  test("a wrong password says so and keeps what was typed", async () => {
    await openPasswordStep({
      check_password: () =>
        Promise.reject("That Telegram password is not valid."),
    });
    await type(passwordInput(), "wrong");
    await click(continueButton());
    expect(
      await screen.findByText("That Telegram password is not valid."),
    ).toBeTruthy();
    expect(passwordInput().value).toBe("wrong");
    expect(router.visited).toEqual([]);
  });

  test("an answer the page doesn't expect says it failed", async () => {
    await openPasswordStep({ check_password: needsPassword });
    await type(passwordInput(), "secret");
    await click(continueButton());
    expect(
      await screen.findByText(
        "Unable to complete this request. Please try again.",
      ),
    ).toBeTruthy();
  });
});

describe("logging in by QR code", () => {
  const qrImage = () =>
    screen.getByRole("img", { name: "QR code for logging in with Telegram" });

  test("a desktop build without a session shows a QR code and waits for it to be scanned", async () => {
    const calls = await openPage({
      login_method: "qr",
      start_qr_login: qrReady(1),
      wait_qr_login: never,
    });
    expect(qrImage().innerHTML).toBe('<svg data-code="1"></svg>');
    expect(calls.find((call) => call.cmd === "wait_qr_login").args).toEqual({
      expires: 1700000001,
      generation: 1,
    });
  });

  test("a scanned code saves the profile and opens the hub", async () => {
    await openPage({
      login_method: "qr",
      start_qr_login: qrReady(1),
      wait_qr_login: authorized,
      get_profile: profile,
    });
    await settle();
    expect(router.visited).toEqual(["/hub"]);
    expect((await getProfile()).id).toBe(42);
  });

  test("an expired code is replaced by the next one", async () => {
    let waits = 0;
    const calls = await openPage({
      login_method: "qr",
      start_qr_login: qrReady(1),
      wait_qr_login: () => (++waits === 1 ? qrReady(2) : never()),
    });
    await settle();
    expect(qrImage().innerHTML).toBe('<svg data-code="2"></svg>');
    expect(
      calls.filter((call) => call.cmd === "wait_qr_login").at(-1).args,
    ).toEqual({
      expires: 1700000002,
      generation: 2,
    });
  });

  test("after about 5 minutes of codes it stops, and a new code can be asked for", async () => {
    let generation = 1;
    let refreshing = true;
    const calls = await openPage({
      login_method: "qr",
      start_qr_login: () => qrReady(generation),
      wait_qr_login: () => (refreshing ? qrReady(++generation) : never()),
    });
    for (let i = 0; i < 20 && !screen.queryByText("The QR code expired."); i++)
      await settle();
    expect(screen.getByText("The QR code expired.")).toBeTruthy();
    // 10 codes are shown, the 11th only ends the wait.
    expect(calls.filter((call) => call.cmd === "wait_qr_login")).toHaveLength(
      10,
    );

    calls.length = 0;
    refreshing = false;
    await click(screen.getByRole("button", { name: "Show a new QR code" }));
    expect(commands(calls)[0]).toBe("start_qr_login");
    expect(qrImage()).toBeTruthy();
  });

  test("a code that can't be created says why and can be tried again", async () => {
    let attempts = 0;
    await openPage({
      login_method: "qr",
      start_qr_login: () =>
        ++attempts === 1
          ? Promise.reject(
              "Unable to reach Telegram. Check your internet connection and try again.",
            )
          : qrReady(1),
      wait_qr_login: never,
    });
    expect(screen.getByText("Couldn't create a QR code.")).toBeTruthy();
    expect(
      await screen.findByText(
        "Unable to reach Telegram. Check your internet connection and try again.",
      ),
    ).toBeTruthy();

    await click(screen.getByRole("button", { name: "Show a new QR code" }));
    expect(qrImage()).toBeTruthy();
  });

  test("a failed wait for the scan says why and offers a new code", async () => {
    await openPage({
      login_method: "qr",
      start_qr_login: qrReady(1),
      wait_qr_login: () =>
        Promise.reject(
          "Too many attempts. Please wait a while before trying again.",
        ),
    });
    expect(
      await screen.findByText(
        "Too many attempts. Please wait a while before trying again.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Couldn't create a QR code.")).toBeTruthy();
    expect(
      screen.queryByRole("img", {
        name: "QR code for logging in with Telegram",
      }),
    ).toBeNull();
  });

  test("a scan for an account with two-factor authentication goes to the password step", async () => {
    await openPage({
      login_method: "qr",
      start_qr_login: qrReady(1),
      wait_qr_login: needsPassword,
    });
    expect(await screen.findByText(needsPassword.message)).toBeTruthy();
    expect(passwordInput()).toBeTruthy();
  });

  test("an answer the page doesn't expect says it failed and offers a new code", async () => {
    await openPage({ login_method: "qr", start_qr_login: ready });
    expect(
      await screen.findByText(
        "Unable to complete this request. Please try again.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Show a new QR code" }),
    ).toBeTruthy();
  });
});

describe("the page's links", () => {
  test.each([
    ["dacin", "https://github.com/karticme/dacin"],
    ["@karticme", "https://x.com/karticme"],
  ])("%p opens %s in the browser", async (name, url) => {
    const calls = await openPage({ open_url: null });
    await click(screen.getByRole("button", { name }));
    await settle();
    expect(calls.find((call) => call.cmd === "open_url").args).toEqual({ url });
  });
});
