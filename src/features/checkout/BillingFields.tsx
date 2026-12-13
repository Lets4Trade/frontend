"use client";

import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { fieldSurface } from "@/components/ui/Field";
import { TextField } from "@/components/ui/TextField";
import { cn } from "@/lib/cn";
import { fetchCep } from "@/features/payment/api";

type Address = { street: string; streetNumber: string; district: string; city: string; state: string };
type Status = "idle" | "loading" | "found" | "missing";

const EMPTY: Address = { street: "", streetNumber: "", district: "", city: "", state: "" };

/**
 * CPF e endereço de cobrança do crédito (2026-12-13, pedido do usuário).
 *
 * Formulário enxuto: aparecem só CPF e CEP. Com o CEP achado, o endereço vira
 * UMA linha (resumo + campo do número) e "Alterar" abre a edição — ela também
 * abre sozinha quando o CEP não é achado ou vem sem rua (2026-12-13, pedido
 * do usuário: "o formulário ficou muito grande").
 *
 * Os dados vão só à verificação do banco (3DS) — ver `billing.ts`. Os campos
 * têm `name` e são lidos pelo `FormData` do checkout, como os do cartão.
 */
export function BillingFields({ errors }: { errors: Record<string, string> }) {
  const [zip, setZip] = useState("");
  const [address, setAddress] = useState<Address>(EMPTY);
  const [status, setStatus] = useState<Status>("idle");
  // Muda a cada resposta do CEP — o foco roda de novo mesmo de "achado" para "achado".
  const [lookups, setLookups] = useState(0);
  // Edição do endereço aberta (CEP sem rua, não achado, ou "Alterar").
  const [editing, setEditing] = useState(false);
  const looked = useRef("");
  const numberRef = useRef<HTMLInputElement>(null);
  const streetRef = useRef<HTMLInputElement>(null);
  const focusAfterLookup = useRef<"number" | "street" | null>(null);

  const digits = zip.replace(/\D/g, "");

  useEffect(() => {
    if (digits.length !== 8 || digits === looked.current) return;
    looked.current = digits;
    const controller = new AbortController();
    setStatus("loading");
    fetchCep(digits, controller.signal).then((found) => {
      if (controller.signal.aborted) return;
      if (found) {
        setAddress((current) => ({
          street: found.street,
          // O número é da pessoa, não do CEP: fica o que ela já digitou.
          streetNumber: current.streetNumber,
          district: found.district,
          city: found.city,
          state: found.state,
        }));
        setStatus("found");
        setEditing(!found.street);
        // CEP de cidade pequena vem sem rua: aí o foco vai para a rua.
        focusAfterLookup.current = found.street ? "number" : "street";
        setLookups((n) => n + 1);
      } else {
        setAddress((current) => ({ ...EMPTY, streetNumber: current.streetNumber }));
        setStatus("missing");
        setEditing(true);
        focusAfterLookup.current = "street";
        setLookups((n) => n + 1);
      }
    });
    return () => {
      controller.abort();
      // Abortada antes de responder: o mesmo CEP pode ser buscado de novo.
      if (looked.current === digits) looked.current = "";
    };
  }, [digits]);

  // Foco no próximo campo a digitar, depois que ele aparece na tela.
  useEffect(() => {
    const target = focusAfterLookup.current;
    if (!target) return;
    focusAfterLookup.current = null;
    (target === "number" ? numberRef : streetRef).current?.focus();
  }, [lookups]);

  const set = (key: keyof Address) => (event: { currentTarget: HTMLInputElement }) => {
    const value = event.currentTarget.value;
    setAddress((current) => ({ ...current, [key]: value }));
  };

  const revealed = digits.length === 8 && (status === "found" || status === "missing");
  // Erro num campo escondido no resumo abre a edição — senão ele não aparece.
  const open = editing || Boolean(errors.street || errors.city || errors.state || errors.district);
  const addressErrors = [errors.street, errors.streetNumber, errors.district, errors.city, errors.state].filter(Boolean);

  const numberInput = (
    <CompactInput
      ref={numberRef}
      name="streetNumber"
      aria-label="Número"
      inputMode="numeric"
      maxLength={10}
      placeholder="Nº"
      value={address.streetNumber}
      onChange={set("streetNumber")}
      invalid={Boolean(errors.streetNumber)}
    />
  );

  return (
    <>
      <div className="grid grid-cols-2 gap-x-[16px] lg:grid-cols-[225px_225px] lg:gap-x-[26px]">
        <TextField name="cpf" label="CPF do titular *" type="text" mask="cpf" placeholder="000.000.000-00" error={errors.cpf} />
        <TextField
          name="zipCode"
          label="CEP *"
          type="text"
          mask="cep"
          autoComplete="postal-code"
          placeholder="00000-000"
          value={zip}
          onChange={(event) => setZip(event.currentTarget.value)}
          error={errors.zipCode}
        />
      </div>

      {digits.length === 8 && status === "loading" ? (
        <p role="status" className="-mt-[12px] font-helvetica text-[13px] leading-[18px] text-brand-placeholder">
          Buscando endereço…
        </p>
      ) : null}

      {revealed && !open ? (
        // Resumo: o endereço numa linha, o número ao lado. Os valores seguem
        // no formulário pelos campos escondidos.
        <div className="-mt-[10px] grid grid-cols-[1fr_96px] gap-x-[12px]">
          <div className="flex h-[50px] min-w-0 items-center gap-[10px] rounded-full border-2 border-[var(--brand-stroke-soft)] bg-[image:var(--brand-surface-fill)] pr-[6px] pl-[20px]">
            <p className="flex min-w-0 flex-1 flex-col leading-[16px]" title={`${address.street} · ${place(address)}`}>
              <span className="truncate font-poppins text-[14px] text-white">{address.street}</span>
              <span className="truncate font-poppins text-[12px] text-white/60">{place(address)}</span>
            </p>
            <button
              type="button"
              onClick={() => {
                setEditing(true);
                focusAfterLookup.current = "street";
                setLookups((n) => n + 1);
              }}
              className="h-[36px] shrink-0 rounded-full px-[12px] font-poppins text-[12px] font-bold text-brand-orange transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none"
            >
              Alterar
            </button>
          </div>
          {numberInput}
          <input type="hidden" name="street" value={address.street} />
          <input type="hidden" name="district" value={address.district} />
          <input type="hidden" name="city" value={address.city} />
          <input type="hidden" name="state" value={address.state} />
        </div>
      ) : null}

      {revealed && open ? (
        // Edição compacta: duas linhas sem rótulo grande (o placeholder diz o campo).
        <div className="-mt-[10px] flex flex-col gap-[12px]">
          {status === "missing" ? (
            <p role="status" className="font-helvetica text-[13px] leading-[18px] text-brand-placeholder">
              Não achamos este CEP. Preencha o endereço.
            </p>
          ) : null}
          <div className="grid grid-cols-[1fr_96px] gap-x-[12px]">
            <CompactInput
              ref={streetRef}
              name="street"
              aria-label="Rua"
              autoComplete="address-line1"
              maxLength={60}
              placeholder="Rua *"
              value={address.street}
              onChange={set("street")}
              invalid={Boolean(errors.street)}
            />
            {numberInput}
          </div>
          <div className="grid grid-cols-[1fr_1fr_72px] gap-x-[12px]">
            <CompactInput
              name="district"
              aria-label="Bairro"
              maxLength={60}
              placeholder="Bairro"
              value={address.district}
              onChange={set("district")}
              invalid={Boolean(errors.district)}
            />
            <CompactInput
              name="city"
              aria-label="Cidade"
              autoComplete="address-level2"
              maxLength={50}
              placeholder="Cidade *"
              value={address.city}
              onChange={set("city")}
              invalid={Boolean(errors.city)}
            />
            <CompactInput
              name="state"
              aria-label="UF"
              autoComplete="address-level1"
              autoCapitalize="characters"
              maxLength={2}
              placeholder="UF *"
              value={address.state}
              onChange={(event) => {
                const value = event.currentTarget.value.toUpperCase().replace(/[^A-Z]/g, "");
                setAddress((current) => ({ ...current, state: value }));
              }}
              invalid={Boolean(errors.state)}
              className="px-[14px] text-center"
            />
          </div>
        </div>
      ) : null}

      {revealed && addressErrors.length > 0 ? (
        <p role="alert" className="-mt-[12px] font-helvetica text-[13px] leading-[18px] text-red-9">
          {addressErrors.join(" ")}
        </p>
      ) : null}
    </>
  );
}

/** "Bela Vista · São Paulo/SP" — a 2ª linha do resumo, embaixo da rua. */
function place(address: Address): string {
  return [address.district, `${address.city}/${address.state}`].filter(Boolean).join(" · ");
}

/** Campo sem rótulo visível (o `aria-label` nomeia), na mesma pílula dos outros. */
const CompactInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
>(function CompactInput({ invalid, className, ...props }, ref) {
  return (
    <input
      ref={ref}
      type="text"
      aria-invalid={invalid || undefined}
      className={cn(fieldSurface(invalid ? "erro" : undefined), "h-[50px] min-w-0 rounded-full px-[18px]", className)}
      {...props}
    />
  );
});
