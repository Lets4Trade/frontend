"use client";

import { Eye, EyeOff } from "lucide-react";
import { forwardRef, useId, useState, type ChangeEvent, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { applyMask, MASKS, type MaskKind } from "@/lib/masks";
import { Field, fieldSurface } from "./Field";

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  /** Mensagem de erro já traduzida. Quando presente, o campo entra em estado inválido. */
  error?: string;
  /**
   * Máscara aplicada a cada tecla (`phone`, `cnpj`, `cpf`, `cep`, `cardNumber` ou `cardExpiry`, ver `lib/masks.ts`).
   *
   * Funciona com campo controlado (`value` + `onChange`) e não controlado
   * (`defaultValue` + `FormData`): a máscara reescreve o próprio `<input>`
   * ANTES do `onChange` de quem usa, então o valor que chega lá — e no
   * `FormData` — já está formatado.
   */
  mask?: MaskKind;
};

/** Teclado e tamanho máximo que cada máscara pede. */
const MASK_ATTRS: Record<MaskKind, InputHTMLAttributes<HTMLInputElement>> = {
  // "+55 (11) 91234-5678" tem 19; "+" + 15 dígitos, 16.
  phone: { inputMode: "tel", maxLength: 20 },
  // CNPJ alfanumérico pede teclado de texto; "00.000.000/0000-00" tem 18.
  cnpj: { inputMode: "text", maxLength: 18, autoCapitalize: "characters" },
  // "MM/AA" tem 5, mas o campo aceita 7 para um "12/2025" colado chegar
  // inteiro à máscara, que o reduz a "12/25".
  cardExpiry: { inputMode: "numeric", maxLength: 7 },
  // "000.000.000-00" tem 14; "00000-000", 9.
  cpf: { inputMode: "numeric", maxLength: 14 },
  cep: { inputMode: "numeric", maxLength: 9 },
  // 19 dígitos em 5 grupos: 23 com os espaços.
  cardNumber: { inputMode: "numeric", maxLength: 23 },
};

/**
 * Campo de texto: pílula de 50px (raio 25 no design → `rounded-full`).
 *
 * Acessibilidade — o erro é ligado ao input por `aria-describedby` e anunciado
 * via `role="alert"` no `Field`, então leitor de tela informa a falha sem
 * depender da cor. `aria-invalid` marca o estado para tecnologia assistiva.
 *
 * `forwardRef` porque formulários costumam querer foco programático no primeiro
 * campo inválido.
 */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField(
    { label, error, className, id, mask, onChange, value, defaultValue, type, ...props },
    ref,
  ) {
    const generatedId = useId();
    // Olho de mostrar/ocultar em TODO campo de senha (2026-12-01, pedido do
    // usuário: login, cadastro e recuperar senha). Começa oculta; o botão só
    // troca o `type` — o valor não sai do campo.
    const isPassword = type === "password";
    const [revealed, setRevealed] = useState(false);
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;

    // Valor vindo do banco pode ser anterior à máscara ("11912345678"): exibe
    // já formatado. Só texto — número ou array passa como veio.
    const format = mask ? MASKS[mask] : null;
    const shown = format && typeof value === "string" ? format(value) : value;
    const initial =
      format && typeof defaultValue === "string" ? format(defaultValue) : defaultValue;

    function handleChange(event: ChangeEvent<HTMLInputElement>) {
      if (mask) {
        const inputType = (event.nativeEvent as InputEvent).inputType ?? "";
        applyMask(event.currentTarget, mask, inputType.startsWith("delete"));
      }
      onChange?.(event);
    }

    return (
      <Field label={label} htmlFor={inputId} error={error} errorId={errorId}>
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={cn(fieldSurface(error), "h-[50px] rounded-full", isPassword && "pr-[56px]", className)}
            {...(mask ? MASK_ATTRS[mask] : {})}
            {...props}
            type={isPassword && revealed ? "text" : type}
            {...(value !== undefined ? { value: shown } : {})}
            {...(defaultValue !== undefined ? { defaultValue: initial } : {})}
            onChange={mask || onChange ? handleChange : undefined}
          />
          {isPassword ? (
            <button
              type="button"
              onClick={() => setRevealed((current) => !current)}
              aria-label={revealed ? "Ocultar senha" : "Mostrar senha"}
              aria-pressed={revealed}
              aria-controls={inputId}
              className="absolute top-1/2 right-[14px] flex size-[36px] -translate-y-1/2 items-center justify-center rounded-full text-brand-fg-subtle transition-colors hover:text-white focus-visible:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
            >
              {revealed ? <EyeOff aria-hidden className="size-[20px]" /> : <Eye aria-hidden className="size-[20px]" />}
            </button>
          ) : null}
        </div>
      </Field>
    );
  },
);
