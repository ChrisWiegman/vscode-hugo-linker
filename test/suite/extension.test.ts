import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

const EXTENSION_ID = "chriswiegman.vscode-hugo-linker";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite("Extension", () => {
	let root: string;
	let doc: vscode.TextDocument;
	let editor: vscode.TextEditor;

	const lastLine = () => doc.lineAt(doc.lineCount - 1);

	/** Our suggestions at the end of the document, or at a "|" in its last line, leaving out those of VS Code's own providers. */
	async function suggest(text: string): Promise<vscode.CompletionItem[]> {
		await editor.edit((edit) => edit.replace(lastLine().range, text.replace("|", "")));

		const position = text.includes("|") ? lastLine().range.start.translate(0, text.indexOf("|")) : lastLine().range.end;

		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			"vscode.executeCompletionItemProvider",
			doc.uri,
			position,
			"(",
			10,
		);

		return list.items.filter((item) => item.kind === vscode.CompletionItemKind.Reference && typeof item.label !== "string");
	}

	const titles = (items: vscode.CompletionItem[]) => items.map((item) => (item.label as vscode.CompletionItemLabel).label);

	/** Waits for the watcher to notice a change, which takes VS Code a moment. */
	async function until(isDone: (urls: (string | undefined)[]) => boolean): Promise<void> {
		for (let i = 0; i < 40; i++) {
			if (isDone((await suggest("[a](")).map((item) => item.detail))) return;

			await wait(200);
		}

		assert.fail("The list was not updated");
	}

	const row = (file: string, title: string, url: string) =>
		`content/${file},,${title},2026-02-01T00:00:00Z,0001-01-01T00:00:00Z,2026-02-01T00:00:00Z,false,https://example.com${url},page,\n`;

	suiteSetup(async () => {
		const ext = vscode.extensions.getExtension(EXTENSION_ID);
		assert.ok(ext, `Extension ${EXTENSION_ID} not found`);
		await ext.activate();

		root = vscode.workspace.workspaceFolders![0].uri.fsPath;
		doc = await vscode.workspace.openTextDocument(path.join(root, "content", "posts", "current.md"));
		editor = await vscode.window.showTextDocument(doc);
	});

	suiteTeardown(async () => {
		await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
	});

	test("suggests other pages, newest first", async () => {
		assert.deepStrictEqual(titles(await suggest("[a](")), ["I Miss Teaching", "My Development Toolbox"]);
	});

	test("shows the URL and description", async () => {
		const item = (await suggest("[a](")).find((i) => i.detail === "/2021/09/my-development-toolbox/");

		assert.strictEqual(item?.documentation, "The tools I use");
	});

	test("suggests nothing outside a link", async () => {
		assert.deepStrictEqual(await suggest("a ("), []);
		assert.deepStrictEqual(await suggest("![a]("), []);
	});

	test("matches the title and URL against everything typed so far", async () => {
		const item = (await suggest("[a](dev toolb")).find((i) => i.detail === "/2021/09/my-development-toolbox/");

		assert.strictEqual(doc.getText(item?.range as vscode.Range), "dev toolb");
		assert.strictEqual(item?.filterText, "My Development Toolbox /2021/09/my-development-toolbox/");
	});

	test("replaces an old target in either insert mode, but not other text", async () => {
		for (const [text, expected] of [
			["[a](|/old/)", "/old/"],
			["[a](/o|ld/ \"Title\") b", "/old/"],
			["(see [a](|this) thing", ""],
		]) {
			const [item] = await suggest(text);
			const { inserting, replacing } = item.range instanceof vscode.Range ? { inserting: item.range, replacing: item.range } : item.range!;

			assert.strictEqual(doc.getText(inserting), expected, text);
			assert.strictEqual(doc.getText(replacing), expected, text);
		}
	});

	test("puts the URL first when one is typed", async () => {
		assert.ok((await suggest("[a](/20"))[0].filterText?.startsWith("/20"));
	});

	test("inserts a page found by typing several words of its title", async function() {
		// VS Code only sends typed text to the editor while its window has focus
		let focused = vscode.window.state.focused;
		const listener = vscode.window.onDidChangeWindowState((state) => {
			focused &&= state.focused;
		});

		await editor.edit((edit) => edit.delete(lastLine().range));
		editor.selection = new vscode.Selection(lastLine().range.end, lastLine().range.end);

		for (const char of "[my tools](") await vscode.commands.executeCommand("type", { text: char });

		await wait(1000);

		for (const char of "dev toolb") {
			await vscode.commands.executeCommand("type", { text: char });
			await wait(100);
		}

		await wait(500);
		await vscode.commands.executeCommand("acceptSelectedSuggestion");
		await wait(200);
		listener.dispose();

		if (!focused) this.skip();

		assert.strictEqual(lastLine().text, "[my tools](/2021/09/my-development-toolbox/)");
	});

	test("picks up new pages", async () => {
		fs.appendFileSync(path.join(root, "list.csv"), row("about.md", "About", "/about/"));
		fs.writeFileSync(path.join(root, "content", "about.md"), "---\ntitle: About\n---\n");

		await until((urls) => urls.includes("/about/"));
	});

	test("notices when a folder is renamed or deleted", async () => {
		const list = path.join(root, "list.csv");
		const before = fs.readFileSync(list, "utf8");

		fs.writeFileSync(list, before + row("notes/a.md", "Note", "/notes/a/"));
		fs.mkdirSync(path.join(root, "content", "notes"));
		fs.writeFileSync(path.join(root, "content", "notes", "a.md"), "---\ntitle: Note\n---\n");
		await until((urls) => urls.includes("/notes/a/"));
		// Lets the events of the new folder pass, so only the rename can refresh the list
		await wait(1000);
		await suggest("[a](");

		fs.writeFileSync(list, before + row("ideas/a.md", "Note", "/ideas/a/"));
		await wait(1000);
		assert.ok((await suggest("[a](")).some((item) => item.detail === "/notes/a/"), "A change to another file is no reason to ask Hugo");

		fs.renameSync(path.join(root, "content", "notes"), path.join(root, "content", "ideas"));
		await until((urls) => urls.includes("/ideas/a/"));
		await wait(1000);
		await suggest("[a](");

		fs.writeFileSync(list, before);
		fs.rmSync(path.join(root, "content", "ideas"), { recursive: true });
		await until((urls) => !urls.includes("/ideas/a/"));
	}).timeout(40_000);

	test("waits before asking a failing Hugo again", async () => {
		const runs = () => fs.statSync(path.join(root, "public", "runs")).size;
		const start = runs();

		await wait(1000);
		await suggest("[a](");
		fs.writeFileSync(path.join(root, "public", "fail"), "");

		const before = runs();
		assert.ok(before <= start + 1);

		fs.writeFileSync(path.join(root, "content", "about.md"), "---\ntitle: [\n---\n");

		for (let i = 0; i < 40 && runs() === before; i++) {
			await wait(200);
			await suggest("[a](");
		}

		assert.ok((await suggest("[a](")).length > 0, "The earlier pages stay");
		await suggest("[a](");
		assert.strictEqual(runs(), before + 1);

		fs.rmSync(path.join(root, "public", "fail"));
		await wait(5500);
		await suggest("[a](");
		assert.strictEqual(runs(), before + 2);
	}).timeout(40_000);
});
