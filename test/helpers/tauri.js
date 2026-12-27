import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

/**
 * Fakes Rust for one test. `answers` maps a command to its answer, or to a function of its
 * arguments (it may throw, or return a promise). A command without an answer rejects, as an
 * unknown command does in Tauri. Events (`listen`, `emit`) work between page and test. Returns
 * every call made, in order. Every test starts with a Rust that answers nothing.
 */
export function fakeRust(answers = {}) {
  const calls = [];
  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      calls.push({ cmd, args });
      if (!Object.hasOwn(answers, cmd))
        return Promise.reject(`command ${cmd} not found`);
      const answer = answers[cmd];
      return typeof answer === "function" ? answer(args) : answer;
    },
    { shouldMockEvents: true },
  );
  return calls;
}

const sent = new WeakMap();

/** Sends `message` to a Channel the page gave Rust (as in `args.onEvent`), as Rust does. */
export function sendToChannel(channel, message) {
  const index = sent.get(channel) ?? 0;
  sent.set(channel, index + 1);
  window.__TAURI_INTERNALS__.runCallback(channel.id, { message, index });
}
