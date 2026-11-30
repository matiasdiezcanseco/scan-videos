import {
  confirm as confirmPrompt,
  input as inputPrompt,
  number as numberPrompt,
  select as selectPrompt,
} from "@inquirer/prompts";
import { PassThrough } from "node:stream";

export { Separator } from "@inquirer/prompts";

/**
 * Keyboard input shared by every prompt in a session.
 *
 * Each inquirer prompt normally switches the terminal into raw mode when it
 * starts and back when it ends. On Windows, especially when node is launched
 * through a .cmd shim, that toggle leaves a stale console read behind, and the
 * next keystroke is held until another key arrives: a prompt seems frozen
 * after you answer it. Instead, stdin stays in raw mode for the whole session
 * and keystrokes are forwarded to the active prompt through this stream.
 */
const session = {
  input: new PassThrough(),
  promptActive: false,
};

const onStdinData = (chunk: Buffer) => {
  if (session.promptActive) {
    session.input.write(chunk);
  } else if (chunk.includes(0x03)) {
    // Ctrl+C while a scan is running (no prompt to receive it).
    endPromptSession();
    process.exit(130);
  }
  // Other keys pressed between prompts are dropped, so stray Enter presses
  // during a long scan don't auto-answer the next question.
};

export function startPromptSession() {
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.on("data", onStdinData);
  process.stdin.resume();
}

export function endPromptSession() {
  process.stdin.off("data", onStdinData);
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.pause();
}

/** True for the error inquirer throws when the user presses Ctrl+C in a prompt. */
export const isPromptCancelled = (error: unknown) =>
  (error as Error)?.name === "ExitPromptError";

type PromptContext = { input: NodeJS.ReadableStream; output: NodeJS.WritableStream };

/** Run one prompt against the shared session input. */
async function ask<T>(prompt: (context: PromptContext) => Promise<T>): Promise<T> {
  session.promptActive = true;
  try {
    return await prompt({ input: session.input, output: process.stdout });
  } finally {
    session.promptActive = false;
  }
}

// Same signatures as @inquirer/prompts, routed through the session input.
export const select = <T>(config: Parameters<typeof selectPrompt<T>>[0]) =>
  ask((context) => selectPrompt<T>(config, context));
export const input = (config: Parameters<typeof inputPrompt>[0]) =>
  ask((context) => inputPrompt(config, context));
export const confirm = (config: Parameters<typeof confirmPrompt>[0]) =>
  ask((context) => confirmPrompt(config, context));
export const number = <Required extends boolean>(
  config: Parameters<typeof numberPrompt<Required>>[0]
) => ask((context) => numberPrompt<Required>(config, context));
