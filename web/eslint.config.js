import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';
export default ts.config({
  files: ['**/*.ts', '**/*.tsx'],
  extends: [js.configs.recommended, ...ts.configs.recommended],
  languageOptions: { parserOptions: { projectService: true } },
  plugins: { 'react-hooks': hooks },
  rules: {
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'error',
    '@typescript-eslint/no-floating-promises': 'error',
    // Guest input validation deliberately rejects control characters.
    'no-control-regex': 'off',
  },
});
