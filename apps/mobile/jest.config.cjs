// transformIgnorePatterns is jest-expo's list with `\.pnpm` added. Under pnpm a
// package really lives in node_modules/.pnpm/<name>@<ver>/node_modules/<name>/,
// so the stock pattern stops at the first node_modules/ and skips React Native's
// untranspiled source. Exempting the store level lets the inner one decide.
module.exports = {
  preset: 'jest-expo/android',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.ts?(x)'],
  // The first test of a file also transforms React Native, which takes longer than
  // the default 5 s on a cold cache with the other suites running beside it.
  testTimeout: 20_000,
  // The source, not dist: the API's pretest rebuilds dist while these tests run
  // under the root `pnpm test`, and a half-written file fails at random.
  moduleNameMapper: {
    '^@vehicle-vault/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm|(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|@tanstack/.*|react-native-svg))',
  ],
};
