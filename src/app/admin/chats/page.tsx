import type { Metadata } from "next";
import { Pagination } from "@/components/ui/Pagination";
import { AdminSearchBox, FilterMenu } from "@/features/admin/AdminFilters";
import { AllOfflineButton } from "@/features/admin/chats/AllOfflineButton";
import { ChatsBoard } from "@/features/admin/chats/ChatsBoard";
import { getChatOrder, getQuickReplies, getStaffConversation, getStaffConversations } from "@/features/admin/chats/list";
import { QuickReplyManager } from "@/features/admin/chats/QuickReplyManager";
import { canEditQuickReplies } from "@/features/admin/chats/quickReplies";
import {
  CHAT_PARAM,
  QUEUES,
  STATUSES,
  buildChatsHref,
  parseChatsQuery,
} from "@/features/admin/chats/types";
import { ADMIN_SHELL } from "@/features/admin/layout";
import { backendOrigin, getAttendants, getDeliveryStatuses } from "@/features/admin/orders/list";
import { getSessionRole, getSessionUserId } from "@/features/auth/session";
import { canAccess } from "@/features/admin/permissions";
import { requirePanelArea } from "@/features/admin/guard";

export const metadata: Metadata = {
  title: "Chats",
  robots: { index: false, follow: false },
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Atendimento — as conversas do popup de contato e da tela do pedido, e as
 * respostas que a equipe der pelo Discord (2026-09-15). NÃO está no Figma: foi
 * desenhada no idioma do painel (mesma moldura, filtros e paginação).
 *
 * Guarda: `app/admin/layout.tsx` (conveniência) e `RolesGuard` no backend (a
 * autorização de verdade). Filtro, busca, página e conversa aberta moram na URL.
 */
export default async function AdminChatsPage({ searchParams }: PageProps) {
  await requirePanelArea("support");
  // Nome do cliente → ficha em Usuários: só quem vê Usuários (ADMIN).
  const role = await getSessionRole();
  const canOpenUsers = canAccess(role, "users");
  const query = parseChatsQuery(await searchParams);

  // O pedido depende da conversa (é ela que diz a referência): encadeado só
  // nesse ramo, para as outras leituras seguirem em paralelo.
  const [page, [detail, order], attendants, staffId, statuses, quickReplies] = await Promise.all([
    getStaffConversations(query),
    getStaffConversation(query.conversation).then(
      async (found) => [found, await getChatOrder(found?.conversation.orderReference)] as const,
    ),
    getAttendants(),
    getSessionUserId(),
    // Para o select de situação do quadro do pedido (2026-10-28). Em paralelo:
    // esperar o pedido para decidir somaria a latência da cadeia conversa → pedido.
    getDeliveryStatuses(),
    // Mensagens rápidas (2026-12-07): o "/" do campo de resposta.
    getQuickReplies(),
  ]);

  const pageCount = Math.max(1, Math.ceil(page.total / page.limit));
  const hrefFor = Object.fromEntries(
    page.items.map((item) => [item.id, buildChatsHref(query, { conversation: item.id })]),
  );

  const statusOptions = STATUSES.map((option) => ({
    href: buildChatsHref(query, { status: option.value, conversation: "" }),
    label: option.label,
    active: query.status === option.value,
  }));
  const queueOptions = QUEUES.map((option) => ({
    href: buildChatsHref(query, { queue: option.value, conversation: "" }),
    label: option.label,
    active: query.queue === option.value,
  }));
  const filterKey = `${query.status}-${query.queue}-${query.search}-${query.page}`;

  const hidden: Record<string, string> = {};
  if (query.status !== "ABERTA") hidden[CHAT_PARAM.status] = query.status;
  if (query.queue !== "todas") hidden[CHAT_PARAM.queue] = query.queue;

  return (
    <div className={`${ADMIN_SHELL} pb-[60px]`}>
      <header className="flex flex-wrap items-start justify-between gap-[25px]">
        <div>
          <h1 className="font-helvetica text-[25px] leading-none font-bold tracking-[0.25px] text-white">
            Chats
          </h1>
          <p className="mt-[14px] font-poppins text-[16px] text-brand-fg-muted">
            Conversas com clientes ({page.total})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-[20px]">
          {role === "ADMIN" ? <AllOfflineButton /> : null}
          {/* Admin e editor editam; o atendente abre para consultar os atalhos. */}
          <QuickReplyManager replies={quickReplies} canEdit={canEditQuickReplies(role)} />
          <FilterMenu
            key={`situacao-${filterKey}`}
            width={230}
            label={statusOptions.find((o) => o.active)?.label ?? "Abertas"}
            active={query.status !== "ABERTA"}
            options={statusOptions}
          />
          <FilterMenu
            key={`fila-${filterKey}`}
            width={230}
            label={queueOptions.find((o) => o.active)?.label ?? "Todas as filas"}
            active={query.queue !== "todas"}
            options={queueOptions}
          />
          <AdminSearchBox
            action="/admin/chats"
            name={CHAT_PARAM.search}
            defaultValue={query.search}
            placeholder="Cliente, assunto, pedido"
            hidden={hidden}
          />
        </div>
      </header>

      <div className="mt-[20px] md:mt-[40px]">
        <ChatsBoard
          items={page.items}
          detail={detail}
          order={order}
          attendants={attendants}
          hrefFor={hrefFor}
          listHref={buildChatsHref(query, { conversation: "" })}
          currentStaffId={staffId}
          canOpenUsers={canOpenUsers}
          orderControls={{ statuses, apiOrigin: backendOrigin() }}
          quickReplies={quickReplies}
        />
      </div>

      <Pagination
        current={page.page}
        pageCount={pageCount}
        href={(next) => buildChatsHref(query, { page: next, conversation: "" })}
        label="de conversas"
        className="mt-[30px]"
      />
    </div>
  );
}

