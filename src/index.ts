import * as boolbase from "boolbase";
import {
    type Options as CSSSelectOptions,
    _compileUnsafe as compileToken,
    prepareContext,
} from "css-select";
import { isTraversal, parse, type Selector, SelectorType } from "css-what";
import { type AnyNode, type Document, type Element, isTag } from "domhandler";
import * as DomUtils from "domutils";

import { bindHas } from "./has.js";
import { getDocumentRoot, groupSelectors } from "./helpers.js";
import {
    type CheerioSelector,
    type Filter,
    getLimit,
    isFilter,
} from "./positionals.js";

const adapter = { ...DomUtils, isTag };

const UNIVERSAL_SELECTOR: Selector = {
    type: SelectorType.Universal,
    namespace: null,
};
const SCOPE_PSEUDO: Selector = {
    type: SelectorType.Pseudo,
    name: "scope",
    data: null,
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

    /**
     * Skip the contents of templates in searches, as the `:has()` of css-select
     * does.
     */
    shouldSkipTemplates?: boolean;
}

/**
 * Check whether an element matches a selector.
 * @param element Element to evaluate.
 * @param selector Selector used to match elements.
 * @param options Options that control this operation.
 */
// eslint-disable-next-line unicorn/consistent-boolean-name -- Preserve the existing exported function name.
export function is(
    element: Element,
    selector: string | ((element: Element) => boolean),
    options: Options = {},
): boolean {
    return some([element], selector, options);
}

/**
 * Check whether at least one element in a list matches a selector.
 * @param elements Elements to evaluate.
 * @param selector Selector used to match elements.
 * @param options Options that control this operation.
 */
// eslint-disable-next-line unicorn/consistent-boolean-name -- Preserve the existing exported function name.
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
    filter: Filter,
    elements: Element[],
    data: Selector[][] | string | null,
    position: number,
    options: FilterOptions,
    partLimit: number,
    shouldScopeToElements: boolean,
): Element[] {
    switch (filter) {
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
            return elements.length > 0
                ? [elements[elements.length - 1]]
                : elements;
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
 * @param selector Selector used to match elements.
 * @param elements Elements to evaluate.
 * @param options Options that control this operation.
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
 * @param selector Selector to filter by.
 * @param elements Elements to filter.
 * @param options Options for selector.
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
            } else {
                // Without matches before the last selector, return what it found.
                if (index === filteredSelectors.length - 1) {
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
                }

                found = new Set(filtered);
            }
        }
    }

    return found === undefined
        ? []
        : ((found.size === elements.length
              ? elements
              : // Filter elements to preserve order
                elements.filter((element) =>
                    (found as Set<AnyNode>).has(element),
                )) as Element[]);
}

