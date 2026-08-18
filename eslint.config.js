// ESLint 9 flat config. Свідомо мінімальний: тільки рекомендований набір
// правил самого ESLint, без плагінів і стайл-гайдів. Мета — щоб крок `lint`
// у pipeline був справжнім (міг упасти), а не щоб виховувати стиль коду.

import js from '@eslint/js';

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'artifacts/**'],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        // Node-глобали, які реально використовуються в цьому проєкті.
        process: 'readonly',
        console: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
