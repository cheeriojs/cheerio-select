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
 */
export function getDocumentRoot(node: AnyNode, options: Options): AnyNode {
    while (node.parent) {
        node = node.parent;
        if (!options.xmlMode && isHtmlTemplate(node)) return node;
    }
    return options.root ?? node;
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
