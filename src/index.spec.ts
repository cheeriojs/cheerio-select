import type { AnyNode, Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";

import { filter, is, select, some } from "./index.js";

function ids(elements: Element[]): string[] {
    return elements.map((element) => element.attribs["id"]);
}

describe("index", () => {
    it("should find elements", () => {
        const dom = parseDocument("<div><p>First<p>Second");

        expect(select("div", dom)).toHaveLength(1);
    });

    it("should find with a function", () => {
        const dom = parseDocument("<div><p>First<p>Second");

        expect(select((element) => element.name === "p", dom)).toHaveLength(2);
    });

    it("should ignore positionals without numbers", () => {
        const dom = parseDocument("<div><p>First<p>Second");

        expect(select(":eq(e)", dom)).toHaveLength(0);
        expect(select(":lt(e)", dom)).toHaveLength(0);
        expect(select(":gt(e)", dom)).toHaveLength(0);
    });

    it("should support positionals", () => {
        const dom = parseDocument("<div><p>First<p>Second");

        expect(select("p:first", dom)).toMatchInlineSnapshot(`
            [
              <p>
                First
              </p>,
            ]
        `);

        expect(select("p:last", dom)).toMatchInlineSnapshot(`
            [
              <p>
                Second
              </p>,
            ]
        `);

        expect(select("p:lt(-1)", dom)).toMatchInlineSnapshot(`
            [
              <p>
                First
              </p>,
            ]
        `);
    });

    it("should apply leading positionals to all descendants", () => {
        const dom = parseDocument(
            "<ul id=a><li id=b><i id=c></i></li><li id=d></li></ul><p id=e></p>",
        );

        expect(ids(select(":eq(2)", dom))).toStrictEqual(["c"]);
        expect(ids(select(":gt(2)", dom))).toStrictEqual(["d", "e"]);
        expect(ids(select(":even", dom))).toStrictEqual(["a", "c", "e"]);
        expect(ids(select(":not(:first)", dom))).toStrictEqual([
            "b",
            "c",
            "d",
            "e",
        ]);
        expect(ids(select(":eq(1) > i", dom))).toStrictEqual(["c"]);
        expect(ids(select(":last", dom.children[0]))).toStrictEqual(["d"]);
        expect(ids(select(":eq(1)", dom.children))).toStrictEqual(["b"]);
    });

    it("should keep the given list and filter it directly", () => {
        const dom = parseDocument("<main><div><p></p></div></main>");
        const [div] = (dom.children[0] as Element).children as Element[];
        const [p] = div.children as Element[];
        const roots = [div, p];

        expect(select(":eq(1)", roots)).toStrictEqual([p]);
        expect(select("p", roots)).toStrictEqual([p]);
        expect(roots).toStrictEqual([div, p]);

        Object.freeze(roots);

        expect(select(":eq(1)", roots)).toStrictEqual([p]);
        // Both `<main>` and the `<div>` inside it count.
        expect(select(":lt(2) > p", dom)).toStrictEqual([p]);
        expect(filter(":first", roots, { context: div })).toStrictEqual([div]);
        expect(
            filter(":first", roots, { rootFunc: (element) => element !== div }),
        ).toStrictEqual([div]);
    });

    it("should count a leading positional in the given list before a combinator", () => {
        const dom = parseDocument("<p></p><p></p><p></p>");
        const [, second, third] = dom.children as Element[];

        expect(filter(":first + p", [second, third])).toStrictEqual([third]);
        expect(some([second, third], ":eq(1) ~ p")).toBe(false);
    });

    it("should return a filter's matches once, in the given order", () => {
        const { children } = parseDocument(
            "<div><p>a</p></div><div><p>b</p></div>",
        );
        const [left, right] = children as Element[];
        const [a] = left.children as Element[];
        const [b] = right.children as Element[];

        const matches = filter(":lt(2) > p", [right, left, a, b, b]);

        expect(matches).toHaveLength(2);
        expect(matches[0]).toBe(a);
        expect(matches[1]).toBe(b);
    });

    it("should select the first element with :eq(-length)", () => {
        const dom = parseDocument("<p>First<p>Second");

        expect(select("p:eq(-2)", dom)).toStrictEqual([dom.children[0]]);
    });

    it("should select nothing with a fractional :eq(-length)", () => {
        const dom = parseDocument("<p>First<p>Second");

        expect(select("p:eq(-2.5)", dom)).toHaveLength(0);
    });

    it("should read the integer prefix of a positional index", () => {
        const dom = parseDocument("<p>First<p>Second");

        expect(select("p:eq(1.5)", dom)).toStrictEqual([dom.children[1]]);
    });

    it("should select nothing with :gt(-1)", () => {
        const dom = parseDocument("<p>First<p>Second");

        expect(select("p:gt(-1)", dom)).toHaveLength(0);
    });

    it("should apply every `:not()` argument after a positional traversal", () => {
        const dom = parseDocument(
            "<div><p></p><span></span><b></b></div><div><b></b></div>",
        );
        const [div] = dom.children as Element[];

        expect(select("div:first > :not(:first, span)", dom)).toStrictEqual([
            div.children[2],
        ]);
    });

    it("should support traversal-first queries", () => {
        const dom = parseDocument("<p class=a><p class=b>");
        const [a, b] = dom.children;

        expect(a).toMatchObject({ attribs: { class: "a" } });
        expect(select("+.b", a)).toStrictEqual([b]);
    });

    it("should add the next siblings of adjacent elements only once", () => {
        const dom = parseDocument(`<div>${"<p></p>".repeat(100)}</div>`);
        const ps = (dom.children[0] as Element).children as Element[];
        // Count how often the last sibling is looked at.
        let reads = 0;
        Object.defineProperty(ps[99], "type", {
            get() {
                reads++;
                return "tag";
            },
        });

        expect(select("p:lt(100) ~ p", dom)).toHaveLength(99);
        expect(reads).toBeLessThan(10);

        reads = 0;

        expect(select("~ p", ps)).toHaveLength(99);
        expect(reads).toBeLessThan(10);
    });

    it("should filter elements", () => {
        const dom = parseDocument("<div><p>First<p>Second");
        const ps = select("p", dom);

        expect(ps).toHaveLength(2);
        expect(filter("p", ps)).toHaveLength(2);
        expect(filter("div p", ps)).toHaveLength(2);
        expect(filter(":first", ps)).toHaveLength(1);

        const [text, p] = parseDocument("Text<p>").children;

        // oxlint-disable-next-line no-sparse-arrays -- Test a missing slot.
        expect(filter(":first", [, text, p] as AnyNode[])).toStrictEqual([p]);
        expect(filter("p:first", ps)).toHaveLength(1);
        expect(filter("div p:first", ps)).toHaveLength(1);
        expect(filter("div:first p:first", ps)).toHaveLength(1);
        expect(filter("p:nth-child(1), :last", ps)).toHaveLength(2);
        expect(
            filter("div p:not(:scope)", ps, { context: [ps[1]] }),
        ).toHaveLength(1);
        expect(filter(":last", [])).toHaveLength(0);
        expect(filter("p, :last", ps)).toHaveLength(2);
    });

    it("should check individual elements", () => {
        const dom = parseDocument("<div><p>First<p>Second");
        const [div] = dom.children as Element[];
        const [p1, p2] = div.children as Element[];

        expect(is(div, "")).toBe(false);
        expect(is(p1, "div p")).toBe(true);
        expect(is(p1, "div p:first")).toBe(true);
        expect(is(p2, "div p:first")).toBe(false);
        expect(is(p2, "div p:first, :contains(ond)")).toBe(true);
        expect(is(p1, "div p:last")).toBe(false);
        expect(is(div, (element) => element.children.length > 1)).toBe(true);

        expect(is(p2, "div p:not(:scope)", { context: p1 })).toBe(true);
        expect(is(p1, "div p:not(:scope)", { context: [p1, p2] })).toBe(false);
    });

    it("should check if set matches selector", () => {
        const dom = parseDocument("<div><p>First<p>Second");
        const [div] = dom.children as Element[];
        const ps = div.children as Element[];

        expect(some(ps, "")).toBe(false);
        expect(some(ps, "div p:last")).toBe(true);
        expect(some(ps, "div p:eq(3)")).toBe(false);
        expect(some(ps, "div p:eq(3), p:gt(2)")).toBe(false);
        expect(some(ps, "div p:gt(foo)")).toBe(false);
        expect(some([], "div p:first")).toBe(false);
        expect(() => some([], "div p:foo:first")).toThrow(
            "Unknown pseudo-class :foo",
        );
        expect(() => some([], "div p:first:foo", { root: dom })).toThrow(
            "Unknown pseudo-class :foo",
        );
        expect(some(ps, "div p:eq(3), p:contains(ond)")).toBe(true);
        expect(some([div], (element) => element.children.length > 1)).toBe(
            true,
        );
        expect(some(ps, (element) => element.children.length > 1)).toBe(false);

        expect(some(ps, "div p:not(:scope)", { context: [ps[1]] })).toBe(true);
        expect(some(ps, "div p:not(:scope)", { context: ps })).toBe(false);
    });

    it("should support trailing selectors (https://github.com/cheeriojs/cheerio/issues/2450)", () => {
        const dom = parseDocument("<ul><li>One</li><li>Two</li></ul>");

        expect(select("ul li", dom)).toHaveLength(2);
        expect(select("ul li:lt(3)", dom)).toHaveLength(2);
        expect(select("ul:first li", dom, { context: [dom] })).toHaveLength(2);
        expect(
            select("ul:first li:lt(3)", dom, { context: [dom] }),
        ).toHaveLength(2);
    });

    const nestedNotDom = parseDocument(
        "<div><p id=a></p><p id=b></p><p id=c></p></div>",
    );

    it.each([
        [
            "after a positional filter in the same compound",
            (depth: number) =>
                `p${":not(:first".repeat(depth)}${")".repeat(depth)}`,
            ["a", "b", "c"],
        ],
        [
            "in an argument after a positional filter",
            (depth: number) =>
                `div:first > ${":not(:first, ".repeat(depth)}:last${")".repeat(depth)}`,
            ["c"],
        ],
        [
            "in a positional :not argument with a traversal",
            (depth: number) =>
                `p:gt(0):not(div p${":not(b".repeat(depth - 1)}${")".repeat(depth - 1)}:first)`,
            ["c"],
        ],
    ])(
        "should throw for :not nested deeper than 128 levels %s",
        (_name, nest, expected) => {
            expect(() => select(nest(129), nestedNotDom)).toThrow(
                "Selector nesting is too deep",
            );

            const result = select(nest(128), nestedNotDom);

            expect(
                result.map((element) => element.attribs["id"]),
            ).toStrictEqual(expected);
        },
    );

    it("should throw for :not nested deeper than 128 levels in filter and some", () => {
        const selector = `p${":not(:first".repeat(129)}${")".repeat(129)}`;
        const ps = select("p", nestedNotDom);

        expect(() => filter(selector, ps)).toThrow(
            "Selector nesting is too deep",
        );
        expect(() => some(ps, selector)).toThrow(
            "Selector nesting is too deep",
        );
    });

    it("should support selectors with many positionals", () => {
        const dom = parseDocument("<div><p>First<p>Second");
        const [div] = dom.children as Element[];
        const firsts = ":first".repeat(20_000);

        expect(select(`p${firsts}`, dom)).toStrictEqual([div.children[0]]);
        expect(select(`p${firsts} ~ p`, dom)).toStrictEqual([div.children[1]]);
        expect(select(`p${":gt(-2)".repeat(20_000)}`, dom)).toStrictEqual([
            div.children[1],
        ]);
    });

    it("should support positional filters separated by traversals", () => {
        const dom = parseDocument(`${"<div>".repeat(10_000)}<span id=target>`);
        const result = select(`${"div:first > ".repeat(10_000)}span`, dom);

        expect(ids(result)).toStrictEqual(["target"]);
    });

    it("should support limit argument", () => {
        const dom = parseDocument("<p>Paragraph".repeat(10));

        expect(select("p:even", dom, {}, 1)).toHaveLength(1);
        expect(select("p:even", dom, {}, 5)).toHaveLength(5);
        expect(select("p:odd", dom, {}, 1)).toHaveLength(1);
        expect(select("p:odd", dom, {}, 5)).toHaveLength(5);
        expect(select("p:lt(5)", dom, {}, 2)).toHaveLength(2);
        expect(select("p:lt(5)", dom, {}, 6)).toHaveLength(5);
        expect(select("p:lt(-1)", dom, {}, 2)).toHaveLength(2);
        expect(select("p:lt(-15)", dom, {}, 2)).toHaveLength(0);

        // Should not use the limit for positionals before the end of the selector
        expect(select("p:odd + p:eq(3)", dom, {}, 1)).toHaveLength(1);
    });

    describe("sibling combinators", () => {
        const dom = parseDocument(
            '<ul><li id="a" class="x"><li id="b"><li id="c"><li id="d"></ul>',
        );

        it("should only match siblings of the filtered elements", () => {
            expect(ids(select("li:first + li", dom))).toStrictEqual(["b"]);
            expect(ids(select("li:first + li + li", dom))).toStrictEqual(["c"]);
            expect(ids(select("li:not(li:first + li)", dom))).toStrictEqual([
                "a",
                "c",
                "d",
            ]);
        });

        it("should apply following positionals to the siblings", () => {
            expect(ids(select("li:first + li:last", dom))).toStrictEqual(["b"]);
        });

        it("should apply a positional not after +, ~, > or another positional to the elements found", () => {
            expect(
                ids(select("li:first + li:not([id]:first)", dom)),
            ).toStrictEqual([]);
            expect(
                ids(select("li:first ~ li:not([id]:first)", dom)),
            ).toStrictEqual(["c", "d"]);
            expect(
                ids(select("ul:first > li:not([id]:first)", dom)),
            ).toStrictEqual(["b", "c", "d"]);
            expect(
                ids(select("li:first ~ li:not(ul:first > li)", dom)),
            ).toStrictEqual(["b", "c", "d"]);
            expect(
                ids(select("li:first ~ li:not(:not(ul:first > li))", dom)),
            ).toStrictEqual([]);
            expect(
                ids(select("li:eq(1) ~ li:not(li + li:first)", dom)),
            ).toStrictEqual(["d"]);
            expect(
                ids(select("li:first:not(ul:first > li) ~ li", dom)),
            ).toStrictEqual(["b", "c", "d"]);

            const [a, b, c, d] = select("li", dom);

            expect(
                ids(filter("li:odd:not(ul > li:eq(1))", [a, c, d, b])),
            ).toStrictEqual(["c"]);
            expect(
                ids(filter("li:gt(0):not(:first + li)", [d, c, b, a])),
            ).toStrictEqual(["c", "b", "a"]);

            const nested = parseDocument(
                '<ul><li id="a"><ul><li id="a1"></li></ul></li><li id="b"></li></ul>',
            );

            expect(
                ids(select("ul:first > li:not(ul > li:eq(1))", nested)),
            ).toStrictEqual(["a"]);
        });

        it("should not evaluate a positional not argument past a limit of 0", () => {
            expect(
                ids(select("li:first:not(ul > :foo:lt(0))", dom)),
            ).toStrictEqual(["a"]);
        });

        it("should keep document order for following positionals", () => {
            expect(ids(select("li:odd ~ li:first", dom))).toStrictEqual(["c"]);
        });

        it("should return relative sibling matches in document order", () => {
            const [a, , c] = select("li", dom);

            expect(ids(select("~ li", [a, c]))).toStrictEqual(["b", "c", "d"]);
        });

        it("should support compound selectors before the combinator", () => {
            expect(ids(select("li:first.x + li", dom))).toStrictEqual(["b"]);
        });
    });

    it("should return at most `limit` elements", () => {
        const dom = parseDocument("<p>Paragraph".repeat(10));
        const paragraphs = select("p", dom);

        expect(select("p:gt(0)", dom, {}, 2)).toStrictEqual(
            paragraphs.slice(1, 3),
        );
        expect(select("p:odd, p:even", dom, {}, 2)).toStrictEqual(
            paragraphs.slice(0, 2),
        );
        expect(select("p:gt(0)", dom, {}, -1)).toStrictEqual([]);
        expect(select(() => true, dom, {}, 2)).toStrictEqual(
            paragraphs.slice(0, 2),
        );
    });

    it("should search from nested elements that a positional kept", () => {
        const nested = parseDocument("<div><p></p><div><i></i></div></div>");

        expect(select("div:lt(2) > i", nested)).toStrictEqual(
            select("i", nested),
        );
    });

    it("should search the next siblings of the root only after a leading sibling combinator", () => {
        const siblings = parseDocument("<b></b><p><i></i></p>");
        const [root] = select("b", siblings);

        expect(select("i, + p", root)).toStrictEqual(select("p", siblings));
    });
});
