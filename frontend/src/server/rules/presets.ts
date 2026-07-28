import type { UserRule } from "@/server/types";

export type StrategyPreset = "conservative" | "balanced" | "aggressive" | "custom";

export type StrategyProfile = Omit<UserRule, "walletAddress" | "autoExecute" | "createdAt"> & {
  preset: StrategyPreset;
  label: string;
  description: string;
};

/**
 * Versioned strategy presets.
 *
 * Each preset defines sensible defaults for risk tolerance, exposure limits,
 * chain and asset allow/block lists, and execution constraints.
 *
 * Documentation:
 * - maxRiskScore: 0-100, the highest Buy Risk % an action is allowed.
 * - maxTradePercent: 0-100, max % of a single holding that can be traded.
 * - maxMemeExposurePercent: 0-100, max % of portfolio in meme/high-risk tokens.
 * - maxDailyTransactionValueUsd: max USD value per day.
 * - maxSingleTokenExposurePercent: max % of total portfolio in one token.
 * - minStableReservePercent: minimum % of portfolio held in stables.
 * - minLiquidityUsd: minimum DEX liquidity USD for a token to be tradeable.
 * - maxSlippageBps: max slippage in basis points (1 bp = 0.01%).
 * - allowedChains: chains where trading is permitted.
 * - blockedTokens: chain-aware blocked asset keys.
 * - blockedCategories: blocked token categories (e.g. "meme", "privacy").
 * - allowedActions: permitted recommended actions.
 */
export const strategyPresets: Record<StrategyPreset, StrategyProfile> = {
  conservative: {
    preset: "conservative",
    label: "Conservative",
    description: "Capital preservation first. Strict limits, only established assets.",
    maxRiskScore: 25,
    maxTradePercent: 10,
    maxMemeExposurePercent: 0,
    maxDailyTransactionValueUsd: 500,
    maxSingleTokenExposurePercent: 15,
    minStableReservePercent: 40,
    minLiquidityUsd: 500_000,
    maxSlippageBps: 50,
    allowedChains: ["Ethereum", "Base", "GOAT Network"],
    blockedTokens: [],
    blockedCategories: ["meme", "privacy", "mixer", "bridge_token"],
    allowedActions: ["hold", "watch", "reduce_exposure", "swap_to_stable", "no_action"],
  },
  balanced: {
    preset: "balanced",
    label: "Balanced",
    description: "Moderate risk tolerance. Growth with guardrails.",
    maxRiskScore: 50,
    maxTradePercent: 25,
    maxMemeExposurePercent: 10,
    maxDailyTransactionValueUsd: 2_000,
    maxSingleTokenExposurePercent: 25,
    minStableReservePercent: 20,
    minLiquidityUsd: 100_000,
    maxSlippageBps: 100,
    allowedChains: ["Ethereum", "Base", "GOAT Network", "Arbitrum", "Optimism", "Polygon", "BSC"],
    blockedTokens: [],
    blockedCategories: ["privacy", "mixer"],
    allowedActions: ["hold", "watch", "reduce_exposure", "swap_to_stable", "prepare_transaction", "no_action"],
  },
  aggressive: {
    preset: "aggressive",
    label: "Aggressive",
    description: "Higher risk appetite. Wider chain and category allowance.",
    maxRiskScore: 75,
    maxTradePercent: 40,
    maxMemeExposurePercent: 30,
    maxDailyTransactionValueUsd: 10_000,
    maxSingleTokenExposurePercent: 40,
    minStableReservePercent: 10,
    minLiquidityUsd: 25_000,
    maxSlippageBps: 200,
    allowedChains: [
      "Ethereum", "Base", "GOAT Network", "Arbitrum", "Optimism",
      "Polygon", "BSC", "Solana", "Avalanche", "Fantom",
    ],
    blockedTokens: [],
    blockedCategories: ["privacy", "mixer"],
    allowedActions: [
      "hold", "watch", "reduce_exposure", "swap_to_stable",
      "prepare_transaction", "no_action", "manual_review",
    ],
  },
  custom: {
    preset: "custom",
    label: "Custom",
    description: "Fully custom rules. Edit any value below.",
    maxRiskScore: 50,
    maxTradePercent: 20,
    maxMemeExposurePercent: 10,
    maxDailyTransactionValueUsd: 1_000,
    maxSingleTokenExposurePercent: 25,
    minStableReservePercent: 20,
    minLiquidityUsd: 100_000,
    maxSlippageBps: 100,
    allowedChains: ["Ethereum", "Base", "GOAT Network"],
    blockedTokens: [],
    blockedCategories: [],
    allowedActions: ["hold", "watch", "reduce_exposure", "swap_to_stable", "prepare_transaction", "no_action"],
  },
};

/**
 * Apply a preset to a wallet address, returning a complete UserRule.
 */
export function applyPreset(
  preset: StrategyPreset,
  walletAddress: string,
): UserRule {
  const profile = strategyPresets[preset];
  return {
    walletAddress,
    ...profile,
    autoExecute: false,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Detect which preset (if any) matches the given rules.
 * Returns "custom" if no preset matches exactly.
 */
export function detectPreset(rules: Partial<UserRule>): StrategyPreset {
  const presets: StrategyPreset[] = ["conservative", "balanced", "aggressive"];
  for (const preset of presets) {
    const profile = strategyPresets[preset];
    const matches = (
      rules.maxRiskScore === profile.maxRiskScore &&
      rules.maxTradePercent === profile.maxTradePercent &&
      rules.maxMemeExposurePercent === profile.maxMemeExposurePercent &&
      rules.maxDailyTransactionValueUsd === profile.maxDailyTransactionValueUsd &&
      rules.maxSingleTokenExposurePercent === profile.maxSingleTokenExposurePercent &&
      rules.minStableReservePercent === profile.minStableReservePercent &&
      rules.minLiquidityUsd === profile.minLiquidityUsd &&
      rules.maxSlippageBps === profile.maxSlippageBps
    );
    if (matches) return preset;
  }
  return "custom";
}
