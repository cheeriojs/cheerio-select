import {
    isTraversal,
    type PseudoSelector,
    type Selector,
    SelectorType,
} from "css-what";
import type { Element } from "domhandler";

import type { Options } from "./index.js";
import { isFilter } from "./positionals.js";

/** The `:scope` selector. */
export const SCOPE_PSEUDO: Selector = {
    data: null,
    name: "scope",
    type: SelectorType.Pseudo,
};
const DESCENDANT_COMBINATOR: Selector = { type: SelectorType.Descendant };

/** Checks whether a search from an element finds something. */
type HasMatch = (
    selectors: Selector[][],
    element: Element,
    options: Options,
) => boolean;

/**
 * Prepare the `:has()` pseudos with a positional in their argument for
 * `css-select`, which doesn't know positionals.
 * @param selectors - Parsed selectors. They are changed in place.
 * @param options - Options for the query.
 * @param hasMatch - Function to search from an element with.
 * @returns The options to use the selectors with.
 */
export function bindHas(
    selectors: Selector[][],
    options: Options,
    hasMatch: HasMatch,
): Options {
    // Every pseudo with selectors in it. Those selectors are looked at in turn.
    const nested: PseudoSelector[] = [];
    let list: Selector[][] | undefined = selectors;
    for (let index = 0; list; index++) {
        for (const selector of list) {
            for (const token of selector) {
                if (
                    token.type === SelectorType.Pseudo &&
                    Array.isArray(token.data)
                ) {
                    nested.push(token);
                }
            }
        }
        list = nested[index]?.data as Selector[][] | undefined;
    }

    // The caller can have a bare `:has`. No parsed name is in upper case.
    const { pseudos } = options;
    const name = pseudos && "has" in pseudos ? "HAS" : "has";
    const tests: ((element: Element) => boolean)[] = [];
    for (const token of nested) {
        const argument = token.data as Selector[][];
        if (
            token.name !== "has" ||
            !argument.some((selector) => selector.some((t) => isFilter(t)))
        ) {
            continue;
        }

        token.name = name;
        // `css-select` passes a string on to a custom pseudo.
        token.data = String(tests.length);
        if (tests.length === 0) {
            function isMatch(element: Element, index?: string | null): boolean {
                return tests[Number(index)](element);
            }
            options = {
                ...options,
                pseudos: {
                    ...pseudos,
                    HAS: isMatch,
                    has: pseudos?.["has"] ?? isMatch,
                },
            };
        }
        tests.push(createTest(argument, options, hasMatch));
    }

    return options;
}

/**
 * Create a function that tests whether an element matches a `:has()`.
 * @param argument - Argument of the `:has()`.
 * @param options - Options for the query.
 * @param hasMatch - Function to search from an element with.
 * @returns The test, which remembers its answers.
 */
function createTest(
    argument: Selector[][],
    options: Options,
    hasMatch: HasMatch,
): (element: Element) => boolean {
    // Only with a combinator can the element or what is around it be part of a match.
    const selectors = argument.some((selector) => selector.some(isTraversal))
        ? argument.map(addScope)
        : argument;
    // These answers belong to this query.
    const results = new Map<Element, boolean>();

    return (element) => {
        let isMatch = results.get(element);
        if (isMatch === undefined) {
            isMatch = hasMatch(selectors, element, options);
            results.set(element, isMatch);
        }
        return isMatch;
    };
}

function addScope(selector: Selector[]): Selector[] {
    if (isTraversal(selector[0])) return [SCOPE_PSEUDO, ...selector];
    return selector.some(isScope)
        ? selector
        : [SCOPE_PSEUDO, DESCENDANT_COMBINATOR, ...selector];
}

function isScope(token: Selector): boolean {
    return token.type === SelectorType.Pseudo && token.name === "scope";
}
