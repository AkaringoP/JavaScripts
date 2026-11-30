// Google TypeScript Style (gts), then every stricter check that can be
// enforced by a machine. Zero warnings are allowed ("npm run lint").
//
// Layers, later ones winning:
//   1. gts: its ESLint rules and Prettier formatting.
//   2. typescript-eslint strict-type-checked and stylistic-type-checked,
//      with type information from tsconfig.json.
//   3. STRICT below: rules gts switches off, switched back on, and rules no
//      preset includes.
//   4. JSDoc on every declaration.
//   5. Limits that apply to the userscript only (src/).
//
// A rule is switched off only with a comment saying why.
import gts from 'gts';
import jsdoc from 'eslint-plugin-jsdoc';
import tseslint from 'typescript-eslint';

const TS = ['**/*.ts'];

/**
 * Limits a preset to TypeScript files.
 * @param {import('eslint').Linter.Config[]} configs
 * @returns {import('eslint').Linter.Config[]}
 */
function forTypeScript(configs) {
  return configs.map(config => ({...config, files: TS}));
}

/** GTS naming: no underscores at either end, no Hungarian prefixes. */
const NAMING = [
  {
    selector: 'default',
    format: ['camelCase'],
    leadingUnderscore: 'forbid',
    trailingUnderscore: 'forbid',
  },
  {selector: 'variable', format: ['camelCase', 'UPPER_CASE']},
  // A key may name a constant (a build-time global, a state in a table) or
  // a field of Danbooru's or pixiv's JSON, which are snake_case.
  {
    selector: 'objectLiteralProperty',
    format: ['camelCase', 'UPPER_CASE', 'snake_case'],
  },
  {selector: 'import', format: ['camelCase', 'PascalCase']},
  {selector: 'typeLike', format: ['PascalCase']},
  {selector: 'enumMember', format: ['UPPER_CASE']},
  {
    selector: 'classProperty',
    modifiers: ['static', 'readonly'],
    format: ['UPPER_CASE'],
  },
  // Keys that have to be quoted are someone else's names: HTTP headers,
  // data-* attributes, JSON fields.
  {
    selector: ['objectLiteralProperty', 'typeProperty'],
    modifiers: ['requiresQuotes'],
    format: null,
  },
  // Fields of Danbooru's and pixiv's JSON are snake_case.
  {selector: 'typeProperty', format: ['camelCase', 'snake_case']},
  {
    selector: 'interface',
    format: ['PascalCase'],
    custom: {regex: '^I[A-Z]', match: false},
  },
];

/** HTML is built with DOM calls, never from strings. */
const NO_HTML_STRINGS = [
  {
    selector:
      "AssignmentExpression[left.type='MemberExpression'][left.property.name=/^(innerHTML|outerHTML)$/]",
    message: 'Build elements with DOM calls and textContent, not HTML strings.',
  },
  {
    selector:
      'CallExpression[callee.property.name=/^(insertAdjacentHTML|setHTMLUnsafe|parseFromString|createContextualFragment)$/]',
    message: 'Build elements with DOM calls and textContent, not HTML strings.',
  },
  {
    selector:
      "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]",
    message: 'document.write is not allowed.',
  },
];

