import * as boolbase from "boolbase";
import {
    type Options as CSSSelectOptions,
    _compileUnsafe as compileToken,
    prepareContext,
} from "css-select";
import { isTraversal, parse, type Selector, SelectorType } from "css-what";
import { type AnyNode, type Document, type Element, isTag } from "domhandler";
import * as DomUtils from "domutils";

import {
    anchor,
    getDocumentRoot,
    getDocumentRoots,
    groupSelectors,
    hasScope,
    isSibling,
    link,
    merge,
    UNIVERSAL_SELECTOR,
} from "./helpers.js";
import {
    type CheerioSelector,
    type Filter,
    getLimit,
    isFilter,
} from "./positionals.js";

const adapter = { ...DomUtils, isTag };

const SCOPE_PSEUDO: Selector = {
    type: SelectorType.Pseudo,
    name: "scope",
    data: null,
};
/** Matches every element. Its `:scope` keeps css-select from adding one to the selector. */
const ANY_WITH_SCOPE = ":is(:scope, :not(:scope))";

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
                /*
                 * If we haven't found anything before the last selector,
                 * just return what we found now.
                 */
                if (index === filteredSelectors.length - 1) {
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
         * Get root node, run selector with the scope
         * set to all of our nodes. An empty list has no document; searching
         * it runs the selector as usual. A positional `:not()` after another
         * positional filters the nodes by the part before its own positional
         * instead, in their order.
         */
        const root = options.shouldScopeToElements
            ? elements
            : (options.root ??
              (elements.length > 0 ? getDocumentRoot(elements[0]) : elements));
        const internalOptions = {
            ...options,
            context: elements,
            relativeSelector: false,
        };
        selector.push(SCOPE_PSEUDO);
        return findFilterElements(
            root,
            selector,
            internalOptions,
            !options.shouldScopeToElements,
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

/**
 * Select the elements matching `selector` inside those matching `context`,
 * like jQuery's `$(selector, context)`, where either string can be a selector
 * list. Unless one of them is, this is `select()` with the two strings joined
 * by a space. A context part can end in a combinator (`#a >`), and a selector
 * part can start with one (`+ ul`). Positional pseudos such as `:first` count
 * once over the whole result, not per context element or part. `:scope` is
 * `options.context`, else the roots, as in `select()`.
 * @param selector Selector used to match elements.
 * @param context Selector for the elements to search in.
 * @param root Root node or node list to search from.
 * @param options Options that control this operation.
 */
export function selectInContext(
    selector: string,
    context: string,
    root: AnyNode | AnyNode[],
    options: Options = {},
): Element[] {
    const [selectorGroups, contextGroups] = [selector, context].map((text) => {
        try {
            return parse(text);
        } catch (error) {
            // A selector of only comments doesn't parse, but with ` *` it reads `*`.
            try {
                if (parse(`${text} *`).flat().length === 1) return [];
            } catch {
                // Not blank: report the error for the caller's selector.
            }
            throw error;
        }
    });

    if (
        contextGroups.length === 0 ||
        (contextGroups.length < 2 && selectorGroups.length < 2)
    ) {
        return select(`${context} ${selector}`, root, options);
    }

    // A context part ends in a combinator, by default the descendant one.
    const types = contextGroups.map((group) => {
        const last = group[group.length - 1];
        if (!isTraversal(last)) return SelectorType.Descendant;
        group.pop();
        // A bare combinator (`>`) starts at the scope. Without relative selectors it stays, to be rejected.
        if (group.length === 0) {
            group.push(
                options.relativeSelector === false ? last : SCOPE_PSEUDO,
            );
        }
        return last.type;
    });
    // The roots in document order.
    const nodes = Array.isArray(root) ? DomUtils.uniqueSort(root) : root;

    // One plain context part is joined to each selector part, with copies of its sub-selectors: css-select rewrites `:has()` arguments in place.
    if (
        contextGroups.length === 1 &&
        !contextGroups[0].some((token) => isFilter(token))
    ) {
        return selectParsed(
            selectorGroups.map((group) => {
                const part = contextGroups[0].map((token) =>
                    "data" in token && Array.isArray(token.data)
                        ? structuredClone(token)
                        : token,
                );
                return link(part, types[0], group);
            }),
            nodes,
            options,
        );
    }

    const hasLeadingSibling = selectorGroups.some(([leading]) =>
        isSibling(leading.type),
    );
    const scoped = { ...options, context: options.context ?? root };
    // A copy, as css-select may read own properties only and ours are added.
    const pseudos: NonNullable<Options["pseudos"]> = { ...options.pseudos };
    // Each context part searches where its joined selector would: a plain one the roots, with their next siblings after `:scope +`, a positional one from its matches.
    const regions = contextGroups.map(([first, ...rest], index) => {
        if ([first, ...rest].some((token) => isFilter(token)))
            return "positional";
        const isScopeSibling =
            first.type === SelectorType.Pseudo && first.name === "scope"
                ? isSibling(rest.length > 0 ? rest[0].type : types[index]) ||
                  (rest.length === 0 && hasLeadingSibling)
                : isSibling(first.type);
        return isScopeSibling ? "siblings" : "roots";
    });
    // Plain parts match anywhere in the document, as in the joined selector, unless css-select adds `:scope`.
    const tops = getDocumentRoots([nodes].flat());
    // Find each context part once, plain ones in the document and positional ones from the roots, those with the same combinator together. For selector parts with their own `:scope`, plain ones are found without an added one, too.
    const [unscoped, plain, siblings, positional] = (
        ["unscoped", "roots", "siblings", "positional"] as const
    ).map((region) =>
        types
            .filter((type, index) => types.indexOf(type) === index)
            .flatMap((type) => {
                const groups = contextGroups.filter(
                    (_group, index) =>
                        types[index] === type &&
                        regions[index] ===
                            (region === "unscoped" ? "roots" : region),
                );
                if (
                    groups.length === 0 ||
                    (region === "unscoped" && !selectorGroups.some(hasScope))
                ) {
                    return [];
                }
                const members =
                    region === "positional"
                        ? selectParsed(groups, nodes, options)
                        : selectParsed(
                              region === "unscoped"
                                  ? groups.map((group) => [
                                        ...structuredClone(group),
                                        ...parse(ANY_WITH_SCOPE)[0],
                                    ])
                                  : groups,
                              tops,
                              scoped,
                          );
                const set = new Set<AnyNode>(members);
                // Parsed pseudo-class names are lowercase, so selectors can't refer to this one.
                const name = `Context ${region} ${type}`;
                pseudos[name] = (element: Element) => set.has(element);
                const pseudo: Selector = {
                    type: SelectorType.Pseudo,
                    name,
                    data: null,
                };
                return [{ type, members, pseudo }];
            }),
    );
    // Positional parts search from their matches, which can lie outside the roots (`:first + ul`).
    const reached = DomUtils.uniqueSort(
        positional.flatMap(({ type, members }) =>
            isSibling(type) || hasLeadingSibling
                ? appendNextSiblings(members)
                : members,
        ),
    );
    const searchOptions = {
        ...scoped,
        pseudos,
        rootFunc: boolbase.trueFunc,
        relativeSelector: false,
    };
    const kinds = (
        [
            [plain, nodes, false],
            [
                siblings,
                siblings.length > 0 ? appendNextSiblings(nodes) : nodes,
                false,
            ],
            [positional, reached, true],
        ] as const
    ).filter(([anchors]) => anchors.length > 0);
    // The matches of `groups` for each kind. After a positional part, a positional `:not()` counts over the elements found.
    const search = (groups: Selector[][]) =>
        kinds.map(([anchors, region, shouldScopeToElements]) =>
            selectParsed(
                groups.map((group) =>
                    anchor(
                        anchors === plain && hasScope(group)
                            ? unscoped
                            : anchors,
                        group,
                    ),
                ),
                region,
                { ...searchOptions, shouldScopeToElements },
            ),
        );

    // With several kinds, a selector part is found up to its first positional, which then counts over the matches of all.
    const [plainGroups, positionalGroups] =
        kinds.length > 1
            ? groupSelectors(selectorGroups)
            : [selectorGroups, []];
    const results = [
        ...search(plainGroups),
        ...positionalGroups.map((group) => {
            const index = group.findIndex((token) => isFilter(token));
            const before = group.slice(0, index);
            if (before.length === 0 || isTraversal(before[before.length - 1])) {
                before.push(UNIVERSAL_SELECTOR);
            }
            const found = search([before]);
            return findFilterElements(
                merge(found),
                group.slice(index),
                {
                    ...searchOptions,
                    shouldScopeToElements: found.some(
                        (list, kind) => kinds[kind][2] && list.length > 0,
                    ),
                },
                false,
                Number.POSITIVE_INFINITY,
            );
        }),
    ];
    return merge(results);
}

function selectParsed(
    selectors: Selector[][],
    root: AnyNode | AnyNode[],
    options: FilterOptions,
    limit = Number.POSITIVE_INFINITY,
): Element[] {
    const [plain, filtered] = groupSelectors(selectors);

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
        /*
         * Skip `findElements` call if our selector starts with a positional
         * pseudo. Filtering stops at the limit of a positional; the part after
         * the last positional is filtered in full.
         */
        let elements: Element[];
        if (sub.length === 0) {
            const nodes = Array.isArray(root)
                ? root
                : DomUtils.getChildren(root);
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

            if (isSibling(selector[next].type)) {
                // If we have a sibling traversal, we need to also look at the siblings.
                root = DomUtils.removeSubsets(
                    appendNextSiblings(result),
                ) as Element[];
            }

            options = {
                ...options,
                // Avoid absolutizing the selector
                relativeSelector: false,
                /*
                 * Add a custom root func, so traversals start from the filtered
                 * elements only, not from siblings added to the context.
                 */
                rootFunc: (element: Element) => result.includes(element),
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
): Element[] {
    const isMatch = compileToken<AnyNode, Element>(sel, options, root);

    return find(root, isMatch, limit);
}

function find(
    root: AnyNode | AnyNode[],
    isMatch: CompiledQuery,
    limit = Number.POSITIVE_INFINITY,
): Element[] {
    // A copy: `prepareContext` drops nested roots from the list it gets.
    const elements = prepareContext<AnyNode, Element>(
        isMatch.shouldTestNextSiblings
            ? appendNextSiblings(root)
            : Array.isArray(root)
              ? [...root]
              : root,
        adapter,
    );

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
