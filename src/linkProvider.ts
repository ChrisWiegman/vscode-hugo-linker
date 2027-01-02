import * as path from "path";
import * as vscode from "vscode";
import { filterText, findOrigin, findSiteRoot, linkTo, Page, readDescription } from "./hugoSite";
import { endsInCodeFence, findLinkTarget } from "./linkContext";
import { kanaCmsPages } from "./kanaCms";
import { PageIndex } from "./pageIndex";

// Space keeps the suggestions open while typing a title of several words
export const TRIGGER_CHARACTERS = ["(", "/", " "];

class PageItem extends vscode.CompletionItem {
	constructor(page: Page, link: string, typed: string, readonly file: vscode.Uri, range: vscode.Range, index: number) {
		super({ label: page.title, description: page.date }, vscode.CompletionItemKind.Reference);
		this.detail = page.scheduled ? `${link} (scheduled for ${page.date})` : link;
		this.insertText = link;
		this.filterText = filterText(page, typed);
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
		const line = document.lineAt(position.line).text;
		const target = findLinkTarget(line, position.character);
		const folder = vscode.workspace.getWorkspaceFolder(document.uri);

		if (!target || !folder) return undefined;

		const root = findSiteRoot(document.uri.fsPath, folder.uri.fsPath);

		if (!root) return undefined;

		const linesBefore = Array.from({ length: position.line }, (_, i) => document.lineAt(i).text);

		if (endsInCodeFence(linesBefore)) return undefined;

		const pages = await kanaCmsPages(document.uri) ?? await this.index.getPages(root);

		if (token.isCancellationRequested) return undefined;

		const typed = line.slice(target.start, position.character);
		const range = new vscode.Range(position.line, target.start, position.line, target.end);
		const origin = findOrigin(pages, path.relative(root, document.uri.fsPath));

		return pages
			.map((page, i) => new PageItem(page, linkTo(page, origin), typed, vscode.Uri.file(path.resolve(root, page.source)), range, i))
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
