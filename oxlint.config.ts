import { builtinModules } from "node:module";

import { defineConfig } from "oxlint";

import manifest from "./package.json" with { type: "json" };

const dependencyGroups: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
} = manifest;
const publishedImports = [
    "**",
    "!./**",
    "!../**",
    ...[
        manifest.name,
        ...Object.keys({
            ...dependencyGroups.dependencies,
            ...dependencyGroups.optionalDependencies,
            ...dependencyGroups.peerDependencies,
        }),
    ].map((name) => `!${name}{,/**}`),
];
const toolingImports = [
    ...publishedImports,
    "!node:*{,/**}",
    ...[
        ...builtinModules,
        ...Object.keys(dependencyGroups.devDependencies ?? {}),
    ].map((name) => `!${name}{,/**}`),
];

/**
 * Rules turned off (each group says why they do not fit this code).
 *
 * @param rules - The names of the rules.
 * @returns The rules, each turned off.
 */
function off(...rules: string[]): Record<string, "off"> {
    return Object.fromEntries(rules.map((rule) => [rule, "off"]));
}

export default defineConfig({
    plugins: [
        "eslint",
        "typescript",
        "unicorn",
        "oxc",
        "import",
        "jsdoc",
        "node",
        "promise",
        "vitest",
    ],
    // Enable these categories broadly and opt in to restriction rules individually.
    categories: {
        correctness: "error",
        suspicious: "error",
        pedantic: "error",
        perf: "error",
        style: "error",
    },
    options: { typeAware: true, reportUnusedDisableDirectives: "error" },
    rules: {
        "no-restricted-imports": [
            "error",
            {
                patterns: [
                    {
                        group: toolingImports,
                        message:
                            "Declare tooling dependencies in package.json before importing them.",
                    },
                ],
            },
        ],
        eqeqeq: ["error", "smart"],
        "one-var": ["error", "never"],
        "func-style": ["error", "declaration", { allowTypeAnnotation: true }],
        // In a module, a function declared in a block is scoped to that block.
        "no-inner-declarations": [
            "error",
            "functions",
            { blockScopedFunctions: "allow" },
        ],
        "prefer-arrow-callback": ["error", { allowNamedFunctions: true }],
        "prefer-destructuring": ["error", { object: true, array: false }],
        "capitalized-comments": [
            "error",
            "always",
            // (Lines continuing a comment continue its sentence.)
            { ignorePattern: "oxfmt-ignore", ignoreConsecutiveComments: true },
        ],
        yoda: ["error", "never"],
        curly: ["error", "multi-line"],
        "no-unused-vars": [
            "error",
            { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        "unicorn/numeric-separators-style": [
            "error",
            { hexadecimal: { onlyIfContainsSeparator: true } },
        ],
        "typescript/explicit-member-accessibility": [
            "error",
            { accessibility: "no-public" },
        ],
        "typescript/explicit-function-return-type": [
            "error",
            { allowExpressions: true },
        ],
        "typescript/no-confusing-void-expression": [
            "error",
            { ignoreArrowShorthand: true },
        ],
        "typescript/no-unnecessary-condition": [
            "error",
            { allowConstantLoopConditions: "only-allowed-literals" },
        ],
        "typescript/switch-exhaustiveness-check": [
            "error",
            { considerDefaultExhaustiveForUnions: true },
        ],
        "vitest/consistent-test-filename": [
            "error",
            { pattern: String.raw`\.spec\.ts$` },
        ],
        "vitest/consistent-test-it": ["error", { fn: "it" }],

        // Opt in to individual restriction rules.
        "no-bitwise": "error",
        "oxc/no-const-enum": "error",
        "no-alert": "error",
        "no-console": "error",
        "no-div-regex": "error",
        "no-empty": "error",
        "no-empty-function": "error",
        "no-implicit-globals": "error",
        "no-proto": "error",
        "no-regex-spaces": "error",
        "no-restricted-globals": "error",
        "no-restricted-properties": "error",
        "no-sequences": "error",
        "no-var": "error",
        "no-void": "error",
        "unicode-bom": "error",
        "import/extensions": "error",
        "import/no-amd": "error",
        "import/no-commonjs": "error",
        "import/no-cycle": "error",
        "import/no-dynamic-require": "error",
        "import/no-webpack-loader-syntax": "error",
        "import/unambiguous": "error",
        "jsdoc/check-access": "error",
        "node/handle-callback-err": "error",
        "node/no-new-require": "error",
        "node/no-path-concat": "error",
        "node/no-process-env": "error",
        "oxc/bad-bitwise-operator": "error",
        "oxc/no-barrel-file": "error",
        "promise/catch-or-return": "error",
        "promise/spec-only": "error",
        "jsdoc/empty-tags": "error",
        "typescript/explicit-module-boundary-types": "error",
        "typescript/no-dynamic-delete": "error",
        "typescript/no-empty-object-type": "error",
        "typescript/no-explicit-any": "error",
        "typescript/no-import-type-side-effects": "error",
        "typescript/no-invalid-void-type": "error",
        "typescript/no-namespace": "error",
        "typescript/no-non-null-assertion": "error",
        "typescript/no-require-imports": "error",
        "typescript/no-restricted-types": "error",
        "typescript/no-var-requires": "error",
        "typescript/prefer-literal-enum-member": "error",
        "typescript/use-unknown-in-catch-callback-variable": "error",
        "unicorn/no-abusive-eslint-disable": "error",
        "unicorn/import-style": "error",
        "unicorn/no-anonymous-default-export": "error",
        "unicorn/no-array-for-each": "error",
        "unicorn/no-document-cookie": "error",
        "unicorn/no-length-as-slice-end": "error",
        "unicorn/no-magic-array-flat-depth": "error",
        "unicorn/no-array-reduce": ["error", { allowSimpleOperations: true }],
        "unicorn/no-process-exit": "error",
        "unicorn/no-useless-iterator-to-array": "error",
        "unicorn/prefer-modern-math-apis": "error",
        "unicorn/prefer-module": "error",
        "unicorn/prefer-node-protocol": "error",
        "unicorn/prefer-number-properties": "error",
        // Not complexity: `filterByPosition` and `findFilterElements` branch once per positional case.
        // Not no-param-reassign: `getDocumentRoot` walks up from its parameter, and the search narrows `root` and `options` part by part.

        // Optional flags in the options default to off.
        "typescript/strict-boolean-expressions": [
            "error",
            { allowNullableBoolean: true },
        ],
        "import/consistent-type-specifier-style": [
            "error",
            "prefer-top-level-if-only-type-imports",
        ],
        "vitest/prefer-expect-assertions": [
            "error",
            { onlyFunctionsWithAsyncKeyword: true },
        ],
        // The Sizzle tests assert through their `t` helper.
        "vitest/expect-expect": [
            "error",
            { assertFunctionNames: ["expect", "t"] },
        ],
        // Ceilings at the largest function today; lower them as functions are split.
        "max-params": ["error", 7],
        "max-statements": ["error", 41],
        "max-lines-per-function": ["error", 130],
        // Files over 500 lines need a strong reason, so the larger files are listed below.
        "max-lines": [
            "error",
            { max: 500, skipBlankLines: true, skipComments: true },
        ],
        ...off(
            // Positions, limits and the nesting depth are literals, as are the tests' counts.
            "no-magic-numbers",
            // Tests name elements `a`, `b` and `e`; the Sizzle helpers are `q` and `t`.
            "id-length",
        ),
        // An early `continue` keeps loop bodies flat.
        ...off("no-continue"),
        // `null` marks absent names, data and parents in css-what and domhandler.
        ...off("unicorn/no-null"),
        ...off(
            // Contradicts unicorn/prefer-ternary.
            "no-ternary",
            // The positional limits and the search-or-filter choice read as tables of cases.
            "no-nested-ternary",
            // Oxfmt removes the parentheses this rule asks for.
            "unicorn/no-nested-ternary",
        ),
        // On for published files below. Tests and configuration run in Node.
        ...off("import/no-nodejs-modules"),
        // Use the type-aware rule so returning an existing promise also counts.
        "require-await": "off",
        "typescript/require-await": "error",
        ...off(
            // `let x = undefined` would contradict unicorn/no-useless-undefined.
            "init-declarations",
            // Oxfmt sorts imports.
            "sort-imports",
            // The public API is named exports, declared where they are defined.
            "import/no-named-export",
            "import/group-exports",
            // Exported functions sit next to the helpers they call.
            "import/exports-last",
            // The adapter spreads all of domutils' functions; boolbase is used as a namespace.
            "import/no-namespace",
        ),
        ...off(
            // TypeScript has the types, and JSDoc copies of them would go stale.
            "jsdoc/require-param-type",
            "jsdoc/require-returns-type",
            // Would change the published types.
            "typescript/prefer-readonly-parameter-types",
            // Positional data is narrowed by assertion after the filter name is checked.
            "typescript/no-unsafe-type-assertion",
            // The fix, `return undefined`, contradicts unicorn/no-useless-undefined.
            "typescript/consistent-return",
            // The hits pass compiled queries and callers' functions; wrappers add nothing.
            "unicorn/no-array-callback-reference",
        ),
        ...off(
            // Contradicts vitest/prefer-importing-vitest-globals.
            "vitest/no-importing-vitest-globals",
            // Contradicts vitest/require-hook.
            "vitest/no-hooks",
            // Contradicts vitest/valid-title, which rejects a function as a title.
            "vitest/prefer-describe-function-title",
            // A test checks the cases of one selector; 49 tests have more than five.
            "vitest/max-expects",
            // Contradict vitest/prefer-strict-boolean-matchers.
            "vitest/prefer-to-be-truthy",
            "vitest/prefer-to-be-falsy",
        ),
    },
    overrides: [
        {
            // The published selector engine also runs in browsers.
            files: ["src/**/*.ts"],
            excludeFiles: ["**/*.spec.ts"],
            rules: {
                "import/no-nodejs-modules": "error",
                "no-restricted-imports": [
                    "error",
                    {
                        patterns: [
                            {
                                group: publishedImports,
                                message:
                                    "Published source may only import runtime dependencies.",
                            },
                        ],
                    },
                ],
            },
        },
        {
            files: ["**/*.spec.ts", "test/**"],
            rules: off(
                // The Sizzle tests' document is a list of parser nodes with a `getElementById` helper.
                "unicorn/prefer-query-selector",
                // Statement counts and lengths of test suites say little.
                "max-statements",
                "max-lines-per-function",
            ),
        },
        {
            files: ["*.config.ts"],
            // Rules and options are grouped by topic, not sorted.
            rules: off("sort-keys"),
        },
        {
            files: ["test/sizzle.spec.ts"],
            // Sizzle's test suite, kept in one file as it was ported.
            rules: off("max-lines"),
        },
    ],
});
