import type { Config } from 'jest';
import { pathsToModuleNameMapper } from 'ts-jest';
import ts from 'typescript';

// Path aliases live in tsconfig.json, so they are read from there instead of being duplicated here.
const { config: tsconfig } = ts.readConfigFile(
  './tsconfig.json',
  ts.sys.readFile,
);
const paths = tsconfig?.compilerOptions?.paths ?? {};

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  moduleNameMapper: pathsToModuleNameMapper(paths, { prefix: '<rootDir>/' }),
  // Coverage is measured on domain logic and services (brief NFR-6: >= 70% line coverage)
  collectCoverageFrom: [
    'src/app/**/domain/**/*.ts',
    'src/app/**/service/**/*.ts',
    'src/lib/utils/**/*.ts',
    '!**/*.spec.ts',
  ],
  coverageThreshold: {
    global: {
      lines: 70,
    },
  },
  coverageDirectory: './coverage',
  testEnvironment: 'node',
};

export default config;
