import { execFile } from "child_process";
import { promisify } from "util";
import * as vscode from "vscode";
import { affectsPages, hugoCommand, hugoEnv, isIgnored, Page, parsePages } from "./hugoSite";

const run = promisify(execFile);
const TIMEOUT_MS = 30_000;
// Installing Hugo changes no file of the site, so a failure is tried again after a while
const RETRY_MS = 5_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

interface Site {
	pages: Page[];
	stale: boolean;
	/** When to try again after a failure, even if nothing has changed. */
	retryAt: number;
	loading?: Promise<void>;
	watcher: vscode.Disposable;
}

/** Keeps the pages of each Hugo site, asking Hugo again only after a file has changed. */
export class PageIndex implements vscode.Disposable {
	private readonly sites = new Map<string, Site>();
	private warned = false;

	constructor(private readonly log: vscode.LogOutputChannel) {}

	async getPages(root: string): Promise<Page[]> {
		const site = this.sites.get(root) ?? this.addSite(root);

		if ((site.stale || Date.now() >= site.retryAt) && !site.loading) {
			site.loading = this.load(root, site).finally(() => {
				site.loading = undefined;
			});
		}

		await site.loading;

		return site.pages;
	}

	/** Makes every site ask Hugo again, for when the hugo path has changed. */
	reset(): void {
		this.warned = false;

		for (const site of this.sites.values()) site.stale = true;
	}

	dispose(): void {
		for (const site of this.sites.values()) site.watcher.dispose();

		this.sites.clear();
	}

	private addSite(root: string): Site {
		// VS Code reports a moved or deleted folder without the files in it, so every path is watched
		const watcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(vscode.Uri.file(root), "**/*"),
		);
		const site: Site = { pages: [], stale: true, retryAt: Infinity, watcher };
		const markStale = (uri: vscode.Uri): void => {
			if (!isIgnored(root, uri.fsPath)) site.stale = true;
		};

		watcher.onDidCreate(markStale);
		watcher.onDidChange((uri) => {
			if (affectsPages(uri.fsPath)) markStale(uri);
		});
		watcher.onDidDelete(markStale);
		this.sites.set(root, site);

		return site;
	}

	private async load(root: string, site: Site): Promise<void> {
		const hugo = hugoCommand(vscode.workspace.getConfiguration("hugoLinker").get<string>("hugoPath"));

		// Cleared first, so a change made while Hugo runs triggers another load
		site.stale = false;
		site.retryAt = Infinity;

		try {
			const { stdout } = await run(hugo, ["list", "all", "--noBuildLock"], {
				cwd: root,
				env: hugoEnv(root),
				timeout: TIMEOUT_MS,
				maxBuffer: MAX_OUTPUT_BYTES,
			});

			site.pages = parsePages(stdout);
			this.warned = false;
			this.log.info(`Found ${site.pages.length} pages in ${root}`);
		} catch (err) {
			// Keep the previous pages: Hugo also fails while frontmatter is half written
			site.retryAt = Date.now() + RETRY_MS;
			this.report(hugo, err, site.pages.length > 0);
		}
	}

	private report(hugo: string, err: unknown, hasPages: boolean): void {
		this.log.error(err instanceof Error ? err : String(err));

		// With earlier pages to offer, a failure is most likely an unfinished edit
		if (this.warned || hasPages) return;

		this.warned = true;

		const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
		const message = missing
			? `Hugo Linker could not run "${hugo}". Install Hugo or set hugoLinker.hugoPath.`
			: "Hugo Linker could not list the pages of this site.";

		void vscode.window.showWarningMessage(message, "Show Log").then((choice) => {
			if (choice) this.log.show();
		});
	}
}
