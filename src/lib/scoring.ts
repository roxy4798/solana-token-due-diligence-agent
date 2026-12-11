// Deterministic risk scoring — the agent's own computation, NOT a CoinGecko
// field. Pure functions, covered by unit tests (test/scoring.test.ts).
// Start at 100, deduct for each risk signal. Thresholds are documented in
// the README so the verdict is reproducible from the same data.

import type { RiskFlag, SourceRef } from './types'

export interface ScoreInputs {
  mintAuthority: string | null | undefined // null = revoked (good); string = active
  freezeAuthority: string | null | undefined
  mintAuthorityKnown: boolean
  freezeAuthorityKnown: boolean
  top10SharePct: number | null
  holdersKnown: boolean
  topPoolLiquidityUsd: number | null
  poolAgeDays: number | null
  priceChange24h: number | null
  volumeToMcap: number | null // 24h volume / market cap
  fdvToMcap: number | null
  change30dPct: number | null
  athDrawdownPct: number | null // negative number, e.g. -79 means 79% below ATH
}

export interface ScoreResult {
  score: number
  verdict: string
  verdictTone: 'good' | 'mixed' | 'bad'
  flags: RiskFlag[]
}

function flag(
  severity: RiskFlag['severity'],
  title: string,
  detail: string,
  source: SourceRef,
): RiskFlag {
  return { severity, title, detail, source }
}

