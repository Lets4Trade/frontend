import type { NextConfig } from "next";

/**
 * Content Security Policy — de onde a página pode carregar o quê.
 *
 * ── Por que ficou assim (2026-09-14) ──────────────────────────────────────
 * Até esta data a CSP tinha só `frame-ancestors 'none'`: protegia contra ser
 * embutida em iframe, mas deixava a página carregar script, iframe e conexão de
 * QUALQUER origem. Um XSS que conseguisse injetar `<script src=…>` rodaria
 * código de fora sem obstáculo.
 *
 * A lista abaixo é o que o site usa DE FATO, e nada mais:
 *   - o próprio domínio;
 *   - a API (`NEXT_PUBLIC_API_URL`): chamadas, WebSocket do chat, imagens;
 *   - YouTube sem cookies: o iframe do vídeo da home.
 *
 * O anti-robô NÃO precisa de entrada aqui (2026-09-15): é o Challenge do Vercel
 * Firewall, e a tela de verificação é servida pela própria Vercel ANTES de a
 * página (e esta CSP) chegar ao navegador.
 * Não há tracker, CDN de fonte nem mapa carregados hoje. Entrou coisa nova de
 * fora? Ela precisa entrar aqui — senão o navegador bloqueia e o console diz
 * exatamente o quê.
 *
 * ── O trade-off do `'unsafe-inline'` em script ────────────────────────────
 * O Next injeta scripts inline para hidratar a página. Tirar o
 * `'unsafe-inline'` exige nonce por requisição, o que torna TODA página
 * dinâmica e desliga o cache estático do Next. Aceito conscientemente: a
 * política continua impedindo script de OUTRA origem, `<object>`/`<embed>`,
 * troca de `<base>` e envio de formulário para fora — que é o grosso do que um
 * XSS faz com a página. O React já escapa todo texto, e o projeto não usa
 * `dangerouslySetInnerHTML`.
 *
 * `'unsafe-eval'` e `ws:` só em desenvolvimento: são do recarregamento a quente.
 *
 * ── Checkout: o 3DS do débito (2026-09-24) ────────────────────────────────
 * Só em `/checkout` a política abre para o MPI da Braspag e a Cardinal (o
 * motor do 3DS 2.0), e o desafio do BANCO roda num iframe/POST para o domínio
 * do emissor — que muda de banco para banco e sem aviso. Por isso lá, e só lá,
 * `frame-src`/`form-action`/`connect-src`/`img-src` aceitam `https:` genérico
 * (mesma decisão do PodioTicket, que quebrou pagamento a cada domínio novo de
 * bandeira). `script-src` continua ENUMERADO: script de terceiro é onde está o
 * risco real, e as famílias que injetam script estão listadas.
 */
const THREE_DS_SCRIPT_SOURCES = [
  "https://mpi.braspag.com.br",
  "https://mpisandbox.braspag.com.br",
  // Silent Order Post (2026-11-27): o script que leva o cartão direto à Braspag.
  "https://www.pagador.com.br",
  "https://*.cardinalcommerce.com",
  "https://*.cardinaltrusted.com",
  "https://apata.io",
  "https://*.apata.io",
  // Device fingerprint: ThreatMetrix e as coletas das próprias bandeiras.
  "https://*.online-metrix.net",
  "https://*.visa.com",
  "https://*.mastercard.com",
];

/**
 * Google Ads + Analytics (2026-11-03): domínios da lista oficial do Google
 * (página "Use Content Security Policy" do Google tag), com `google.com.br`
 * porque o público é do Brasil. SÓ entram com `NEXT_PUBLIC_GOOGLE_TAG_IDS`
 * preenchido no build — sem Google configurado, a CSP fica fechada como antes.
 * O script só baixa com consentimento (`features/consent/GoogleTag.tsx`); a
 * CSP é a segunda trava, não a primeira.
 *
 * Tag Manager (2026-12-05): `NEXT_PUBLIC_GTM_ID` também abre. Os extras
 * (`tagmanager.google.com`, `gstatic`, fontes do Google) são do modo de
 * visualização (Tag Assistant). Tag de OUTRA empresa posta dentro do GTM
 * (Meta, Hotjar, TikTok…) continua bloqueada até o domínio dela entrar aqui.
 */
