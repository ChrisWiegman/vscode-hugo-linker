import * as vscode from "vscode";
import { IndexedPage, Page, toPages } from "./hugoSite";

const KANA_CMS_EXTENSION = "ChrisWiegman.vscode-kana-cms";

/** The part of Kana CMS's version 1 that is used here. */
interface KanaCmsExports {
	getApi?(version: 1): { getPages(file: vscode.Uri): Promise<readonly IndexedPage[] | undefined> } | undefined;
}

let read: { from: readonly IndexedPage[]; pages: Page[] } | undefined;

/** Pages from Kana CMS, which keeps its own list up to date, or undefined when it can't help. */
export async function kanaCmsPages(file: vscode.Uri): Promise<Page[] | undefined> {
	const extension = vscode.extensions.getExtension<KanaCmsExports>(KANA_CMS_EXTENSION);

	if (!extension) return undefined;

	try {
		const from = await (await extension.activate())?.getApi?.(1)?.getPages(file);

		if (!from) return undefined;

		if (read?.from !== from) read = { from, pages: toPages(from) };

		return read.pages;
	} catch {
		// It reports its own problems, and links still work without it
		return undefined;
	}
}
