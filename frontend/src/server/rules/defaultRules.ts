import type { UserRule } from "../types";

export function getDefaultRules(walletAddress = "0xDemoWallet"): UserRule {
  return {
    walletAddress,
    maxRiskScore: 50,
    maxTradePercent: 20,
    maxMemeExposurePercent: 10,
    maxDailyTransactionValueUsd: 1_000,
    maxSingleTokenExposurePercent: 25,
    minStableReservePercent: 20,
    minLiquidityUsd: 100_000,
    maxSlippageBps: 100,
    allowedChains: ["GOAT Network", "Base", "Ethereum", "Arbitrum", "Optimism", "Polygon", "BSC"],
    blockedTokens: [],
    blockedCategories: [],
    allowedActions: ["hold", "watch", "reduce_exposure", "swap_to_stable", "prepare_transaction", "no_action"],
    autoExecute: false,
    createdAt: new Date().toISOString(),
  };
}
