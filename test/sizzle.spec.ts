/* oxlint-disable max-lines -- Sizzle's test suite, kept in one file as it was ported. */

import { type AnyNode, type Element, isTag } from "domhandler";
import * as DomUtils from "domutils";
import { parseDocument } from "htmlparser2";
import { beforeEach, describe, expect, it } from "vitest";

import { filter, type Options, select } from "../src/index.js";
import {
    createWithFriesXML,
    loadDocument,
    type SimpleDocument,
    t,
} from "./tools/sizzle-testinit.js";

let document: SimpleDocument;

function getDOM(string_: string): AnyNode[] {
    return [...parseDocument(string_).children];
}

function broken(selector: string): void {
    expect(() => select(selector, [])).toThrow(Error);
}

function isSelectorMatch(
    element: AnyNode,
    selector: string,
    options?: Options,
): boolean {
    return isTag(element) && filter(selector, [element], options).length === 1;
}

describe("sizzle", () => {
    beforeEach(() => {
        document = loadDocument();
    });

    it("element", () => {
        expect.assertions(17);

        // Empty selector returns an empty array
        expect(select("", document)).toHaveLength(0);
        // Text element as context fails silently
        expect(
            select("div", document.createTextNode("") as AnyNode as Element),
        ).toStrictEqual([]);

        const form = document.getElementById("form");

        // Empty string passed to matchesSelector does not match
        expect(isSelectorMatch(form, "")).toBe(false);
        // Empty selector returns an empty array
        expect(select(" ", document)).toHaveLength(0);
        // Empty selector returns an empty array
        expect(select("\t", document)).toHaveLength(0);

        // Select all
        expect(select("*", document).length).toBeGreaterThanOrEqual(30);

        const all = select("*", document);
        const hasNoComments = all.every(
            (element: AnyNode) => element.nodeType !== 8,
        );

        // Select all elements, no comment nodes
        expect(hasNoComments).toBe(true);

        const object1 = document.getElementById("object1");

        // Object/param as context
        expect(select("param", object1)).toHaveLength(2);

        // Finding selects with a context.
        t(
            "select",
            ["select1", "select2", "select3", "select4", "select5"],
            form,
        );

        /*
         * Check for unique-ness and sort order
         * Check for duplicates: p, div p
         */
        expect(select("p, div p", document)).toStrictEqual(
            select("p", document),
        );

        // Checking sort order
        t("h2, h1", ["qunit-header", "qunit-banner", "qunit-userAgent"]);
        // Checking sort order
        t("h2:first, h1:first", ["qunit-header", "qunit-banner"]);

        // Checking sort order
        t("#qunit-fixture p, #qunit-fixture p a", [
            "firstp",
            "simon1",
            "ap",
            "google",
            "groups",
            "anchor1",
            "mark",
            "sndp",
            "en",
            "yahoo",
            "sap",
            "anchor2",
            "simon",
            "first",
        ]);

        const siblingTest = document.getElementById("siblingTest");
        // Element-rooted QSA does not select based on document context
        t("div em", [], siblingTest);
        // Element-rooted QSA does not select based on document context
        t("div em, div em, div em:not(div em)", [], siblingTest);
        // Escaped commas do not get treated with an id in element-rooted QSA
        t(String.raw`div em, em\,`, [], siblingTest);

        const iframe = document.getElementById("iframe");
        iframe.children = getDOM("<body><p id='foo'>bar</p></body>");
        for (const element of iframe.children) {
            element.parent = iframe;
        }

        // Other document as context
        expect(select("p:contains(bar)", iframe)).toStrictEqual([
            DomUtils.getElementById("foo", iframe.children),
        ]);

        iframe.children = [];
    });

    it("xml document selectors", () => {
        let xml = createWithFriesXML();

        expect.assertions(11);

        // Element Selector with underscore
        expect(select("foo_bar", xml)).toHaveLength(1);
        // Class selector
        expect(select(".component", xml)).toHaveLength(1);
        // Attribute selector for class
        expect(select("[class*=component]", xml)).toHaveLength(1);
        // Attribute selector with name
        expect(select("property[name=prop2]", xml)).toHaveLength(1);
        // Attribute selector with name
        expect(select("[name=prop2]", xml)).toHaveLength(1);
        // Attribute selector with ID
        expect(select("#seite1", xml)).toHaveLength(1);
        // Attribute selector with ID
        expect(select("component#seite1", xml)).toHaveLength(1);
        // Attribute selector filter with ID
        expect(
            select("component", xml).filter((node) =>
                isSelectorMatch(node, "#seite1"),
            ),
        ).toHaveLength(1);
        // Descendent selector and dir caching
        expect(select("meta property thing", xml)).toHaveLength(2);

        // Check for namespaced element
        const xmlOptions = { xmlMode: true };
        const tag = xml.findLast((node) => isTag(node)) as Element;

        expect(
            isSelectorMatch(tag, String.raw`soap\:Envelope`, xmlOptions),
        ).toBe(true);

        xml = parseDocument(
            "<?xml version='1.0' encoding='UTF-8'?><root><elem id='1'/></root>",
            xmlOptions,
        ).children as Element[];

        // Non-qSA path correctly handles numeric ids (jQuery #14142)
        expect(select("elem:not(:has(*))", xml)).toHaveLength(1);
    });

    it("broken", () => {
        expect.assertions(25);

        broken("[");
        broken("(");
        broken("{");
        // `broken("<");
        broken("()");
        // `broken("<>");
        broken("{}");
        broken(",");
        broken(",a");
        broken("a,");
        // Hangs on IE 9 if regular expression is inefficient
        broken("[id=012345678901234567890123456789");
        // Doesn't exist
        broken(":visble");
        broken(":nth-child");
        /*
         * Sigh again. IE 9 thinks this is also a real selector
         * Not super critical that we fix this case
         */
        broken(":nth-child(-)");
        /*
         * Sigh. WebKit thinks this is a real selector in qSA
         * They've already fixed this and it'll be coming into
         * Current browsers soon. Currently, Safari 5.0 still has this problem
         */
        broken(":nth-child(asdf)");
        broken(":nth-child(2n+-0)");
        broken(":nth-child(2+0)");
        broken(":nth-child(- 1n)");
        broken(":nth-child(-1 n)");
        broken(":first-child(n)");
        broken(":last-child(n)");
        broken(":only-child(n)");
        broken(":nth-last-last-child(1)");
        broken(":first-last-child");
        broken(":last-last-child");
        broken(":only-last-child");

        // Make sure attribute value quoting works correctly. See: #6093
        for (const node of getDOM(
            "<input type='hidden' value='2' name='foo.baz' id='attrbad1'/><input type='hidden' value='2' name='foo[baz]' id='attrbad2'/>",
        )) {
            DomUtils.appendChild(document.getElementById("form"), node);
        }

        // Shouldn't be matching those inner brackets
        broken("input[name=foo[baz]]");
    });

    it("id", () => {
        expect.assertions(34);

        // ID Selector
        t("#body", ["body"]);
        // ID Selector w/ Element
        t("body#body", ["body"]);
        // ID Selector w/ Element
        t("ul#first", []);
        // ID selector with existing ID descendant
        t("#firstp #simon1", ["simon1"]);
        // ID selector with non-existent descendant
        t("#firstp #foobar", []);
        // ID selector using UTF8
        t("#台北Táiběi", ["台北Táiběi"]);
        // Multiple ID selectors using UTF8
        t("#台北Táiběi, #台北", ["台北Táiběi", "台北"]);
        // Descendant ID selector using UTF8
        t("div #台北", ["台北"]);
        // Child ID selector using UTF8
        t("form > #台北", ["台北"]);

        // Escaped ID
        t(String.raw`#foo\:bar`, ["foo:bar"]);
        // Escaped ID with descendent
        t(String.raw`#foo\:bar span:not(:input)`, ["foo_descendent"]);
        // Escaped ID
        t(String.raw`#test\.foo\[5\]bar`, ["test.foo[5]bar"]);
        // Descendant escaped ID
        t(String.raw`div #foo\:bar`, ["foo:bar"]);
        // Descendant escaped ID
        t(String.raw`div #test\.foo\[5\]bar`, ["test.foo[5]bar"]);
        // Child escaped ID
        t(String.raw`form > #foo\:bar`, ["foo:bar"]);
        // Child escaped ID
        t(String.raw`form > #test\.foo\[5\]bar`, ["test.foo[5]bar"]);

        const [fiddle] = parseDocument(
            String.raw`<div id='fiddle\Foo'><span id='fiddleSpan'></span></div>`,
        ).children;
        DomUtils.appendChild(document.getElementById("qunit-fixture"), fiddle);
        // Escaped ID as context
        t(
            "> span",
            ["fiddleSpan"],
            select(String.raw`#fiddle\\Foo`, document)[0],
        );

        DomUtils.removeElement(fiddle);

        // ID Selector, child ID present (bug #267)
        t("#form > #radio1", ["radio1"]);
        // ID Selector, not an ancestor ID
        t("#form #first", []);
        // ID Selector, not a child ID
        t("#form > #option1a", []);

        // All Children of ID
        t("#foo > *", ["sndp", "en", "sap"]);
        // All Children of ID with no children
        t("#firstUL > *", []);

        // ID selector with same value for a name attribute
        expect(select("#tName1", document)[0].attribs["id"]).toBe("tName1");

        // ID selector non-existing but name attribute on an A tag
        t("#tName2", []);
        // Leading ID selector non-existing but name attribute on an A tag
        t("#tName2 span", []);
        // Leading ID selector existing, retrieving the child
        t("#tName1 span", ["tName1-span"]);

        // Ending with ID
        expect(select("div > div #tName1", document)[0].attribs["id"]).toBe(
            (select("#tName1-span", document)[0].parent as Element).attribs[
                "id"
            ],
        );

        const backslashNodes = getDOM(String.raw`<a id='backslash\foo'></a>`);
        for (const node of backslashNodes) {
            DomUtils.appendChild(document.getElementById("form"), node);
        }
        // ID Selector contains backslash
        t(String.raw`#backslash\\foo`, [String.raw`backslash\foo`]);

        // ID Selector on Form with an input that has a name of 'id'
        t("#lengthtest", ["lengthtest"]);

        // ID selector with non-existent ancestor (bug #986)
        t("#asdfasdf #foobar", []);

        // ID selector within the context of another element
        t("div#form", [], document.body);

        // Underscore ID
        t("#types_all", ["types_all"]);
        // Dash ID
        t("#qunit-fixture", ["qunit-fixture"]);

        // ID with weird characters in it
        t(String.raw`#name\+value`, ["name+value"]);
    });

    it("class", () => {
        expect.assertions(25);

        // Class Selector
        t(".blog", ["mark", "simon"]);
        // Class Selector
        t(".GROUPS", ["groups"]);
        // Class Selector
        t(".blog.link", ["simon"]);
        // Class Selector w/ Element
        t("a.blog", ["mark", "simon"]);
        // Parent Class Selector
        t("p .blog", ["mark", "simon"]);

        // Class selector using UTF8
        t(".台北Táiběi", ["utf8class1"]);
        // Class selector using UTF8
        t(".台北", ["utf8class1", "utf8class2"]);
        // Class selector using UTF8
        t(".台北Táiběi.台北", ["utf8class1"]);
        // Class selector using UTF8
        t(".台北Táiběi, .台北", ["utf8class1", "utf8class2"]);
        // Descendant class selector using UTF8
        t("div .台北Táiběi", ["utf8class1"]);
        // Child class selector using UTF8
        t("form > .台北Táiběi", ["utf8class1"]);

        // Escaped Class
        t(String.raw`.foo\:bar`, ["foo:bar"]);
        // Escaped Class
        t(String.raw`.test\.foo\[5\]bar`, ["test.foo[5]bar"]);
        // Descendant escaped Class
        t(String.raw`div .foo\:bar`, ["foo:bar"]);
        // Descendant escaped Class
        t(String.raw`div .test\.foo\[5\]bar`, ["test.foo[5]bar"]);
        // Child escaped Class
        t(String.raw`form > .foo\:bar`, ["foo:bar"]);
        // Child escaped Class
        t(String.raw`form > .test\.foo\[5\]bar`, ["test.foo[5]bar"]);

        const div = document.createElement("div");
        div.children = parseDocument(
            "<div class='test e'></div><div class='test'></div>",
        ).children;
        for (const element of div.children) {
            element.parent = div;
        }

        // Finding a second class.
        expect(select(".e", div)).toStrictEqual([div.children[0]]);

        const lastChild = div.children.at(-1) as Element;
        lastChild.attribs["class"] = "e";

        // Finding a modified class.
        expect(select(".e", div)).toStrictEqual([div.children[0], lastChild]);

        // .null does not match an element with no class
        expect(isSelectorMatch(div, ".null")).toBe(false);
        // .null does not match an element with no class
        expect(isSelectorMatch(div.children[0], ".null div")).toBe(false);

        div.attribs["class"] = "null";

        // .null matches element with class 'null'
        expect(isSelectorMatch(div, ".null")).toBe(true);
        // Caching system respects DOM changes
        expect(isSelectorMatch(div.children[0], ".null div")).toBe(true);

        lastChild.attribs["class"] += " hasOwnProperty toString";

        // Classes match Object.prototype properties
        expect(select(".e.hasOwnProperty.toString", div)).toStrictEqual([
            lastChild,
        ]);

        const [div2] = parseDocument(
            "<div><svg width='200' height='250' version='1.1' xmlns='http://www.w3.org/2000/svg'><rect x='10' y='10' width='30' height='30' class='foo'></rect></svg></div>",
        ).children as Element[];

        // Class selector against SVG
        expect(select(".foo", div2)).toHaveLength(1);
    });

    it("pseudo - misc", () => {
        expect.assertions(3);

        // Multi-positional
        t("#ap:gt(0), #ap:lt(1)", ["ap"]);
        // Multi-positional with leading nonexistent id
        t("#nonexistent:gt(0), #ap:lt(1)", ["ap"]);

        // POS within attribute value after pseudo is treated as an attribute value (jQuery #12303)
        const input = document.getElementById("text1");
        input.attribs["data-pos"] = ":first";

        expect(isSelectorMatch(input, ":input[data-pos=':first']")).toBe(true);
    });

    it(":not - position", () => {
        // Positional :not()
        t("#foo p:not(:last)", ["sndp", "en"]);
        // Positional :not() prefix
        t("#foo p:not(:last) a", ["yahoo"]);
        t("#foo p:not(:first) .link", ["simon"]);
        // Compound positional :not()
        t("#foo p:not(:first, :last)", ["en"]);
        t("#foo p:not(:first, :even)", ["en"]);
        t("#foo p:not(:first, :odd)", ["sap"]);
        // Reordered compound positional :not()
        t("#foo p:not(:odd, :first)", ["sap"]);

        // Positional :not() with pre-filter
        t("#foo p:not([id]:first)", ["en", "sap"]);
        // Positional :not() with post-filter
        t("#foo p:not(:first[id])", ["en", "sap"]);
        // Positional :not() with pre-filter
        t("#foo p:not([lang]:first)", ["sndp", "sap"]);
        // Positional :not() with post-filter
        t("#foo p:not(:first[lang])", ["sndp", "en", "sap"]);
    });

    it("child and adjacent - position", () => {
        expect.assertions(6);

        // Element Preceded By positional with a context.
        t(
            "~ em:first",
            ["siblingnext"],
            document.getElementById("siblingfirst"),
        );

        // Find by general sibling combinator (#8310)
        expect(
            select("#listWithTabIndex li:eq(2) ~ li", document),
        ).toHaveLength(1);
        expect(
            select("#listWithTabIndex li:eq(2) ~ li:lt(100)", document),
        ).toHaveLength(1);

        const nothiddendiv = document.getElementById("nothiddendiv");
        // Verify child context positional selector
        t("> :first", ["nothiddendivchild"], nothiddendiv);
        // Verify child context positional selector
        t("> :eq(0)", ["nothiddendivchild"], nothiddendiv);
        // Verify child context positional selector
        t("> *:first", ["nothiddendivchild"], nothiddendiv);
    });

    it("pseudo - position", () => {
        expect.assertions(28);

        // First element
        t("div:first", ["qunit"]);
        // First element(case-insensitive)
        t("div:fiRst", ["qunit"]);
        // Nth Element
        t("#qunit-fixture p:nth(1)", ["ap"]);
        // Last Element
        t("p:last", ["first"]);
        // Even Elements
        t("#qunit-fixture p:even", ["firstp", "sndp", "sap"]);
        // Odd Elements
        t("#qunit-fixture p:odd", ["ap", "en", "first"]);
        // Position Equals
        t("#qunit-fixture p:eq(1)", ["ap"]);
        // Position Equals (negative)
        t("#qunit-fixture p:eq(-1)", ["first"]);
        // Position Greater Than
        t("#qunit-fixture p:gt(0)", ["ap", "sndp", "en", "sap", "first"]);
        // Position Less Than
        t("#qunit-fixture p:lt(3)", ["firstp", "ap", "sndp"]);

        // Check position filtering
        t("div#nothiddendiv:eq(0)", ["nothiddendiv"]);
        // Check position filtering
        t("div#nothiddendiv:last", ["nothiddendiv"]);
        // Check position filtering
        t("div#nothiddendiv:not(:gt(0))", ["nothiddendiv"]);
        // Check position filtering
        t("#foo > :not(:first)", ["en", "sap"]);
        // Check position filtering
        t("#qunit-fixture select > :not(:gt(2))", [
            "option1a",
            "option1b",
            "option1c",
        ]);
        // Check position filtering
        t("#qunit-fixture select:lt(2) :not(:first)", [
            "option1b",
            "option1c",
            "option1d",
            "option2a",
            "option2b",
            "option2c",
            "option2d",
        ]);
        // Check position filtering
        t("div.nothiddendiv:not(:lt(0))", ["nothiddendiv"]);

        // Check element position
        t("#qunit-fixture div div:eq(0)", ["nothiddendivchild"]);
        // Check element position
        t("#select1 option:eq(3)", ["option1d"]);
        // Check element position
        t("#qunit-fixture div div:eq(10)", ["names-group"]);
        // Check element position
        t("#qunit-fixture div > div:first", ["nothiddendivchild"]);
        // Check element position
        t("#dl div:first div:first", ["foo"]);
        // Check element position
        t("#dl div:first > div:first", ["foo"]);
        // Check element position
        t("div#nothiddendiv:first > div:first", ["nothiddendivchild"]);
        // Chained pseudo after a pos pseudo
        t("#listWithTabIndex li:eq(0):contains(Rice)", [
            "foodWithNegativeTabIndex",
        ]);

        // Check sort order with POS and comma
        t("#qunit-fixture em>em>em>em:first-child,div>em:first", [
            "siblingfirst",
            "siblinggreatgrandchild",
        ]);

        // Isolated position
        t(":last", ["last"], document.body);

        // See jQuery #12526
        const context = document.getElementById("qunit-fixture");
        DomUtils.appendChild(
            context,
            getDOM("<div id='jquery12526'></div>")[0],
        );

        // Post-manipulation positional
        t(":last", ["jquery12526"], context);
    });

    it("caching", () => {
        expect.assertions(1);

        select(":not(code)", document.getElementById("ap"));
        // Reusing selector with new context
        t(
            ":not(code)",
            ["sndp", "en", "yahoo", "sap", "anchor2", "simon"],
            document.getElementById("foo"),
        );
    });
});
