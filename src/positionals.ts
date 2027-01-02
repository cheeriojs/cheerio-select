import { type PseudoSelector, type Selector, SelectorType } from "css-what";

/**
 * Positional pseudo filters supported by cheerio-select.
 */
export type Filter =
    | "first"
    | "last"
    | "eq"
    | "nth"
    | "gt"
    | "lt"
    | "even"
    | "odd"
    | "not";

/**
 * Set of positional filter names.
 */
const filterNames: Set<string> = new Set<Filter>([
    "first",
    "last",
    "eq",
    "gt",
    "nth",
    "lt",
    "even",
    "odd",
]);

/**
 * Pseudo selector with positional filter semantics.
 */
export interface CheerioSelector extends PseudoSelector {
    name: Filter;
    data: string | null;
}

/**
 * Check whether a selector token is a positional filter.
 * @param s - Selector token to inspect.
 * @param depth - Number of `:not` selectors enclosing `s`.
 * @returns Whether `s` is a positional filter or a `:not` containing one.
 */
export function isFilter(s: Selector, depth = 0): s is CheerioSelector {
    if (s.type !== SelectorType.Pseudo) return false;
    if (filterNames.has(s.name)) return true;
    if (s.name !== "not" || !Array.isArray(s.data)) return false;
    if (depth >= 128) throw new Error("Selector nesting is too deep");

    // Check every token, as evaluating the filter recurses into all of them.
    let hasFilter = false;
    for (const selector of s.data) {
        for (const token of selector) {
            if (isFilter(token, depth + 1)) hasFilter = true;
        }
    }
    return hasFilter;
}

/**
 * Read the integer prefix of a positional argument, or `NaN` without one.
 * @param data - Argument of the positional filter.
 * @returns The parsed integer.
 */
export function parsePosition(data?: string | null): number {
    // eslint-disable-next-line unicorn/prefer-number-coercion -- Preserve integer-prefix parsing of selector arguments.
    return Number.parseInt(data ?? "", 10);
}

/**
 * Calculate the maximum number of elements needed for a positional filter.
 * @param filter - Positional filter name to evaluate.
 * @param parsedNumber - Integer prefix of the filter argument, or `NaN`.
 * @param partLimit - Maximum number of elements needed for this selector segment.
 * @returns The number of elements the filter needs.
 */
export function getLimit(
    filter: Filter,
    parsedNumber: number,
    partLimit: number,
): number {
    switch (filter) {
        case "first": {
            return 1;
        }
        case "nth":
        case "eq": {
            return Number.isFinite(parsedNumber)
                ? parsedNumber >= 0
                    ? parsedNumber + 1
                    : Number.POSITIVE_INFINITY
                : 0;
        }
        case "lt": {
            return Number.isFinite(parsedNumber)
                ? parsedNumber >= 0
                    ? Math.min(parsedNumber, partLimit)
                    : Number.POSITIVE_INFINITY
                : 0;
        }
        case "gt": {
            return Number.isFinite(parsedNumber) ? Number.POSITIVE_INFINITY : 0;
        }
        case "odd": {
            return 2 * partLimit;
        }
        case "even": {
            return 2 * partLimit - 1;
        }
        case "last":
        case "not": {
            return Number.POSITIVE_INFINITY;
        }
    }
}
