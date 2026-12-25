// Minimal subset of the 2026.12.10 Control UI SDK used here.
// The published runtime exports JS without declarations for this entry point.
declare module "*.css";
declare module "openclaw/plugin-sdk/feature-contract" {
  export function defineFeatureContract<T>(spec: T): T;
}
declare module "openclaw/plugin-sdk/feature-plugin" {
  export function defineFeaturePlugin(spec: {contract: unknown; name: string; description: string; setup(): Record<string, never>}): unknown;
}
