import * as fs from "fs";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

function sanitizeLaunchEnv(): void {
	delete process.env.ELECTRON_RUN_AS_NODE;
	delete process.env.VSCODE_CLI;
}

/** Creates a site along with a stand-in for hugo, so the tests do not need Hugo installed. */
function createSite(dir: string, fakeHugo: string): void {
	const posts = path.join(dir, "content", "posts");

	fs.rmSync(dir, { recursive: true, force: true });
	fs.mkdirSync(posts, { recursive: true });
	fs.mkdirSync(path.join(dir, "public"));
	fs.writeFileSync(path.join(dir, "hugo.toml"), "");
	fs.writeFileSync(path.join(posts, "toolbox.md"), "---\ntitle: My Development Toolbox\ndescription: \"The tools I use\"\n---\n");
	fs.writeFileSync(path.join(posts, "current.md"), "---\ntitle: Current Post\n---\n\n");
	fs.writeFileSync(path.join(dir, "list.csv"), [
		"path,slug,title,date,expiryDate,publishDate,draft,permalink,kind,section",
		...[
			["posts/toolbox.md", "My Development Toolbox", "2021-09-01", "/2021/09/my-development-toolbox/"],
			["posts/current.md", "Current Post", "2026-01-01", "/2026/01/current-post/"],
			["posts/teaching.md", "I Miss Teaching", "2025-02-01", "/2025/02/i-miss-teaching/"],
		].map(([file, title, date, url]) =>
			`content/${file},,${title},${date}T08:00:00Z,0001-01-01T00:00:00Z,${date}T08:00:00Z,false,https://example.com${url},page,posts`),
		"",
	].join("\n"));
	fs.writeFileSync(
		fakeHugo,
		// What it keeps is in a folder the extension ignores, so that writing there doesn't make the site stale
		[
			"#!/usr/bin/env node",
			"const fs = require(\"fs\");",
			"fs.appendFileSync(\"public/runs\", \"x\");",
			"if (fs.existsSync(\"public/fail\")) process.exit(1);",
			"process.stdout.write(fs.readFileSync(\"list.csv\"));",
			"",
		].join("\n"),
		{ mode: 0o755 },
	);
}

async function main(): Promise<void> {
	sanitizeLaunchEnv();

	const extensionDevelopmentPath = path.resolve(__dirname, "../../");
	const extensionTestsPath = path.resolve(__dirname, "./suite/index");

	const workspaceDir = path.resolve(extensionDevelopmentPath, ".vscode-test/workspace");
	const userDataDir = path.resolve(extensionDevelopmentPath, ".vscode-test/user-data");
	const settingsDir = path.join(userDataDir, "User");
	const fakeHugo = path.join(workspaceDir, "fake-hugo.js");

	createSite(workspaceDir, fakeHugo);

	fs.mkdirSync(settingsDir, { recursive: true });
	fs.writeFileSync(
		path.join(settingsDir, "settings.json"),
		JSON.stringify({
			// VS Code's built-in AI chat extension emits a url.parse() deprecation warning
			// in the extension host; it is not needed for these tests, so turn it off.
			"chat.disableAIFeatures": true,
			"hugoLinker.hugoPath": fakeHugo,
			// Suggestions must open from the link alone, not from typing in general
			"[markdown]": { "editor.quickSuggestions": { comments: false, other: false, strings: true } },
		}, null, "\t"),
	);

	await runTests({
		extensionDevelopmentPath,
		extensionTestsPath,
		launchArgs: [workspaceDir, `--user-data-dir=${userDataDir}`],
	});
}

main().catch((err: unknown) => {
	console.error("Failed to run tests:", err);
	process.exit(1);
});
