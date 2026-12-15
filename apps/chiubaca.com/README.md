# Chiubaca.com

Welcome to the chiubaca.com app! This is a web application built using Astro.js, designed to provide a seamless experience for users.

## Project Structure

- **public/**: Contains static assets such as images, fonts, and other files that are served directly.
- **src/**: The source code for the application.
  - **components/**: Reusable components used throughout the app.
  - **layouts/**: Layout files that define the structure of pages.
  - **pages/**: Contains the main entry points for the application.
  - **env.d.ts**: TypeScript declarations for environment variables.

## Live readers

Permanent notes include a `client:idle` Preact Astro island (`src/components/live-viewers/LiveReaders.tsx`) that connects over WebSocket to the `live-viewers.chiubaca.com` Worker + Durable Object in `apps/live-viewers.chiubaca.com`. It tracks readers only after they scroll into the article body, shows a sticky indicator when another reader is present, and offers a fleeting live chat where typed messages float outward like mist and disappear.

To develop against the local Worker:

```sh
pnpm --filter live-viewers.chiubaca.com dev
PUBLIC_LIVE_VIEWERS_URL=ws://localhost:1337 pnpm --filter chiubaca.com dev
```

## Getting Started

To get started with the chiubaca.com app, follow these steps:

1. **Install Dependencies**: Run `pnpm install` in the root of the monorepo to install all dependencies.
2. **Run the Development Server**: Use `pnpm dev` to start the development server and view the app in your browser.

## Deployment

For deployment instructions, please refer to the deployment section in the main README.md of the monorepo.

## Contributing

If you'd like to contribute to the chiubaca.com app, please fork the repository and submit a pull request. We welcome contributions of all kinds!

## License

This project is licensed under the MIT License. See the LICENSE file for more details.
