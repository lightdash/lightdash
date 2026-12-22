# Lightdash SDK Test App

This is a Vite-powered React application designed to test and demonstrate the functionality of the Lightdash SDK.

## Prerequisites

Before running the test app, ensure you have installed all dependencies from the root of the Lightdash repository:

```bash
pnpm install
```

## Getting Started

### 1. Build Dependencies

The `sdk-test-app` depends on `@lightdash/sdk` and `@lightdash/common`. You should build these dependencies first. You can use the root script:

```bash
pnpm sdk-build
```

### 2. Start the Development Server

You can start the `sdk-test-app` using `pnpm` workspace commands:

```bash
pnpm -F @lightdash/sdk-test-app dev
```

Alternatively, navigate to the package directory and run it directly:

```bash
cd packages/sdk-test-app
pnpm dev
```

By default, the application will be available at `http://localhost:3002`.

## Using the App

Once the app is running in your browser:

1. Click the **Config** button in the top right corner.
2. Enter a Lightdash **Embed URL**.
   - An Embed URL typically looks like: `https://{{lightdash_instance}}/embed/{{dashboard_uuid}}#{{embed_token}}`
3. Click **Set URL**.
4. The app will automatically extract the `instanceUrl` and `token` from the provided URL to render the embedded components.
5. Open an example from the home page.

The examples currently include:

- `AI agent demo`
- `Content catalog hooks demo`
- `Metrics catalog demo`
- `Dashboard builder demo`
- `I18n demo`
- `Filters demo`
- `Palette UUID demo`

The content catalog example calls `useLightdashContent`. It uses the configured
embed token against the SDK-supported content endpoint. Prefer an `apiAccess`
embed token with `content.serviceAccountUserUuid`; existing service-account
write-action tokens are also compatible. Do not expose service account API
tokens in browser apps. `apiAccess` tokens are catalog/read API tokens; use an
embedded write-action JWT for save/create flows. The local
`generate-embed-token` helper creates a compatible URL.
In local development, the app proxies `/sdk-test-app-api/lightdash/*` to the
Lightdash instance from `VITE_EMBED_URL` so browser CORS does not hide SDK hook
behavior. Set `LIGHTDASH_PROXY_TARGET` to override that target.

The palette demo uses a select with three stable options:

- `Default dashboard colors`
- `Customer Segments Sunrise` (`53eac606-b655-4edc-a9e9-a702e2c68f63`)
- `Customer Segments Aurora` (`0150adb1-6aba-45b8-b8e6-1e24f6d6164c`)

In a real customer integration, palette UUIDs should come from:

- `Settings → Appearance`, using the `Copy UUID` action on a palette
- `GET /api/v1/org/color-palettes`, if your host app wants to load the choices dynamically

The local development environment includes two stable example UUIDs so the demo remains reproducible.

## Generating a Demo Embed URL

The test app includes a helper script that signs JWTs with the project embedding secret and prints ready-to-paste environment values.

```bash
pnpm -F @lightdash/sdk-test-app generate-embed-token
```

The script:

- loads your local Lightdash environment from the repo root
- finds the `Jaffle dashboard`
- reads or creates the project's embedding secret in the `embedding` table
- signs a 24 hour JWT for dashboard embed content
- signs a separate 24 hour JWT for AI-agent embed content when it finds an agent in the dashboard project
- signs a 24 hour metrics-catalog JWT with Explore and chart creation enabled
- prints `VITE_EMBED_URL="..."`, `VITE_METRICS_CATALOG_EMBED_URL="..."`, and `VITE_AI_AGENT_EMBED_URL="..."` values for `packages/sdk-test-app/.env.local`

To target a specific agent, set `AI_AGENT_UUID` or `AI_AGENT_NAME` before
running the generator.

## Available Scripts

In the `packages/sdk-test-app` directory, you can run:

- `pnpm dev`: Starts the Vite development server (alias for `vite`).
- `pnpm start`: Runs `vite serve`.
- `pnpm build`: Builds the application for production.
- `pnpm generate-embed-token`: Generates a demo embed URL using your local Lightdash data.

## Open drills in your own Explore page

Both `Lightdash.Dashboard` and `Lightdash.Chart` accept `onDrillDown` for
**Drill into** and `onExplore` for **Explore from here**. Omit either callback
to keep that action inline. A drill returns a `CreateSavedChartVersion` without
a UUID. Keep that object in state and pass it directly to `Lightdash.Explore`.
A new object resets the drilled Explore, even on the same table.

The callbacks only handle actions already available to the viewer. For
`Lightdash.Chart`, pass `isEditMode={false}` to use the interactive viewer
when the embed actor can update the chart. Omitting `isEditMode` keeps the
minimal viewer.

```tsx
import Lightdash from '@lightdash/sdk';
import { useState, type ComponentProps } from 'react';

type Chart = ComponentProps<typeof Lightdash.Explore>['savedChart'];

function Report(props: ComponentProps<typeof Lightdash.Dashboard>) {
    const [chart, setChart] = useState<Chart | null>(null);

    if (chart) {
        return (
            <>
                <button onClick={() => setChart(null)}>Back to dashboard</button>
                <Lightdash.Explore
                    instanceUrl={props.instanceUrl}
                    token={props.token}
                    exploreId={chart.tableName}
                    savedChart={chart}
                />
            </>
        );
    }

    return (
        <Lightdash.Dashboard
            {...props}
            onExplore={({ chart }) => setChart(chart)}
            onDrillDown={({ chart }) => setChart(chart)}
        />
    );
}
```
