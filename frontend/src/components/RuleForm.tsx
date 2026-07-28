"use client";

import { useEffect, useState } from "react";
import type { UserRule } from "@/server/types";
import { strategyPresets, detectPreset, type StrategyPreset } from "@/server/rules/presets";
import { Loader2, Save, AlertTriangle, CheckCircle2, ChevronDown, Plus, X } from "lucide-react";

type SaveState = "idle" | "saving" | "saved" | "error";

const presetOptions: { value: StrategyPreset; label: string; description: string }[] = [
  { value: "conservative", label: "Conservative", description: "Capital preservation, strict limits" },
  { value: "balanced", label: "Balanced", description: "Moderate risk with guardrails" },
  { value: "aggressive", label: "Aggressive", description: "Higher risk, wider allowance" },
  { value: "custom", label: "Custom", description: "Fully custom rules" },
];

const chainOptions = [
  "Ethereum", "Base", "GOAT Network", "Arbitrum", "Optimism",
  "Polygon", "BSC", "Solana", "Avalanche", "Fantom", "Stellar Testnet", "Stellar Pubnet",
];

const actionOptions = [
  { value: "hold", label: "Hold" },
  { value: "watch", label: "Watch" },
  { value: "reduce_exposure", label: "Reduce exposure" },
  { value: "swap_to_stable", label: "Swap to stable" },
  { value: "prepare_transaction", label: "Prepare transaction" },
  { value: "no_action", label: "No action" },
  { value: "manual_review", label: "Manual review" },
  { value: "avoid", label: "Avoid" },
];

function sliderGroup(
  label: string,
  value: number,
  onChange: (v: number) => void,
  opts?: { min?: number; max?: number; suffix?: string; info?: string },
) {
  const min = opts?.min ?? 0;
  const max = opts?.max ?? 100;
  return (
    <label className="block">
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="text-white/64">{label}</span>
        <span className="font-medium text-[#d9a441]">{value}{opts?.suffix ?? "%"}</span>
      </div>
      {opts?.info ? <div className="mb-2 text-xs text-white/38">{opts.info}</div> : null}
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#d9a441]"
      />
    </label>
  );
}

function numericInput(
  label: string,
  value: number | undefined,
  onChange: (v: number | undefined) => void,
  opts?: { min?: number; max?: number; prefix?: string; suffix?: string; info?: string },
) {
  return (
    <label className="block">
      <div className="mb-2 text-sm text-white/64">{label}</div>
      {opts?.info ? <div className="mb-2 text-xs text-white/38">{opts.info}</div> : null}
      <div className="relative">
        {opts?.prefix ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/38">{opts.prefix}</span>
        ) : null}
        <input
          type="number"
          min={opts?.min ?? 0}
          max={opts?.max}
          value={value ?? ""}
          onChange={(e) => {
            const v = e.target.value === "" ? undefined : Number(e.target.value);
            onChange(v);
          }}
          className="h-11 w-full rounded-xl border border-white/10 bg-white/7 pl-8 pr-4 text-sm text-white outline-none transition placeholder:text-white/30 focus:border-[#d9a441]/60"
        />
        {opts?.suffix ? (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/38">{opts.suffix}</span>
        ) : null}
      </div>
    </label>
  );
}

