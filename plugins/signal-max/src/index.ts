import { defineFeaturePlugin } from "openclaw/plugin-sdk/feature-plugin";
import { defineFeatureContract } from "openclaw/plugin-sdk/feature-contract";
const contract = defineFeatureContract({pluginId: "signal-max", operations: {}, events: {}});
export default defineFeaturePlugin({
  contract,
  name: "Signal Max",
  description: "Reviewable prompt shortcuts for Control UI.",
  setup: () => ({}),
});
