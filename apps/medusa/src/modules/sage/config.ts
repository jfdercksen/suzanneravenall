/**
 * Sage settings from the environment (names only in docs/golive/sage-link-README.md).
 * Read at call time. Anything that would make the link guess (tax type) or post
 * to the wrong place (cash customer) is a SageConfigError, never a default.
 */

import { SageConfigError } from "./errors"

export type SageAuthMode = "basic" | "oauth"
export type SageCustomerMode = "per_customer" | "cash"

export type SageConfig = {
  authMode: SageAuthMode
  baseUrl: string
  apiKey: string
  companyId: string
  email: string
  password: string
  /** SAGE_TAX_TYPE_ID: required to post an invoice. Null when unset. */
  taxTypeId: number | null
  /** SAGE_INCOME_ACCOUNT_ID: needed for account lines (fallback, discount, charges). */
  incomeAccountId: number | null
  customerMode: SageCustomerMode
  cashCustomerId: number | null
  /** SAGE_CURRENCY_ID_USD: Sage's id of the dollar currency. Unset = USD orders are held. */
  currencyIdUsd: number | null
  /** SAGE_CASH_CUSTOMER_ID_USD: the cash customer for dollar orders (cash mode). */
  cashCustomerIdUsd: number | null
  /** SAGE_SALES_REP_ID: optional, put on the invoice as SalesRepresentativeId. */
  salesRepId: number | null
  /**
   * SAGE_INVOICE_MESSAGE: the invoice's message text, where Carla's invoices carry the
   * banking details (2 Dec 2026). A literal \n in the value is a line break. Unset =
   * DEFAULT_INVOICE_MESSAGE.
   */
  invoiceMessage: string | null
}

export const DEFAULT_INVOICE_MESSAGE = "Thank you for your purchase."


export const DEFAULT_SAGE_BASE_URL = "https://accounting.sageone.co.za/api/2.0.0"

type Env = Record<string, string | undefined>

function optionalId(env: Env, name: string): number | null {
  const raw = (env[name] ?? "").trim()
  if (!raw) return null
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) throw new SageConfigError(`${name} must be a positive whole number`)
  return Number(raw)
}

function invoiceMessage(raw: string | undefined): string | null {
  const text = (raw ?? "").replace(/\\n/g, "\n").trim()
  return text ? text : null
}

export function sageConfigFromEnv(env: Env = process.env): SageConfig {
  const authRaw = (env.SAGE_AUTH ?? "").trim().toLowerCase() || "basic"
  if (authRaw !== "basic" && authRaw !== "oauth") throw new SageConfigError(`SAGE_AUTH must be "basic" or "oauth"`)
  const modeRaw = (env.SAGE_CUSTOMER_MODE ?? "").trim().toLowerCase() || "per_customer"
  if (modeRaw !== "per_customer" && modeRaw !== "cash") throw new SageConfigError(`SAGE_CUSTOMER_MODE must be "per_customer" or "cash"`)
  return {
    authMode: authRaw,
    baseUrl: ((env.SAGE_API_URL ?? "").trim() || DEFAULT_SAGE_BASE_URL).replace(/\/$/, ""),
    apiKey: env.SAGE_API_KEY ?? "",
    companyId: env.SAGE_COMPANY_ID ?? "",
    email: env.SAGE_EMAIL ?? "",
    password: env.SAGE_PASSWORD ?? "",
    taxTypeId: optionalId(env, "SAGE_TAX_TYPE_ID"),
    incomeAccountId: optionalId(env, "SAGE_INCOME_ACCOUNT_ID"),
    customerMode: modeRaw,
    cashCustomerId: optionalId(env, "SAGE_CASH_CUSTOMER_ID"),
    currencyIdUsd: optionalId(env, "SAGE_CURRENCY_ID_USD"),
    cashCustomerIdUsd: optionalId(env, "SAGE_CASH_CUSTOMER_ID_USD"),
    salesRepId: optionalId(env, "SAGE_SALES_REP_ID"),
    invoiceMessage: invoiceMessage(env.SAGE_INVOICE_MESSAGE),
  }
}

/** The tax type the invoice must carry. Never guessed: the company is not VAT registered. */
export function requireTaxTypeId(config: SageConfig): number {
  if (config.taxTypeId === null) {
    throw new SageConfigError("SAGE_TAX_TYPE_ID is not set; the link will not guess a VAT type")
  }
  return config.taxTypeId
}

export type SageCurrency = "ZAR" | "USD"

/** Cash mode needs its customer (one per currency); per_customer returns null. */
export function requireCashCustomerId(config: SageConfig, currency: SageCurrency = "ZAR"): number | null {
  if (config.customerMode !== "cash") return null
  if (currency === "USD") {
    if (config.cashCustomerIdUsd === null) throw new SageConfigError("SAGE_CUSTOMER_MODE=cash needs SAGE_CASH_CUSTOMER_ID_USD for dollar orders")
    return config.cashCustomerIdUsd
  }
  if (config.cashCustomerId === null) throw new SageConfigError("SAGE_CUSTOMER_MODE=cash needs SAGE_CASH_CUSTOMER_ID")
  return config.cashCustomerId
}

/** A dollar invoice needs Sage's currency id. Never guessed. */
export function requireUsdCurrencyId(config: SageConfig): number {
  if (config.currencyIdUsd === null) throw new SageConfigError("SAGE_CURRENCY_ID_USD is not set; dollar orders are held until it is")
  return config.currencyIdUsd
}
