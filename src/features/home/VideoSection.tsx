import Image from "next/image";
import { buttonVariants } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { RichText } from "@/features/site/richText";
import { VideoPlayer } from "./VideoPlayer";
import { reveal, revealDelay } from "./reveal";
import { youtubeId, youtubeWatchUrl } from "./youtube";

/**
 * Bloco "CLIENTES 100% SATISFEITOS" com o vídeo de apresentação
 * (Figma: título 526:1064, texto 526:1065, botão 761:1430, vídeo 507:423).
 *
 * Como as demais seções da home, é uma tela posicionada: cada filho fica na
 * coordenada do arquivo, com a origem no topo do vídeo (y=1127 no frame de
 * 1920) e o eixo X descontado dos 50px de margem da página. Altura: do vídeo
 * (1127) ao fim dele (1736) = 609.
 *
 * A coluna da esquerda é CENTRADA, não alinhada à margem: no arquivo o botão
 * fica em x=196, que é exatamente o centro dos 570px da caixa de texto
 * (50 + (570-276)/2 = 197). Título e parágrafo seguem o mesmo eixo.
 */
/**
 * Os textos do bloco, com o padrão do arquivo do Figma como reserva. Num lugar
 * só porque a versão MOBILE da home (`mobile/MobileHome.tsx`) desenha os
 * mesmos textos — duas cópias do padrão divergiriam na primeira edição.
 */
export function videoTexts(extra: (name: string, fallback: string) => string) {
  return {
    // Negrito no PADRÃO (é como o Figma desenha) — e não mais fixo no código:
    // o admin pode tirar ou mudar no editor de formatação.
    saudacao: extra("saudacao", "**Muito prazer, sou o Eddmax!**"),
    apresentacao: extra(
      "apresentacao",
      "Quer saber se pode confiar no nosso trabalho? Dá uma olhada no nosso vídeo de apresentação no YouTube. Nos comentários, nossos clientes contam um pouco sobre a experiência deles conosco e a dedicação que colocamos em cada serviço prestado.",
    ),
    chamada: extra("chamada", "Clique aqui e veja com seus próprios olhos nossos feedbacks:"),
    botao: extra("botao", "VEJA NOSSAS REFERÊNCIAS"),
    convite: extra("convite", "E fique a vontade para deixar seu feedback também!"),
    assinaturaNome: extra("assinatura-nome", "EDDMAX"),
    assinaturaCargo: extra("assinatura-cargo", "CEO - LETS4TRADE"),
  };
}

/** A miniatura padrão do vídeo, quando o admin não subiu outra. */
const VIDEO_THUMB = "/images/video-thumb.webp";

/** A foto padrão da assinatura, quando o admin não subiu outra. */
const CEO_AVATAR = "/images/home/eddmax.png";