function multiSelect(
  label: string,
  options: { value: string; label: string }[],
  selected: string[],
  onChange: (v: string[]) => void,
) {
  const [open, setOpen] = useState(false);
  const available = options.filter((o) => !selected.includes(o.value));
  return (
    <div className="block">
      <div className="mb-2 text-sm text-white/64">{label}</div>
      <div className="flex flex-wrap gap-2">
        {selected.map((value) => {
          const opt = options.find((o) => o.value === value);
          return (
            <span
              key={value}
              className="inline-flex items-center gap-1 rounded-full border border-[#d9a441]/30 bg-[#d9a441]/10 px-3 py-1 text-xs text-[#f2c86d]"
            >
              {opt?.label ?? value}
              <button
                type="button"
                onClick={() => onChange(selected.filter((s) => s !== value))}
                className="ml-1 rounded-full p-0.5 transition hover:bg-[#d9a441]/20"
                aria-label={`Remove ${opt?.label ?? value}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        {available.length > 0 ? (
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/7 px-3 py-1 text-xs text-white/54 transition hover:bg-white/12"
            >
              Add <ChevronDown className="h-3 w-3" />
            </button>
            {open ? (
              <div className="absolute left-0 top-full z-10 mt-1 max-h-48 w-48 overflow-y-auto rounded-xl border border-white/10 bg-[#1a1a1a] p-1 shadow-2xl">
                {available.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onMouseDown={() => {
                      onChange([...selected, opt.value]);
                      setOpen(false);
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left text-xs text-white/64 transition hover:bg-white/10"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function RuleForm({ initialRules, onSaved }: { initialRules: UserRule; onSaved?: () => void }) {
  const [rules, setRules] = useState(initialRules);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preset, setPreset] = useState<StrategyPreset>(detectPreset(initialRules));
  const [blockedTokenInput, setBlockedTokenInput] = useState("");

  // Detect preset on load
  useEffect(() => {
    const detected = detectPreset(rules);
    setPreset(detected);
  }, []);

  function applyPreset(p: StrategyPreset) {
    setPreset(p);
    if (p === "custom") return; // Don't override custom values
    const profile = strategyPresets[p];
    setRules((current) => ({
      ...current,
      maxRiskScore: profile.maxRiskScore,
      maxTradePercent: profile.maxTradePercent,
      maxMemeExposurePercent: profile.maxMemeExposurePercent,
      maxDailyTransactionValueUsd: profile.maxDailyTransactionValueUsd,
      maxSingleTokenExposurePercent: profile.maxSingleTokenExposurePercent,
      minStableReservePercent: profile.minStableReservePercent,
      minLiquidityUsd: profile.minLiquidityUsd,
      maxSlippageBps: profile.maxSlippageBps,
      allowedChains: [...profile.allowedChains],
      blockedTokens: [...profile.blockedTokens],
      blockedCategories: [...profile.blockedCategories],
      allowedActions: [...profile.allowedActions],
    }));
  }

  function updateField<K extends keyof UserRule>(key: K, value: UserRule[K]) {
    setRules((current) => ({ ...current, [key]: value }));
    // If editing any field while on a preset, switch to custom
    if (preset !== "custom") {
      setPreset("custom");
    }
  }

  function addBlockedToken() {
    const token = blockedTokenInput.trim();
    if (!token || rules.blockedTokens?.includes(token)) return;
    updateField("blockedTokens", [...(rules.blockedTokens ?? []), token]);
    setBlockedTokenInput("");
  }

  function removeBlockedToken(token: string) {
    updateField("blockedTokens", (rules.blockedTokens ?? []).filter((t) => t !== token));
  }

  async function saveRules() {
    setSaveState("saving");
    setErrorMessage(null);

    try {
      const response = await fetch("/api/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rules),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error?.message ?? data.error ?? "Failed to save rules");
      }

      setSaveState("saved");
      onSaved?.();
      setTimeout(() => {
        if (saveState === "saved") setSaveState("idle");
      }, 3000);
    } catch (error) {
      setSaveState("error");
      setErrorMessage(error instanceof Error ? error.message : "Failed to save rules");
      setTimeout(() => {
        if (saveState === "error") { setSaveState("idle"); setErrorMessage(null); }
      }, 5000);
    }
  }

  const globalActions = rules.allowedActions ?? [];
  const allowedChains = rules.allowedChains ?? [];

  return (
    <div className="space-y-6">
      {/* Preset selector */}
      <section className="glass-panel rounded-lg p-5">
        <h2 className="text-lg font-semibold">Strategy preset</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {presetOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => applyPreset(opt.value)}
              className={`rounded-xl border p-4 text-left transition ${
                preset === opt.value
                  ? "border-[#d9a441] bg-[#d9a441]/10"
                  : "border-white/10 bg-white/6 hover:border-white/20"
              }`}
            >
              <div className={`text-sm font-semibold ${preset === opt.value ? "text-[#f2c86d]" : "text-white/78"}`}>
                {opt.label}
              </div>
              <div className="mt-1 text-xs text-white/42">{opt.description}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Risk limits */}
      <section className="glass-panel rounded-lg p-5">
        <h2 className="text-lg font-semibold">Risk limits</h2>
        <div className="mt-5 grid gap-6 sm:grid-cols-2">
          {sliderGroup("Max Buy Risk", rules.maxRiskScore, (v) => updateField("maxRiskScore", v), { info: "Highest Buy Risk % allowed for any action" })}
          {sliderGroup("Max Trade per Token", rules.maxTradePercent, (v) => updateField("maxTradePercent", v), { info: "Max % of a single holding traded at once" })}
          {sliderGroup("Max Meme Exposure", rules.maxMemeExposurePercent, (v) => updateField("maxMemeExposurePercent", v), { info: "Max % of portfolio in meme/high-risk tokens" })}
          {sliderGroup("Max Single Token Exposure", rules.maxSingleTokenExposurePercent ?? 25, (v) => updateField("maxSingleTokenExposurePercent", v), { info: "Max % of total portfolio in one token" })}
        </div>
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {sliderGroup("Min Stable Reserve", rules.minStableReservePercent ?? 20, (v) => updateField("minStableReservePercent", v), { info: "Minimum % of portfolio held in stablecoins" })}
          {numericInput("Min Liquidity (USD)", rules.minLiquidityUsd, (v) => updateField("minLiquidityUsd", v), { min: 0, prefix: "$", info: "Minimum DEX liquidity for tradeable tokens" })}
          {numericInput("Max Daily Value (USD)", rules.maxDailyTransactionValueUsd, (v) => updateField("maxDailyTransactionValueUsd", v), { min: 0, max: 1_000_000, prefix: "$", info: "Max USD value per day" })}
          {numericInput("Max Slippage (bps)", rules.maxSlippageBps, (v) => updateField("maxSlippageBps", v), { min: 0, max: 10_000, suffix: "bps", info: "Max slippage in basis points" })}
        </div>
      </section>

      {/* Chains & asset blocks */}
      <section className="glass-panel rounded-lg p-5">
        <h2 className="text-lg font-semibold">Chains & blocked assets</h2>
        <div className="mt-5">
          {multiSelect("Allowed chains", chainOptions.map((c) => ({ value: c, label: c })), allowedChains, (v) => updateField("allowedChains", v))}
        </div>

        <div className="mt-5">
          <div className="mb-2 text-sm text-white/64">Blocked tokens / assets</div>
          <div className="text-xs text-white/38 mb-3">
            Chain-aware keys: <code className="text-[#d9a441]">evm:0x...</code> for EVM,{" "}
            <code className="text-[#d9a441]">stellar:CODE:ISSUER</code> for Stellar classic,{" "}
            <code className="text-[#d9a441]">contract:C...</code> for Soroban contracts
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {(rules.blockedTokens ?? []).map((token) => (
              <span
                key={token}
                className="inline-flex items-center gap-1 rounded-full border border-red-300/30 bg-red-400/10 px-3 py-1 text-xs text-red-200"
              >
                <code>{token}</code>
                <button
                  type="button"
                  onClick={() => removeBlockedToken(token)}
                  className="ml-1 rounded-full p-0.5 transition hover:bg-red-400/20"
                  aria-label={`Remove ${token}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={blockedTokenInput}
              onChange={(e) => setBlockedTokenInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); addBlockedToken(); }
              }}
              placeholder="e.g. stellar:USDC:GA5ZSEJYB... or contract:CCW67..."
              className="h-11 flex-1 rounded-xl border border-white/10 bg-white/7 px-4 text-sm text-white outline-none transition placeholder:text-white/30 focus:border-[#d9a441]/60"
            />
            <button
              type="button"
              onClick={addBlockedToken}
              disabled={!blockedTokenInput.trim()}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/7 text-white/54 transition hover:bg-white/12 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-5">
          {multiSelect("Blocked categories",
            [
              { value: "meme", label: "Meme tokens" },
              { value: "privacy", label: "Privacy tokens" },
              { value: "mixer", label: "Mixer protocols" },
              { value: "bridge_token", label: "Bridge tokens" },
            ],
            rules.blockedCategories ?? [],
            (v) => updateField("blockedCategories", v),
          )}
        </div>
      </section>

      {/* Allowed actions */}
      <section className="glass-panel rounded-lg p-5">
        <h2 className="text-lg font-semibold">Allowed actions</h2>
        <div className="mt-4">
          {multiSelect("Permitted recommended actions",
            actionOptions,
            globalActions,
            (v) => updateField("allowedActions", v),
          )}
        </div>
        <div className="mt-4 rounded-xl border border-[#d9a441]/20 bg-[#d9a441]/8 px-4 py-3 text-xs leading-5 text-[#f2c86d]">
          Wallet approval required. Auto-execute is disabled. The server cannot sign any transaction.
        </div>
      </section>

      {/* Save & status */}
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={saveRules}
          disabled={saveState === "saving"}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#d9a441] px-6 text-sm font-semibold text-black transition hover:bg-[#f2c86d] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saveState === "saving" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          {saveState === "saving" ? "Saving..." : "Save rules"}
        </button>

        {saveState === "saved" ? (
          <span className="inline-flex items-center gap-2 text-sm text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            Saved
          </span>
        ) : null}

        {saveState === "error" ? (
          <span className="inline-flex items-center gap-2 text-sm text-red-300">
            <AlertTriangle className="h-4 w-4" />
            {errorMessage ?? "Save failed"}
          </span>
        ) : null}
      </div>
    </div>
  );
}
