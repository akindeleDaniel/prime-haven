import type { Express } from "express";
import { createApp } from "./src/app.js";

// Vercel's Express entry point. Local development continues to use src/server.ts.
const app: Express = createApp();

export default app;
