import * as path from "node:path";

export interface ContextFile {
	path: string;
	content: string;
}

export type OverrideState =
	| { mode: "default" }
	| { mode: "project-only" }
	| { mode: "custom"; content: string };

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

export function isGlobalContextFile(filePath: string, resolvedAgentDir: string): boolean {
	return path.dirname(path.resolve(filePath)) === resolvedAgentDir;
}

export function applyContextOverrides(
	contextFiles: readonly ContextFile[],
	options: {
		resolvedAgentDir: string;
		editedFiles: ReadonlyMap<string, string | null>;
		override: OverrideState;
	},
): ContextFile[] {
	const { resolvedAgentDir, editedFiles, override } = options;

	if (editedFiles.size === 0 && override.mode === "default") {
		return contextFiles as ContextFile[];
	}

	let next: ContextFile[] = contextFiles.map((file) => ({ ...file }));

	for (const [editedPath, content] of editedFiles) {
		const isGlobalEdit = isGlobalContextFile(editedPath, resolvedAgentDir);
		const existingIdx = next.findIndex((file) => path.resolve(file.path) === editedPath);

		if (content === null) {
			if (existingIdx >= 0) next.splice(existingIdx, 1);
			continue;
		}

		if (existingIdx >= 0) {
			next[existingIdx] = { path: next[existingIdx].path, content };
			continue;
		}

		if (isGlobalEdit) {
			// Replace any other global context file (such as CLAUDE.md) when AGENTS.md is created.
			next = [
				{ path: editedPath, content },
				...next.filter((file) => !isGlobalContextFile(file.path, resolvedAgentDir)),
			];
		} else {
			next.push({ path: editedPath, content });
		}
	}

	if (override.mode === "default") return next;

	const withoutGlobal = next.filter((file) => !isGlobalContextFile(file.path, resolvedAgentDir));
	if (override.mode === "project-only") return withoutGlobal;

	return override.content.trim().length > 0
		? [{ path: "<session-override>/AGENTS.md", content: override.content }, ...withoutGlobal]
		: withoutGlobal;
}
