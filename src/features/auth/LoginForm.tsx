"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { login } from "./authService";
import { loginSchema } from "./schema";
import { AUTH_ERROR_MESSAGES, AuthError } from "./types";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { isCheckoutRedirect } from "@/features/checkout/loginHref";

/**
 * Para onde mandar o usuário depois de autenticar: o `?redirect=` da URL, se for
 * caminho interno, senão a home. Até 2026-09-15 era sempre `/` — a tela do
 * pedido já mandava `?redirect=` e a pessoa perdia o lugar mesmo assim.
 *
 * Lido na hora do envio (`window.location`) em vez de `useSearchParams`, que
 * obrigaria a página de login a ter um Suspense só por isso.
 */
function redirectAfterLogin(): string {
  return safeRedirectPath(new URLSearchParams(window.location.search).get("redirect"));
}

type FieldErrors = Partial<Record<"email" | "password", string>>;

/**
 * Formulário de login.
 *
 * Estado local + `zod` em vez de react-hook-form: são dois campos, e o projeto
 * não tem o `react-hook-form` instalado (só o `@hookform/resolvers`, que é peer
 * dele). Trocar para RHF depois é direto — a validação já está isolada no
 * `loginSchema`, então só a ligação com o input muda.
 */
export function LoginForm({
  social,
  notice,
}: {
  /** Botões "Entrar com Google/Discord" (server component, ver `SocialLogin`). */
  social?: ReactNode;
  /** Aviso vindo da volta do login social (`?erro=`). */
  notice?: string | null;
}) {
  const router = useRouter();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Fica no TOPO, junto dos botões que o causaram — embaixo, no celular, a
  // barra de navegação o esconderia. Some na primeira tentativa por e-mail.
  const [socialNotice, setSocialNotice] = useState<string | null>(notice ?? null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Cancela a requisição em voo se o componente desmontar (usuário navegou
  // antes da resposta) — evita setState em componente morto e request órfã.
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const formData = new FormData(event.currentTarget);
    const parsed = loginSchema.safeParse({
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
    });

    if (!parsed.success) {
      const { fieldErrors: zodFieldErrors } = parsed.error.flatten();
      setFieldErrors({
        email: zodFieldErrors.email?.[0],
        password: zodFieldErrors.password?.[0],
      });
      setFormError(null);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSocialNotice(null);
    setIsSubmitting(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await login(parsed.data, controller.signal);
      // A sessão vive no cookie httpOnly devolvido pelo servidor. `refresh()`
      // força os server components a rebuscarem os dados já autenticados.
      const next = redirectAfterLogin();
      // Checkout com carregamento completo (2026-12-10): a CSP do 3DS só vem
      // com o documento do checkout — ver `features/checkout/hardLoad.ts`.
      if (isCheckoutRedirect(next)) {
        window.location.assign(next);
        return;
      }
      router.replace(next);
      router.refresh();
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      // Nunca logamos `parsed.data`: o objeto carrega a senha em texto puro.
      setFormError(
        cause instanceof AuthError
          ? AUTH_ERROR_MESSAGES[cause.code]
          : AUTH_ERROR_MESSAGES.unknown,
      );
      setIsSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex w-full flex-col">
      <h1
        id="login-heading"
        // Título em Helvetica Neue Bold no design — não Poppins.
        className="font-helvetica text-[30px] leading-[26px] font-bold tracking-[0.3px] text-white"
      >
        LOGIN
      </h1>

      <hr className="mt-[25px] border-0 border-t border-brand-hairline" />

      {socialNotice ? (
        <p
          role="alert"
          className="mt-[25px] rounded-2xl border border-red-9/40 bg-red-9/10 px-4 py-3 text-center font-helvetica text-[14px] text-red-9"
        >
          {socialNotice}
        </p>
      ) : null}

      {social}

      <div className="mt-[25px] flex flex-col gap-[25px]">
        <TextField
          name="email"
          label="E-mail"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="Digite Seu E-mail"
          error={fieldErrors.email}
        />

        <TextField
          name="password"
          label="Senha"
          type="password"
          autoComplete="current-password"
          placeholder="Digite Sua Senha"
          error={fieldErrors.password}
        />
      </div>

      <hr className="mt-[25px] border-0 border-t border-brand-hairline" />

      {/* Erro de formulário (credencial/rede). `role="alert"` faz o leitor de
          tela anunciar sem precisar mover o foco. */}
      {formError ? (
        <p
          role="alert"
          className="mt-[25px] rounded-2xl border border-red-9/40 bg-red-9/10 px-4 py-3 text-center font-helvetica text-[14px] text-red-9"
        >
          {formError}
        </p>
      ) : null}

      <div className="mt-[25px] flex flex-col gap-[25px]">
        <Button type="submit" variant="primary" fullWidth disabled={isSubmitting}>
          {isSubmitting ? "ENTRANDO..." : "ACESSAR"}
        </Button>

        <Button
          variant="outline"
          fullWidth
          // Leva o `?redirect=` junto (2026-11-02): quem veio do checkout e
          // cria a conta volta ao checkout, não à home.
          onClick={() => {
            const next = safeRedirectPath(new URLSearchParams(window.location.search).get("redirect"), "");
            router.push(next ? `/criar-conta?redirect=${encodeURIComponent(next)}` : "/criar-conta");
          }}
        >
          CRIAR CONTA
        </Button>
      </div>

      <hr className="mt-[25px] border-0 border-t border-brand-hairline" />

      <Link
        href="/esqueci-minha-senha"
        className="mt-[25px] self-center font-poppins text-[15px] leading-[19px] font-bold tracking-[0.15px] text-brand-fg-muted transition-colors hover:text-white"
      >
        ESQUECEU SUA SENHA?
      </Link>
    </form>
  );
}