export function VideoSection({
  title = "CLIENTES 100%\nSATISFEITOS",
  image = VIDEO_THUMB,
  avatar = CEO_AVATAR,
  videoUrl,
  videoFile,
  buttonUrl,
  extra = (_name: string, fallback: string) => fallback,
}: {
  /**
   * Link do botão "VEJA NOSSAS REFERÊNCIAS" (subtítulo da sessão). Só YouTube,
   * pelo mesmo `youtubeId` do player: a URL digitada nunca vira `href` crua.
   */
  buttonUrl?: string;
  title?: string;
  image?: string;
  /** Foto da assinatura do CEO — a SEGUNDA arte da sessão. */
  avatar?: string;
  /**
   * Os textos EXTRAS da sessão (apresentação, chamada, botão, assinatura).
   * Vêm da tela de edição; o padrão é o texto do arquivo do Figma, escrito aqui
   * junto de onde ele é desenhado.
   */
  extra?: (name: string, fallback: string) => string;
  /**
   * O link do YouTube, digitado no painel ("Home - Vídeo"). Só o ID é
   * aproveitado — ver `youtube.ts`. Link inválido conta como ausente.
   */
  videoUrl?: string;
  /** Vídeo ENVIADO pelo painel (URL já conferida em `content.ts`). */
  videoFile?: string;
}) {
  const videoId = youtubeId(videoUrl);
  // O botão tem link próprio; vazio, usa o do player.
  const buttonVideoId = youtubeId(buttonUrl) ?? videoId;
  const t = videoTexts(extra);
  // Qual fonte vale hoje — o editor de páginas lê isto para abrir o painel do
  // vídeo já dizendo o que está tocando. Na loja é só um atributo.
  const current = videoFile ? "file" : videoId ? "link" : "none";

  return (
    <section className="relative h-[609px]">
      {/* Título: Poppins SemiBold 65 em duas linhas, caixa de 547 (526:1064). */}
      {/* `whitespace-pre-line`: o título vem da tela "Edição de sessões" e a
          quebra dele é uma quebra de linha de verdade no campo, não um `<br>`
          que o admin teria que digitar. O padrão do arquivo tem duas linhas. */}
      <h2 data-edit-field="home:video:title" data-edit-rich="" {...reveal("mask")} className="absolute top-[93px] left-0 w-[547px] text-center font-poppins text-[65px] leading-none font-semibold whitespace-pre-line text-white">
        <RichText value={title} />
      </h2>

      {/* No arquivo a primeira frase é Bold e branca, e o resto Regular em
          #d8d8d8 — é um único bloco de texto com dois estilos, não dois
          parágrafos. Desde 2026-10-01 o negrito é FORMATAÇÃO do texto (padrão
          `**…**`), editável no painel, e não mais um `<strong>` fixo. */}
      <p {...reveal("rise")} style={revealDelay(1)} className="absolute top-[254px] left-0 w-[570px] text-center font-helvetica text-[18px] leading-[normal] tracking-[0.18px] whitespace-pre-line text-brand-placeholder">
        <span data-edit-field="home:video:extra.saudacao" data-edit-rich="">
          <RichText value={t.saudacao} />
        </span>{" "}
        <span data-edit-field="home:video:extra.apresentacao" data-edit-rich="">
          <RichText value={t.apresentacao} />
        </span>
        {"\n\n"}
        <span data-edit-field="home:video:extra.chamada" data-edit-rich="">
          <RichText value={t.chamada} />
        </span>
      </p>

      {/* 276×50 em x=196. O `variant="primary"` já é o retângulo do arquivo
          (#FF7300 chapado, contorno branco 15%, texto preto Poppins Bold 16);
          a sombra vem do filtro do próprio nó: dy 16, blur 18,5, preto 25%. */}
      {/* Era um `<Button>` sem ação nenhuma. O texto logo acima diz que os
          feedbacks estão nos comentários do vídeo, então é para lá que ele
          leva — em nova aba, porque sai da loja. Sem vídeo, desce até as
          reviews da própria home, que é a outra prova que a página tem. */}
      <a
        href={buttonVideoId ? youtubeWatchUrl(buttonVideoId) : "#reviews"}
        {...(buttonVideoId ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        {...reveal("rise")}
        style={revealDelay(2)}
        className={cn(
          buttonVariants({ variant: "primary" }),
          "cta-sheen absolute top-[411px] left-[146px] w-[276px] px-0 shadow-[0_16px_18.5px_rgba(0,0,0,0.25)]",
        )}
      >
        <span data-edit-field="home:video:extra.botao">
          {t.botao}
        </span>
      </a>

      <p
        data-edit-field="home:video:extra.convite"
        data-edit-rich=""
        {...reveal("rise")}
        style={revealDelay(3)}
        className="absolute top-[486px] left-[2px] w-[568px] text-center font-helvetica text-[16px] leading-[normal] tracking-[0.16px] text-brand-placeholder"
      >
        <RichText value={t.convite} />
      </p>

      {/* Assinatura do CEO (avatar 529:1068, nome 529:1067, cargo 819:108). */}
      {/* No editor, clicar na foto troca a SEGUNDA arte da sessão (a
          primeira é a capa do vídeo). */}
      {/* Aro laranja com folga e qualidade 90 (2026-10-16, "a imagem tá meio
          ruim"): a foto tem fundo escuro e sumia no preto da seção. Mesmos
          60px e a mesma posição do arquivo — o aro fica por fora. */}
      <Image
        src={avatar}
        alt=""
        width={60}
        height={60}
        quality={90}
        aria-hidden
        data-edit-image="home:video"
        data-edit-slot="secondary"
        {...reveal("pop")}
        style={revealDelay(4)}
        className="absolute top-[544px] left-0 size-[60px] rounded-full object-cover ring-2 ring-brand-orange ring-offset-[3px] ring-offset-black"
      />
      <p
        data-edit-field="home:video:extra.assinatura-nome"
        {...reveal("rise")}
        style={revealDelay(5)}
        className="absolute top-[552px] left-[75px] font-poppins text-[18px] leading-[26px] font-bold text-white"
      >
        {t.assinaturaNome}
      </p>
      <p
        data-edit-field="home:video:extra.assinatura-cargo"
        {...reveal("rise")}
        style={revealDelay(6)}
        className="absolute top-[580px] left-[75px] font-poppins text-[12px] leading-[13px] font-medium tracking-[0.12px] text-white/80"
      >
        {t.assinaturaCargo}
      </p>

      {/* `data-edit-image`: no editor do painel, clicar na capa troca a arte da
          sessão. Na loja é só um atributo — nenhum JavaScript a mais. */}
      <div
        data-edit-video="home:video"
        data-video-current={current}
        data-video-link={videoId ? videoUrl : ""}
      >
        <VideoPlayer image={image} videoId={videoId} videoFile={videoFile} revealKind="wipe" />
      </div>
      {/* Prisma decorativo (Figma 567:1446), no pé deste bloco. Até 2026-11-18
          era do bloco de REVIEWS, com topo negativo (−223px): aparecia aqui,
          mas no construtor de páginas pertencia ao bloco de baixo e ia junto
          com ele (pedido do usuário: "ele aparece no bloco acima mas na
          verdade está no de baixo"). Mesma posição na tela: 1835 − 223 = y 1612
          no arquivo, 1612 − 1127 (topo deste bloco) = 485. O celular já o
          desenhava neste bloco (`MobileVideo`). No FIM do bloco para ficar por
          cima dos textos dele, como quando vinha do bloco seguinte. */}
      <Image
        src="/images/home/deco-prisma.webp"
        alt=""
        width={186}
        height={186}
        aria-hidden
        className="deco-float pointer-events-none absolute top-[485px] left-[444.95px] size-[186.12px] object-cover"
        style={{ ["--float-dur" as string]: "7.5s", ["--float-rot" as string]: "-4deg" }}
      />
    </section>
  );
}
