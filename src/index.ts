import * as boolbase from "boolbase";
import {
    type Options as CSSSelectOptions,
    _compileUnsafe as compileToken,
    prepareContext,
} from "css-select";
import { isTraversal, parse, type Selector, SelectorType } from "css-what";
import { type AnyNode, type Document, type Element, isTag } from "domhandler";
import * as DomUtils from "domutils";

import { findAll } from "./find.js";
import { bindHas, SCOPE_PSEUDO } from "./has.js";
import { getDocumentRoot, groupSelectors } from "./helpers.js";
import {
    type CheerioSelector,
    type Filter,
    getLimit,
    isFilter,
} from "./positionals.js";

const adapter = { ...DomUtils, isTag };

const UNIVERSAL_SELECTOR: Selector = {
    namespace: null,
    type: SelectorType.Universal,
};

/**
 * Options for cheerio-select queries.
 */
export interface Options extends CSSSelectOptions<AnyNode, Element> {
    /** Optional reference to the root of the document. If not set, this will be computed when needed. */
    root?: Document;
}

/**
 * Options for the parts of a selector with positionals.
 */
interface FilterOptions extends Options {
    /**
     * Match the part of a traversal argument before its first positional
     * against the elements being filtered, in their order, as jQuery does.
     */
    shouldScopeToElements?: boolean | undefined;
}

/**
 * Check whether an element matches a selector.
 * @param element - Element to evaluate.
 * @param selector - Selector used to match elements.
 * @param options - Options that control this operation.
 * @returns Whether the element matches.
 */
export function is(
    element: Element,
    selector: string | ((element: Element) => boolean),
    options: Options = {},
): boolean {
    return some([element], selector, options);
}

/**
 * Check whether at least one element in a list matches a selector.
 * @param elements - Elements to evaluate.
 * @param selector - Selector used to match elements.
 * @param options - Options that control this operation.
 * @returns Whether at least one of the elements matches.
 */
export function some(
    elements: Element[],
    selector: string | ((element: Element) => boolean),
    options: Options = {},
): boolean {
    if (typeof selector === "function") return elements.some(selector);

    const parsed = parse(selector);
    const queryOptions = bindHas(parsed, options, hasMatch);
    const [plain, filtered] = groupSelectors(parsed);

    return (
        (plain.length > 0 &&
            elements.some(compileToken(plain, queryOptions))) ||
        filtered.some(
            (sel) => filterBySelector(sel, elements, queryOptions).length > 0,
        )
    );
}

function filterByPosition(
    positional: Filter,
    elements: Element[],
    data: Selector[][] | string | null,
    position: number,
    options: FilterOptions,
    partLimit: number,
    shouldScopeToElements: boolean,
): Element[] {
    switch (positional) {
        case "first": {
            // Already done in `getLimit`
            return elements;
        }
        case "lt": {
            // Already done in `getLimit`, except for negative indices
            if (position < 0) {
                const end = Math.min(elements.length + position, partLimit);
                return end > 0 ? elements.slice(0, end) : [];
            }
            return elements;
        }
        case "last": {
            const last = elements.at(-1);
            return last === undefined ? elements : [last];
        }
        case "nth":
        case "eq": {
            const index = position < 0 ? elements.length + position : position;
            /*
             * As in jQuery, only an exact integer reaches the first element from
             * the end. Other indices keep their integer-prefix reading, so
             * `:eq(-1.5)` is still `:eq(-1)`.
             */
            return index >= 0 &&
                index < elements.length &&
                (position !== -elements.length || Number(data) === position)
                ? [elements[index]]
                : [];
        }
        case "gt": {
            // `:gt(-1)` starts past the last element.
            return Number.isFinite(position) && position !== -1
                ? elements.slice(position + 1)
                : [];
        }
        case "even": {
            return elements.filter((_, index) => index % 2 === 0);
        }
        case "odd": {
            return elements.filter((_, index) => index % 2 === 1);
        }
        case "not": {
            // An enclosing traversal's root func does not apply to the arguments.
            const filtered = new Set(
                filterParsed(data as Selector[][], elements, {
                    ...options,
                    rootFunc: boolbase.trueFunc,
                    shouldScopeToElements:
                        shouldScopeToElements || options.shouldScopeToElements,
                }),
            );

            return elements.filter((element) => !filtered.has(element));
        }
    }
}

/**
 * Filter a list of nodes by selector.
 * @param selector - Selector used to match elements.
 * @param elements - Elements to evaluate.
 * @param options - Options that control this operation.
 * @returns The matching elements, in their original order.
 */
