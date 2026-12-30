import type { AnyNode, Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { filter, is, type Options, select, selectInContext, some } from "./";

function ids(elements: Element[]) {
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
        const ids = (selector: string, root: AnyNode | AnyNode[] = dom) =>
            select(selector, root).map((element) => element.attribs["id"]);

        expect(ids(":eq(2)")).toStrictEqual(["c"]);
        expect(ids(":gt(2)")).toStrictEqual(["d", "e"]);
        expect(ids(":even")).toStrictEqual(["a", "c", "e"]);
        expect(ids(":not(:first)")).toStrictEqual(["b", "c", "d", "e"]);
        expect(ids(":eq(1) > i")).toStrictEqual(["c"]);
        expect(ids(":last", dom.children[0])).toStrictEqual(["d"]);
        expect(ids(":eq(1)", dom.children)).toStrictEqual(["b"]);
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
        // biome-ignore lint/suspicious/noSparseArray: Test a missing slot.
        expect(filter(":first", [, text, p])).toStrictEqual([p]);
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

    describe("selectInContext", () => {
        const dom = parseDocument(
            '<div id="outer"><div id="a"><p id="p1"></p>' +
                '<ul id="u1"><li id="l1"><ul id="u2"><li id="l2"></li></ul></li></ul>' +
                '<ul id="u3"><li id="l3"></li></ul></div>' +
                '<div id="b"><ul><li id="l4"></li></ul>' +
                '<p id="p2"></p></div></div>' +
                '<div id="z"><p id="p3"></p></div>',
        );

        const [outer, a, p1, u1, u2, b, z] = select(
            "#outer, #a, #p1, #u1, #u2, #b, #z",
            dom,
        );

        it.each<[string, string, string[], Options?, (AnyNode | AnyNode[])?]>([
            ["ul li", "#u1, #u3", ["l2"]],
            ["li, + ul", "#u1, #u2", ["l1", "l2", "u3"]],
            ["p:first", "div, .missing", ["p1"]],
            ["li", "#a >, #b", ["l4"]],
            ["li, p", "#a >", ["p1"]],
            ["/* , */", "#a", ["a"]],
            [
                "li, p",
                "#a",
                ["p1", "l1", "l2", "l3"],
                { context: [a] },
                a.children,
            ],
            ["li", ">, #z", ["l1"], { context: [u1] }],
            ["li", "+ div, #z", ["l4"], { context: [a] }, [a]],
            ["p, li", "/* , */", ["p1", "l1", "l2", "l3", "l4", "p2", "p3"]],
            [" ", "#a, #b", []],
            [
                "ul li",
                "#u1, #u3",
                ["l2"],
                { rootFunc: (element) => element.attribs["id"] !== "u2" },
            ],
            ["p:first", "#a, #z", ["p1"], {}, [z, a]],
            ["p:first", "~ div, #z", ["p2"], {}, [a, z]],
            ["+ div", ":scope, #z", ["b"], { context: [a] }, [a]],
            ["+ ul, + div", "#a, > p", ["u1"], {}, [a]],
            [
                "li, p",
                "#missing, >",
                ["l1", "p2"],
                { rootFunc: (element) => element !== a },
                [a, u1, b],
            ],
            ["#l2, :contains('\"')", "#a", ["l2"]],
            ["li", ".missing:first, ul:last", ["l2"], {}, [u1, u2]],
            ["p:first, i", "div", ["p1"], {}, [z, a]],
            ["li, p:first", "#a, #z", ["p1", "l1", "l2", "l3"]],
            [":first, > :last", "#a, #b", ["p1", "p2"]],
            [
                "li:first",
                "~ ul:first, i",
                ["l1"],
                { context: [p1, u1] },
                [p1, u1],
            ],
            ["+ div", ":scope div, #z", [], { context: [a] }, [a]],
            ["p", "#z, :scope", ["p1"], { context: [a] }, a.children],
            ["p", ":first, #missing", ["p1", "p2"], {}, dom],
            [
                "p",
                "div:first, #z",
                ["p1"],
                { context: [outer] },
                outer.children,
            ],
            [
                "p:first",
                ":scope:first + div, #missing",
                ["p2"],
                { context: [a] },
                [a],
            ],
            ["+ div", ":first, #missing", ["b"], {}, [a]],
            ["+ ul", "ul:first, #missing", ["u3"]],
            ["+ *", "p:first, #missing", ["u1"]],
            ["li:not(ul > li:first)", "ul:last, #missing", []],
            ["li:not(ul > li:first)", "#u3, .missing:first", ["l3"]],
            ["+ div", "#a, :first + .missing", [], {}, [a]],
        ])(
            "should select %j in %j",
            (selector, context, ids, options = {}, root = [dom]) => {
                expect(
                    selectInContext(selector, context, root, options).map(
                        (element) => element.attribs["id"],
                    ),
                ).toStrictEqual(ids);
            },
        );

        it.each<[string, string, string[], Options?, (AnyNode | AnyNode[])?]>([
            // `p:first` matches, but has no `li` inside: `:not()` counts over the document.
            ["li:not(ul > li:first)", "p:first, #b", ["l4"]],
            // `#z` has no parent element, so css-select doesn't scope `#b` to it.
            ["p", "#b, #missing", ["p2"], { context: [z] }],
            // A selector part with its own `:scope` can have context parts above the scope; `p` can't.
            [":scope", "#a, #missing", ["u1"], { context: [u1] }, [u1]],
            [
                ":scope > li, p",
                "#a, #missing",
                ["l1"],
                { context: [u1] },
                [u1, p1],
            ],
            [
                "li:not(:scope):first",
                "#a, :missing:first",
                ["l1"],
                { context: [u1], pseudos: { missing: () => false } },
                [u1],
            ],
            // In a list of nodes, `:scope` and a space also reach the scope itself.
            [":scope", ":scope, #missing", ["u1"], { context: [u1] }, [u1]],
            ["ul", ":scope, #missing", ["u1", "u2"], { context: [u1] }, [u1]],
            // Nested selectors are scoped, too: `#outer` is not in `#u1`.
            ["li:is(#outer li)", "#u1, #z", [], { context: [u1] }, [u1]],
            ["li:not(#outer li)", "#u1, #z", ["l1", "l2"], { context: [u1] }],
            ["li:not(+ li)", "#u2, #z", ["l2"], { context: [u1] }],
            // `+ ul` searches the next siblings of `#p1`; `li` must not.
            ["li, + p", ":scope, #z", [], { context: [a] }, [p1]],
            ["li, + p", ":scope", [], { context: [a] }, [p1]],
            // After a positional context part, nested selectors aren't scoped.
            [
                "li:not(#outer li)",
                "#z, p:first ~ ul",
                [],
                { context: [p1] },
                [p1],
            ],
            [
                "li:first:has(> ul)",
                "#z, p:first ~ ul",
                ["l1"],
                { context: [p1] },
                [p1],
            ],
            // `:scope` is the root, not its next siblings. Nothing is scoped after a positional.
            ["li:not(:scope li)", "~ ul, + ul", ["l1", "l2", "l3"], {}, [p1]],
            ["li:first:has(> ul)", "~ ul, + ul", ["l1"], {}, [p1]],
            // Only in a list of nodes does `:scope` and a space reach the scope.
            ["ul", ":scope, #missing", ["u2"], { context: u1 }, [a]],
            // A single root is searched below, not matched itself.
            ["ul", "#a, #z", ["u2"], { context: [a] }, u1],
        ])(
            "should select %j in %j as the joined selectors do",
            (selector, context, ids, options = {}, root = [dom]) => {
                expect(
                    selectInContext(selector, context, root, options).map(
                        (element) => element.attribs["id"],
                    ),
                ).toStrictEqual(ids);
            },
        );

        it.each([
            // `p:first ~` reaches `#u1` and `#u3`; `div` must not find their items outside the roots.
            ["p:first ~, div", [p1]],
            // `+ #missing` searches the next siblings of `#a`; `#b` must not.
            ["+ #missing, #b", [a]],
        ])(
            "should search plain context parts in the roots only: %j",
            (context, root) => {
                expect(
                    ids(
                        selectInContext("li", context, root, {
                            context: [dom],
                        }),
                    ),
                ).toStrictEqual([]);
            },
        );

        it("should not let one selector part change the context of the next", () => {
            const nested = parseDocument(
                "<p id=n0><b id=n1><b id=n2></b></b></p>",
            );
            const [n0, n2] = select("#n0, #n2", nested);
            // Css-select rewrites `:has(> b)` in place when it compiles it.
            for (const selector of ["p:first, b:first", "b:first, p:first"]) {
                expect(
                    selectInContext(selector, "*:has(> b)", [n0], {
                        context: [n2],
                    }),
                ).toStrictEqual([]);
            }
        });

        it.each<[string, string, string, Options?, (AnyNode | AnyNode[])?]>([
            ["li", "#u1, /* c */", "Empty sub-selector"],
            ["+ ul", "#a >, #b", "Did not expect successive traversals."],
            ["li", ":is(#u3", "(:is(#u3)"],
            [
                "p, ul",
                ">",
                "Relative selectors are not allowed",
                { relativeSelector: false },
                [a],
            ],
            [
                "p",
                ">, #z",
                "Relative selectors are not allowed",
                { relativeSelector: false },
                [a],
            ],
        ])(
            "should throw for %j in %j",
            (selector, context, message, options = {}, root = dom) => {
                expect(() =>
                    selectInContext(selector, context, root, options),
                ).toThrow(message);
            },
        );
    });
});
