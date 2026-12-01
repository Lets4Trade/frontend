import type { Metadata } from "next";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ForgotPasswordForm } from "@/features/auth/ForgotPasswordForm";

export const metadata: Metadata = {
  title: "Recuperar senha",
  description: "Crie uma senha nova para a sua conta Lets4Trade.",
  // Tela de autenticação fora do índice, como o login.
  robots: { index: false, follow: false },
};

/**
 * Recuperar senha (2026-12-01): o link "ESQUECEU SUA SENHA?" do login apontava
 * para esta rota, que não existia (404). Mesmo cartão do login.
 */
export default function ForgotPasswordPage() {
  return (
    <div className="flex min-h-[var(--dvh)] flex-col bg-brand-bg">
      <SiteHeader />

      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <section
          aria-labelledby="reset-heading"
          className="w-full max-w-[415px] rounded-[30px] border border-brand-border bg-brand-surface/95 p-[30px] backdrop-blur-[75px] sm:p-[50px]"
        >
          <ForgotPasswordForm />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
