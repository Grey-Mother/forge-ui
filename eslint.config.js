import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Matches in strings and templates, so class names, SVG attributes and `style` are all covered.
const inText = (pattern, message) =>
  ['Literal[value', 'TemplateElement[value.raw'].map((node) => ({
    selector: `${node}=/${pattern}/]`,
    message,
  }));

// `text-white` is let through: words on a coloured mark have no token.
const HUES =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|taupe|mauve|mist|olive';
const COLOUR = inText(
  [
    '#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b',
    '\\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\\(',
    `-(${HUES})-(50|[1-9]00|950)\\b`,
    '(?<!\\btext)-(white|black)\\b',
  ].join('|'),
  'Do not write a colour in a component: use a token. See "Colour" in DESIGN.md.',
);
const TEXT_SIZE = inText(
  '\\btext-(\\[(length:)?(?!(11|12|12\\.5|13|14|15|26|32)px\\])[\\d.]|(xs|sm|base|lg|\\d?xl)\\b)',
  'This text size is not in the design: use one from the table under "Type" in DESIGN.md.',
);

export default tseslint.config(
  { ignores: ['dist', 'coverage'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  jsxA11y.flatConfigs.recommended,
  {
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      // Dialogs focus their first field on open, which is the behaviour a modal should have.
      'jsx-a11y/no-autofocus': 'off',
    },
  },
  // Breaks from before these rules are counted per file in eslint-suppressions.json. Do not add to it;
  // after fixing one, run `pnpm lint --prune-suppressions`.
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...COLOUR, ...TEXT_SIZE] },
  },
  {
    // A drawing: its props have colours of their own, the same in light and dark.
    files: ['src/components/SignInScene.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...TEXT_SIZE] },
  },
  { files: ['scripts/**', '*.config.*'], languageOptions: { globals: { ...globals.node } } },
  prettier,
);