const GOOGLE_TAG = [
  process.env.NEXT_PUBLIC_GOOGLE_TAG_IDS,
  process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE,
  process.env.NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP,
  process.env.NEXT_PUBLIC_GTM_ID,
].some((value) => (value ?? "").trim() !== "");
const GTM = (process.env.NEXT_PUBLIC_GTM_ID ?? "").trim() !== "";
const GOOGLE_SCRIPT = GOOGLE_TAG
  ? [
      "https://*.googletagmanager.com",
      "https://www.googleadservices.com",
      "https://googleads.g.doubleclick.net",
      // Remarketing/Conversion Linker do Google Ads carregam script de www.google.com.
      "https://www.google.com",
      ...(GTM ? ["https://tagmanager.google.com"] : []),
    ]
  : [];
const GOOGLE_STYLE = GTM ? ["https://tagmanager.google.com", "https://fonts.googleapis.com"] : [];
const GOOGLE_FONT = GTM ? ["https://fonts.gstatic.com"] : [];
const GOOGLE_IMG = GOOGLE_TAG
  ? [
      "https://*.google-analytics.com",
      "https://*.googletagmanager.com",
      "https://*.g.doubleclick.net",
      "https://ad.doubleclick.net",
      "https://*.google.com",
      "https://*.google.com.br",
      // Google Ads (pixel de conversão/remarketing) e Floodlight, pela lista
      // oficial (2026-12-05) — o diagnóstico do Ads acusava a falta deles.
      "https://www.googleadservices.com",
      "https://pagead2.googlesyndication.com",
      "https://ade.googlesyndication.com",
      // Merchant Center (loja): medição das conversões dos anúncios de produto.
      "https://*.merchant-center-analytics.goog",
      ...(GTM ? ["https://ssl.gstatic.com", "https://www.gstatic.com"] : []),
    ]
  : [];
const GOOGLE_CONNECT = GOOGLE_TAG
  ? [
      "https://*.google-analytics.com",
      "https://*.analytics.google.com",
      "https://*.googletagmanager.com",
      "https://*.g.doubleclick.net",
      // Beacon de conversão do Google tag (`/ccm/s/collect`, 2026-12-05): sai por
      // fetch/sendBeacon e cai para <img> se falhar — por isso img e connect.
      // `*.g.doubleclick.net` NÃO cobre `ad.doubleclick.net`.
      "https://ad.doubleclick.net",
      "https://*.google.com",
      "https://*.google.com.br",
      "https://pagead2.googlesyndication.com",
      "https://www.googleadservices.com",
      "https://*.merchant-center-analytics.goog",
    ]
  : [];
const GOOGLE_FRAME = GOOGLE_TAG ? ["https://td.doubleclick.net", "https://*.googletagmanager.com"] : [];

