"use client";

import {
  Search01Icon,
  ViewIcon,
  ViewOffIcon,
  UnfoldMoreIcon,
  Hugeicons,
} from "@/components/utils/hugeicons";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";

import { OpenLink } from "@/components/utils/open-link";
import { countryCodes } from "@/lib/country-codes";

import { OTPField, OTPFieldInput } from "@/components/ui/otp-field";
import { Loader } from "@/components/ui/loader";
import { toastManager } from "@/components/ui/toast";
import {
  checkPassword,
  getLoginMethod,
  resendCode,
  restoreSession,
  setCredentials,
  startAuth,
  startQrLogin,
  submitCode,
  waitQrLogin,
  SESSION_ENDED_SEARCH,
} from "@/lib/telegram";
import { clearProfileCache, fetchAndCacheProfile } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Group, GroupSeparator } from "@/components/ui/group";

function errorMessage(error) {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  const normalized = message.toUpperCase();

  if (
    normalized.includes("PHONE_NUMBER_UNOCCUPIED") ||
    normalized.includes("ACCOUNT WITH THIS NUMBER DOES NOT EXIST")
  ) {
    return "Account with this number does not exist. Make sure you entered the correct number.";
  }
  if (
    normalized.includes("PHONE_NUMBER_INVALID") ||
    normalized.includes("ENTER A VALID PHONE NUMBER")
  ) {
    return "Enter a valid phone number with the correct country code.";
  }
  if (
    normalized.includes("PHONE_NUMBER_BANNED") ||
    normalized.includes("CANNOT BE USED TO SIGN IN")
  ) {
    return "This phone number cannot be used to sign in to Telegram.";
  }
  if (
    normalized.includes("PHONE_CODE_EXPIRED") ||
    normalized.includes("LOGIN CODE HAS EXPIRED")
  ) {
    return "That login code has expired. Request a new code and try again.";
  }
  if (
    normalized.includes("PHONE_CODE_INVALID") ||
    normalized.includes("LOGIN CODE IS NOT VALID")
  ) {
    return "That login code is incorrect. Please enter the correct code.";
  }
  if (normalized.includes("TELEGRAM PASSWORD IS NOT VALID")) {
    return "That Telegram password is not valid.";
  }
  if (normalized.includes("SIGN-UP MUST BE COMPLETED")) {
    return "Telegram sign-up must be completed in an official client first.";
  }
  if (
    normalized.includes("REQUEST A LOGIN CODE BEFORE") ||
    normalized.includes("NO LONGER ACCEPTS THE PREVIOUS CODE TOKEN")
  ) {
    return "Request a new login code and try again.";
  }
  if (
    normalized.includes("FLOOD_WAIT") ||
    normalized.includes("PHONE_CODE_FLOOD") ||
    normalized.includes("TOO MANY ATTEMPTS")
  ) {
    return "Too many attempts. Please wait a while before trying again.";
  }
  if (normalized.includes("NETWORK") || normalized.includes("CONNECTION")) {
    return "Unable to reach Telegram. Check your internet connection and try again.";
  }

  return "Unable to complete this request. Please try again.";
}

function notify(type, title) {
  toastManager.add({ type, title });
}

// Delivery kinds where Telegram will not deliver a code Dacin can receive.
const UNDELIVERABLE_CODES = new Set(["set_up_email_required", "firebase_sms"]);
// Delivery kinds where the code is a word or phrase instead of digits.
const TEXT_CODES = new Set(["sms_word", "sms_phrase"]);
// Each QR code lives about 30 seconds; stop refreshing after this many (about 5 minutes).
const MAX_QR_CODES = 10;
const RESEND_METHODS = {
  sms: "SMS",
  call: "phone call",
  flash_call: "phone call",
  missed_call: "phone call",
  fragment_sms: "Fragment",
};

