import { isTraversal, parse, type Selector, SelectorType } from "css-what";
import type { AnyNode, Element } from "domhandler";
import * as DomUtils from "domutils";
import { isFilter } from "./positionals.js";

/**
 * Get the document root node for a given node.
 * @param node Node to inspect.
 */
export function getDocumentRoot(node: AnyNode): AnyNode {
    while (node.parent) node = node.parent;
    return node;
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

/** The `*` selector. */
export const UNIVERSAL_SELECTOR: Selector = {
    type: SelectorType.Universal,
    namespace: null,
};

/**
 * Matches every element: `[id^=""]` never does, so css-select drops the `:not()`.
 * Its `:scope` keeps css-select from adding one to the selector.
 */
export const ANY_WITH_SCOPE: Selector = parse(':not(:scope[id^=""])')[0][0];

/** Context parts with the same combinator. */
export interface Anchor {
    /** Pseudo-class that matches what they match. */
    pseudo: Selector;
    type: Selector["type"];
    /** Whether an element they match can also be the start of the selector part. */
    canStartAtMatch?: boolean;
}

/**
 * Join results in document order. Sorting a long result costs more than finding
 * it, so a single one is returned as it is.
 * @param results Results to join.
 */
export function merge(results: Element[][]): Element[] {
    const found = results.filter((result) => result.length > 0);
    return found.length > 1
        ? DomUtils.uniqueSort(found.flat())
        : (found[0] ?? []);
}

/**
 * Start at an element that a context part reaches: `:is(:Context-T T *, …) rest`.
 * @param anchors Context parts to start from.
 * @param group Selector part to start there.
 */
export function anchor(anchors: Anchor[], group: Selector[]): Selector[] {
    const start = isTraversal(group[0]) ? 1 : 0;
    const end = [...group.slice(0, start), ANY_WITH_SCOPE];
    const data = anchors.map(({ pseudo, type }) => link([pseudo], type, end));
    if (start === 0) {
        for (const { pseudo, canStartAtMatch } of anchors) {
            if (canStartAtMatch) data.push([pseudo, ...end]);
        }
    }
    return [
        { type: SelectorType.Pseudo, name: "is", data },
        ...copy(group.slice(start)),
    ];
}

/**
 * Copy a selector part with its nested selectors, which css-select changes when it compiles them.
 * @param group Selector part to copy.
 */
export function copy(group: Selector[]): Selector[] {
    return group.map((token) =>
        "data" in token && Array.isArray(token.data)
            ? structuredClone(token)
            : token,
    );
}

/**
 * Join a context part to a selector part.
 * @param part Context part.
 * @param type Combinator of the context part, used unless the selector part has its own (`+ ul`).
 * @param group Selector part.
 */
export function link(
    part: Selector[],
    type: Selector["type"],
    group: Selector[],
): Selector[] {
    if (!isTraversal(group[0]))
        return [...part, { type } as Selector, ...group];
    if (type === SelectorType.Descendant) return [...part, ...group];
    throw new Error("Did not expect successive traversals.");
}

/**
 * Check whether a token type is a sibling combinator.
 * @param type Token type to check.
 */
export function isSibling(type: Selector["type"]): boolean {
    return type === SelectorType.Sibling || type === SelectorType.Adjacent;
}

/**
 * Check whether a selector part has a `:scope`, also inside another pseudo, up
 * to its first positional. Css-select adds one to selectors without it.
 * @param group Selector part to check.
 */
export function hasScope(group: Selector[]): boolean {
    for (const token of group) {
        if (isFilter(token)) return false;
        if (
            token.type === SelectorType.Pseudo &&
            (token.name === "scope" ||
                (Array.isArray(token.data) && token.data.some(hasScope)))
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Check whether a selector starts with `+` or `~` at the scope.
 * @param group Selector to check.
 */
export function isAtSiblings(group: Selector[]): boolean {
    const [first] = group;
    const isScope =
        first.type === SelectorType.Pseudo && first.name === "scope";
    return isSibling((isScope && group.length > 1 ? group[1] : first).type);
}
