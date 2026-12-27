import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  spyOn,
  test,
} from "bun:test";
import { Channel } from "@tauri-apps/api/core";
import * as telegram from "@/lib/telegram";
import { fakeRust, sendToChannel } from "../helpers/tauri";

// Each call with the command it must invoke and the arguments Rust reads (src-tauri/src; Tauri
// turns Rust's snake_case argument names into camelCase).
const commands = [
  [
    () => telegram.setCredentials("+919876543210"),
    "set_credentials",
    { phone: "+919876543210" },
  ],
  [() => telegram.startAuth(), "start_auth", {}],
  [() => telegram.resendCode(), "resend_code", {}],
  [() => telegram.submitCode("12345"), "submit_code", { code: "12345" }],
  [() => telegram.getLoginMethod(), "login_method", {}],
  [() => telegram.startQrLogin(), "start_qr_login", {}],
  [
    () => telegram.waitQrLogin(1767000000, 3),
    "wait_qr_login",
    { expires: 1767000000, generation: 3 },
  ],
  [
    () => telegram.checkPassword("secret"),
    "check_password",
    { password: "secret" },
  ],
  [() => telegram.fetchTelegramProfile(), "get_profile", {}],
  [() => telegram.restoreSession(), "restore_session", {}],
  [() => telegram.signOut(), "sign_out", {}],
  [
    () => telegram.createChannel("Photos"),
    "create_channel",
    { name: "Photos", encrypted: true },
  ],
  [
    () => telegram.createChannel("Open", false),
    "create_channel",
    { name: "Open", encrypted: false },
  ],
  [() => telegram.getCachedChannels(), "get_cached_channels", {}],
  [() => telegram.listChannels(), "list_channels", {}],
  [
    () => telegram.renameChannel(11, "Work"),
    "rename_channel",
    { channelId: 11, name: "Work" },
  ],
  [() => telegram.deleteChannel(11), "delete_channel", { channelId: 11 }],
  [
    () => telegram.setupStorage(11, 22, true),
    "setup_storage",
    { channelId: 11, accessHash: 22, encrypted: true },
  ],
  [() => telegram.getCachedFiles(11), "get_cached_files", { channelId: 11 }],
  [
    () => telegram.listFiles(11, 22, false),
    "list_files",
    { channelId: 11, accessHash: 22, encrypted: false },
  ],
  [
    () => telegram.createFolder(11, 22, "Docs"),
    "create_folder",
    {
      channelId: 11,
      accessHash: 22,
      name: "Docs",
      parentId: "",
      encrypted: false,
    },
  ],
  [
    () => telegram.createFolder(11, 22, "Old", "f1", true),
    "create_folder",
    {
      channelId: 11,
      accessHash: 22,
      name: "Old",
      parentId: "f1",
      encrypted: true,
    },
  ],
  [() => telegram.forgetDropped(), "forget_dropped", {}],
  [() => telegram.cancelTransfer("t1"), "cancel_transfer", { id: "t1" }],
  [
    () => telegram.renameItem(11, 22, 5, "b.txt"),
    "rename_item",
    {
      channelId: 11,
      accessHash: 22,
      messageId: 5,
      newName: "b.txt",
      encrypted: false,
    },
  ],
  [
    () => telegram.renameItem(11, 22, 5, "c.txt", true),
    "rename_item",
    {
      channelId: 11,
      accessHash: 22,
      messageId: 5,
      newName: "c.txt",
      encrypted: true,
    },
  ],
  [
    () => telegram.moveItems(11, 22, [5, 6], "f1", true),
    "move_items",
    {
      channelId: 11,
      accessHash: 22,
      messageIds: [5, 6],
      parentId: "f1",
      encrypted: true,
    },
  ],
  [
    () => telegram.deleteItem(11, 22, 5, false),
    "delete_item",
    { channelId: 11, accessHash: 22, messageId: 5, encrypted: false },
  ],
  [
    () => telegram.openUrl("https://telegram.org"),
    "open_url",
    { url: "https://telegram.org" },
  ],
  [
    () => telegram.getThumbnail(11, 9),
    "get_thumbnail",
    { channelId: 11, documentId: 9 },
  ],
  [
    () => telegram.getThumbnailSource(11, 22, 5),
    "get_thumbnail_source",
    { channelId: 11, accessHash: 22, messageId: 5 },
  ],
  [() => telegram.getUploadSource("t1"), "get_upload_source", { id: "t1" }],
  [
    () => telegram.saveThumbnail(11, 9, "iVBORw0K"),
    "save_thumbnail",
    { channelId: 11, documentId: 9, image: "iVBORw0K" },
  ],
];

