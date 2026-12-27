import { parse } from "css-what";
import { describe, expect, it } from "vitest";

import { groupSelectors } from "./helpers.js";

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
            let reads = 0;
            let [token] = selectors[0];
            while (token.type === "pseudo" && Array.isArray(token.data)) {
                const [argument] = token.data;
                token.data[0] = new Proxy(argument, {
                    get(target, key) {
                        if (key === "0") reads++;
                        return Reflect.get(target, key);
                    },
                });
                [token] = argument;
            }

            expect(() => groupSelectors(selectors)).toThrow();
            expect(reads).toBe(128);
        });
    });
});
