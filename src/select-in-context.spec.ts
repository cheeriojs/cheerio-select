import type { AnyNode } from "domhandler";
import { parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";

import { type Options, select, selectInContext } from "./index.js";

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
        ["li, p", "#a", ["p1", "l1", "l2", "l3"], { context: [a] }, a.children],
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
        ["li:first", "~ ul:first, i", ["l1"], { context: [p1, u1] }, [p1, u1]],
        ["+ div", ":scope div, #z", [], { context: [a] }, [a]],
        ["p", "#z, :scope", ["p1"], { context: [a] }, a.children],
        ["p", ":first, #missing", ["p1", "p2"], {}, dom],
        ["p", "div:first, #z", ["p1"], { context: [outer] }, outer.children],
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
        [":scope > li, p", "#a, #missing", ["l1"], { context: [u1] }, [u1, p1]],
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
        ["li:not(#outer li)", "#z, p:first ~ ul", [], { context: [p1] }, [p1]],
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
                selectInContext("li", context, root, { context: [dom] }),
            ).toStrictEqual([]);
        },
    );

    it("should not let one selector part change the context of the next", () => {
        const nested = parseDocument("<p id=n0><b id=n1><b id=n2></b></b></p>");
        const [n0, n2] = select("#n0, #n2", nested);
        // Css-select rewrites `:has(> b)` in place when it compiles it.
        for (const selector of ["p:first, b:first", "b:first, p:first"]) {
            expect(
                selectInContext(selector, "*:has(> b), *:is(:has(> b))", [n0], {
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
