import * as fs from "node:fs";
import * as path from "node:path";

export interface ContextFile {
	path: string;
	content: string;
}

export type OverrideState =
	| { mode: "default" }
	| { mode: "project-only" }
	| { mode: "custom"; content: string };

export const CONTEXT_FILE_CANDIDATES = [
	"AGENTS.override.md",
	"AGENTS.md",
	"AGENTS.MD",
	"CLAUDE.md",
	"CLAUDE.MD",
] as const;

export function safeRealpath(targetPath: string): string {
	try {
		return fs.realpathSync.native(targetPath);
	} catch {
		return path.resolve(targetPath);
	}
}

export function canonicalizeFilePath(
	filePath: string,
	platform: NodeJS.Platform = process.platform,
): string {
	const pathImpl = platform === "win32" ? path.win32 : path.posix;
	if (platform !== process.platform) {
		return pathImpl.resolve(filePath);
	}
	const resolved = path.resolve(filePath);
	const realDir = safeRealpath(path.dirname(resolved));
	return path.join(realDir, path.basename(resolved));
}

export function normalizePathKey(
	filePath: string,
	platform: NodeJS.Platform = process.platform,
): string {
	const canonical = canonicalizeFilePath(filePath, platform);
	return platform === "win32" ? canonical.toLowerCase() : canonical;
}

export function getDirKey(
	filePath: string,
	platform: NodeJS.Platform = process.platform,
): string {
	const pathImpl = platform === "win32" ? path.win32 : path.posix;
	const canonical = canonicalizeFilePath(filePath, platform);
	const dir = pathImpl.dirname(canonical);
	return platform === "win32" ? dir.toLowerCase() : dir;
}

export function parseOverrideState(data: unknown): OverrideState | undefined {
	if (!data || typeof data !== "object") return undefined;
	const rec = data as Record<string, unknown>;
	if (rec.mode === "default") return { mode: "default" };
	if (rec.mode === "project-only") return { mode: "project-only" };
	if (rec.mode === "custom" && typeof rec.content === "string") {
		return { mode: "custom", content: rec.content };
	}
	return undefined;
}

export function isGlobalContextFile(
	filePath: string,
	resolvedAgentDir: string,
	platform: NodeJS.Platform = process.platform,
): boolean {
	const pathImpl = platform === "win32" ? path.win32 : path.posix;
	const agentDir =
		platform === process.platform ? safeRealpath(resolvedAgentDir) : pathImpl.resolve(resolvedAgentDir);
	const agentKey = platform === "win32" ? agentDir.toLowerCase() : agentDir;
	return getDirKey(filePath, platform) === agentKey;
}

export function applyContextOverrides(
	contextFiles: readonly ContextFile[],
	options: {
		resolvedAgentDir: string;
		editedFiles: ReadonlyMap<string, string | null>;
		override: OverrideState;
		platform?: NodeJS.Platform;
	},
): ContextFile[] {
	const { resolvedAgentDir, editedFiles, override, platform = process.platform } = options;

	if (editedFiles.size === 0 && override.mode === "default") {
		return contextFiles as ContextFile[];
	}

	let next: ContextFile[] = contextFiles.map((file) => ({ ...file }));

	for (const [editedPath, content] of editedFiles) {
		const editedKey = normalizePathKey(editedPath, platform);
		const editedDirKey = getDirKey(editedPath, platform);
		const isGlobalEdit = isGlobalContextFile(editedPath, resolvedAgentDir, platform);
		const existingIdx = next.findIndex((file) => normalizePathKey(file.path, platform) === editedKey);

		if (content === null) {
			if (existingIdx >= 0) next.splice(existingIdx, 1);
			continue;
		}

		if (existingIdx >= 0) {
			next[existingIdx] = { path: next[existingIdx].path, content };
			continue;
		}

		// Pi loads at most one context file per directory; drop any superseded sibling in the same dir.
		const withoutSibling = next.filter((file) => getDirKey(file.path, platform) !== editedDirKey);
		next = isGlobalEdit
			? [{ path: editedPath, content }, ...withoutSibling]
			: [...withoutSibling, { path: editedPath, content }];
	}

	if (override.mode === "default") return next;

	const withoutGlobal = next.filter((file) => !isGlobalContextFile(file.path, resolvedAgentDir, platform));
	if (override.mode === "project-only") return withoutGlobal;

	return override.content.trim().length > 0
		? [{ path: "<session-override>/AGENTS.md", content: override.content }, ...withoutGlobal]
		: withoutGlobal;
}
