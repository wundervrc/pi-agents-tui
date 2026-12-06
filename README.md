# pi-agents-tui

A lightweight Pi extension to edit your global and project `AGENTS.md` right inside Pi's TUI, with instant apply and per-session overrides.

Zero runtime dependencies. No build step.

## Install

From npm (once published):

```bash
pi install npm:pi-agents-tui
```

Or directly from GitHub:

```bash
pi install git:github.com/wundervrc/pi-agents-tui
```

## Usage

Run `/agents` inside Pi to open the menu, or jump straight to a subcommand:

| Command | What it does |
|---|---|
| `/agents` | Open the interactive TUI menu |
| `/agents global` | Open `~/.pi/agent/AGENTS.md` in Pi's multi-line TUI editor |
| `/agents project` | Open `./AGENTS.md` in Pi's multi-line TUI editor |
| `/agents project-only` | Skip global `AGENTS.md` for this session and use project `AGENTS.md` only |
| `/agents session` | Paste or edit a custom `AGENTS.md` that replaces the global one for this session |
| `/agents reset` | Clear the session override and return to Pi's default (global + project) |

## How it works

- **Instant apply:** Saving global or project `AGENTS.md` writes the file to disk and patches `systemPromptOptions.contextFiles` on the next turn. No full `/reload` required.
- **Session persistence:** Per-session overrides (`project-only` or `custom`) are stored in the session branch via `pi.appendEntry`, so they survive `/reload`, `/resume` and `/tree` branch switches.
- **Footer badge:** Shows `AGENTS: project-only` or `AGENTS: session override` in the status bar while an override is active.
- **Cache friendly:** Uses Pi's structured `systemPromptOptions.contextFiles` mutation so Pi diffs and patches only the `project_context` section.

## License

MIT
