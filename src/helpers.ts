import type { Selector } from "css-what";
import { type AnyNode, isTag } from "domhandler";
import type { Options } from "./index.js";
import { isFilter } from "./positionals.js";

/**
 * Check for a `template` element whose children are its contents. Without a
 * recorded namespace (htmlparser2), every `template` counts as HTML.
 * @param node Node to inspect.
 */
export function isHtmlTemplate(node: AnyNode): boolean {
    return (
        isTag(node) &&
        node.name === "template" &&
        (node.namespace === undefined ||
            node.namespace === "http://www.w3.org/1999/xhtml")
    );
}

/**
 * Get the root to search from for a node. Outside of XML mode, this is the
 * closest HTML template, as its contents form a tree of their own.
 * @param node Node to inspect.
 * @param options `root` is used instead of the node's document.
 * @param roots Roots found by earlier calls, by ancestor, so that nested nodes don't each walk to the top.
 */
export function getDocumentRoot(
    node: AnyNode,
    options: Options,
    roots?: Map<AnyNode, AnyNode>,
): AnyNode {
    let top = node;
    let root: AnyNode | undefined;
    while (!root && top.parent) {
        top = top.parent;
        root = !options.xmlMode && isHtmlTemplate(top) ? top : roots?.get(top);
    }
    root ??= options.root ?? top;
    if (roots) {
        let ancestor = node.parent;
        while (ancestor && !roots.has(ancestor)) {
            roots.set(ancestor, root);
            ancestor = ancestor === root ? null : ancestor.parent;
        }
    }
    return root;
}

/**
 * Split selectors into plain selectors and selectors using positional filters.
 * @param selectors Selector groups to split into plain and positional selectors.
 */
export function groupSelectors(
    selectors: Selector[][],
): [plain: Selector[][], filtered: Selector[][]] {
    const filteredSelectors: Selector[][] = [];
    const plainSelectors: Selector[][] = [];

    for (const selector of selectors) {
        if (selector.some((token) => isFilter(token))) {
            filteredSelectors.push(selector);
        } else {
            plainSelectors.push(selector);
        }
    }

    return [plainSelectors, filteredSelectors];
}
