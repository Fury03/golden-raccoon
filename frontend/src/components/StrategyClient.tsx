"use client";

import { useEffect, useState } from "react";
import { RuleForm } from "@/components/RuleForm";
import type { UserRule } from "@/server/types";
import { getDefaultRules } from "@/server/rules/defaultRules";
import { Loader2, AlertTriangle } from "lucide-react";

export function StrategyClient({ initialRules }: { initialRules?: UserRule }) {
  const [rules, setRules] = useState<UserRule | null>(initialRules ?? null);
  const [loading, setLoading] = useState(!initialRules);
  const [error, setError] = useState<string | null>(null);
  const [walletAddress, setWalletAddress] = useState("");

  // Attempt to load rules from the API (wallet-scoped if provided)
  useEffect(() => {
    if (initialRules) return;

    async function loadRules() {
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        if (walletAddress.trim()) params.set("walletAddress", walletAddress.trim());

        const response = await fetch(`/api/rules?${params.toString()}`);
        if (!response.ok) throw new Error("Failed to load rules");

        const data = (await response.json()) as UserRule;
        setRules(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load rules");
        // Fall back to defaults
        setRules(getDefaultRules(walletAddress || "0xDemoWallet"));
      } finally {
        setLoading(false);
      }
    }

    loadRules();
  }, [walletAddress]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <section className="flex items-end justify-between gap-4 border-b border-white/10 pb-4">
          <h1 className="text-3xl font-semibold tracking-tight">Risk rules</h1>
        </section>
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-[#d9a441]" />
        </div>
      </div>
    );
  }

  if (error && !rules) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <section className="flex items-end justify-between gap-4 border-b border-white/10 pb-4">
          <h1 className="text-3xl font-semibold tracking-tight">Risk rules</h1>
        </section>
        <div className="flex items-center gap-3 rounded-xl border border-red-300/25 bg-red-500/10 p-4 text-sm text-red-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="flex flex-col gap-4 border-b border-white/10 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Risk rules</h1>
          <p className="mt-2 text-sm text-white/46">
            Configure strategy profiles and rules. Wallet approval is mandatory for execution.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-white/46">
          <span className="inline-block h-2 w-2 rounded-full bg-[#d9a441]" />
          Approval-only mode
        </div>
      </section>

      {rules ? (
        <RuleForm
          key={rules.walletAddress}
          initialRules={rules}
          onSaved={() => {
            // Reload rules after save to confirm persistence
            setLoading(true);
            fetch(`/api/rules?walletAddress=${encodeURIComponent(rules.walletAddress)}`)
              .then((res) => res.ok ? res.json() : null)
              .then((data) => {
                if (data) setRules(data);
              })
              .finally(() => setLoading(false));
          }}
        />
      ) : null}
    </div>
  );
}
