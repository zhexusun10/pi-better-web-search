import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getSelectableProviders, resolveResolutionContext, resolveRoutingConfiguration } from "./candidates.ts";
import { DEDICATED_INFO, isExclusiveProvider, lockedDedicatedProvider } from "./dedicated-config.ts";
import { getPreferencesPath, readProviderPreferences, writeProviderPreferences } from "./preferences.ts";
import { describeRoute, routeFor } from "./routes.ts";

export const PROVIDER_COMMAND_NAME = "web-search-provider";

export function registerProviderCommand(
  pi: Pick<ExtensionAPI, "registerCommand">,
  onChanged?: (ctx: ExtensionContext) => void,
): void {
  pi.registerCommand(PROVIDER_COMMAND_NAME, {
    description: "Choose search and URL fetch providers (Octen, Perplexity, Parallel, Keenable or Exa locks both phases)",
    handler: async (args, ctx) => {
      const argument = args.trim();
      if (argument && argument !== "search" && argument !== "fetch") {
        ctx.ui.notify(`Usage: /${PROVIDER_COMMAND_NAME} [search|fetch]`, "warning");
        return;
      }
      if (!ctx.hasUI) {
        ctx.ui.notify("Provider selection requires an interactive UI.", "warning");
        return;
      }
      const routing = resolveRoutingConfiguration();
      const automatic = lockedDedicatedProvider(routing.dedicatedProviders);
      const manualLock = isExclusiveProvider(routing.preferences.search) || isExclusiveProvider(routing.preferences.fetch);
      if (routing.lockError) ctx.ui.notify(routing.lockError, "warning");

      let phase: "search" | "fetch";
      if (argument === "search" || argument === "fetch") {
        phase = argument;
      } else {
        const search = `Web Search — ${routing.lockedProvider ?? routing.preferences.search ?? "Auto"}`;
        const fetch = `URL Fetch — ${routing.lockedProvider ?? routing.preferences.fetch ?? "Auto"}`;
        const selected = await ctx.ui.select("Provider preferences", [search, fetch]);
        if (selected !== search && selected !== fetch) return;
        phase = selected === search ? "search" : "fetch";
      }

      // Ordinary phase preferences cannot override an automatic exclusive mode.
      // Still offer every ready exclusive API, including the current one, as a pin.
      const candidates = automatic ? [] : getSelectableProviders(resolveResolutionContext(ctx, undefined, {
        ...routing, lockedProvider: undefined, lockError: undefined,
      }), phase).filter(candidate => !isExclusiveProvider(candidate.model.provider));
      const preferred = routing.lockedProvider ?? routing.preferences[phase];
      const label = phase === "search" ? "Web Search" : "URL Fetch";
      const auto = automatic ? `Auto — ${DEDICATED_INFO[automatic].name} exclusive by default${manualLock ? "" : " (selected)"}`
        : manualLock ? "Auto — clear exclusive selection"
        : `Auto — configured APIs, current provider, cache, then fallback${preferred ? "" : " (selected)"}`;
      const choices = candidates.map((candidate) => ({
        provider: candidate.model.provider,
        label: `${describeRoute(routeFor(candidate, phase))}${candidate.model.provider === preferred ? " (selected)" : ""}`,
      }));
      // This is a schema switch, not a candidate in the shared fallback chain.
      for (const provider of routing.dedicatedProviders.filter(isExclusiveProvider)) {
        choices.push({
          provider,
          label: `${DEDICATED_INFO[provider].name} — exclusive search + fetch, no fallback${manualLock && preferred === provider ? " (selected)" : ""}`,
        });
      }
      const unavailable = preferred && !choices.some(choice => choice.provider === preferred);
      if (choices.length === 0) {
        ctx.ui.notify(`No eligible authenticated ${label} provider is available. You can still reset to Auto.`, "warning");
      }
      const selected = await ctx.ui.select(
        `${label} provider — ${preferred ?? "Auto"}${unavailable ? " (unavailable)" : ""}; ${routing.lockedProvider ? "exclusive, no fallback" : "fallback enabled for ordinary preferences"}`,
        [auto, ...choices.map((choice) => choice.label)],
      );
      if (selected === undefined) return;
      const provider = choices.find((choice) => choice.label === selected)?.provider;
      if (selected !== auto && provider === undefined) return;

      // Re-read after the dialog so changing one phase preserves the other.
      const preferences = readProviderPreferences();
      if (manualLock || isExclusiveProvider(provider)) {
        if (isExclusiveProvider(preferences.search)) delete preferences.search;
        if (isExclusiveProvider(preferences.fetch)) delete preferences.fetch;
      }
      if (provider !== undefined) preferences[phase] = provider;
      else if (!manualLock && !automatic) delete preferences[phase];
      if (!writeProviderPreferences(preferences)) {
        ctx.ui.notify(`Could not save provider preferences to ${getPreferencesPath()}.`, "error");
        return;
      }
      onChanged?.(ctx);
      const { lockedProvider: active, lockError } = resolveRoutingConfiguration();
      if (lockError) return ctx.ui.notify(lockError, "warning");
      ctx.ui.notify(active
        ? `Provider priority is locked to ${DEDICATED_INFO[active].name} (dedicated schema, no fallback).`
        : `${label}: ${preferences[phase] ?? "Auto"}. Automatic fallback remains enabled.`, "info");
    },
  });
}
