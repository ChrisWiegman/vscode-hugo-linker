export interface LinkTarget {
	/** Index of the first character after "](". */
	start: number;
	/** Index after the text to replace: the cursor, or the end of the old target when there is one. */
	end: number;
}

/** Whether the bracket pair closing at the given index belongs to a link rather than an image. */
function closesLinkText(line: string, close: number): boolean {
	let depth = 0;

	for (let i = close; i >= 0; i--) {
		if (line[i - 1] === "\\") continue;

		if (line[i] === "]") depth++;

		if (line[i] === "[" && --depth === 0) return line[i - 1] !== "!";
	}

	return false;
}

/** Blanks out closed code spans, so their brackets don't count, without moving anything. */
function maskCode(line: string): string {
	return line.replace(/\\.|(`+)(?!`).*?[^`]\1(?!`)|`+/g, (match, ticks?: string) => ticks ? "\0".repeat(match.length) : match);
}

/** Whether a word is a link target rather than a word of a title or of the text. */
function isUrl(word: string): boolean {
	return /\/|^(?:#|\.{1,2}(?!\.)|\{\{|[a-z][a-z0-9+.-]*:\S)|\.(?:md|markdown|html?)(?:$|[?#])/i.test(word);
}

/** Finds the parenthesis that closes the link, or else the first space after the cursor. */
function findTargetEnd(text: string, start: number, cursor: number): number {
	let depth = 0;
	let i = start;

	for (; i < text.length; i++) {
		// Shortcodes and <targets> can hold spaces
		if (i === cursor) i += /^(?:<[^<>]*>|\{\{.*?\}\})/.exec(text.slice(i))?.[0].length ?? 0;

		if (i >= cursor && /\s/.test(text[i])) break;

		if (text[i] === "\\" && /[()]/.test(text[i + 1])) i++;
		else if (text[i] === "(") depth++;
		else if (text[i] === ")" && --depth < 0) break;
	}

	return Math.min(i, text.length);
}

/** Finds the target of the inline link the cursor is in, unless it is clearly not an internal page. */
export function findLinkTarget(line: string, cursor: number): LinkTarget | undefined {
	if (!line.slice(0, cursor).includes("](")) return undefined;

	const text = maskCode(line);
	const before = text.slice(0, cursor);
	const close = before.lastIndexOf("](");
	const isInCode = before.endsWith("\0") && text[cursor] === "\0";

	if (close === -1 || isInCode || !closesLinkText(text, close)) return undefined;

	const start = close + 2;
	const typed = before.slice(start);

	// External URLs, anchors, relative paths, shortcodes and <targets>
	if (/^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|tel:|[#.{<])/i.test(typed)) return undefined;

	const url = /^(\S+)\s+["'(]/.exec(text.slice(start))?.[1];

	// The cursor is in the link's title
	if (url && isUrl(url) && typed.length > url.length) return undefined;

	const oldEnd = findTargetEnd(text, start, cursor);

	// The link is already closed
	if (oldEnd < cursor) return undefined;

	// The old target goes too, but not text that follows a link still being typed
	const rest = text.slice(cursor, oldEnd);
	const isClosed = /^(?:\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\([^()]*\)))?\s*\)/.test(text.slice(oldEnd));
	const isOld = /^\)+$/.test(rest) || isUrl(rest) || isUrl(/\S*$/.exec(typed)![0] + rest);

	return { start, end: isClosed && isOld && !rest.includes("](") ? oldEnd : cursor };
}

/** Whether a fenced code block is still open after the given lines. */
export function endsInCodeFence(lines: Iterable<string>): boolean {
	let open: { fence: string; quoted: boolean } | undefined;

	for (const line of lines) {
		// A fence in a blockquote ends along with it
		if (open?.quoted && !/^\s*>/.test(line)) open = undefined;

		const [, prefix, fence, info] = /^((?:[\s>]|[-*+]\s|\d{1,9}[.)]\s)*)(`{3,}|~{3,})(.*)$/.exec(line) ?? [];

		if (!fence) continue;

		const quoted = prefix.includes(">");

		if (!open) {
			// A backtick in the info string makes it inline code
			if (fence[0] === "~" || !info.includes("`")) open = { fence, quoted };
		} else if (/^[\s>]*$/.test(prefix) && quoted === open.quoted && fence[0] === open.fence[0] && fence.length >= open.fence.length && !info.trim()) {
			open = undefined;
		}
	}

	return open !== undefined;
}
