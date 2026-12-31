import { type AnyNode, type Element, hasChildren, isTag } from "domhandler";

/**
 * Check for a `template` element whose children are its contents. Without a
 * recorded namespace (htmlparser2), every `template` counts as HTML.
 * @param node - Node to inspect.
 * @returns Whether `node` is an HTML template.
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
 * Find matches in depth-first order. Inside HTML template contents, a supplied
 * root starts a new search.
 * @param roots - Prepared outer roots, in traversal order.
 * @param given - Roots supplied before subset removal.
 * @param isMatch - Predicate applied to elements in scope.
 * @param xmlMode - Whether to traverse every template as an ordinary element.
 * @param limit - Maximum number of matches.
 * @param searchRoot - What the search was started with. If it is a template, its contents are searched, too.
 * @returns The matches, in document order.
 */
export function findAll(
    roots: AnyNode[],
    given: AnyNode[],
    isMatch: (element: Element) => boolean,
    xmlMode: boolean | undefined,
    limit: number,
    searchRoot: AnyNode | AnyNode[],
): Element[] {
    const result: Element[] = [];
    if (limit <= 0) return result;

    let inner: Set<AnyNode> | undefined;
    const stack = [{ index: 0, nodes: roots, shouldSearch: true }];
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
            if (!xmlMode && isHtmlTemplate(node) && node !== searchRoot) {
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
                stack.push({ index: 0, nodes: node.children, shouldSearch });
            }
        }
    }
    return result;
}
