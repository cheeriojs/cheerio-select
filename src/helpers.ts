import type { Selector } from "css-what";
import { type AnyNode, Document } from "domhandler";

import { isHtmlTemplate } from "./find.js";
import type { Options } from "./index.js";
import { isFilter } from "./positionals.js";

/**
 * Get the root to search from for a node. Outside of XML mode, the contents of
 * an HTML template form a tree of their own, with a new document as its root.
 * @param node - Node to inspect.
 * @param options - `root` is used instead of the node's document.
 * @param roots - Roots found by earlier calls, by ancestor, so that nested nodes don't each walk to the top.
 * @returns The root of the tree `node` is in.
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
        root = roots?.get(top);
        if (!root && !options.xmlMode && isHtmlTemplate(top)) {
            // Unlike the template, it has no siblings that a search could add.
            root = new Document(top.children);
        }
    }
    root ??= options.root ?? top;
    if (roots) {
        let ancestor = node.parent;
        while (ancestor && !roots.has(ancestor)) {
            roots.set(ancestor, root);
            ancestor = ancestor === top ? null : ancestor.parent;
        }
    }
    return root;
}

/**
 * Split selectors into plain selectors and selectors using positional filters.
 * @param selectors - Selector groups to split into plain and positional selectors.
 * @returns The plain selectors and the selectors with positional filters.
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
