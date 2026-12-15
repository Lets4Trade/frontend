import { createHash } from "node:crypto";

/**
 * Dados do comprador para as "conversões otimizadas" do Google Ads
 * (2026-12-15, pedido do usuário; "in-page code" do diagnóstico da conversão).
 *
 * O Google casa a compra com a conta de quem clicou no anúncio pelo SHA-256 do
 * e-mail e do telefone. O hash é feito AQUI, no servidor: o e-mail e o telefone
 * não vão abertos para a camada de dados, onde qualquer tag do contêiner os
 * leria. Hash de e-mail continua sendo dado pessoal — por isso só sai com
 * Publicidade aceita (`trackPurchase`).
 *
 * Só o mínimo: nome e endereço ajudariam pouco e exigem o CEP, que não guardamos.
 * Formatos: https://support.google.com/google-ads/answer/13258081
 */
export type PurchaseUserData = { sha256_email_address: string; sha256_phone_number?: string };

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** Minúsculo, sem espaços; no Gmail, sem os pontos antes do @. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.replace(/\s+/g, "").toLowerCase();
  const match = /^([^@]+)@([^@]+\.[^@]+)$/.exec(email);
  if (!match) return null;
  const [, user, domain] = match;
  if (domain !== "gmail.com" && domain !== "googlemail.com") return email;
  const plain = user.replace(/\./g, "");
  return plain ? `${plain}@${domain}` : null;
}

/** E.164 (`+5511999999999`). O WhatsApp é guardado como foi digitado; na dúvida, fica fora. */
export function normalizePhone(raw: string): string | null {
  const value = raw.trim();
  const digits = value.replace(/\D/g, "");
  if (value.startsWith("+")) return /^[1-9]\d{10,14}$/.test(digits) ? `+${digits}` : null;
  if (/^[1-9]\d{9,10}$/.test(digits)) return `+55${digits}`;
  return /^55\d{10,11}$/.test(digits) ? `+${digits}` : null;
}

/** `null` sem e-mail válido: o Google não aceita o telefone sozinho. */
export function purchaseUserData(input: { email: string; whatsapp: string }): PurchaseUserData | null {
  const email = normalizeEmail(input.email);
  if (!email) return null;
  const phone = normalizePhone(input.whatsapp);
  return { sha256_email_address: sha256(email), ...(phone ? { sha256_phone_number: sha256(phone) } : {}) };
}