export function filter(
    selector: string,
    elements: AnyNode[],
    options: Options = {},
): Element[] {
    const parsed = parse(selector);
    return filterParsed(parsed, elements, bindHas(parsed, options, hasMatch));
}

/**
 * Filter a set of elements by a selector.
 *
 * Will return elements in the original order.
 * @param selector - Selector to filter by.
 * @param elements - Elements to filter.
 * @param options - Options for selector.
 * @returns The matching elements, in their original order.
 */
function filterParsed(
    selector: Selector[][],
    elements: AnyNode[],
    options: FilterOptions,
): Element[] {
    if (elements.length === 0) return [];

    const [plainSelectors, filteredSelectors] = groupSelectors(selector);
    let found: undefined | Set<Element>;

    if (plainSelectors.length > 0) {
        const filtered = filterElements(elements, plainSelectors, options);

        // If there are no filters, just return
        if (filteredSelectors.length === 0) {
            return filtered;
        }

        // Otherwise, we have to do some filtering
        if (filtered.length > 0) {
            found = new Set(filtered);
        }
    }

    for (let index = 0; index < filteredSelectors.length; index++) {
        if (found && found.size === 0) break;

        const filteredSelector = filteredSelectors[index];
        let missing = elements;
        if (found) {
            const foundElements = found;
            missing = elements.filter(
                (element) => isTag(element) && !foundElements.has(element),
            );
        }

        if (missing.length === 0) break;
        const filtered = filterBySelector(filteredSelector, elements, options);

        if (filtered.length > 0) {
            if (found) {
                for (const element of filtered) {
                    found.add(element);
                }
            } else if (index === filteredSelectors.length - 1) {
                // Without matches before the last selector, return what it found.
                if (
                    filtered.length > 1 &&
                    isFilter(filteredSelector[0]) &&
                    filteredSelector.some(isTraversal)
                ) {
                    // Restore the order of the list, with each match once.
                    const matches = new Set<AnyNode>(filtered);
                    return elements.filter((element): element is Element =>
                        matches.delete(element),
                    );
                }

                return filtered;
            } else {
                found = new Set(filtered);
            }
        }
    }

    // Filter the elements if some were not found, to keep their order.
    return found === undefined
        ? []
        : ((found.size === elements.length
              ? elements
              : elements.filter((element) =>
                    (found as Set<AnyNode>).has(element),
                )) as Element[]);
}

function filterBySelector(
    selector: Selector[],
    elements: AnyNode[],
    options: FilterOptions,
): Element[] {
    if (selector.some(isTraversal)) {
        selector = [...selector, SCOPE_PSEUDO];
        options = { ...options, context: elements, relativeSelector: false };
        /*
         * As in jQuery, a selector that starts with a positional, and a
         * positional `:not()` after another positional, filter the nodes by
         * the part before that positional, in their order.
         */
        if (isFilter(selector[0]) || options.shouldScopeToElements) {
            return findFilterElements(
                elements,
                selector,
                options,
                false,
                elements.length,
            );
        }
        /*
         * Run other selectors from the root of each tree, such as the contents
         * of a template, with the scope set to our nodes in that tree.
         */
        const trees = new Map<AnyNode | AnyNode[], AnyNode[]>();
        const roots =
            elements.length > 1 ? new Map<AnyNode, AnyNode>() : undefined;
        // An empty list has no document; searching it runs the selector as usual.
        if (elements.length === 0) {
            trees.set(options.root ?? elements, elements);
        }
        let parent: AnyNode | null = null;
        let context: AnyNode[] = [];
        for (const element of elements as (AnyNode | undefined)[]) {
            // Skip holes, like `filter`.
            if (element === undefined) continue;
            // Siblings share a tree.
            if (element.parent !== parent || !parent) {
                ({ parent } = element);
                const root = getDocumentRoot(element, options, roots);
                context = trees.get(root) ?? [];
                trees.set(root, context);
            }
            context.push(element);
        }
        const found: Element[] = [];
        for (const [root, nodes] of trees) {
            const matches = findFilterElements(
                root,
                selector,
                { ...options, context: nodes },
                true,
                nodes.length,
            );
            for (const element of matches) found.push(element);
        }
        if (trees.size < 2) return found;
        // Restore the order of the list, with each match once.
        const matches = new Set<AnyNode>(found);
        return elements.filter((element) =>
            matches.delete(element),
        ) as Element[];
    }
    // Performance optimization: If we don't have to traverse, just filter set.
    return findFilterElements(
        elements,
        selector,
        options,
        false,
        elements.length,
    );
}

