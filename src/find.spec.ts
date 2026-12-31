import { Document, type Element } from "domhandler";
import * as DomUtils from "domutils";
import { parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";

import { filter, is, select, some } from "./index.js";

function ids(elements: Element[]): string[] {
    return elements.map((element) => element.attribs["id"]);
}

// Record a namespace on every element, as parse5 does.
function setNamespace(dom: Document, namespace: string): void {
    const elements = DomUtils.findAll(() => true, dom.children);
    for (const element of elements) element.namespace = namespace;
}

describe("templates", () => {
    const html =
        '<div><template><p id="in"><b id="deep"></b></p><i><b></b></i></template><p id="out"></p></div>';
    // The htmlparser2 adapter of parse5 keeps a template's contents in a document.
    function parseWithContentDocument(source = html): Document {
        const dom = parseDocument(source);
        setNamespace(dom, "http://www.w3.org/1999/xhtml");
        for (const template of select("template", dom)) {
            const content = new Document([]);
            while (template.children.length > 0) {
                DomUtils.appendChild(content, template.children[0]);
            }
            template.children = [content];
            content.parent = template;

            expect(content.children[0].parent).toBe(content);
        }
        return dom;
    }
    const shapes = [
        ["as children", (source = html) => parseDocument(source)],
        ["in a content document", parseWithContentDocument],
    ] as const;

    it.each(shapes)("should leave out contents %s", (_, parse) => {
        const dom = parse();

        expect(ids(select("p", dom))).toStrictEqual(["out"]);
        expect(ids(select("p:first", dom))).toStrictEqual(["out"]);
        expect(ids(select("div p, b", dom))).toStrictEqual(["out"]);
        expect(
            ids(select((element) => element.name === "p", dom)),
        ).toStrictEqual(["out"]);
    });

    it.each(shapes)("should search roots in contents %s", (_, parse) => {
        const dom = parse();
        const [div, template] = select("div, template", dom);
        const inner = DomUtils.getElementById("in", dom) as Element;
        const deep = DomUtils.getElementById("deep", dom) as Element;
        const out = DomUtils.getElementById("out", dom) as Element;

        expect(select("p, + p", template)).toStrictEqual([
            ...select("p", template),
            ...select("+ p", template),
        ]);
        expect(ids(select("p", [inner, div]))).toStrictEqual(["in", "out"]);
        expect(ids(select("p:first", [div, inner]))).toStrictEqual(["in"]);
        expect(ids(select("b", [div, inner, deep]))).toStrictEqual(["deep"]);
        expect(ids(select("b", [div, out]))).toStrictEqual([]);
        expect(ids(select("p", [template, out, inner]))).toStrictEqual([
            "in",
            "out",
        ]);
        expect(select("+ i", [div, inner])).toHaveLength(1);
        expect(ids(select("> b", [div, inner]))).toStrictEqual(["deep"]);
        expect(select("p:first, + i", [div, inner])).toHaveLength(2);
        expect(select(":lt(3) + i", [div, inner])).toHaveLength(1);
        // A part after a positional searches below its results only.
        expect(select("div:first b", [div, deep])).toStrictEqual([]);

        // An earlier positional group must not drop roots for later ones.
        for (const query of [
            "p:first, b",
            "b:first, p:first",
            "p:first, b, + u",
        ]) {
            expect(ids(select(query, [div, deep]))).toStrictEqual([
                "deep",
                "out",
            ]);
        }
    });

    it.each(shapes)(
        "should match positionals inside contents %s",
        (_, parse) => {
            const dom = parse();
            const [template] = select("template", dom);
            const deep = DomUtils.getElementById("deep", dom) as Element;

            expect(filter("p b:first", [deep], { root: dom })).toStrictEqual([
                deep,
            ]);
            expect(is(deep, "p > b:first")).toBe(true);
            expect(select("b:not(p b:first)", template.children)).toHaveLength(
                1,
            );
        },
    );

    it.each(shapes)("should count positions in each tree %s", (_, parse) => {
        const dom = parse(
            '<main><section><p id="out"></p><p id="out2"></p></section><template><section><p id="in"></p><p id="in2"></p></section></template><template><section><p id="other"></p></section></template></main>',
        );
        const [out, out2, inner, in2, other] = [
            "out",
            "out2",
            "in",
            "in2",
            "other",
        ].map((id) => DomUtils.getElementById(id, dom) as Element);
        const query = "section p:first";

        expect(ids(filter(query, [inner, out, inner]))).toStrictEqual([
            "in",
            "out",
        ]);
        expect(some([out2, inner], query)).toBe(true);
        expect(
            ids(filter(`:not(${query})`, [out, inner, in2, other])),
        ).toStrictEqual(["in2"]);
        expect(
            ids(filter("section p:lt(2)", [out, inner, out2, in2])),
        ).toStrictEqual(["out", "in", "out2", "in2"]);
    });

    it.each(shapes)(
        "should match siblings of the scope in contents %s",
        (_, parse) => {
            const dom = parse(
                '<template><p id="a"></p><p id="b"></p></template><p id="out"></p>',
            );
            const [a, b] = ["a", "b"].map(
                (id) => DomUtils.getElementById(id, dom) as Element,
            );

            expect(filter(":scope + p:first", [a, b])).toStrictEqual([b]);
            expect(filter(":not(:scope + p:first)", [a, b])).toStrictEqual([a]);
        },
    );

    it("should look up the root of nested elements once", () => {
        const dom = parseDocument("<div>".repeat(100));
        const elements = select("div", dom);
        let reads = 0;
        Object.defineProperty(dom, "parent", {
            get() {
                reads++;
                return null;
            },
        });

        expect(filter("div > div:last", elements)).toStrictEqual(
            elements.slice(-1),
        );
        expect(reads).toBeLessThan(10);
    });

    it("should search the children of an SVG template", () => {
        const svg = '<svg><template><g id="in"></g></template></svg>';
        const dom = parseDocument(svg);

        // Without a namespace (htmlparser2), it is skipped like an HTML template.
        expect(ids(select("g", dom))).toStrictEqual([]);

        setNamespace(dom, "http://www.w3.org/2000/svg");

        expect(ids(select("g", dom))).toStrictEqual(["in"]);
    });

    it("should search templates in XML mode", () => {
        const dom = parseDocument(html, { xmlMode: true });

        expect(ids(select("p", dom, { xmlMode: true }))).toStrictEqual([
            "in",
            "out",
        ]);

        const inner = DomUtils.getElementById("in", dom) as Element;

        expect(filter("div p:last", [inner], { xmlMode: true })).toStrictEqual(
            [],
        );
    });
});
