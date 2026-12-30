import * as boolbase from "boolbase";
import {
    type Options as CSSSelectOptions,
    _compileUnsafe as compileToken,
    prepareContext,
} from "css-select";
import { isTraversal, parse, type Selector, SelectorType } from "css-what";
import { type AnyNode, type Document, type Element, isTag } from "domhandler";
import * as DomUtils from "domutils";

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
const DESCENDANT_COMBINATOR: Selector = { type: SelectorType.Descendant };

/**
 * Options for cheerio-select queries.
 */
export interface Options extends CSSSelectOptions<AnyNode, Element> {
    /** Optional reference to the root of the document. If not set, this will be computed when needed. */
    root?: Document;
}

/**
 * Options for a positional `:not` after the first positional.
 */
interface FilterOptions extends Options {
    /**
     * Match the part of a traversal argument before its first positional
     * against the elements being filtered, in their order, as jQuery does.
     */
    shouldScopeToElements?: boolean | undefined;
}

interface InternalOptions extends FilterOptions {
    /**
     * Results of the `:has()` filters of the current query, by their argument.
     * Without them, a nested `:has()` would be evaluated again for every
     * ancestor of an element, at every level.
     */
    hasResults?: Map<Selector[][], Map<Element, boolean>>;

    /**
     * Search like the `:has()` of css-select: below the element, and not inside
     * of a `<template>`, unless in XML mode.
     */
    isHasSearch?: boolean;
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

    const [plain, filtered] = groupSelectors(parse(selector));

    return (
        (plain.length > 0 && elements.some(compileToken(plain, options))) ||
        filtered.some(
            (sel) => filterBySelector(sel, elements, options).length > 0,
        )
    );
}

function filterByPosition(
    filter: Filter,
    elements: Element[],
    data: Selector[][] | string | null,
    position: number,
    options: InternalOptions,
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
                    isHasSearch: false,
                    shouldScopeToElements:
                        shouldScopeToElements || options.shouldScopeToElements,
                }),
            );

            return elements.filter((element) => !filtered.has(element));
        }
        case "has": {
            const selector = data as Selector[][];
            const hasResults: InternalOptions["hasResults"] =
                options.hasResults ?? new Map();
            const results =
                hasResults.get(selector) ?? new Map<Element, boolean>();
            hasResults.set(selector, results);

            const scopedSelector = selector.map((tokens) =>
                scopeSelector(tokens),
            );

            const found: Element[] = [];
            for (const element of elements) {
                if (found.length >= partLimit) break;

                let isMatch = results.get(element);
                if (isMatch === undefined) {
                    // Relative to the element, not to an enclosing traversal or `:not()`.
                    const elementOptions: InternalOptions = {
                        ...options,
                        context: element,
                        // Already done by `scopeSelector`
                        relativeSelector: false,
                        rootFunc: boolbase.trueFunc,
                        shouldScopeToElements: false,
                        hasResults,
                        isHasSearch: true,
                    };
                    isMatch =
                        selectParsed(scopedSelector, element, elementOptions, 1)
                            .length > 0;
                    results.set(element, isMatch);
                }

                if (isMatch) found.push(element);
            }
            return found;
        }
    }
}

/**
 * Make a selector in the argument of a `:has()` relative to the element, with an
 * explicit `:scope`. `css-select` only adds one for elements with a parent
 * element; other elements could match the start of the argument themselves.
 * @param selector Selector to make relative.
 */
function scopeSelector(selector: Selector[]): Selector[] {
    if (isTraversal(selector[0])) return [SCOPE_PSEUDO, ...selector];

    /*
     * Only descendants of the element are searched, so the first part of the
     * selector has to be scoped only if a traversal follows it.
     */
    return isFilter(selector[0]) ||
        !selector.some(isTraversal) ||
        selector.some(
            (token) =>
                token.type === SelectorType.Pseudo && token.name === "scope",
        )
        ? selector
        : [SCOPE_PSEUDO, DESCENDANT_COMBINATOR, ...selector];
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
    return filterParsed(parse(selector), elements, options);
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
    options: InternalOptions,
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
            // Copied, as an enclosing `:has` uses the selector once per element.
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

    return selectParsed(parse(selector), root, options, limit);
}

function selectParsed(
    selector: Selector[][],
    root: AnyNode | AnyNode[],
    options: Options,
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

/**
 * Copy selectors, including the ones in their arguments.
 * @param selectors Selectors to copy.
 */
function copySelectors(selectors: Selector[][]): Selector[][] {
    return selectors.map((selector) =>
        selector.map((token) =>
            "data" in token && Array.isArray(token.data)
                ? ({ ...token, data: copySelectors(token.data) } as Selector)
                : token,
        ),
    );
}

/**
 * Compile selectors with css-select.
 * @param selectors Selectors to compile.
 * @param options Options for querying.
 * @param root Element(s) to search from.
 */
function compile(
    selectors: Selector[][],
    options: InternalOptions,
    root?: AnyNode | AnyNode[],
): CompiledQuery {
    return compileToken<AnyNode, Element>(
        /*
         * `css-select` adds `:scope` to the selectors it compiles. The argument
         * of a `:has()` is compiled once per element, and has to stay the same.
         */
        options.hasResults ? copySelectors(selectors) : selectors,
        options,
        root,
    );
}

function findElements(
    root: AnyNode | AnyNode[],
    sel: Selector[][],
    options: InternalOptions,
    limit: number,
): Element[] {
    const isMatch = compile(sel, options, root);

    return options.isHasSearch
        ? findForHas(root, isMatch, limit, options.xmlMode)
        : find(root, isMatch, limit);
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
 * Find elements for a `:has()`, where `css-select` would look for them.
 * @param root Element of the `:has()`, or the elements matched by a positional in its argument.
 * @param isMatch Function to test elements with.
 * @param limit Maximum number of elements to find.
 * @param isXml Whether to look inside of `<template>` elements.
 */
function findForHas(
    root: AnyNode | AnyNode[],
    isMatch: CompiledQuery,
    limit: number,
    isXml = false,
): Element[] {
    let nodes = root;
    if (Array.isArray(root)) {
        // `prepareContext` removes nested nodes from the list it is given.
        nodes = [...root];
    } else if (isMatch.shouldTestNextSiblings) {
        // The element itself is not searched, only what is below and after it.
        nodes = [
            ...DomUtils.getChildren(root),
            ...appendNextSiblings(root).slice(1),
        ];
    }

    // Templates and the nodes inside of them, whose parents are visited first.
    const skipped = new Set<AnyNode | null>();

    return DomUtils.find(
        (node: AnyNode) => {
            if (skipped.has(node.parent)) {
                skipped.add(node);
                return false;
            }
            if (!isTag(node)) return false;
            if (!isXml && node.name === "template") skipped.add(node);
            return isMatch(node);
        },
        prepareContext<AnyNode, Element>(nodes, adapter),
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

    const query = compile(sel, options);
    return query === boolbase.trueFunc
        ? els
        : (DomUtils.filter(
              (node) => query(node as Element),
              els,
              false,
              limit,
          ) as Element[]);
}
