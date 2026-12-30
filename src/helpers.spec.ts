import { parse, type Selector, SelectorType } from "css-what";
import { describe, expect, it } from "vitest";

import { groupSelectors } from "./helpers.js";

/**
 * Count reads of the first selector in the argument of every nested `:not`.
 * @param selectors - Selectors starting with nested `:not`s.
 * @param counter - Counts the reads.
 */
function countArgumentReads(
    selectors: Selector[][],
    counter: { reads: number },
): void {
    let [token] = selectors[0];
    while (token.type === SelectorType.Pseudo && Array.isArray(token.data)) {
        const [argument] = token.data;
        token.data[0] = new Proxy(argument, {
            get(target, key): unknown {
                if (key === "0") counter.reads++;
                return Reflect.get(target, key) as unknown;
            },
        });
        [token] = argument;
    }
}

describe("helpers", () => {
    describe("groupSelectors", () => {
        it("should group selectors", () => {
            const selector = parse("foo, bar, baz, :first, :last");
            const [plainSelectors, filteredSelectors] =
                groupSelectors(selector);

            expect(plainSelectors).toHaveLength(3);
            expect(filteredSelectors).toHaveLength(2);
        });

        it("should query sub-selectors", () => {
            const selector = parse(
                "foo, bar, baz, :not(:last), :not(:not(:first))",
            );
            const [plainSelectors, filteredSelectors] =
                groupSelectors(selector);

            expect(plainSelectors).toHaveLength(3);
            expect(filteredSelectors).toHaveLength(2);
        });

        it("should check at most 128 levels of nested :not", () => {
            const selectors = parse(
                `${":not(".repeat(2000)}:first${")".repeat(2000)}`,
            );
            const counter = { reads: 0 };
            countArgumentReads(selectors, counter);

            expect(() => groupSelectors(selectors)).toThrow(
                "Selector nesting is too deep",
            );
            expect(counter.reads).toBe(128);
        });
    });
});
