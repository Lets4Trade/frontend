import type { Metadata } from "next";
import { itemPath } from "@/features/orders/itemPath";
import { notFound, redirect } from "next/navigation";
import { formatBrl as formatCents } from "@/features/payment/types";
import { CheckoutShell } from "@/features/checkout/CheckoutShell";
import {
  CheckoutSidePanel,
  PanelReferencesRow,
} from "@/features/checkout/CheckoutPanel";
import { OrderLineBlock, TotalsBlock } from "@/features/orders/OrderSummaryPieces";
import { getAccountProfile } from "@/features/account/profile";
import { purchaseUserData } from "@/features/consent/purchaseUserData";
import { PaymentStatusClient } from "@/features/payment/PaymentStatusClient";
import { getPayment } from "@/features/payment/data";
import { getReferencesVideoHref } from "@/features/site/content";

export const metadata: Metadata = {
  title: "Pagamento",
  description: "Acompanhe o pagamento do seu pedido na Lets4Trade.",
  // Página de conta: nada a indexar.
  robots: { index: false, follow: false },
};

type PageProps = { params: Promise<{ id: string }> };

/**
 * Pagamento de um carrinho (2026-09-24) — fora do Figma.
 *
 * É para onde o checkout manda depois de cobrar: o QR do PIX esperando, o
 * cartão em análise, a confirmação — e o destino da volta do banco no débito
 * (`/payments/3ds-retorno` no backend redireciona para cá). A moldura é a do
 * checkout e a da tela do pedido: formulário à esquerda, a ordem à direita.
 *
 * Exige o DONO: sem sessão vai para o login com retorno; de outra pessoa ou
 * inexistente é 404.
 */
export default async function PaymentPage({ params }: PageProps) {
  const { id } = await params;
  // O perfil é só para a conversão do Google Ads: falhou, a tela segue sem ele.
  const [result, referencesHref, account] = await Promise.all([
    getPayment(id),
    getReferencesVideoHref(),
    getAccountProfile(),
  ]);

  if (!result.ok) {
    if (result.reason === "unauthenticated") {
      redirect(`/login?redirect=/pagamento/${encodeURIComponent(id)}`);
    }
    if (result.reason === "notfound") notFound();
    throw new Error("Pagamento indisponível");
  }

  const { payment } = result;
  const userData = account.ok ? purchaseUserData(account.profile) : null;
  const subtotal = payment.orders.reduce(
    (sum, order) => sum + Math.round(Number(order.totalPrice) * 100),
    0,
  );
  // Coins + cupom (2026-10-12): o quadro mostra um "Desconto" só, que é o que
  // separa o preço cheio do valor cobrado. Somas da cobrança (2026-10-16).
  const discount = (payment.discountCents ?? 0) + (payment.couponCents ?? 0);

  return (
    <CheckoutShell>
      <div className="flex flex-col lg:min-h-[1080px] lg:flex-row">
        {/* No celular o QR/estado do pagamento vem primeiro — é a ação. */}
        <div className="flex flex-1 justify-center px-[16px] pt-[28px] pb-[40px] lg:px-[50px] lg:pt-[97px] lg:pb-[60px]">
          <PaymentStatusClient initial={payment} userData={userData} />
        </div>

        <CheckoutSidePanel>
          <PanelReferencesRow referencesHref={referencesHref} />

          <h2 className="mt-[38px] font-poppins text-[22px] leading-[28px] font-semibold tracking-[-0.44px] text-white">
            Ordem
          </h2>
          <div aria-hidden className="mt-[15px] h-px w-full bg-white/25" />

          {/* Uma linha por PRODUTO, compacta (2026-10-20): "4x Produto / Servidor" e o preço. */}
          <ul className="divide-y divide-white/[0.07]">
            {payment.orders.map((order, index) => (
              <li key={`${order.reference}-${index}`}>
                <OrderLineBlock
                  line={{
                    id: `${order.reference}-${index}`,
                    name: order.productName,
                    platform: order.platform,
                    quantity: order.quantity,
                    path: itemPath(order),
                    price: formatCents(Math.round(Number(order.totalPrice) * 100)),
                  }}
                />
              </li>
            ))}
          </ul>

          <div aria-hidden className="mt-[14px] h-px w-full bg-white/25" />

          <TotalsBlock
            price={formatCents(subtotal)}
            discount={formatCents(discount)}
            fee={payment.feeCents ? formatCents(payment.feeCents) : null}
            total={formatCents(payment.amountCents + (payment.feeCents ?? 0))}
          />
        </CheckoutSidePanel>
      </div>
    </CheckoutShell>
  );
}