const STRICT = {
  // --- switched off by gts, back on ---
  '@typescript-eslint/explicit-function-return-type': [
    'error',
    {allowExpressions: true, allowTypedFunctionExpressions: true},
  ],
  '@typescript-eslint/explicit-module-boundary-types': 'error',
  '@typescript-eslint/no-non-null-assertion': 'error',
  '@typescript-eslint/no-empty-function': 'error',
  '@typescript-eslint/no-empty-object-type': 'error',
  '@typescript-eslint/no-require-imports': 'error',
  '@typescript-eslint/ban-ts-comment': [
    'error',
    {
      'ts-expect-error': 'allow-with-description',
      'ts-ignore': true,
      'ts-nocheck': true,
      minimumDescriptionLength: 10,
    },
  ],
  '@typescript-eslint/no-use-before-define': [
    'error',
    // Function declarations are hoisted; GTS lets them be called earlier.
    {functions: false, classes: true, variables: true, typedefs: true},
  ],
  'no-dupe-class-members': 'off', // TypeScript reports it (overloads allowed).
  '@typescript-eslint/no-dupe-class-members': 'error',
  'require-atomic-updates': 'error',

  // --- beyond the presets ---
  '@typescript-eslint/strict-boolean-expressions': [
    'error',
    {
      allowString: false,
      allowNumber: false,
      allowNullableObject: false,
      allowNullableBoolean: false,
      allowNullableString: false,
      allowNullableNumber: false,
      allowNullableEnum: false,
      allowAny: false,
    },
  ],
  '@typescript-eslint/switch-exhaustiveness-check': [
    'error',
    {
      requireDefaultForNonUnion: true,
      considerDefaultExhaustiveForUnions: false,
      allowDefaultCaseForExhaustiveSwitch: false,
    },
  ],
  '@typescript-eslint/no-unsafe-type-assertion': 'error',
  '@typescript-eslint/consistent-type-assertions': [
    'error',
    {assertionStyle: 'as', objectLiteralTypeAssertions: 'never'},
  ],
  '@typescript-eslint/consistent-type-imports': [
    'error',
    {prefer: 'type-imports', fixStyle: 'separate-type-imports'},
  ],
  '@typescript-eslint/consistent-type-exports': [
    'error',
    {fixMixedExportsWithInlineTypeSpecifier: false},
  ],
  '@typescript-eslint/no-import-type-side-effects': 'error',
  '@typescript-eslint/explicit-member-accessibility': [
    'error',
    {accessibility: 'no-public'}, // GTS: never write "public".
  ],
  '@typescript-eslint/member-ordering': 'error',
  '@typescript-eslint/method-signature-style': ['error', 'property'],
  '@typescript-eslint/naming-convention': ['error', ...NAMING],
  '@typescript-eslint/prefer-readonly': 'error',
  '@typescript-eslint/promise-function-async': 'error',
  '@typescript-eslint/require-array-sort-compare': [
    'error',
    {ignoreStringArrays: false},
  ],
  '@typescript-eslint/no-shadow': 'error',
  '@typescript-eslint/no-loop-func': 'error',
  '@typescript-eslint/default-param-last': 'error',
  '@typescript-eslint/no-unnecessary-qualifier': 'error',
  '@typescript-eslint/no-unnecessary-parameter-property-assignment': 'error',
  '@typescript-eslint/no-useless-empty-export': 'error',
  '@typescript-eslint/prefer-enum-initializers': 'error',
  '@typescript-eslint/no-unused-vars': [
    'error',
    {args: 'all', caughtErrors: 'all', ignoreRestSiblings: false},
  ],
  '@typescript-eslint/restrict-template-expressions': [
    'error',
    {
      allowNumber: true,
      allowBoolean: false,
      allowNullish: false,
      allowAny: false,
    },
  ],
  '@typescript-eslint/no-confusing-void-expression': [
    'error',
    {ignoreArrowShorthand: false, ignoreVoidOperator: false},
  ],
  '@typescript-eslint/prefer-nullish-coalescing': [
    'error',
    {
      ignorePrimitives: {
        bigint: false,
        boolean: false,
        number: false,
        string: false,
      },
      ignoreConditionalTests: false,
      ignoreMixedLogicalExpressions: false,
    },
  ],

  // --- core ESLint ---
  curly: ['error', 'all'],
  eqeqeq: ['error', 'always'],
  'default-case-last': 'error',
  'guard-for-in': 'error',
  'no-alert': 'error',
  'no-bitwise': 'error',
  'no-caller': 'error',
  'no-console': ['error', {allow: ['info', 'warn', 'error']}],
  'no-else-return': ['error', {allowElseIf: false}],
  'no-eval': 'error',
  'no-extend-native': 'error',
  'no-implicit-coercion': 'error',
  'no-labels': 'error',
  'no-lonely-if': 'error',
  'no-multi-assign': 'error',
  'no-nested-ternary': 'error',
  'no-new-func': 'error',
  'no-new-wrappers': 'error',
  'no-param-reassign': ['error', {props: false}],
  'no-plusplus': ['error', {allowForLoopAfterthoughts: true}],
  'no-proto': 'error',
  'no-return-assign': ['error', 'always'],
  'no-script-url': 'error',
  'no-sequences': 'error',
  'no-unneeded-ternary': 'error',
  'no-useless-concat': 'error',
  // "void promise;" is how a promise is left unawaited on purpose.
  'no-void': ['error', {allowAsStatement: true}],
  'object-shorthand': ['error', 'always'],
  'one-var': ['error', 'never'],
  'prefer-object-spread': 'error',
  'prefer-template': 'error',
  radix: 'error',
  yoda: 'error',
  quotes: ['error', 'single', {avoidEscape: true}],
};

