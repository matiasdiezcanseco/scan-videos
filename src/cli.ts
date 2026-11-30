import { Command } from "commander";
import { createScanCommand } from "./commands/scan.js";
import { createResultsCommand } from "./commands/results.js";
import { runInteractive } from "./ui/interactive.js";
import { CLI_NAME, VERSION } from "./paths.js";

const program = new Command()
  .name(CLI_NAME)
  .description(
    "Scan a folder tree for video files and estimate how much storage they use\n" +
      "per minute of runtime. Run with no arguments for an interactive menu."
  )
  .version(VERSION)
  .showHelpAfterError()
  // `scan` is the default, so `scan-videos -r <path>` works without naming it.
  .addCommand(createScanCommand(), { isDefault: true })
  .addCommand(createResultsCommand())
  .addCommand(
    new Command("menu").description("Open the interactive menu.").action(runInteractive)
  );

const noArguments = process.argv.length <= 2;
const interactiveTerminal = process.stdin.isTTY && process.stdout.isTTY;

if (noArguments && interactiveTerminal) {
  await runInteractive();
} else {
  await program.parseAsync(process.argv);
}