/**
 * Select matching elements from a root node or list of nodes.
 * @param selector - Selector used to match elements.
 * @param root - Root node or node list to search from.
 * @param options - Options that control this operation.
 * @param limit - Maximum number of results to return.
 * @returns The matching elements.
 */
export function select(
    selector: string | ((element: Element) => boolean),
    root: AnyNode | AnyNode[],
    options: Options = {},
    limit: number = Number.POSITIVE_INFINITY,
): Element[] {
    if (typeof selector === "function") {
        return find(root, selector, options, limit);
    }

    const parsed = parse(selector);
    const queryOptions = bindHas(parsed, options, hasMatch);
    return selectParsed(parsed, root, queryOptions, limit);
}

/**
 * Check whether the argument of a `:has()` matches something.
 * @param argument - Selectors to search for.
 * @param element - Element to search from.
 * @param options - Options for the query.
 * @returns Whether there is a match.
 */
function hasMatch(
    argument: Selector[][],
    element: Element,
    options: Options,
): boolean {
    const hasOptions: FilterOptions = {
        ...options,
        context: element,
        relativeSelector: false,
        rootFunc: boolbase.trueFunc,
        shouldScopeToElements: true,
    };
    return selectParsed(argument, element, hasOptions, 1).length > 0;
}

function selectParsed(
    selector: Selector[][],
    root: AnyNode | AnyNode[],
    options: FilterOptions,
    limit: number,
): Element[] {
    const [plain, filtered] = groupSelectors(selector);

    const results: Element[][] = filtered.map((sel) =>
        findFilterElements(root, sel, options, true, limit),
    );

    // Plain selectors can be queried in a single go
    if (plain.length > 0) {
        results.push(findElements(root, plain, options, limit));
    }

    if (results.length === 0) {
        return [];
    }

    // If there was only a single selector, use its result; otherwise sort, filtering for duplicates
    const result =
        results.length === 1 ? results[0] : DomUtils.uniqueSort(results.flat());

    // Positional groups can find more than `limit` elements; keep as many as `DomUtils.find` would.
    if (result.length > limit) result.length = Math.max(Math.ceil(limit), 0);
    return result;
}

/**
 *
 * @param root - Element(s) to search from.
 * @param selector - Selector to look for.
 * @param options - Options for querying.
 * @param shouldQueryForSelector - Search below `root` for the part before the first positional, instead of filtering `root` by it.
 * @param totalLimit - Overall cap on the number of collected results.
 * @returns The matching elements.
 */
