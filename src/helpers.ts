import { isTraversal, type Selector, SelectorType } from "css-what";
import type { AnyNode, Element } from "domhandler";
import * as DomUtils from "domutils";

import { isFilter } from "./positionals.js";

/**
 * Get the document root node for a given node.
 * @param node - Node to inspect.
 * @returns The topmost ancestor of `node`, or `node` itself.
 */
export function getDocumentRoot(node: AnyNode): AnyNode {
    while (node.parent) node = node.parent;
    return node;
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

/** The `*` selector. */
export const UNIVERSAL_SELECTOR: Selector = {
    namespace: null,
    type: SelectorType.Universal,
};

/**
 * Join results in document order. Sorting a long result costs more than finding
 * it, so a single one is returned as it is.
 * @param results - Results to join.
 * @returns The joined results, without duplicates.
 */
export function merge(results: Element[][]): Element[] {
    const found = results.filter((result) => result.length > 0);
    return found.length > 1
        ? DomUtils.uniqueSort(found.flat())
        : (found[0] ?? []);
}

/**
 * Copy a selector part with its nested selectors, which css-select changes when it compiles them.
 * @param group - Selector part to copy.
 * @returns The copy.
 */
export function copy(group: Selector[]): Selector[] {
    return group.map((token) =>
        token.type === SelectorType.Pseudo && Array.isArray(token.data)
            ? { ...token, data: token.data.map(copy) }
            : token,
    );
}

/**
 * Join a context part to a selector part.
 * @param part - Context part.
 * @param type - Combinator of the context part, used unless the selector part has its own (`+ ul`).
 * @param group - Selector part.
 * @returns The joined selector.
 */
export function link(
    part: Selector[],
    type: Selector["type"],
    group: Selector[],
): Selector[] {
    if (!isTraversal(group[0])) {
        return [...part, { type } as Selector, ...group];
    }
    if (type === SelectorType.Descendant) return [...part, ...group];
    throw new Error("Did not expect successive traversals.");
}

/**
 * Check whether a token type is a sibling combinator.
 * @param type - Token type to check.
 * @returns Whether the token is `+` or `~`.
 */
export function isSibling(type: Selector["type"]): boolean {
    return type === SelectorType.Sibling || type === SelectorType.Adjacent;
}

/**
 * Check whether a selector starts with `+` or `~` at the scope.
 * @param group - Selector to check.
 * @returns Whether the selector starts at the next siblings of the scope.
 */
export function isAtSiblings(group: Selector[]): boolean {
    const [first] = group;
    const isScope =
        first.type === SelectorType.Pseudo && first.name === "scope";
    return isSibling((isScope && group.length > 1 ? group[1] : first).type);
}