// Each transfer with the command it must invoke and the arguments besides its Channel.
const transfers = [
  [
    (onTransfer) => telegram.uploadFiles(11, 22, "f1", true, onTransfer),
    "upload_files",
    { channelId: 11, accessHash: 22, parentId: "f1", encrypted: true },
  ],
  [
    (onTransfer) => telegram.uploadDropped(11, 22, "", false, onTransfer),
    "upload_dropped",
    { channelId: 11, accessHash: 22, parentId: "", encrypted: false },
  ],
  [
    (onTransfer) => telegram.downloadFiles(11, 22, [5, 6], onTransfer),
    "download_files",
    { channelId: 11, accessHash: 22, messageIds: [5, 6] },
  ],
  [
    (onTransfer) => telegram.openFile(11, 22, 5, onTransfer),
    "open_file",
    { channelId: 11, accessHash: 22, messageId: 5 },
  ],
];

const answerEach = (list) =>
  Object.fromEntries(list.map(([, cmd]) => [cmd, () => ({ answered: cmd })]));

describe("every call", () => {
  test.each(commands)(
    "%#: invokes Rust and returns its answer",
    async (call, cmd, args) => {
      const calls = fakeRust(answerEach(commands));
      expect(await call()).toEqual({ answered: cmd });
      expect(calls).toEqual([{ cmd, args }]);
    },
  );

  test.each(commands)("%#: forwards Rust's error", async (call, cmd) => {
    fakeRust({ [cmd]: () => Promise.reject(`${cmd} failed`) });
    await expect(call()).rejects.toBe(`${cmd} failed`);
  });
});

describe("every transfer", () => {
  test.each(transfers)(
    "%#: gets each status Rust sends, in order",
    async (call, cmd, args) => {
      const calls = fakeRust(answerEach(transfers));
      const statuses = [];
      expect(await call((status) => statuses.push(status))).toEqual({
        answered: cmd,
      });

      const [{ cmd: invoked, args: sent }] = calls;
      const { onEvent, ...rest } = sent;
      expect(invoked).toBe(cmd);
      expect(rest).toEqual(args);
      expect(onEvent).toBeInstanceOf(Channel);

      sendToChannel(onEvent, { id: "t1", status: "queued" });
      sendToChannel(onEvent, { id: "t1", status: "running", percent: 40 });
      sendToChannel(onEvent, { id: "t1", status: "done" });
      expect(statuses).toEqual([
        { id: "t1", status: "queued" },
        { id: "t1", status: "running", percent: 40 },
        { id: "t1", status: "done" },
      ]);
    },
  );
});

test("uploading dropped files resolves to how many dropped folders were skipped", async () => {
  fakeRust({ upload_dropped: 2 });
  expect(await telegram.uploadDropped(11, 22, "", false, () => {})).toBe(2);
});

