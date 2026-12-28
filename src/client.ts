/**
 * @fileoverview Lightweight API client for @kkhay/react
 * @license MIT
 */

import type { CreateInvoiceOptions, InvoiceData } from "./types/index.js";

/**
 * Structured API error returned by K Khay Gateway endpoints.
 */
export class KkhayApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly retryAfter?: number;

  constructor(status: number, message: string, code?: string, retryAfter?: number) {
    super(message);
    this.name = "KkhayApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    Object.setPrototypeOf(this, KkhayApiError.prototype);
  }
}

function buildApiError(res: Response, data: Record<string, unknown>, fallback: string): KkhayApiError {
  const message =
    (typeof data?.message === "string" ? data.message : undefined) ||
    (typeof data?.error === "string" ? data.error : undefined) ||
    `${fallback} (${res.status})`;
  const code = typeof data?.code === "string" ? data.code : undefined;
  let retryAfter: number | undefined;
  if (res.status === 429) {
    const headerVal = res.headers?.get?.("retry-after");
    const parsedHeader = headerVal ? Number(headerVal) : NaN;
    if (Number.isFinite(parsedHeader) && parsedHeader > 0) {
      retryAfter = parsedHeader;
    } else if (typeof data?.retryAfter === "number" && data.retryAfter > 0) {
      retryAfter = data.retryAfter;
    }
  }
  return new KkhayApiError(res.status, message, code, retryAfter);
}

export class KkhayApiClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(apiKey: string, baseUrl: string = "https://api.kkhay.com") {
    this.apiKey = apiKey.trim();
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  private buildUrl(path: string): string {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    if (this.baseUrl.endsWith("/api") || this.baseUrl.includes("api.")) {
      return `${this.baseUrl}${cleanPath}`;
    }
    return `${this.baseUrl}/api${cleanPath}`;
  }

  public async createInvoice(options: CreateInvoiceOptions): Promise<InvoiceData> {
    const currency = (options.currency || options.priceCurrency || "USD").toUpperCase();
    const amount = Number(options.amount ?? options.priceAmount ?? 0);

    const payload = {
      orderId: options.orderId || `web_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      amount,
      priceAmount: amount,
      currency,
      priceCurrency: currency,
      payNetwork: options.payNetwork ? options.payNetwork.toLowerCase() : undefined,
      payToken: options.payToken ? options.payToken.toUpperCase() : undefined,
      title: options.title || "Checkout",
      description: options.description,
      customerName: options.customerName || options.customer?.name,
      customerEmail: options.customerEmail || options.customer?.email,
      customer: options.customer,
      ipnCallbackUrl: options.ipnCallbackUrl,
      metadata: {
        source: "react-sdk",
        ...options.metadata,
      },
      redirectUrl: options.redirectUrl || options.returnUrl || (typeof window !== "undefined" ? window.location.href : undefined),
      cancelUrl: options.cancelUrl,
    };

    const res = await fetch(this.buildUrl("/v1/gateway/invoices"), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "User-Agent": "@kkhay/react/1.0.5",
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw buildApiError(res, data, "Failed to create invoice");
    }

    const rawInvoice = (data.invoice || data.data || data) as Record<string, unknown>;
    const checkoutUrl = String(rawInvoice.hostedUrl || rawInvoice.checkoutUrl || "");

    return {
      ...rawInvoice,
      checkoutUrl,
      hostedUrl: checkoutUrl,
      amount: Number(rawInvoice.amount ?? rawInvoice.priceAmount ?? amount),
      currency: String(rawInvoice.currency || rawInvoice.priceCurrency || currency).toUpperCase(),
    } as InvoiceData;
  }

  public async getInvoice(id: string): Promise<InvoiceData> {
    const res = await fetch(this.buildUrl(`/v1/gateway/invoices/${encodeURIComponent(id.trim())}`), {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-api-key": this.apiKey,
        "User-Agent": "@kkhay/react/1.0.5",
      },
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw buildApiError(res, data, "Failed to fetch invoice");
    }

    const rawInvoice = (data.invoice || data.data || data) as Record<string, unknown>;
    const checkoutUrl = String(rawInvoice.hostedUrl || rawInvoice.checkoutUrl || "");

    return {
      ...rawInvoice,
      checkoutUrl,
      hostedUrl: checkoutUrl,
      amount: Number(rawInvoice.amount ?? rawInvoice.priceAmount ?? 0),
      currency: String(rawInvoice.currency || rawInvoice.priceCurrency || "USD").toUpperCase(),
    } as InvoiceData;
  }

  public async checkHealth(): Promise<{ status: string }> {
    const res = await fetch(this.buildUrl("/health"), {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "@kkhay/react/1.0.5",
      },
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw buildApiError(res, data, "Health check failed");
    }
    return data as { status: string };
  }
}
