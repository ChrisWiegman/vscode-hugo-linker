import * as path from "path";
import * as vscode from "vscode";
import { findSiteRoot, Page, readDescription } from "./hugoSite";
import { endsInCodeFence, findLinkTarget } from "./linkContext";
import { managerPages } from "./manager";
import { PageIndex } from "./pageIndex";

// Space keeps the suggestions open while typing a title of several words
export const TRIGGER_CHARACTERS = ["(", "/", " "];

class PageItem extends vscode.CompletionItem {
	constructor(page: Page, readonly file: vscode.Uri, range: vscode.CompletionItem["range"], index: number) {
		super({ label: page.title, description: page.date }, vscode.CompletionItemKind.Reference);
		this.detail = page.scheduled ? `${page.url} (scheduled for ${page.date})` : page.url;
		this.insertText = page.url;
		this.filterText = `${page.title} ${page.url}`;
		// Posts first and newest first until something is typed
		this.sortText = String(index).padStart(6, "0");
		this.range = range;
	}
}

export class HugoLinkProvider implements vscode.CompletionItemProvider<PageItem> {
	constructor(private readonly index: PageIndex) {}

	async provideCompletionItems(
		document: vscode.TextDocument,
		position: vscode.Position,
		token: vscode.CancellationToken,
	): Promise<PageItem[] | undefined> {
		const target = findLinkTarget(document.lineAt(position.line).text, position.character);
		const folder = vscode.workspace.getWorkspaceFolder(document.uri);

		if (!target || !folder) return undefined;

		const root = findSiteRoot(document.uri.fsPath, folder.uri.fsPath);

		if (!root) return undefined;

		const linesBefore = Array.from({ length: position.line }, (_, line) => document.lineAt(line).text);

		if (endsInCodeFence(linesBefore)) return undefined;

		const pages = await managerPages(document.uri) ?? await this.index.getPages(root);

		if (token.isCancellationRequested) return undefined;

		const start = position.with({ character: target.start });
		const range = {
			inserting: new vscode.Range(start, position),
			replacing: new vscode.Range(start, position.with({ character: target.end })),
		};

		return pages
			.map((page, i) => new PageItem(page, vscode.Uri.file(path.resolve(root, page.source)), range, i))
			.filter((item) => item.file.fsPath !== document.uri.fsPath);
	}

	async resolveCompletionItem(item: PageItem): Promise<PageItem> {
		try {
			const content = await vscode.workspace.fs.readFile(item.file);

			item.documentation = readDescription(new TextDecoder().decode(content));
		} catch {
			// The page may come from a module or theme outside the site; it just has no description
		}

		return item;
	}
}
