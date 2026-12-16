import { WhatsAppGlyph } from "@/components/ui/WhatsAppGlyph";
import type { ScheduleLine } from "@/features/support/hours";
import { cn } from "@/lib/cn";

/**
 * Horário de atendimento, por extenso, no meio do cabeçalho (2026-10-16).
 *
 * Pedido do usuário: "aparecer somente os horários ali em texto", centralizado
 * no vão entre o selo "+1000 REFERÊNCIAS" e o carrinho — no lugar da pílula
 * com janelinha, que ele não gostou. O online/offline fica no botão do chat.
 *
 * Quem posiciona é o `SiteHeader` (este bloco é o `flex-1` do lado direito).
 * Aqui só se decide SE cabe: o vão muda com a largura da tela e com o estado
 * da sessão (deslogado, CRIAR/ACESSAR CONTA ocupam quase tudo). Com container
 * query o bloco mede o próprio espaço — abaixo de 220px some, em vez de
 * encostar no selo ou nos botões. Sem JS, sem medir no navegador.
 *
 * Botão do WhatsApp embaixo do horário (2026-12-16, pedido do usuário): pílula
 * de fundo ESCURO com a borda verde (o fundo verde e a versão só com texto
 * foram vistos e recusados). É menor
 * que o horário, então aparece já a partir de 120px: deslogado em notebook o
 * horário não cabe, e é justamente o visitante quem mais precisa do contato. O
 * link é o de `getContacts` (número do painel); sem número, sem botão. O clique
 * já conta como conversão pelo ouvinte do `GoogleTag`.
 *
 * Servidor puro: o horário vem do layout cacheado; não há estado.
 */
export function HeaderHours({
  title,
  schedule,
  whatsappHref,
}: {
  title: string;
  schedule: readonly ScheduleLine[];
  whatsappHref?: string;
}) {
  if (schedule.length === 0 && !whatsappHref) return null;
  return (
    <div className="@container hidden min-w-0 flex-1 md:block" data-admin-section="layout:horario">
      {schedule.length > 0 ? (
        <div className="hidden flex-col items-center text-center @min-[220px]:flex">
          <span className="font-poppins text-[10px] leading-[14px] font-bold tracking-[0.08em] text-brand-orange uppercase">
            {title}
          </span>
          <span className="mt-[3px] flex flex-wrap justify-center gap-x-[10px] font-poppins text-[13px] leading-[18px] font-bold text-white">
            {schedule.map((line, index) => (
              <span key={line.days} className="whitespace-nowrap">
                {index > 0 ? (
                  <span aria-hidden className="mr-[10px] text-brand-orange">
                    ·
                  </span>
                ) : null}
                <span className="font-bold">{line.days}</span> {line.hours}
              </span>
            ))}
          </span>
        </div>
      ) : null}
      {whatsappHref ? (
        <WhatsAppCall href={whatsappHref} className="mx-auto hidden w-fit @min-[120px]:flex @min-[220px]:mt-[5px]">
          {/* Vão apertado (1280 deslogado): só "WHATSAPP". */}
          <span className="hidden @min-[170px]:inline">CHAMAR NO </span>WHATSAPP
        </WhatsAppCall>
      ) : null}
    </div>
  );
}

/**
 * A pílula do WhatsApp, igual no desktop e no celular. O ícone toca como
 * telefone, com ondas verdes saindo dele (`.wa-call` em globals.css).
 */
function WhatsAppCall({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chamar no WhatsApp"
      className={cn(
        "wa-call h-[26px] items-center justify-center gap-[6px] rounded-full border border-[#25d366]/60 bg-brand-surface px-[12px] font-poppins text-[11px] font-bold whitespace-nowrap text-white transition-colors hover:border-[#25d366] focus-visible:ring-2 focus-visible:ring-[#25d366] focus-visible:outline-none",
        className,
      )}
    >
      <span aria-hidden className="wa-call-icon relative isolate inline-flex shrink-0">
        <WhatsAppGlyph className="size-[14px]" />
      </span>
      <span>{children}</span>
    </a>
  );
}

/**
 * Celular (2026-10-16, pedido do usuário): o horário fica ABAIXO da barra, mas
 * ainda DENTRO do cabeçalho — uma faixa fina que acompanha a rolagem junto
 * (o cabeçalho é `sticky`). Na barra de ~400px não cabe ao lado da logo, do
 * selo e do carrinho. Do `md` em diante quem mostra é o `HeaderHours`.
 *
 * Com WhatsApp (2026-12-16, pedido do usuário): "ATENDIMENTO", o horário e o
 * botão na MESMA linha. Para caber, o título perde o "Horário de", a letra
 * encolhe abaixo de 385px e o botão fica só com o ícone abaixo de 358px.
 * Duas linhas e bloco compacto foram vistos e recusados.
 */
export function HeaderHoursStrip({
  title,
  schedule,
  whatsappHref,
}: {
  title: string;
  schedule: readonly ScheduleLine[];
  whatsappHref?: string;
}) {
  if (schedule.length === 0 && !whatsappHref) return null;
  return (
    <div
      // Colada na linha da logo (2026-12-16, pedido do usuário): sem divisória e
      // com 6px até os botões (eram 15 com a divisória).
      className={cn(
        "relative -mt-[3px] flex items-center pb-[6px] md:hidden",
        whatsappHref ? "justify-end pr-[25px]" : "justify-center px-[16px]",
      )}
      data-admin-section="layout:horario"
    >
      {schedule.length > 0 ? (
        <div
          className={cn(
            "flex min-w-0 flex-wrap items-center justify-center gap-y-[2px] text-center",
            whatsappHref ? "flex-1 gap-x-[6px]" : "gap-x-[8px]",
          )}
        >
          <span className="font-poppins text-[9px] leading-[14px] font-bold tracking-[0.08em] text-brand-orange uppercase">
            {whatsappHref ? title.replace(/^hor[aá]rio de /i, "") : title}
          </span>
          {schedule.map((line) => (
            <span
              key={line.days}
              className={cn(
                "font-poppins text-[11px] leading-[14px] font-bold whitespace-nowrap text-white",
                whatsappHref && "max-[385px]:text-[10px] max-[340px]:text-[9px]",
              )}
            >
              <span className="font-bold">{line.days}</span> {line.hours}
            </span>
          ))}
        </div>
      ) : null}
      {whatsappHref ? (
        // Mesmo eixo do carrinho + menu logo acima (2026-12-16, pedido do
        // usuário): 78px = os dois botões de 34px e o vão, com os mesmos 25px
        // da borda. A pílula com texto tem 96px e
        // passa 9px de cada lado: o `ml` guarda esse pedaço do horário;
        // só com o ícone (30px) sobra lado, e o horário usa 16px dele.
        <div className="flex w-[78px] shrink-0 justify-center max-[358px]:-ml-[16px] min-[359px]:ml-[9px]">
          <WhatsAppCall
            href={whatsappHref}
            // `after`: área de toque maior que a pílula de 22px. Em cima só 3px:
            // carrinho e menu ficam logo acima e não podem perder toque.
            className="relative flex h-[22px] shrink-0 gap-[5px] px-[9px] text-[10px] after:absolute after:-top-[3px] after:-bottom-[6px] after:inset-x-0 max-[358px]:gap-0 max-[358px]:px-[7px]"
          >
            <span className="max-[358px]:hidden">WHATSAPP</span>
          </WhatsAppCall>
        </div>
      ) : null}
    </div>
  );
}
