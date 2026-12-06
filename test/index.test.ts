import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyContextOverrides, parseOverrideState, type ContextFile } from "../src/context.ts";

const AGENT_DIR = "/home/user/.pi/agent";
const GLOBAL_PATH = `${AGENT_DIR}/AGENTS.md`;
const GLOBAL_CLAUDE_PATH = `${AGENT_DIR}/CLAUDE.md`;
const PROJECT_PATH = "/home/user/repo/AGENTS.md";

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

	it("replaces global CLAUDE.md when global AGENTS.md is newly created", () => {
		const claudeBase: ContextFile[] = [
			{ path: GLOBAL_CLAUDE_PATH, content: "old claude rules" },
			{ path: PROJECT_PATH, content: "project rules" },
		];
		const res = applyContextOverrides(claudeBase, {
			resolvedAgentDir: AGENT_DIR,
			editedFiles: new Map([[GLOBAL_PATH, "new global agents"]]),
			override: { mode: "default" },
		});
		assert.deepEqual(res, [
			{ path: GLOBAL_PATH, content: "new global agents" },
			{ path: PROJECT_PATH, content: "project rules" },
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

	it("matches paths case-insensitively on win32", () => {
		const winBase: ContextFile[] = [
			{ path: "/HOME/USER/.PI/AGENT/AGENTS.MD", content: "global rules" },
			{ path: "/home/user/repo/AGENTS.md", content: "project rules" },
		];
		const res = applyContextOverrides(winBase, {
			resolvedAgentDir: "/home/user/.pi/agent",
			editedFiles: new Map([["/home/user/.pi/agent/agents.md", "updated win global"]]),
			override: { mode: "default" },
			platform: "win32",
		});
		assert.deepEqual(res, [
			{ path: "/HOME/USER/.PI/AGENT/AGENTS.MD", content: "updated win global" },
			{ path: "/home/user/repo/AGENTS.md", content: "project rules" },
		]);
	});
});