function findFilterElements(
    root: AnyNode | AnyNode[],
    selector: Selector[],
    options: FilterOptions,
    shouldQueryForSelector: boolean,
    totalLimit: number,
): Element[] {
    let lastTraversalIndex = selector.length - 1;
    while (
        lastTraversalIndex >= 0 &&
        !isTraversal(selector[lastTraversalIndex])
    ) {
        lastTraversalIndex--;
    }

    // What `:scope` matches, unless the caller sets a context.
    let scope = root;

    for (let start = 0; ;) {
        let filterIndex = start;
        while (
            filterIndex < selector.length &&
            !isFilter(selector[filterIndex])
        ) {
            filterIndex++;
        }

        const sub = selector.slice(start, filterIndex);

        if (start > 0 && sub.length > 0 && isTraversal(sub[0])) {
            // Avoid a traversal-first selector error.
            sub.unshift(UNIVERSAL_SELECTOR);
        }

        const positional = selector[filterIndex] as CheerioSelector | undefined;
        // If we are at the end of the selector, we can limit the number of elements to retrieve.
        const partLimit =
            selector.length - 1 === filterIndex
                ? totalLimit
                : Number.POSITIVE_INFINITY;

        const position =
            // eslint-disable-next-line unicorn/prefer-number-coercion -- Preserve integer-prefix parsing of selector arguments.
            Number.parseInt(positional?.data ?? "", 10);

        /*
         * Set the number of elements to retrieve.
         * Eg. for :first, we only have to get a single element.
         */
        const limit = positional
            ? getLimit(positional.name, position, partLimit)
            : totalLimit;

        if (positional && limit === 0) return [];

        // Parts after a positional are searched for when they have a traversal.
        const traversal = start > 0 ? sub.find(isTraversal) : undefined;
        const shouldSearch =
            start > 0 ? traversal !== undefined : shouldQueryForSelector;
        if (
            traversal?.type === SelectorType.Sibling ||
            traversal?.type === SelectorType.Adjacent
        ) {
            // If we have a sibling traversal, we need to also look at the siblings.
            root = appendNextSiblings(root);
            // `removeSubsets` edits the list, so it gets a copy.
            scope = DomUtils.removeSubsets([...root]);
        }
        // As in jQuery, a search that starts with a positional looks at all elements: `:last` is `*:last`.
        if (shouldSearch && sub.length === 0) sub.push(UNIVERSAL_SELECTOR);
        // Without a search, `root` is a list. Filtering stops at the limit of a positional; the part after the last positional is filtered in full.
        let elements: Element[];
        if (sub.length === 0) {
            const nodes = root as AnyNode[];
            if (positional?.name === "first") {
                const first = nodes.find(
                    (node, index): node is Element =>
                        // Skip holes, like `filter`.
                        index in nodes && isTag(node),
                );
                elements = first ? [first] : [];
            } else {
                elements = nodes.filter(isTag);
            }
        } else {
            elements = shouldSearch
                ? findElements(root, [sub], options, limit, scope)
                : filterElements(root, [sub], options, positional && limit);
        }

        if (!positional) return elements;

        const result = filterByPosition(
            positional.name,
            elements.slice(0, limit),
            positional.data,
            position,
            options,
            partLimit,
            start > 0,
        );

        if (result.length === 0 || selector.length === filterIndex + 1) {
            return result;
        }

        start = filterIndex + 1;
        root = result;
        scope = result;

        if (lastTraversalIndex > filterIndex) {
            const origins = new Set(result);
            options = {
                ...options,
                // Avoid absolutizing the selector
                relativeSelector: false,
                /*
                 * Add a custom root func, so traversals start from the filtered
                 * elements only, not from siblings added to the context.
                 */
                rootFunc: (element: Element) => origins.has(element),
            };
        } else if (options.rootFunc && options.rootFunc !== boolbase.trueFunc) {
            options = { ...options, rootFunc: boolbase.trueFunc };
        }
    }
}

type CompiledQuery = ReturnType<typeof compileToken<AnyNode, Element>>;

function findElements(
    root: AnyNode | AnyNode[],
    sel: Selector[][],
    options: Options,
    limit: number,
    scope = root,
): Element[] {
    const isMatch = compileToken<AnyNode, Element>(sel, options, scope);

    return find(root, isMatch, options, limit);
}

function find(
    root: AnyNode | AnyNode[],
    isMatch: CompiledQuery,
    options: Options,
    limit = Number.POSITIVE_INFINITY,
): Element[] {
    const nodes = isMatch.shouldTestNextSiblings
        ? appendNextSiblings(root)
        : root;
    // `prepareContext` drops roots inside other roots, which may be in a template.
    const given = Array.isArray(nodes) ? nodes : [];
    // It edits the list, so it gets a copy.
    const roots = prepareContext<AnyNode, Element>(
        Array.isArray(nodes) ? [...nodes] : nodes,
        adapter,
    );
    return findAll(roots, given, isMatch, options.xmlMode, limit, root);
}

/**
 * Get each passed node, followed by its next siblings, visiting each
 * sibling once.
 * @param root - Node(s) to add the next siblings of.
 * @returns The nodes, each followed by its next siblings.
 */
function appendNextSiblings(root: AnyNode | AnyNode[]): AnyNode[] {
    const nodes = Array.isArray(root) ? root : [root];
    const result: AnyNode[] = [];
    const seen = nodes.length > 1 ? new Set<AnyNode>() : undefined;

    for (const node of nodes) {
        // Stop at a node whose next siblings were already added.
        for (
            let sibling: AnyNode | null = node;
            sibling && !seen?.has(sibling);
            sibling = sibling.next
        ) {
            seen?.add(sibling);
            if (sibling === node || isTag(sibling)) {
                result.push(sibling);
            }
        }
    }

    return result;
}

function filterElements(
    elements: AnyNode | AnyNode[],
    sel: Selector[][],
    options: Options,
    limit = Number.POSITIVE_INFINITY,
): Element[] {
    const els = (Array.isArray(elements) ? elements : [elements]).filter(isTag);

    if (els.length === 0) return els;

    const query = compileToken<AnyNode, Element>(sel, options);
    return query === boolbase.trueFunc
        ? els
        : (DomUtils.filter(
              (node) => query(node as Element),
              els,
              false,
              limit,
          ) as Element[]);
}