function filterBySelector(
    selector: Selector[],
    elements: AnyNode[],
    options: FilterOptions,
) {
    if (selector.some(isTraversal)) {
        /*
         * Get root node, run selector with the scope set to all of our nodes.
         * An empty list has no document; searching it runs the selector as
         * usual. As in jQuery, a selector that starts with a positional, and a
         * positional `:not()` after another positional, filter the nodes by
         * the part before that positional instead, in their order.
         */
        const isScoped = isFilter(selector[0]) || options.shouldScopeToElements;
        const root = isScoped
            ? elements
            : (options.root ??
              (elements.length > 0 ? getDocumentRoot(elements[0]) : elements));
        const internalOptions = {
            ...options,
            context: elements,
            relativeSelector: false,
        };
        return findFilterElements(
            root,
            // A copy, as the selector can be used again.
            [...selector, SCOPE_PSEUDO],
            internalOptions,
            !isScoped,
            elements.length,
        );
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
 * @param selector Selector used to match elements.
 * @param root Root node or node list to search from.
 * @param options Options that control this operation.
 * @param limit Maximum number of results to return.
 */
export function select(
    selector: string | ((element: Element) => boolean),
    root: AnyNode | AnyNode[],
    options: Options = {},
    limit = Number.POSITIVE_INFINITY,
): Element[] {
    if (typeof selector === "function") {
        return find(root, selector, limit);
    }

    const parsed = parse(selector);
    const queryOptions = bindHas(parsed, options, hasMatch);
    return selectParsed(parsed, root, queryOptions, limit);
}

/**
 * Check whether the argument of a `:has()` matches something.
 * @param argument Selectors to search for.
 * @param element Element to search from.
 * @param options Options for the query.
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
        shouldSkipTemplates: !options.xmlMode,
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
 * @param root Element(s) to search from.
 * @param selector Selector to look for.
 * @param options Options for querying.
 * @param shouldQueryForSelector Search below `root` for the part before the first positional, instead of filtering `root` by it.
 * @param totalLimit Overall cap on the number of collected results.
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

    for (let start = 0; ; ) {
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

        const filter = selector[filterIndex] as CheerioSelector | undefined;
        // If we are at the end of the selector, we can limit the number of elements to retrieve.
        const partLimit =
            selector.length - 1 === filterIndex
                ? totalLimit
                : Number.POSITIVE_INFINITY;

        const position =
            // eslint-disable-next-line unicorn/prefer-number-coercion -- Preserve integer-prefix parsing of selector arguments.
            filter?.data ? Number.parseInt(filter.data, 10) : Number.NaN;

        /*
         * Set the number of elements to retrieve.
         * Eg. for :first, we only have to get a single element.
         */
        const limit = filter
            ? getLimit(filter.name, position, partLimit)
            : totalLimit;

        if (filter && limit === 0) return [];

        // Parts after a positional are searched for when they have a traversal.
        const shouldSearch =
            start > 0 ? sub.some(isTraversal) : shouldQueryForSelector;
        // As in jQuery, a search that starts with a positional looks at all elements: `:last` is `*:last`.
        if (shouldSearch && sub.length === 0) sub.push(UNIVERSAL_SELECTOR);
        // Without a search, `root` is a list. Filtering stops at the limit of a positional; the part after the last positional is filtered in full.
        let elements: Element[];
        if (sub.length === 0) {
            const nodes = root as AnyNode[];
            if (filter?.name === "first") {
                const first = nodes.find(
                    (node, index): node is Element =>
                        // eslint-disable-next-line unicorn/no-computed-property-existence-check -- Skip holes, like `filter`.
                        index in nodes && isTag(node),
                );
                elements = first ? [first] : [];
            } else {
                elements = nodes.filter(isTag);
            }
        } else {
            elements = shouldSearch
                ? findElements(root, [sub], options, limit)
                : filterElements(root, [sub], options, filter && limit);
        }

        if (!filter) return elements;

        const result = filterByPosition(
            filter.name,
            elements.slice(0, limit),
            filter.data,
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

        if (lastTraversalIndex > filterIndex) {
            let next = start;
            while (!(isTraversal(selector[next]) || isFilter(selector[next]))) {
                next++;
            }

            const { type } = selector[next];
            if (
                type === SelectorType.Sibling ||
                type === SelectorType.Adjacent
            ) {
                // If we have a sibling traversal, we need to also look at the siblings.
                root = DomUtils.removeSubsets(
                    appendNextSiblings(result),
                ) as Element[];
            }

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
    options: FilterOptions,
    limit: number,
): Element[] {
    const isMatch = compileToken<AnyNode, Element>(sel, options, root);

    return find(
        root,
        options.shouldSkipTemplates
            ? skipTemplates(isMatch, options.context)
            : isMatch,
        limit,
    );
}

/**
 * Don't match elements inside of templates.
 * @param isMatch Function to test elements with, in document order.
 * @param scope Element of the `:has()`. It can be a template itself.
 */
function skipTemplates(
    isMatch: CompiledQuery,
    scope: Options["context"],
): CompiledQuery {
    // Templates and the elements in them.
    const skipped = new Set<AnyNode | null>();
    const query: CompiledQuery = (element) => {
        const { parent } = element;
        // With parse5, a document lies between a template and its contents.
        const isInTemplate =
            skipped.has(parent) || skipped.has(parent?.parent ?? null);
        if (
            isInTemplate ||
            (element.name === "template" && element !== scope)
        ) {
            skipped.add(element);
        }
        return !isInTemplate && isMatch(element);
    };
    if (isMatch.shouldTestNextSiblings) query.shouldTestNextSiblings = true;
    return query;
}

function find(
    root: AnyNode | AnyNode[],
    isMatch: CompiledQuery,
    limit = Number.POSITIVE_INFINITY,
): Element[] {
    // `prepareContext` removes nested roots from a list in place, so pass a copy.
    const nodes = isMatch.shouldTestNextSiblings
        ? appendNextSiblings(root)
        : Array.isArray(root)
          ? [...root]
          : root;
    const elements = prepareContext<AnyNode, Element>(nodes, adapter);

    return DomUtils.find(
        (node: AnyNode) => isTag(node) && isMatch(node),
        elements,
        true,
        limit,
    ) as Element[];
}

/**
 * Get each passed node, followed by its next siblings, visiting each
 * sibling once.
 * @param root Node(s) to add the next siblings of.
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
