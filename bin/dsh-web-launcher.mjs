// dsh web launcher: runs apps/cli/src/bin.ts runCli() as a module import.
// Why: under node 23 + tsx v4.23 the file's `if (import.meta.main)` gate never
// fires for an entry script, so every plain `bin.ts web` incarnation exits
// silently with code 0 before runCli() ever runs. Importing the module and
// calling runCli() directly is the working dispatch (proven via probe run).
const APP_BIN = '/Users/playom/deepseek-harness/apps/cli/src/bin.ts'

const bin = await import(APP_BIN)
// runCli parses process.argv.slice(2): argv[0] = node, argv[1] = this launcher.
const passthrough = process.argv.slice(2)
process.argv = [process.argv[0], APP_BIN, ...passthrough]
await bin.runCli()
