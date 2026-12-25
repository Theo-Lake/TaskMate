/** @type {import('jest').Config} */
module.exports = {
    testEnvironment: "node",
    testMatch: ["<rootDir>/tests/**/*.test.ts"],
    setupFiles: ["<rootDir>/tests/helpers/env.ts"],
    setupFilesAfterEnv: ["<rootDir>/tests/helpers/setup.ts"],
    moduleFileExtensions: ["ts", "js", "mjs", "cjs", "json", "node"],
    transform: {
        "^.+\\.(ts|mjs)$": [
            "@swc/jest",
            {
                jsc: { target: "es2022", parser: { syntax: "typescript" } },
                module: { type: "commonjs" },
            },
        ],
    },
    // Prisma ships its query compiler as ES modules, which Jest has to transform.
    transformIgnorePatterns: ["/node_modules/(?!@prisma/client/runtime/)"],
    collectCoverageFrom: [
        "src/**/*.ts",
        "!src/generated/**",
        "!src/types/**",
        "!src/server.ts",
    ],
    coverageReporters: ["text", "text-summary", "lcov"],
    coverageThreshold: { global: { statements: 70, lines: 70 } },
};
