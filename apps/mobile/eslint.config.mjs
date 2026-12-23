import react from '@vehicle-vault/config/eslint/react';

export default [
  { ignores: ['android/**', '.expo/**', 'dist/**'] },
  ...react,
  {
    // Loaded by Node with require(), before anything is transpiled.
    files: ['**/*.cjs', 'plugins/*.js', 'jest.setup.ts'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];
