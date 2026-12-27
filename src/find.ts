import { type AnyNode, type Element, hasChildren, isTag } from "domhandler";
import { isHtmlTemplate } from "./helpers.js";

/**
 * Find matches in depth-first order. Inside HTML template contents, a supplied
 * root starts a new search.
 * @param roots Prepared outer roots, in traversal order.
 * @param given Roots supplied before subset removal.
 * @param isMatch Predicate applied to elements in scope.
 * @param xmlMode Whether to traverse every template as an ordinary element.
 * @param limit Maximum number of matches.
 */
export function findAll(
    roots: AnyNode[],
    given: AnyNode[],
    isMatch: (element: Element) => boolean,
    xmlMode: boolean | undefined,
    limit: number,
): Element[] {
    const result: Element[] = [];
    if (limit <= 0) return result;

    let inner: Set<AnyNode> | undefined;
    const stack = [{ nodes: roots, index: 0, shouldSearch: true }];
    let depth = 0;
    while (depth >= 0) {
        const frame = stack[depth];
        if (frame.index >= frame.nodes.length) {
            depth--;
            continue;
        }

        const node = frame.nodes[frame.index++];
        if (!hasChildren(node)) continue;
        let shouldSearch = frame.shouldSearch || inner?.has(node) === true;
        if (shouldSearch && isTag(node)) {
            if (isMatch(node)) {
                result.push(node);
                if (result.length >= limit) return result;
            }
            if (!xmlMode && isHtmlTemplate(node)) {
                // Below, search only the roots given inside the contents.
                if (given.length <= roots.length) continue;
                inner ??= new Set(given);
                shouldSearch = false;
            }
        }

        if (node.children.length > 0) {
            // Sibling subtrees reuse the frame at this depth.
            depth++;
            if (depth < stack.length) {
                const next = stack[depth];
                next.nodes = node.children;
                next.index = 0;
                next.shouldSearch = shouldSearch;
            } else {
                stack.push({ nodes: node.children, index: 0, shouldSearch });
            }
        }
    }
    return result;
}
