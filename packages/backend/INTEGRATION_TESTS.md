# Backend Integration Tests

This guide explains how to run integration tests for the Lightdash backend.

## Prerequisites

1. **Environment Variables**

    ```bash
    # Required for Enterprise Edition features
    LIGHTDASH_LICENSE_KEY=your-license-key

    # Set the API key for the configured provider to run the live-source agent suite
    OPENAI_API_KEY=your-openai-api-key
    ANTHROPIC_API_KEY=your-anthropic-api-key

    # PostgreSQL connection string
    PGCONNECTIONURI=postgresql://user:password@localhost:5432/lightdash
    ```

2. **Build Backend**
   Integration tests require compiled JavaScript files for migrations and seeds:

    ```bash
    pnpm -F backend build
    ```

3. **Test Database**
   The test setup automatically uses a database named `{your_database}_test`. For example, if your main database is `lightdash`, the test database will be `lightdash_test`.

    Create the test database manually:

    ```bash
    createdb lightdash_test
    ```

## Running Integration Tests

```bash
# Run all integration tests
pnpm -F backend test:integration

# Run with watch mode for development
pnpm -F backend test:integration:dev
```

## Writing Integration Tests

Integration tests should:

- Use the `.integration.test.ts` or `.integration.spec.ts` naming convention
- Be placed in the `src/ee/**` directory
- Use the `setupIntegrationTest()` helper for database and app setup
- Clean up after themselves (handled automatically by the setup)

## Troubleshooting

1. **Database not found error**
    - Ensure the test database exists: `createdb {your_database}_test`

2. **Migration errors**
    - Make sure you've built the backend: `pnpm -F backend build`
    - Check that migrations are up to date in the main database

3. **License key errors**
    - Ensure `LIGHTDASH_LICENSE_KEY` is set in your environment

4. **Live-source agent suite skips or reports provider errors**
    - The suite skips when neither `OPENAI_API_KEY` nor `ANTHROPIC_API_KEY` is set
    - Set a valid API key for the provider selected by `AI_DEFAULT_PROVIDER`