const JSDOC = {
  // TypeScript states the types; a comment says what the types cannot.
  'jsdoc/require-jsdoc': [
    'error',
    {
      publicOnly: false,
      require: {
        FunctionDeclaration: true,
        MethodDefinition: true,
        ClassDeclaration: true,
      },
      contexts: [
        'TSInterfaceDeclaration',
        'TSTypeAliasDeclaration',
        'TSEnumDeclaration',
        'ExportNamedDeclaration > VariableDeclaration',
      ],
      checkConstructors: false,
    },
  ],
  'jsdoc/require-description': ['error', {descriptionStyle: 'body'}],
  // GTS: no @param or @returns that only repeats the signature. Those
  // written are checked against it.
  'jsdoc/require-param': 'off',
  'jsdoc/require-returns': 'off',
  'jsdoc/require-param-description': 'error',
  'jsdoc/require-returns-description': 'error',
  'jsdoc/no-types': 'error',
  'jsdoc/no-defaults': 'error',
  'jsdoc/check-param-names': 'error',
  'jsdoc/check-tag-names': 'error',
  'jsdoc/no-blank-blocks': 'error',
  'jsdoc/no-bad-blocks': 'error',
  'jsdoc/informative-docs': 'error',
  // Prettier owns the layout of comments.
  'jsdoc/tag-lines': 'off',
};

export default [
  {
    ignores: [
      'node_modules/',
      'dist/',
      // Built by "npm run bundle".
      'PixivSearchAndUpload.user.js',
      // The DOM capture tool and its scenarios are plain JavaScript in
      // Google JavaScript Style, checked with eslint-config-google.
      'test/capture.user.js',
      'test/run_capture.js',
      'test/fixtures/',
    ],
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
  },
  ...gts,
  ...forTypeScript(tseslint.configs.strictTypeChecked),
  ...forTypeScript(tseslint.configs.stylisticTypeChecked),
  {
    files: TS,
    languageOptions: {
      parserOptions: {
        project: null,
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {jsdoc},
    rules: {...STRICT, ...JSDOC},
  },
  {
    // The userscript runs in a page: no Node, no HTML strings.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...NO_HTML_STRINGS],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {group: ['node:*'], message: 'The userscript runs in a browser.'},
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        {name: 'event', message: 'Use the handler parameter.'},
        {name: 'name', message: 'window.name is not a variable.'},
        {name: 'length', message: 'window.length is not a variable.'},
        {name: 'status', message: 'window.status is not a variable.'},
      ],
    },
  },
  {
    // The stand-ins for a userscript manager's functions carry its names.
    files: ['test/**/*.ts'],
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        ...NAMING,
        {
          selector: ['objectLiteralProperty', 'objectLiteralMethod'],
          filter: {regex: '^GM_', match: true},
          format: null,
        },
      ],
    },
  },
  {
    // package.json says "type": "module"; gts assumes CommonJS here.
    files: ['*.config.js'],
    languageOptions: {sourceType: 'module', ecmaVersion: 'latest'},
  },
  {
    // This file and other tool configuration written in JavaScript.
    files: ['*.config.js', '.prettierrc.cjs'],
    rules: {
      'n/no-unpublished-import': 'off', // Tools are devDependencies.
      'n/no-unpublished-require': 'off',
    },
  },
];
