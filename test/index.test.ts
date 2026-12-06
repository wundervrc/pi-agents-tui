import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { applyContextOverrides, parseOverrideState, type ContextFile } from "../src/context.ts";

const AGENT_DIR = "/home/user/.pi/agent";
const GLOBAL_PATH = `${AGENT_DIR}/AGENTS.md`;
const GLOBAL_CLAUDE_PATH = `${AGENT_DIR}/CLAUDE.md`;
const PROJECT_PATH = "/home/user/repo/AGENTS.md";
const PROJECT_CLAUDE_PATH = "/home/user/repo/CLAUDE.md";

describe("parseOverrideState", () => {
	it("parses valid modes and rejects malformed payloads", () => {
		assert.deepEqual(parseOverrideState({ mode: "default" }), { mode: "default" });
		assert.deepEqual(parseOverrideState({ mode: "project-only" }), { mode: "project-only" });
		assert.deepEqual(parseOverrideState({ mode: "custom", content: "hi" }), {
			mode: "custom",
			content: "hi",
		});
		assert.equal(parseOverrideState({ mode: "custom" }), undefined);
		assert.equal(parseOverrideState(null), undefined);
		assert.equal(parseOverrideState("invalid"), undefined);
	});
});

describe("applyContextOverrides", () => {
	const base: ContextFile[] = [
		{ path: GLOBAL_PATH, content: "global rules" },
		{ path: PROJECT_PATH, content: "project rules" },
	];

	it("returns original array reference when nothing is active", () => {
		const res = applyContextOverrides(base, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map(),
			override: { mode: "default" },
		});
		assert.equal(res, base);
	});

	it("updates global AGENTS.md in place immediately without reload", () => {
		const res = applyContextOverrides(base, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map([[GLOBAL_PATH, "new global rules"]]),
			override: { mode: "default" },
		});
		assert.deepEqual(res, [
			{ path: GLOBAL_PATH, content: "new global rules" },
			{ path: PROJECT_PATH, content: "project rules" },
		]);
	});

	it("replaces sibling CLAUDE.md when AGENTS.md is newly created in global or project dir", () => {
		const globalRes = applyContextOverrides(
			[
				{ path: GLOBAL_CLAUDE_PATH, content: "old claude rules" },
				{ path: PROJECT_PATH, content: "project rules" },
			],
			{
				resolvedAgentDir: AGENT_DIR,
				editedFiles: new Map([[GLOBAL_PATH, "new global agents"]]),
				override: { mode: "default" },
			},
		);
		assert.deepEqual(globalRes, [
			{ path: GLOBAL_PATH, content: "new global agents" },
			{ path: PROJECT_PATH, content: "project rules" },
		]);

		const projectRes = applyContextOverrides(
			[
				{ path: GLOBAL_PATH, content: "global rules" },
				{ path: PROJECT_CLAUDE_PATH, content: "old project claude" },
			],
			{
				resolvedAgentDir: AGENT_DIR,
				editedFiles: new Map([[PROJECT_PATH, "new project agents"]]),
				override: { mode: "default" },
			},
		);
		assert.deepEqual(projectRes, [
			{ path: GLOBAL_PATH, content: "global rules" },
			{ path: PROJECT_PATH, content: "new project agents" },
		]);
	});

	it("prepends newly created global AGENTS.md and removes deleted files", () => {
		const projectOnlyBase: ContextFile[] = [{ path: PROJECT_PATH, content: "project rules" }];
		const added = applyContextOverrides(projectOnlyBase, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map([[GLOBAL_PATH, "fresh global"]]),
			override: { mode: "default" },
		});
		assert.deepEqual(added, [
			{ path: GLOBAL_PATH, content: "fresh global" },
			{ path: PROJECT_PATH, content: "project rules" },
		]);

		const removed = applyContextOverrides(base, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map([[PROJECT_PATH, null]]),
			override: { mode: "default" },
		});
		assert.deepEqual(removed, [{ path: GLOBAL_PATH, content: "global rules" }]);
	});

	it("skips global AGENTS.md in project-only mode while keeping edited project files", () => {
		const res = applyContextOverrides(base, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map([[PROJECT_PATH, "updated project rules"]]),
			override: { mode: "project-only" },
		});
		assert.deepEqual(res, [{ path: PROJECT_PATH, content: "updated project rules" }]);
	});

	it("replaces global AGENTS.md with custom session override", () => {
		const res = applyContextOverrides(base, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map(),
			override: { mode: "custom", content: "session only" },
		});
		assert.deepEqual(res, [
			{ path: "<session-override>/AGENTS.md", content: "session only" },
			{ path: PROJECT_PATH, content: "project rules" },
		]);
	});

	it("suppresses global when custom session override is blank", () => {
		const res = applyContextOverrides(base, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map(),
			override: { mode: "custom", content: "   \n  " },
		});
		assert.deepEqual(res, [{ path: PROJECT_PATH, content: "project rules" }]);
	});

	it("matches Windows drive letters, backslashes and casing on win32", () => {
		const winBase: ContextFile[] = [
			{ path: "C:\\Users\\Dev\\.pi\\agent\\AGENTS.MD", content: "global rules" },
			{ path: "C:\\Users\\Dev\\repo\\AGENTS.md", content: "project rules" },
		];
		const edited = applyContextOverrides(winBase, {
			resolvedAgentDir: "c:\\users\\dev\\.pi\\agent",
			editedFiles: new Map([["c:\\users\\dev\\.pi\\agent\\agents.md", "updated win global"]]),
			override: { mode: "default" },
			platform: "win32",
		});
		assert.deepEqual(edited, [
			{ path: "C:\\Users\\Dev\\.pi\\agent\\AGENTS.MD", content: "updated win global" },
			{ path: "C:\\Users\\Dev\\repo\\AGENTS.md", content: "project rules" },
		]);

		const projectOnly = applyContextOverrides(winBase, {
			resolvedAgentDir: "c:\\users\\dev\\.pi\\agent",
			editedFiles: new Map(),
			override: { mode: "project-only" },
			platform: "win32",
		});
		assert.deepEqual(projectOnly, [{ path: "C:\\Users\\Dev\\repo\\AGENTS.md", content: "project rules" }]);
	});

	it("matches symlinked agent directory paths without duplicating or leaking global context", (t) => {
		const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-agents-tui-symlink-"));
		t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

		const realAgentDir = path.join(tmpRoot, "real-agent");
		const linkedAgentDir = path.join(tmpRoot, "link-agent");
		fs.mkdirSync(realAgentDir);
		try {
			fs.symlinkSync(realAgentDir, linkedAgentDir, "junction");
		} catch {
			t.skip("symlinks unavailable in this environment");
			return;
		}

		const realGlobal = path.join(realAgentDir, "AGENTS.md");
		const linkedGlobal = path.join(linkedAgentDir, "AGENTS.md");
		fs.writeFileSync(realGlobal, "old global", "utf-8");

		const piFiles: ContextFile[] = [
			{ path: linkedGlobal, content: "old global" },
			{ path: PROJECT_PATH, content: "project rules" },
		];

		const edited = applyContextOverrides(piFiles, {
			resolvedAgentDir: realAgentDir,
			editedFiles: new Map([[realGlobal, "new global"]]),
			override: { mode: "default" },
		});
		assert.deepEqual(edited, [
			{ path: linkedGlobal, content: "new global" },
			{ path: PROJECT_PATH, content: "project rules" },
		]);

		const projectOnly = applyContextOverrides(piFiles, {
			resolvedAgentDir: realAgentDir,
			editedFiles: new Map(),
			override: { mode: "project-only" },
		});
		assert.deepEqual(projectOnly, [{ path: PROJECT_PATH, content: "project rules" }]);
	});
});
