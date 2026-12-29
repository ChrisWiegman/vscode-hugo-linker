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

	/** Our suggestions at the end of the document, leaving out those of VS Code's own providers. */
	async function suggest(text: string): Promise<vscode.CompletionItem[]> {
		await editor.edit((edit) => edit.replace(lastLine().range, text));

		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			"vscode.executeCompletionItemProvider",
			doc.uri,
			lastLine().range.end,
			"(",
			10,
		);

		return list.items.filter((item) => item.kind === vscode.CompletionItemKind.Reference && typeof item.label !== "string");
	}

	const titles = (items: vscode.CompletionItem[]) => items.map((item) => (item.label as vscode.CompletionItemLabel).label);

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
		const range = item?.range as { inserting: vscode.Range };

		assert.strictEqual(doc.getText(range.inserting), "dev toolb");
		assert.strictEqual(item?.filterText, "My Development Toolbox /2021/09/my-development-toolbox/");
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
		fs.appendFileSync(
			path.join(root, "list.csv"),
			"content/about.md,,About,2026-02-01T00:00:00Z,0001-01-01T00:00:00Z,2026-02-01T00:00:00Z,false,https://example.com/about/,page,\n",
		);
		fs.writeFileSync(path.join(root, "content", "about.md"), "---\ntitle: About\n---\n");

		for (let i = 0; i < 40 && !titles(await suggest("[a](")).includes("About"); i++) await wait(200);

		assert.ok(titles(await suggest("[a](")).includes("About"));
	});
});
