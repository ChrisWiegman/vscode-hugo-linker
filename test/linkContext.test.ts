import * as assert from "assert";
import { endsInCodeFence, findLinkTarget } from "../src/linkContext";

/** Finds the target with "|" marking the cursor, and returns the text it covers. */
function targetOf(marked: string): string | undefined {
	const cursor = marked.indexOf("|");
	const line = marked.replace("|", "");
	const target = findLinkTarget(line, cursor);

	return target && line.slice(target.start, target.end);
}

describe("findLinkTarget", () => {
	it("finds the target being typed", () => {
		assert.strictEqual(targetOf("See [this](|"), "");
		assert.strictEqual(targetOf("See [this](|)"), "");
		assert.strictEqual(targetOf("See [this](my dev tool|) and more"), "my dev tool");
		assert.strictEqual(targetOf("[a](/a/) and [b](/20|"), "/20");
	});

	it("covers the rest of an existing target", () => {
		assert.strictEqual(targetOf("[a](/20|21/a/) b"), "/2021/a/");
		assert.strictEqual(targetOf("[a](|/a/ \"Title\")"), "/a/");
	});

	it("does not take in text after an unclosed link", () => {
		assert.strictEqual(targetOf("[a](foo| bar"), "foo");
		assert.strictEqual(targetOf("[a](|word and more"), "");
	});

	it("covers an old target however much is typed before it", () => {
		for (const [marked, expected] of [
			["[a](dev tool|/old/)", "dev tool/old/"],
			["[a](/o|ld/)", "/old/"],
			["[a](/old/|)", "/old/"],
			["[a](|/a(b)/) c", "/a(b)/"],
			["[a](/a(b)|/) c", "/a(b)/"],
			["[a](|/a\\)b/) c", "/a\\)b/"],
			["[a](|old.md)", "old.md"],
			["[a](|#head)", "#head"],
			["[a](|../b)", "../b"],
			["[a](|https://example.com/b) c", "https://example.com/b"],
			["[a](|{{< ref \"b.md\" >}}) c", "{{< ref \"b.md\" >}}"],
			["[a](|</my page/>)", "</my page/>"],
			["[a](|/old/ 'It\\'s (b)') c", "/old/"],
			["[a](Foo (b|))", "Foo (b)"],
		]) {
			assert.strictEqual(targetOf(marked), expected, marked);
		}
	});

	it("leaves text after the cursor alone when it is not a target", () => {
		for (const marked of [
			"(see [a](|this) thing",
			"[a](|word \"q\" more",
			"[a](|word \"q\") more",
			"[a](|and/or more",
			"[a](|/old/ \"q\" more)",
			"(see [a](|...) thing",
			"[new](| and [old](/x/)",
			"([new](|[old](/x/))",
		]) {
			assert.strictEqual(targetOf(marked), "", marked);
		}
	});

	it("accepts quotes and parentheses in a title being typed", () => {
		assert.strictEqual(targetOf("[a](The \"Be|"), "The \"Be");
		assert.strictEqual(targetOf("[a](Why 'Sim|)"), "Why 'Sim");
		assert.strictEqual(targetOf("[a](Foo (bar) b|)"), "Foo (bar) b");
	});

	it("ignores links in code, but not code in links", () => {
		for (const marked of ["`[a](|)`", "``[a](|) ` ``", "use `[a](x` [b|", "[a](foo `x|y`)"]) {
			assert.strictEqual(targetOf(marked), undefined, marked);
		}

		for (const marked of ["[`code`](|", "[`]`](|", "`a` [b](|) `c`", "it's ` [a](|", "\\`[a](|)\\`", "`[a](` [b](|"]) {
			assert.strictEqual(targetOf(marked), "", marked);
		}
	});

	it("handles brackets and images in the link text", () => {
		assert.strictEqual(targetOf("[a [b] c](x|)"), "x");
		assert.strictEqual(targetOf("[![alt](/i.png)](x|)"), "x");
	});

	it("ignores everything that is not an internal link target", () => {
		for (const marked of [
			"plain (text|",
			"[a]|",
			"[a](/a/)|",
			"[a](/a/) then (|",
			"![alt](|)",
			"[a](https://exa|)",
			"[a](mailto:|)",
			"[a](#head|)",
			"[a](../b|)",
			"[a]({{< ref |)",
			"[a](/a/ \"Tit|\")",
			"[a](/a/ |\"Title\")",
			"[a](/a/ (Tit|le))",
			"[a](old.md 'Tit|')",
			"[a](/a(b)/)|",
			"no bracket](|",
		]) {
			assert.strictEqual(targetOf(marked), undefined, marked);
		}
	});
});

describe("endsInCodeFence", () => {
	it("tracks open and closed fences", () => {
		assert.strictEqual(endsInCodeFence([]), false);
		assert.strictEqual(endsInCodeFence(["```js", "x"]), true);
		assert.strictEqual(endsInCodeFence(["```js", "x", "```"]), false);
		assert.strictEqual(endsInCodeFence(["~~~", "```"]), true);
		assert.strictEqual(endsInCodeFence(["````", "```"]), true);
		assert.strictEqual(endsInCodeFence(["```inline``` code"]), false);
	});

	it("knows fences in lists and blockquotes", () => {
		for (const lines of [
			["- ```js", "  x", "  ```"],
			["1. ```", "   ```"],
			["2) ~~~", "   ~~~"],
			["* - ```", "    ```"],
			["- a", "    - b", "", "        ```", "        x", "        ```"],
			["> ```", "> x", "> ```"],
			["> - ```", ">   ```"],
			["> ```", "> x", "after the quote"],
		]) {
			assert.strictEqual(endsInCodeFence(lines), false, lines.join("\n"));
			assert.strictEqual(endsInCodeFence(lines.slice(0, -1)), true, lines.join("\n"));
		}

		assert.strictEqual(endsInCodeFence(["```", "- ```"]), true);
		assert.strictEqual(endsInCodeFence(["```", "> ```"]), true);
	});
});
