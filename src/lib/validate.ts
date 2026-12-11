// Runtime validation (Zod) for every external API response.
// The CoinGecko SDK gives us TypeScript types, but types are compile-time
// only: a field can still arrive null, missing, or mistyped at runtime.
// Nothing the agent prints is trusted until it passes one of these schemas.

import { z } from 'zod'

const nullableNumber = z.number().nullable()
const nullableString = z.string().nullable()

export const searchCoinSchema = z.object({
  id: z.string(),
  name: z.string(),
  symbol: z.string(),
  market_cap_rank: z.number().nullable(),
  thumb: z.string().optional(),
  large: z.string().optional(),
})
export const searchResponseSchema = z.object({ coins: z.array(searchCoinSchema) })

export const marketsRowSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  image: z.string().optional(),
  current_price: nullableNumber,
  market_cap: nullableNumber,
  fully_diluted_valuation: nullableNumber,
  total_volume: nullableNumber,
  price_change_percentage_24h: nullableNumber,
  market_cap_rank: z.number().nullable(),
  circulating_supply: nullableNumber,
  total_supply: nullableNumber,
  ath: nullableNumber,
  ath_change_percentage: nullableNumber,
  last_updated: nullableString,
})
export const marketsResponseSchema = z.array(marketsRowSchema)

export const marketChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number()])),
  market_caps: z.array(z.tuple([z.number(), z.number()])).optional(),
  total_volumes: z.array(z.tuple([z.number(), z.number()])).optional(),
})

export const coinDetailSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  categories: z.array(z.string()),
  platforms: z.record(z.string(), z.string()),
  description: z.object({ en: z.string().optional() }).optional(),
})

export const categoryRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  market_cap: nullableNumber,
  volume_24h: nullableNumber,
})
export const categoriesResponseSchema = z.array(categoryRowSchema)

// GeckoTerminal (api.geckoterminal.com) — CoinGecko's onchain/DEX product,
// used keyless for Solana onchain data (see onchain.ts).
export const gtTokenSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string(),
      symbol: z.string(),
      decimals: z.number().nullable().optional(),
      coingecko_coin_id: nullableString.optional(),
      price_usd: nullableString.optional(),
      fdv_usd: nullableString.optional(),
      market_cap_usd: nullableString.optional(),
      total_supply: nullableString.optional(),
      normalized_total_supply: nullableString.optional(),
      volume_usd: z.object({ h24: nullableString.optional() }).optional(),
      total_reserve_in_usd: nullableString.optional(),
    }),
    relationships: z
      .object({
        top_pools: z.object({ data: z.array(z.object({ id: z.string() })) }).optional(),
      })
      .optional(),
  }),
})

export const gtPoolSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string(),
      base_token_price_usd: nullableString.optional(),
      reserve_in_usd: nullableString.optional(),
      pool_created_at: nullableString.optional(),
      fdv_usd: nullableString.optional(),
      volume_usd: z
        .object({ h24: nullableString.optional(), h6: nullableString.optional() })
        .optional(),
      transactions: z
        .object({
          h24: z.object({ buys: z.number().optional(), sells: z.number().optional() }).optional(),
        })
        .optional(),
    }),
    relationships: z
      .object({ dex: z.object({ data: z.object({ id: z.string() }).nullable() }).optional() })
      .optional(),
  }),
})

export const gtInfoSchema = z.object({
  data: z.object({
    attributes: z.object({
      description: nullableString.optional(),
      websites: z.array(z.string()).optional(),
      twitter_handle: nullableString.optional(),
      discord_url: nullableString.optional(),
      telegram_handle: nullableString.optional(),
    }),
  }),
})

// CoinGecko onchain token info (needs a Demo/Pro key) — attributes include
// mint/freeze authority and holder distribution (Beta).
export const cgTokenInfoSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string(),
      symbol: z.string(),
      coingecko_coin_id: nullableString.optional(),
      decimals: z.number().optional(),
      description: nullableString.optional(),
      websites: z.array(z.string()).optional(),
      twitter_handle: nullableString.optional(),
      gt_score: z.number().optional(),
      gt_verified: z.boolean().optional(),
      mint_authority: nullableString.optional(),
      freeze_authority: nullableString.optional(),
      holders: z
        .object({
          count: z.number().optional(),
          distribution_percentage: z.record(z.string(), z.number()).optional(),
        })
        .optional(),
    }),
  }),
})

export const cgTokenDataSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string(),
      symbol: z.string(),
      price_usd: nullableString.optional(),
      fdv_usd: nullableString.optional(),
      market_cap_usd: nullableString.optional(),
      total_supply: nullableString.optional(),
      volume_usd: z.object({ h24: nullableString.optional() }).optional(),
      total_reserve_in_usd: nullableString.optional(),
    }),
    relationships: z
      .object({
        top_pools: z.object({ data: z.array(z.object({ id: z.string() })) }).optional(),
      })
      .optional(),
  }),
})

export type MarketsRow = z.infer<typeof marketsRowSchema>
export type SearchCoin = z.infer<typeof searchCoinSchema>
