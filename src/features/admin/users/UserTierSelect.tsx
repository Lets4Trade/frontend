"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SelectField } from "@/components/ui/SelectField";
import { ACTION_FAILED_MESSAGE, runAction } from "@/lib/safeAction";
import { setUserTierAction } from "./actions";
import { TIER_AUTO, type TierOption } from "./types";

/**
 * Coluna "Fidelidade" da lista de usuários (2026-12-05, pedido do usuário:
 * trocar o nível clicando, sem abrir a ficha de cada um).
 *
 * As mesmas opções do campo do modal: "Automático" segue o total gasto (e
 * mostra o nível de hoje); um nível escolhido é o MÍNIMO — a conta continua
 * subindo com as compras e só não cai abaixo dele (2026-12-05). Escolher já grava —
 * a lista mostra o novo valor na hora e volta ao anterior se a gravação falhar.
 */
export function UserTierSelect({
  userId,
  userName,
  tier,
  tierFloor,
  tierOptions,
}: {
  userId: string;
  userName: string;
  tier: string;
  /** Mínimo dado no painel; `null` = automático. */
  tierFloor: string | null;
  tierOptions: TierOption[];
}) {
  const router = useRouter();
  const saved = tierFloor ?? TIER_AUTO;
  const [value, setValue] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // A linha recarregada (router.refresh) traz o valor gravado: segue ele.
  const [lastSaved, setLastSaved] = useState(saved);
  if (saved !== lastSaved) {
    setLastSaved(saved);
    setValue(saved);
  }

  const labelOf = (value: string) => tierOptions.find((option) => option.value === value)?.label ?? value;
  const currentLabel = labelOf(tier);

  function change(next: string) {
    if (next === value) return;
    const previous = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const result = await runAction(() => setUserTierAction(userId, next), {
        ok: false,
        message: ACTION_FAILED_MESSAGE,
      });
      if (!result.ok) {
        setValue(previous);
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-[2px]" title={error ?? undefined}>
      <SelectField
        label={`Nível de fidelidade de ${userName}`}
        hideLabel
        value={value}
        disabled={pending}
        onValueChange={change}
        options={[
          // Automático mostra o nível de hoje; com mínimo, só "Automático"
          // (o nível que ele daria só se sabe depois de gravar).
          { value: TIER_AUTO, label: tierFloor ? "Automático" : `Auto: ${currentLabel}` },
          ...tierOptions.map((option) => ({
            value: option.value,
            // O mínimo escolhido mostra também o nível de HOJE quando a conta
            // já subiu acima dele: "Ouro (mín. Prata)".
            label:
              option.value === tierFloor && tier !== tierFloor
                ? `${currentLabel} (mín. ${option.label})`
                : `Mín. ${option.label}`,
          })),
        ]}
        className="h-[30px] w-[185px] pr-[10px] pl-[14px] font-helvetica text-[14px]"
      />
      {error ? (
        <span role="alert" className="truncate font-helvetica text-[11px] text-red-9">
          {error}
        </span>
      ) : null}
    </div>
  );
}
