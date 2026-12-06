import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { applyContextOverrides, parseOverrideState, type OverrideState } from "./context.ts";

const ENTRY_TYPE = "agents-md-override";
const STATUS_KEY = "agents-md";

const SUBCOMMANDS = [
	{ value: "global", label: "global", description: "Edit global ~/.pi/agent/AGENTS.md in TUI" },
	{ value: "project", label: "project", description: "Edit project ./AGENTS.md in TUI" },
	{ value: "project-only", label: "project-only", description: "Skip global AGENTS.md for this session" },
	{ value: "session", label: "session", description: "Paste a custom AGENTS.md override for this session" },
	{ value: "reset", label: "reset", description: "Clear session override (back to default)" },
];

function safeRealpath(targetPath: string): string {
	try {
		return fs.realpathSync(targetPath);
	} catch {
		return path.resolve(targetPath);
	}
}

function readIfExists(filePath: string): string | undefined {
	try {
		return fs.readFileSync(filePath, "utf-8");
	} catch {
		return undefined;
	}
}

function normalizeLineEndings(text: string): string {
	return text.replace(/\r\n/g, "\n");
}

export default function agentsMdTuiExtension(pi: ExtensionAPI) {
	const resolvedAgentDir = safeRealpath(getAgentDir());
	const globalAgentsPath = path.join(resolvedAgentDir, "AGENTS.md");

	let override: OverrideState = { mode: "default" };
	const editedFiles = new Map<string, string | null>();

	function updateStatus(ctx: ExtensionContext) {
		if (!ctx.hasUI) return;
		if (override.mode === "project-only") {
			ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg("accent", "AGENTS: project-only"));
		} else if (override.mode === "custom") {
			ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg("accent", "AGENTS: session override"));
		} else {
			ctx.ui.setStatus(STATUS_KEY, undefined);
		}
	}

	function restoreFromBranch(ctx: ExtensionContext) {
		let restored: OverrideState = { mode: "default" };
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === ENTRY_TYPE) {
				const parsed = parseOverrideState(entry.data);
				if (parsed) restored = parsed;
			}
		}
		override = restored;
		updateStatus(ctx);
	}

	function setOverride(next: OverrideState, ctx: ExtensionContext) {
		override = next;
		pi.appendEntry(ENTRY_TYPE, next);
		updateStatus(ctx);
	}

	pi.on("session_start", (_event, ctx) => {
		editedFiles.clear();
		restoreFromBranch(ctx);
	});

	pi.on("session_tree", (_event, ctx) => {
		restoreFromBranch(ctx);
	});

	pi.on("before_agent_start", (event) => {
		if (editedFiles.size === 0 && override.mode === "default") return;
		event.systemPromptOptions.contextFiles = applyContextOverrides(
			event.systemPromptOptions.contextFiles,
			{ resolvedAgentDir, editedFiles, override },
		);
	});

	async function editFileInTui(
		ctx: ExtensionCommandContext,
		title: string,
		filePath: string,
	): Promise<void> {
		const resolved = path.join(safeRealpath(path.dirname(filePath)), path.basename(filePath));
		const existing = readIfExists(resolved);
		const edited = await ctx.ui.editor(title, existing !== undefined ? normalizeLineEndings(existing) : "");

		if (edited === undefined) {
			ctx.ui.notify("Cancelled", "info");
			return;
		}

		if (edited.trim() === "") {
			if (existing === undefined) {
				ctx.ui.notify("Empty content, nothing saved", "info");
				return;
			}
			const remove = await ctx.ui.confirm("Empty AGENTS.md", `Remove ${resolved}?`);
			if (remove) {
				fs.unlinkSync(resolved);
				editedFiles.set(resolved, null);
				ctx.ui.notify(`Removed ${resolved} (applied for next turn)`, "info");
				return;
			}
		}

		fs.mkdirSync(path.dirname(resolved), { recursive: true });
		fs.writeFileSync(resolved, edited, "utf-8");
		editedFiles.set(resolved, edited);
		ctx.ui.notify(`Saved ${resolved} (applied for next turn)`, "info");
	}

	async function enableProjectOnly(ctx: ExtensionCommandContext): Promise<void> {
		const projectPath = path.join(ctx.cwd, "AGENTS.md");
		setOverride({ mode: "project-only" }, ctx);
		if (readIfExists(projectPath) === undefined) {
			const createNow = await ctx.ui.confirm(
				"No ./AGENTS.md found",
				"Global AGENTS.md is now skipped for this session. Create ./AGENTS.md now?",
			);
			if (createNow) {
				await editFileInTui(ctx, `Project AGENTS.md (${projectPath})`, projectPath);
				return;
			}
		}
		ctx.ui.notify("Session override: using project AGENTS.md only (global skipped)", "info");
	}

	async function editSessionOverride(ctx: ExtensionCommandContext): Promise<void> {
		const rawPrefill =
			override.mode === "custom" ? override.content : (readIfExists(globalAgentsPath) ?? "");
		const edited = await ctx.ui.editor(
			"Session AGENTS.md override (replaces global for this session)",
			normalizeLineEndings(rawPrefill),
		);
		if (edited === undefined) {
			ctx.ui.notify("Cancelled", "info");
			return;
		}
		setOverride({ mode: "custom", content: edited }, ctx);
		ctx.ui.notify(
			edited.trim()
				? "Session AGENTS.md override active (replaces global for this session)"
				: "Session override set to empty (global AGENTS.md suppressed for this session)",
			"info",
		);
	}

	async function runMenu(ctx: ExtensionCommandContext): Promise<void> {
		const projectPath = path.join(ctx.cwd, "AGENTS.md");
		const globalTag = readIfExists(globalAgentsPath) !== undefined ? "exists" : "new";
		const projectTag = readIfExists(projectPath) !== undefined ? "exists" : "new";

		let modeLabel = "default (global + project)";
		if (override.mode === "project-only") modeLabel = "project-only (global skipped)";
		else if (override.mode === "custom") modeLabel = "custom session override";

		const optGlobal = `Edit global AGENTS.md (${globalTag})`;
		const optProject = `Edit project ./AGENTS.md (${projectTag})`;
		const optProjectOnly = `${override.mode === "project-only" ? "✓ " : ""}Session: Use project AGENTS.md only (skip global)`;
		const optSessionCustom = `${override.mode === "custom" ? "✓ " : ""}Session: ${override.mode === "custom" ? "Edit" : "Paste"} custom override (replaces global)`;
		const optReset = "Clear session override (back to default)";

		const options = [optGlobal, optProject, optProjectOnly, optSessionCustom];
		if (override.mode !== "default") options.push(optReset);

		const choice = await ctx.ui.select(`AGENTS.md (${modeLabel})`, options);
		if (!choice) return;

		if (choice === optGlobal) {
			await editFileInTui(ctx, `Global AGENTS.md (${globalAgentsPath})`, globalAgentsPath);
		} else if (choice === optProject) {
			await editFileInTui(ctx, `Project AGENTS.md (${projectPath})`, projectPath);
		} else if (choice === optProjectOnly) {
			await enableProjectOnly(ctx);
		} else if (choice === optSessionCustom) {
			await editSessionOverride(ctx);
		} else if (choice === optReset) {
			setOverride({ mode: "default" }, ctx);
			ctx.ui.notify("Cleared session override (back to default)", "info");
		}
	}

	pi.registerCommand("agents", {
		description: "Edit global/project AGENTS.md in TUI or set a per-session override",
		getArgumentCompletions: (prefix: string) => {
			const normalized = prefix.trim().toLowerCase();
			const matches = SUBCOMMANDS.filter((item) => item.value.startsWith(normalized));
			return matches.length > 0 ? matches : null;
		},
		handler: async (args, ctx) => {
			if (!ctx.hasUI) {
				ctx.ui.notify("/agents requires interactive TUI mode", "warning");
				return;
			}

			const sub = args.trim().toLowerCase();
			if (sub === "global" || sub === "edit") {
				await editFileInTui(ctx, `Global AGENTS.md (${globalAgentsPath})`, globalAgentsPath);
			} else if (sub === "project") {
				const projectPath = path.join(ctx.cwd, "AGENTS.md");
				await editFileInTui(ctx, `Project AGENTS.md (${projectPath})`, projectPath);
			} else if (sub === "project-only" || sub === "projectonly") {
				await enableProjectOnly(ctx);
			} else if (sub === "session" || sub === "override") {
				await editSessionOverride(ctx);
			} else if (sub === "reset" || sub === "clear" || sub === "default") {
				setOverride({ mode: "default" }, ctx);
				ctx.ui.notify("Cleared session override (back to default)", "info");
			} else {
				await runMenu(ctx);
			}
		},
	});
}