describe("when the session ended", () => {
  let replace;
  beforeEach(() => {
    replace = spyOn(window.location, "replace").mockImplementation(() => {});
  });
  afterEach(() => replace.mockRestore());

  // A promise and the function that resolves it.
  const later = () => {
    let resolve;
    const promise = new Promise((done) => (resolve = done));
    return { promise, resolve };
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const ended =
    "RPC error 401: AUTH_KEY_UNREGISTERED (caused by messages.GetHistory)";

  test("the error is thrown at once, and the login opens once Telegram confirms", async () => {
    const answer = later();
    const calls = fakeRust({
      list_channels: () => Promise.reject(ended),
      confirm_session_ended: () => answer.promise,
    });

    await expect(telegram.listChannels()).rejects.toBe(ended);
    expect(calls.map(({ cmd }) => cmd)).toEqual([
      "list_channels",
      "confirm_session_ended",
    ]);
    expect(replace).not.toHaveBeenCalled();

    answer.resolve(true);
    await tick();
    expect(replace).toHaveBeenCalledWith(`/${telegram.SESSION_ENDED_SEARCH}`);
    expect(telegram.SESSION_ENDED_SEARCH).toBe("?session=ended");
  });

  test("every error Telegram documents for an ended session is checked", async () => {
    for (const name of [
      "AUTH_KEY_UNREGISTERED",
      "AUTH_KEY_INVALID",
      "USER_DEACTIVATED",
      "SESSION_REVOKED",
      "SESSION_EXPIRED",
    ]) {
      const calls = fakeRust({
        sign_out: () => Promise.reject(new Error(`401 ${name}`)),
        confirm_session_ended: false,
      });
      await expect(telegram.signOut()).rejects.toThrow(name);
      expect(calls.map(({ cmd }) => cmd)).toContain("confirm_session_ended");
    }
  });

  test("nothing changes when Telegram says the session is still there", async () => {
    // Error text can hold user text, such as a channel named after the error.
    fakeRust({
      rename_channel: () => Promise.reject("Channel SESSION_REVOKED not found"),
      confirm_session_ended: false,
    });
    await expect(telegram.renameChannel(11, "x")).rejects.toBeDefined();
    await tick();
    expect(replace).not.toHaveBeenCalled();
  });

  test("other errors don't ask Telegram", async () => {
    const calls = fakeRust({
      list_channels: () => Promise.reject("FLOOD_WAIT_30"),
      confirm_session_ended: true,
    });
    await expect(telegram.listChannels()).rejects.toBe("FLOOD_WAIT_30");
    await tick();
    expect(calls.map(({ cmd }) => cmd)).toEqual(["list_channels"]);
    expect(replace).not.toHaveBeenCalled();
  });

  test("calls that fail together ask Telegram once", async () => {
    const answer = later();
    const calls = fakeRust({
      list_channels: () => Promise.reject(ended),
      get_cached_channels: () => Promise.reject(ended),
      get_profile: () => Promise.reject(ended),
      confirm_session_ended: () => answer.promise,
    });
    await Promise.allSettled([
      telegram.listChannels(),
      telegram.getCachedChannels(),
      telegram.fetchTelegramProfile(),
    ]);
    answer.resolve(true);
    await tick();
    expect(
      calls.filter(({ cmd }) => cmd === "confirm_session_ended"),
    ).toHaveLength(1);
    expect(new Set(replace.mock.calls.flat())).toEqual(
      new Set(["/?session=ended"]),
    );

    // A later failure asks again.
    await expect(telegram.listChannels()).rejects.toBe(ended);
    expect(
      calls.filter(({ cmd }) => cmd === "confirm_session_ended"),
    ).toHaveLength(2);
  });

  test("when Telegram can't be asked, the error is logged and the login stays closed", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      fakeRust({ confirm_session_ended: () => Promise.reject("offline") });
      await telegram.verifySession();
      expect(replace).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledWith(
        "[session] confirm_session_ended failed:",
        "offline",
      );
    } finally {
      logged.mockRestore();
    }
  });

  test("the background check opens the login only when the session ended", async () => {
    fakeRust({ confirm_session_ended: false });
    await telegram.verifySession();
    expect(replace).not.toHaveBeenCalled();

    fakeRust({ confirm_session_ended: true });
    await telegram.verifySession();
    expect(replace).toHaveBeenCalledWith("/?session=ended");
  });
});

describe("restoring the session", () => {
  afterEach(() => jest.useRealTimers());

  test("gives up after 3 seconds by default", async () => {
    jest.useFakeTimers();
    fakeRust({ restore_session: () => new Promise(() => {}) });
    let failed = null;
    const restoring = telegram
      .restoreSession()
      .catch((error) => (failed = error));

    jest.advanceTimersByTime(2999);
    await Promise.resolve();
    expect(failed).toBeNull();

    jest.advanceTimersByTime(1);
    await restoring;
    expect(failed.message).toBe("restore_session timed out after 3000ms");
  });

  test("waits as long as asked", async () => {
    fakeRust({ restore_session: () => new Promise(() => {}) });
    await expect(telegram.restoreSession({ timeoutMs: 5 })).rejects.toThrow(
      "restore_session timed out after 5ms",
    );
  });

  test("returns Rust's answer when it comes in time", async () => {
    fakeRust({ restore_session: { state: "authorized" } });
    expect(await telegram.restoreSession()).toEqual({ state: "authorized" });
  });
});