function contentSecurityPolicy({ checkout = false, framableBySelf = false } = {}): string {
  const isDev = process.env.NODE_ENV !== "production";

  let apiOrigin = "";
  let apiSocket = "";
  try {
    const api = new URL(process.env.NEXT_PUBLIC_API_URL ?? "");
    apiOrigin = api.origin;
    apiSocket = api.origin.replace(/^http/, "ws");
  } catch {
    // Sem API configurada a loja não funciona de qualquer forma; a CSP só não
    // libera origem nenhuma além da própria.
  }

  const youtube = "https://www.youtube-nocookie.com";

  const threeDs = checkout ? THREE_DS_SCRIPT_SOURCES : [];
  const anyHttps = checkout ? ["https:"] : [];

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : []), ...threeDs, ...GOOGLE_SCRIPT],
    "style-src": ["'self'", "'unsafe-inline'", ...GOOGLE_STYLE],
    // `i.imgur.com`: imagem por link do Imgur no texto do blog/seções/descrição
    // (2026-10-16). Só esse host — o mesmo que `IMGUR_IMAGE` aceita no texto.
    "img-src": ["'self'", "data:", "blob:", apiOrigin, "https://i.imgur.com", ...GOOGLE_IMG, ...anyHttps],
    "font-src": ["'self'", "data:", ...GOOGLE_FONT],
    "connect-src": ["'self'", apiOrigin, apiSocket, ...(isDev ? ["ws:"] : []), ...GOOGLE_CONNECT, ...anyHttps],
    // `'self'` para o editor de páginas embutir a prévia (`/previa/...`) — só a
    // própria origem, e quem decide se aceita ser embutida é a página embutida.
    "frame-src": ["'self'", youtube, ...GOOGLE_FRAME, ...anyHttps],
    // O vídeo enviado pelo painel é servido pelo backend (`/uploads/videos`).
    "media-src": ["'self'", apiOrigin],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", ...anyHttps],
    // `'self'` SÓ na prévia do construtor de páginas (ver `headers()`): o editor
    // em `/admin/paginas` a abre num iframe da mesma origem. Todo o resto do
    // site continua sem poder ser enquadrado por ninguém.
    "frame-ancestors": [framableBySelf ? "'self'" : "'none'"],
  };

  const policy = Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.filter(Boolean).join(" ")}`)
    .join("; ");

  // Em produção, qualquer `http://` que escape vira `https://` em vez de quebrar.
  return isDev ? policy : `${policy}; upgrade-insecure-requests`;
}

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  // Anti-clickjacking: as PÁGINAS HTML do app (checkout, exclusão de conta,
  // dashboard) não podiam ser enquadradas. `X-Frame-Options` cobre navegadores
  // legados; `frame-ancestors 'none'` (dentro da CSP) é o equivalente moderno.
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy(),
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  // `0`, e não `1; mode=block`: o filtro de XSS dos navegadores antigos foi
  // removido dos atuais e, onde ainda existia, podia ser explorado para
  // vazar dado entre origens. A proteção de verdade é a CSP acima.
  {
    key: "X-XSS-Protection",
    value: "0",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains; preload",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=(), xr-spatial-tracking=()",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",

  // Termos e Política (2026-11-18): o texto é lido de `public/docs/` no
  // servidor (`LegalDocument`). O rastreio já pega o `join(process.cwd(), …)`;
  // isto garante os arquivos no `standalone` mesmo se o rastreio mudar.
  outputFileTracingIncludes: {
    "/termos": ["./public/docs/**/*"],
    "/politica-de-privacidade": ["./public/docs/**/*"],
  },

  // Type checking roda no editor/IDE — não durante o docker build na VPS.
  // ESLint não precisa de flag: o Next 16 removeu a integração com `next build`.
  /* ATENÇÃO: erros de TS existentes — remover após corrigir */
  typescript: { ignoreBuildErrors: true },

  // Remove TODOS os console.* do bundle de produção (mantém error/warn para
  // observabilidade real). Evita vazar dado de usuário/preço/IDs em produção
  // sem precisar caçar cada log manualmente. Em dev os logs continuam ativos.
  compiler: {
    removeConsole:
      process.env.NODE_ENV === "production"
        ? { exclude: ["error", "warn"] }
        : false,
  },

  transpilePackages: ["quill-resize-module"],
  async redirects() {
    return [
      {
        // Rota antiga da landing institucional (/lp). Renomeada para a URL
        // canônica abaixo (melhor SEO e divulgação). 308 permanente: preserva
        // links já compartilhados e sinaliza a mudança definitiva aos crawlers.
        source: "/lp",
        destination: "/crie-seu-evento-na-lets4trade",
        permanent: true,
      },
      // "Notícias" virou "Blog" (2026-10-16, pedido do usuário). 308: links já
      // compartilhados, indexados ou gravados no banco (rodapé, cards da home,
      // textos com link) continuam chegando — com a query (`?jogo=`) junto.
      { source: "/noticias", destination: "/blog", permanent: true },
      { source: "/noticias/:slug", destination: "/blog/:slug", permanent: true },
      { source: "/admin/noticias", destination: "/admin/blog", permanent: true },
      { source: "/admin/noticias/:path*", destination: "/admin/blog/:path*", permanent: true },
      // Página do jogo foi para a RAIZ (2026-10-16): `/games/diablo` → `/diablo`,
      // com a query junto (`?aba=`, `?servidor=`). `/games` sozinho nunca foi
      // página; manda para a home em vez de 404.
      { source: "/games", destination: "/", permanent: true },
      { source: "/games/:slug", destination: "/:slug", permanent: true },
      // Endereços do SITE ANTIGO e de jogos/abas renomeados NÃO moram aqui
      // (2026-11-27): ficam no banco, apontando para o jogo e a aba por id, e a
      // página `app/[slug]` responde o redirect com o endereço ATUAL. Linha fixa
      // aqui quebraria no primeiro renome feito no painel.
    ];
  },
  async rewrites() {
    // Navegador e robô pedem `/favicon.ico` sem olhar o HTML; antes dava 404.
    return [{ source: "/favicon.ico", destination: "/favicon/96.png" }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      // DEPOIS da regra geral: para a mesma chave, o Next aplica a última.
      {
        source: "/checkout",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy({ checkout: true }) },
        ],
      },
      // Prévia do construtor de páginas (2026-09-25): a ÚNICA rota que aceita
      // ser enquadrada, e só pela própria origem — o editor desenha a página
      // real num iframe para mostrar celular/tablet/desktop de verdade. A rota
      // ainda exige sessão ADMIN; o enquadramento sozinho não expõe nada.
      {
        source: "/previa/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy({ framableBySelf: true }) },
        ],
      },
      // Arte fixa de `public/` (2026-12-23). Sem regra, a Vercel manda
      // `max-age=0` e o navegador PERGUNTA de novo por cada imagem a cada
      // visita — cada pergunta é uma requisição cobrada. 1 dia no navegador: poupa
      // as visitas repetidas do dia, e uma arte trocada por engano com o mesmo
      // nome se corrige sozinha no dia seguinte, não um mês depois.
      // ⚠️ Arte trocada com o MESMO nome leva até 1 dia para chegar a quem já
      // visitou. Para aparecer na hora, nome novo.
      // Só em produção: em desenvolvimento a troca tem que aparecer no refresh.
      ...(process.env.NODE_ENV === "production"
        ? ["/images/:path*", "/icons/:path*"].map((source) => ({
            source,
            headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
          }))
        : []),
      // Service worker do push do chat (2026-12-01, `public/sw.js`). Sem cache:
      // versão nova chega na próxima visita. CSP própria e mínima — ele não
      // carrega script nem faz fetch, só mostra notificação e abre a página.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  images: {
    // OTIMIZADOR DESLIGADO (2026-12-01): a cota de "Image Optimization" da
    // Vercel acabou e toda imagem fora do cache voltava 402
    // (OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED) — site com imagens quebradas.
    // Agora o navegador baixa o arquivo direto: sem cota, sem custo.
    //   - Uploads do painel já saem do backend em WebP q82, até 1600px
    //     (`image-storage.service.ts`), então servir direto é leve.
    //   - Os PNGs pesados do `public/images` ganharam versões .webp no tamanho
    //     de tela ×4 (tiers 256px, avatares 384px, mascote 768px, vídeo 1920px),
    //     sem perda; os PNGs originais ficam no repositório.
    // Efeito colateral: com `unoptimized`, `remotePatterns`, `qualities` e as
    // larguras abaixo deixam de valer (ficam para religar no futuro).
    // Imagem NOVA grande no `public/` deve entrar já no tamanho de tela.
    unoptimized: true,
    // (Histórico) Otimização ON: o next/image serve variantes redimensionadas por `sizes` via
    // /_next/image (mesma origem — o Cloudflare à frente cacheia o resultado na
    // borda). Ganho maior no CHECKOUT: thumbs de 100px deixam de baixar o upload
    // inteiro. PRÉ-REQUISITO: o `sharp` DEVE existir no container — garantido no
    // Dockerfile (runner instala + valida `require('sharp')`, falhando o build se
    // faltar). Sem isso o /_next/image estoura 500 (histórico 2026-08-19).
    // Só WebP (sem AVIF): o encode AVIF é MUITO mais caro em CPU e, sob pico,
    // satura o container e derruba o SSR junto — só reintroduzir com CDN
    // comprovadamente cacheando a borda.
    formats: ["image/webp"],
    // Variante encodada em cache por 31 dias (era 60s default): corta o RE-encode
    // do mesmo asset. URLs de upload são imutáveis (timestamp no nome) → sem stale.
    //
    // MAS isso só vale para URL imutável. Os assets de `public/` têm nome FIXO
    // (`/images/team/eddmax.png`), então trocar o arquivo não muda a URL: o
    // otimizador continua servindo a variante velha de `.next/cache/images` por
    // 31 dias e a troca não aparece. Foi exatamente o que aconteceu ao
    // substituir os exports do Figma.
    //
    // Em DEV o TTL cai para zero: cada requisição revalida e a troca aparece no
    // refresh. Em produção o TTL longo continua — lá os assets são versionados
    // (hash no nome pelo build, timestamp nos uploads) e o re-encode a cada
    // requisição custa CPU no container.
    //
    // Só o TTL muda entre os ambientes. O otimizador segue LIGADO em dev de
    // propósito: com `unoptimized: true` os `remotePatterns` deixam de ser
    // aplicados, e aí um host mal configurado só apareceria em produção.
    minimumCacheTTL:
      process.env.NODE_ENV === "production" ? 60 * 60 * 24 * 31 : 0,
    // O otimizador do Next 16 recusa buscar imagens cujo host resolve para IP
    // privado/loopback (defesa contra SSRF). Em DEV o backend serve os uploads
    // em http://localhost:3333/... → cai nessa regra e a imagem quebra. Em
    // produção as imagens vêm do GCS/CDN (IP público), então a proteção deve
    // permanecer LIGADA lá. Liberamos o IP privado SOMENTE fora de produção.
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== "production",
    // Next 16 exige declarar as qualidades usadas na prop `quality` (default 75).
    // Valores em uso hoje: 75 (default) e 90 (desde 2026-10-16, os ROSTOS
    // pequenos — atendentes no chat e assinatura da home, que a 75 ficavam
    // borrados em 40–60px). O 100 saiu em 2026-11-30: ninguém mais usava.
    qualities: [75, 90],
    // Larguras (2026-11-30): a Vercel cobra cada variante (imagem × largura ×
    // qualidade) como "transformação", e a cota estourou com o padrão do Next
    // (15 larguras). Ficaram 7, escolhidas pelas telas reais: 750 = celular
    // com tela 2x, 1200 = celular 3x / tablet, 1920 = computador (os uploads já
    // vêm com no máximo 1600px, então acima disso não haveria ganho). As
    // pequenas cobrem ícone, avatar e card (`sizes` de 50 a 391px).
    // Junto: painel admin e avatares saem do otimizador (`skipOptimizer`).
    deviceSizes: [750, 1200, 1920],
    imageSizes: [64, 128, 256, 384],
    remotePatterns: [
      { protocol: "https", hostname: "*.lets4trade.com.br" },
      { protocol: "https", hostname: "cdn.lets4trade.com.br" },
      { protocol: "https", hostname: "*.amazonaws.com" },
      { protocol: "https", hostname: "*.googleusercontent.com" },
      { protocol: "https", hostname: "*.cdninstagram.com" },
      // Uploads do app no Google Cloud Storage. O backend carimba a URL do
      // objeto e o bucket muda por ambiente (lets4trade-homologacao-uploads,
      // lets4trade-producao-uploads, ...). Com o otimizador ligado, os remotePatterns
      // passam a ser enforced (antes, com unoptimized:true, eram ignorados) —
      // sem esta entrada o next/image derruba a imagem com "hostname not configured".
      // path-style: https://storage.googleapis.com/<bucket>/<objeto>. O pathname
      // fica restrito ao prefixo `lets4trade-` (menor privilégio: cobre todos os
      // ambientes do projeto sem liberar qualquer bucket público do GCS).
      { protocol: "https", hostname: "storage.googleapis.com", pathname: "/lets4trade-*/**" },
      // virtual-hosted style: https://<bucket>.storage.googleapis.com/<objeto>.
      { protocol: "https", hostname: "*.storage.googleapis.com" },
      // Desenvolvimento local (HTTP apenas para localhost)
      { protocol: "http", hostname: "localhost" },
    ],
  },
  compress: true,
  poweredByHeader: false,
  experimental: {
    // O painel sobe arte por SERVER ACTION (jogo, produto, builder, sessões), e
    // o teto padrão do Next para o corpo de uma action é 1 MB. A tela e o
    // backend prometem 5 MB por imagem — então qualquer arte entre 1 e 5 MB
    // fazia a action LANÇAR antes de rodar e o cadastro quebrava sem mensagem
    // (2026-09-25). 11 MB = as DUAS imagens de uma sessão (2 × 5 MB, o teto do
    // multer em `sections.controller.ts`) + folga do multipart. Não é mais
    // largo que isso: este limite é também a proteção contra corpo gigante na
    // rota pública que o Next abre para cada action. Vídeo NÃO passa por aqui
    // (`videoUpload.ts` sobe direto para a API).
    serverActions: {
      bodySizeLimit: "11mb",
    },
    optimizePackageImports: [
      "@fortawesome/react-fontawesome",
      "@fortawesome/free-solid-svg-icons",
      "lucide-react",
      "framer-motion",
      "@radix-ui/react-checkbox",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-popover",
      "@radix-ui/react-slot",
      "react-svg-credit-card-payment-icons",
      "@dnd-kit/core",
      "@dnd-kit/sortable",
      "@dnd-kit/utilities",
    ],
    // Usa worker threads para paralelizar a compilação webpack — reduz tempo de build
    webpackBuildWorker: true,
    // Compila server e client em paralelo em vez de sequencialmente
    parallelServerCompiles: true,
    parallelServerBuildTraces: true,
  },
};

export default nextConfig;