export function scoreToken(input: ScoreInputs, src: (label: string) => SourceRef): ScoreResult {
  let score = 100
  const flags: RiskFlag[] = []

  if (input.mintAuthorityKnown && input.mintAuthority) {
    score -= 25
    flags.push(
      flag(
        'high',
        'Mint authority is still active',
        `The mint authority (${input.mintAuthority.slice(0, 8)}…) can mint new tokens, so supply is not fixed.`,
        src('Mint authority'),
      ),
    )
  } else if (input.mintAuthorityKnown) {
    flags.push(
      flag(
        'low',
        'Mint authority revoked',
        'No one can mint new tokens of this mint.',
        src('Mint authority'),
      ),
    )
  }

  if (input.freezeAuthorityKnown && input.freezeAuthority) {
    score -= 15
    flags.push(
      flag(
        'high',
        'Freeze authority is still active',
        'The freeze authority can freeze holder accounts.',
        src('Freeze authority'),
      ),
    )
  } else if (input.freezeAuthorityKnown) {
    flags.push(
      flag(
        'low',
        'Freeze authority revoked',
        'No one can freeze holder accounts.',
        src('Freeze authority'),
      ),
    )
  }

  if (input.holdersKnown && input.top10SharePct !== null) {
    if (input.top10SharePct > 50) {
      score -= 20
      flags.push(
        flag(
          'high',
          `Top-10 holders own ${input.top10SharePct.toFixed(1)}% of supply`,
          'A small group can move the price sharply if they sell.',
          src('Holder concentration'),
        ),
      )
    } else if (input.top10SharePct > 30) {
      score -= 10
      flags.push(
        flag(
          'medium',
          `Top-10 holders own ${input.top10SharePct.toFixed(1)}% of supply`,
          'Ownership is fairly concentrated.',
          src('Holder concentration'),
        ),
      )
    } else {
      flags.push(
        flag(
          'low',
          `Top-10 holders own ${input.top10SharePct.toFixed(1)}% of supply`,
          'Ownership is relatively spread out.',
          src('Holder concentration'),
        ),
      )
    }
  } else {
    flags.push(
      flag(
        'info',
        'Holder concentration unknown',
        'No holder distribution was available from any source, so concentration could not be scored.',
        src('Holder concentration'),
      ),
    )
  }

  if (input.topPoolLiquidityUsd !== null) {
    if (input.topPoolLiquidityUsd < 50_000) {
      score -= 20
      flags.push(
        flag(
          'high',
          'Very thin liquidity in the top pool',
          'Small trades can move the price a lot, and exiting a position may be costly.',
          src('Pool liquidity'),
        ),
      )
    } else if (input.topPoolLiquidityUsd < 250_000) {
      score -= 10
      flags.push(
        flag(
          'medium',
          'Thin liquidity in the top pool',
          'Liquidity is low relative to typical mid-cap tokens.',
          src('Pool liquidity'),
        ),
      )
    }
  }

  if (input.poolAgeDays !== null) {
    if (input.poolAgeDays < 7) {
      score -= 15
      flags.push(
        flag(
          'high',
          `Top pool is only ${input.poolAgeDays.toFixed(0)} days old`,
          'Very new pools have no track record.',
          src('Pool age'),
        ),
      )
    } else if (input.poolAgeDays < 30) {
      score -= 10
      flags.push(
        flag(
          'medium',
          `Top pool is only ${input.poolAgeDays.toFixed(0)} days old`,
          'The pool is young.',
          src('Pool age'),
        ),
      )
    }
  }

  if (input.priceChange24h !== null && input.priceChange24h < -25) {
    score -= 5
    flags.push(
      flag(
        'medium',
        `Price fell ${input.priceChange24h.toFixed(1)}% in 24h`,
        'Sharp short-term drop — check what happened before assuming a bounce.',
        src('Price change 24h'),
      ),
    )
  }

  if (input.volumeToMcap !== null) {
    if (input.volumeToMcap < 0.01) {
      score -= 10
      flags.push(
        flag(
          'medium',
          'Very low trading activity vs market cap',
          '24h volume is under 1% of market cap — the token barely trades.',
          src('Volume / market cap'),
        ),
      )
    } else if (input.volumeToMcap < 0.05) {
      score -= 5
      flags.push(
        flag(
          'low',
          'Low trading activity vs market cap',
          '24h volume is under 5% of market cap.',
          src('Volume / market cap'),
        ),
      )
    }
  }

  if (input.fdvToMcap !== null) {
    if (input.fdvToMcap > 10) {
      score -= 10
      flags.push(
        flag(
          'medium',
          `Fully diluted valuation is ${input.fdvToMcap.toFixed(1)}× market cap`,
          'Most supply is not circulating yet — future unlocks can dilute holders.',
          src('FDV / market cap'),
        ),
      )
    } else if (input.fdvToMcap > 5) {
      score -= 5
      flags.push(
        flag(
          'low',
          `Fully diluted valuation is ${input.fdvToMcap.toFixed(1)}× market cap`,
          'A large share of supply is not circulating yet.',
          src('FDV / market cap'),
        ),
      )
    }
  }

  if (input.change30dPct !== null && input.change30dPct < -50) {
    score -= 10
    flags.push(
      flag(
        'medium',
        `Price is down ${Math.abs(input.change30dPct).toFixed(0)}% over 30 days`,
        'Sustained downtrend over the last month.',
        src('Price change 30d'),
      ),
    )
  }

  if (input.athDrawdownPct !== null && input.athDrawdownPct < -90) {
    score -= 5
    flags.push(
      flag(
        'low',
        `Price is ${Math.abs(input.athDrawdownPct).toFixed(0)}% below its all-time high`,
        'Deep drawdown from ATH — context, not a verdict on its own.',
        src('ATH drawdown'),
      ),
    )
  }

  score = Math.max(0, Math.min(100, Math.round(score)))
  const verdict =
    score >= 80
      ? 'Lower risk signals — no major red flags in the data checked.'
      : score >= 60
        ? 'Mixed signals — some risks found; check the flags before deciding anything.'
        : 'Elevated risk signals — several red flags; treat with extra caution.'
  const verdictTone: ScoreResult['verdictTone'] =
    score >= 80 ? 'good' : score >= 60 ? 'mixed' : 'bad'
  return { score, verdict, verdictTone, flags }
}
