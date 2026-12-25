import js from '@eslint/js';
import ts from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';
export default ts.config(
  { ignores: ['dist', 'node_modules', 'public', 'coverage', 'src/licence/vendor'] },
  js.configs.recommended, ...ts.configs.recommended,
  { files: ['src/**/*.{ts,tsx}'], plugins: { 'react-hooks': hooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'off' } },
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }], '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }], 'no-empty': ['error', { allowEmptyCatch: true }], 'no-console': 'error', 'no-control-regex': 'off', '@typescript-eslint/no-explicit-any': 'warn' } },
  { files: ['scripts/**', 'tests/**', 'server/**', 'api/**', '*.config.*'], languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly', Buffer: 'readonly', Request: 'readonly', Response: 'readonly', Headers: 'readonly', URLSearchParams: 'readonly', fetch: 'readonly' } }, rules: { 'no-console': 'off', '@typescript-eslint/no-explicit-any': 'off' } },
);
