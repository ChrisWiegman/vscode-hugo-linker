import * as vscode from "vscode";
import { HugoLinkProvider, TRIGGER_CHARACTERS } from "./linkProvider";
import { PageIndex } from "./pageIndex";

export function activate(context: vscode.ExtensionContext): void {
	const log = vscode.window.createOutputChannel("Hugo Linker", { log: true });
	const index = new PageIndex(log);

	context.subscriptions.push(
		log,
		index,
		vscode.languages.registerCompletionItemProvider(
			{ language: "markdown", scheme: "file" },
			new HugoLinkProvider(index),
			...TRIGGER_CHARACTERS,
		),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration("hugoLinker.hugoPath")) index.reset();
		}),
	);
}

export function deactivate(): void {
	// intentionally empty
}
