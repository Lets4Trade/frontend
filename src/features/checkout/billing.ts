import { z } from "zod";

/**
 * Dados de cobrança do crédito (2026-12-13, pedido do usuário).
 *
 * Vão SÓ para a verificação do banco (3DS), direto do navegador ao script da
 * Braspag — não passam pelo nosso servidor nem são gravados. A Cielo marca
 * cidade, estado e CEP como obrigatórios (e rua para Elo); o CPF é
 * recomendado. Com eles o banco aprova mais sem desafio.
 *
 * Na tela aparecem só CPF e CEP; o resto do endereço surge já preenchido pelo
 * CEP (`fetchCep`). Validação de UX, como o resto do checkout.
 */

const onlyDigits = (value: string) => value.replace(/\D/g, "");

/** Dígitos verificadores do CPF — pega erro de digitação. */
export function isValidCpf(raw: string): boolean {
  const cpf = onlyDigits(raw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(cpf[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}

const text = (max: number) => z.string().trim().max(max, "Texto muito longo.");

export const billingSchema = z.object({
  cpf: z.string().transform(onlyDigits).refine(isValidCpf, { message: "CPF inválido." }),
  zipCode: z
    .string()
    .transform(onlyDigits)
    .refine((v) => v.length === 8, { message: "Informe o CEP." }),
  street: text(60).min(2, "Informe a rua."),
  streetNumber: text(10),
  district: text(60),
  city: text(50).min(2, "Informe a cidade."),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "UF com 2 letras."),
});

export type Billing = z.infer<typeof billingSchema>;