export default function Page() {
  const router = useRouter();
  const phoneInput = useRef(null);
  const otpInput = useRef(null);
  const passwordInput = useRef(null);
  const [dialCode, setDialCode] = useState("+91");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phase, setPhase] = useState("credentials");
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [codeInfo, setCodeInfo] = useState(null);
  const [codeMessage, setCodeMessage] = useState("");
  const [resendAt, setResendAt] = useState(null);
  const [now, setNow] = useState(0);
  const [qr, setQr] = useState(null);
  const [qrCodesShown, setQrCodesShown] = useState(0);
  const [qrFailed, setQrFailed] = useState(false);

  const deliveryKind = codeInfo?.delivery?.kind;
  const canEnterCode = !UNDELIVERABLE_CODES.has(deliveryKind);
  const isTextCode = TEXT_CODES.has(deliveryKind);
  const codeLength = codeInfo?.length ?? 5;
  const resendLabel = codeInfo?.resend ? RESEND_METHODS[codeInfo.resend] : null;
  const resendIn = resendAt
    ? Math.max(0, Math.ceil((resendAt - now) / 1000))
    : 0;
  const qrExpired = qrCodesShown > MAX_QR_CODES;

  const restoreCodeStep = useEffectEvent((response) => showCodeStep(response));
  const beginQrLogin = useEffectEvent(() => handleStartQr());
  const onQrResponse = useEffectEvent((response) => handleQrResponse(response));
  const onQrError = useEffectEvent((error) => {
    console.error("[auth] wait_qr_login failed:", error);
    notify("error", errorMessage(error));
    setQr(null);
    setQrFailed(true);
  });

  useEffect(() => {
    if (window.location.search !== SESSION_ENDED_SEARCH) return;
    clearProfileCache().catch((error) =>
      console.error("[session] clearing the cached profile failed:", error),
    );
    // The toasts around this page start listening in their own effect, which runs after this one.
    const timer = setTimeout(() =>
      toastManager.add({
        id: "session-ended",
        type: "info",
        title: "Your Telegram session has ended. Log in again.",
      }),
    );
    router.replace("/");
    return () => clearTimeout(timer);
  }, [router]);

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        // A session that can't be checked still leads to this build's way of logging in.
        const response = await restoreSession().catch((error) => {
          console.error("[session] restore_session failed:", error);
          if (active) notify("error", errorMessage(error));
          return null;
        });
        if (!active) return;

        if (response?.state === "authorized") {
          router.replace("/hub");
          return;
        }

        // Desktop builds log in only by QR code, mobile builds only by phone number.
        const method = await getLoginMethod();
        if (!active) return;
        if (response?.state === "needs_password") {
          setPhase("password");
        } else if (method === "qr") {
          setPhase("qr");
          beginQrLogin();
        } else if (response?.state === "code_sent") {
          restoreCodeStep(response);
        }
        setCheckingSession(false);
      } catch (error) {
        if (!active) return;
        console.error("[session] login_method failed:", error);
        notify("error", errorMessage(error));
        setCheckingSession(false);
      }
    }

    loadSession();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (phase === "password") passwordInput.current?.focus();
    if (phase === "code") otpInput.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (!resendAt) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= resendAt) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);

  useEffect(() => {
    if (phase !== "qr" || !qr || qrExpired) return;
    let active = true;
    waitQrLogin(qr.expires, qr.generation)
      // Return the handler's promise so a failure after login reaches `catch`.
      .then((response) => active && onQrResponse(response))
      .catch((error) => {
        if (active) onQrError(error);
      });
    return () => {
      active = false;
    };
  }, [phase, qr, qrExpired]);

  async function finishLogin() {
    await fetchAndCacheProfile();
    router.replace("/hub");
  }

  function showCodeStep(response) {
    const info = response.code ?? null;
    const current = Date.now();
    setCodeInfo(info);
    setCodeMessage(response.message ?? "");
    setNow(current);
    setResendAt(info?.timeout ? current + info.timeout * 1000 : null);
    setCode("");
    setPhase("code");
  }

  function resetToCredentials() {
    setPhase("credentials");
    setPhoneNumber("");
    setCode("");
    setCodeInfo(null);
    setCodeMessage("");
    setResendAt(null);
  }

  async function handleQrResponse(response) {
    if (response?.state === "authorized") {
      await finishLogin();
      return;
    }
    if (response?.state === "needs_password") {
      setQr(null);
      setPhase("password");
      notify("success", response.message);
      return;
    }
    if (response?.state === "qr_ready" && response.qr) {
      setQr(response.qr);
      setQrCodesShown((shown) => shown + 1);
      setPhase("qr");
      return;
    }
    notify("error", "Unable to complete this request. Please try again.");
    setQr(null);
    setQrFailed(true);
  }

  async function handleStartQr() {
    // Drop the old code first so no wait starts for it.
    setQr(null);
    setQrFailed(false);
    setQrCodesShown(0);
    setBusy(true);
    try {
      await handleQrResponse(await startQrLogin());
    } catch (error) {
      console.error("[auth] start_qr_login failed:", error);
      notify("error", errorMessage(error));
      setQrFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    try {
      const response = await resendCode();
      if (response?.state === "code_sent") {
        showCodeStep(response);
        return;
      }
      notify("error", "Unable to complete this request. Please try again.");
    } catch (error) {
      console.error("[auth] resend_code failed:", error);
      notify("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleSendCode(event) {
    event.preventDefault();
    const localNumber = phoneNumber.replace(/\D/g, "");
    if (!localNumber) {
      notify(
        "error",
        "Enter the phone number linked to your Telegram account.",
      );
      phoneInput.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const credentials = await setCredentials(`${dialCode}${localNumber}`);
      if (credentials?.state === "authorized") {
        router.replace("/hub");
        return;
      }

      const response = await startAuth();
      if (response?.state === "authorized") {
        router.replace("/hub");
        return;
      }
      if (response?.state === "needs_password") {
        setPhase("password");
        notify("success", response.message);
        return;
      }
      if (response?.state !== "code_sent") {
        notify("error", "Unable to complete this request. Please try again.");
        return;
      }
      showCodeStep(response);
    } catch (error) {
      console.error("[auth] start_auth failed:", error);
      notify("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitCode(event) {
    event.preventDefault();
    const enteredCode = code.trim();
    const expectedLength = isTextCode ? null : codeLength;
    if (expectedLength ? enteredCode.length !== expectedLength : !enteredCode) {
      notify(
        "error",
        expectedLength
          ? `Enter the ${expectedLength}-digit code from Telegram.`
          : "Enter the code from Telegram.",
      );
      return;
    }

    setBusy(true);
    try {
      const response = await submitCode(enteredCode);
      if (response?.state === "needs_password") {
        setPhase("password");
        notify("success", response.message);
        return;
      }
      if (response?.state === "authorized") {
        await finishLogin();
        return;
      }
      notify("error", "Unable to complete this request. Please try again.");
    } catch (error) {
      console.error("[auth] submit_code failed:", error);
      notify("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitPassword(event) {
    event.preventDefault();
    if (!password) {
      notify("error", "Enter your Telegram password.");
      passwordInput.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const response = await checkPassword(password);
      if (response?.state === "authorized") {
        await finishLogin();
        return;
      }
      notify("error", "Unable to complete this request. Please try again.");
    } catch (error) {
      console.error("[auth] check_password failed:", error);
      notify("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid size-full grid-rows-4 md:grid-rows-1 md:grid-cols-2">
      <div
        className="fixed top-0 inset-x-0 h-10 tauri-drag-region"
        data-tauri-drag-region
      />
      <div
        role="img"
        aria-label="Dithered Image of View from Bastei"
        className="size-full border-r bg-[url('https://plugin-apis.vercel.app/dithered-image')] bg-cover bg-center bg-no-repeat"
      />
      <div className="row-span-3 flex size-full md:items-center justify-center px-8 py-12">
        <div className="flex w-full max-w-80 flex-col gap-8">
          <div className="flex items-center gap-2">
            <div
              role="img"
              aria-label="Dacin Logo"
              className="size-10 bg-[url('/dacin-logo.webp')] bg-cover bg-center bg-no-repeat"
            />
            <h1 className="text-xl font-semibold">Welcome to Dacin !</h1>
          </div>

          {checkingSession ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground shimmer">
              <Loader /> Checking your session...
            </div>
          ) : (
            <>
              {phase === "credentials" && (
                <form className="flex flex-col gap-4" onSubmit={handleSendCode}>
                  <p className="text-sm text-muted-foreground">
                    Login with your Telegram account.
                  </p>
                  <div className="space-y-2">
                    <Label htmlFor="phone-number">Phone Number</Label>
                    <Group className="w-full">
                      <Combobox
                        value={dialCode}
                        onValueChange={setDialCode}
                        items={countryCodes}
                      >
                        <ComboboxTrigger
                          render={
                            <Button
                              variant="outline"
                              className="justify-between gap-2 active:translate-0"
                            />
                          }
                          disabled={busy}
                        >
                          <ComboboxValue />
                          <Hugeicons
                            icon={UnfoldMoreIcon}
                            className="text-muted-foreground/80"
                          />
                        </ComboboxTrigger>
                        <ComboboxPopup
                          aria-label="Select country code"
                          className="md:max-w-80 rounded-t-xl"
                        >
                          <div className="border-b p-2">
                            <ComboboxInput
                              className="rounded-md before:rounded-[calc(var(--radius-md)-1px)]"
                              placeholder="e.g. India"
                              showTrigger={false}
                              startAddon={<Hugeicons icon={Search01Icon} />}
                            />
                          </div>
                          <ComboboxEmpty>No countries found.</ComboboxEmpty>
                          <ComboboxList>
                            {(country) => (
                              <ComboboxItem
                                key={country.code}
                                value={country.dial_code}
                              >
                                <div className="-me-1.5 flex items-center gap-2">
                                  {country.emoji}&nbsp; {country.name}
                                  <span className="ml-auto font-light text-muted-foreground">
                                    {country.dial_code}
                                  </span>
                                </div>
                              </ComboboxItem>
                            )}
                          </ComboboxList>
                        </ComboboxPopup>
                      </Combobox>
                      <GroupSeparator />
                      <Input
                        id="phone-number"
                        ref={phoneInput}
                        value={phoneNumber}
                        onChange={(event) => setPhoneNumber(event.target.value)}
                        placeholder="9876543210"
                        type="tel"
                        inputMode="tel"
                        disabled={busy}
                      />
                    </Group>
                  </div>
                  <Button type="submit" loading={busy}>
                    Send OTP
                  </Button>
                </form>
              )}

              {phase === "code" && (
                <form
                  className="flex flex-col gap-4"
                  onSubmit={handleSubmitCode}
                >
                  <p className="text-sm text-muted-foreground">
                    {codeMessage}{" "}
                    <button
                      type="button"
                      className="cursor-pointer text-info transition-all hover:underline underline-offset-4"
                      onClick={resetToCredentials}
                    >
                      Change phone number
                    </button>
                  </p>
                  {canEnterCode && (
                    <Field>
                      <FieldLabel>
                        {isTextCode ? "Enter the word or phrase" : "Enter OTP"}
                      </FieldLabel>
                      {isTextCode ? (
                        <Input
                          ref={otpInput}
                          value={code}
                          onChange={(event) => setCode(event.target.value)}
                          autoComplete="one-time-code"
                          disabled={busy}
                        />
                      ) : (
                        <OTPField
                          length={codeLength}
                          size="lg"
                          value={code}
                          onValueChange={setCode}
                          disabled={busy}
                          className="[&>input]:h-11 [&>input]:w-full [&>input]:text-xl"
                        >
                          {Array.from({ length: codeLength }, (_, index) => (
                            <OTPFieldInput
                              ref={index === 0 ? otpInput : null}
                              key={index}
                              aria-label={
                                index === 0
                                  ? undefined
                                  : `Character ${index + 1} of ${codeLength}`
                              }
                            />
                          ))}
                        </OTPField>
                      )}
                    </Field>
                  )}
                  {canEnterCode && (
                    <Button type="submit" loading={busy}>
                      Verify
                    </Button>
                  )}
                  {resendLabel && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy || resendIn > 0}
                      onClick={handleResend}
                    >
                      {resendIn > 0
                        ? `Send by ${resendLabel} in ${resendIn}s`
                        : `Send by ${resendLabel} instead`}
                    </Button>
                  )}
                </form>
              )}

              {phase === "qr" && (
                <div className="flex flex-col gap-4">
                  {qrFailed || qrExpired ? (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {qrFailed
                          ? "Couldn't create a QR code."
                          : "The QR code expired."}
                      </p>
                      <Button
                        type="button"
                        loading={busy}
                        onClick={handleStartQr}
                      >
                        Show a new QR code
                      </Button>
                    </>
                  ) : !qr ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground shimmer">
                      <Loader /> Creating a QR code...
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-muted-foreground">
                        Open Telegram on your phone, go to{" "}
                        <span className="text-foreground font-medium">
                          Settings → Devices → Link Desktop Device
                        </span>
                        , and scan this QR code.
                      </p>
                      <div
                        role="img"
                        aria-label="QR code for logging in with Telegram"
                        className="self-center my-4 [&>svg]:size-40 [&>svg]:-m-2 [&>svg>*]:first:fill-transparent [&>svg>*]:last:fill-foreground"
                        dangerouslySetInnerHTML={{ __html: qr.svg }}
                      />
                    </>
                  )}
                </div>
              )}

              {phase === "password" && (
                <form
                  className="flex flex-col gap-4"
                  onSubmit={handleSubmitPassword}
                >
                  <p className="text-sm text-muted-foreground">
                    Two-factor authentication is enabled.
                  </p>
                  <div className="space-y-2">
                    <Label htmlFor="telegram-password">Enter Password</Label>
                    <InputGroup>
                      <InputGroupInput
                        id="telegram-password"
                        ref={passwordInput}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        disabled={busy}
                      />
                      <InputGroupAddon align="inline-end">
                        <Button
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          size="icon-xs"
                          type="button"
                          variant="ghost"
                          onClick={() => setShowPassword((visible) => !visible)}
                        >
                          <Hugeicons
                            icon={showPassword ? ViewOffIcon : ViewIcon}
                          />
                        </Button>
                      </InputGroupAddon>
                    </InputGroup>
                  </div>
                  <Button type="submit" loading={busy}>
                    Continue
                  </Button>
                </form>
              )}
            </>
          )}

          <div className="text-sm text-muted-foreground">
            For more check out{" "}
            <OpenLink url="https://github.com/karticme/dacin">dacin</OpenLink>{" "}
            on GitHub.
            <br />
            Made with ❤️ by{" "}
            <OpenLink url="https://x.com/karticme">@karticme</OpenLink>
          </div>
        </div>
      </div>
    </main>
  );
}
