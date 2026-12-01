"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { newPasswordSchema, PASSWORD_RULE_TEXT } from "./password";
import { requestResetCode, resendResetCode, ResetError, resetPassword, verifyResetCode } from "./passwordReset";

/**
 * "Esqueceu sua senha?" (2026-12-01) — três passos no mesmo cartão do login:
 * e-mail → código de 6 dígitos do e-mail → senha nova. Ver `passwordReset.ts`.
 *
 * Nada fica salvo no navegador: o token do passo 2 vive só no estado da tela
 * (30 min no servidor). Recarregar volta ao começo — é só pedir outro código.
 */

type Step = { name: "email" } | { name: "code"; email: string } | { name: "password"; token: string } | { name: "done" };

const emailSchema = z.string().trim().email("Digite um e-mail válido.");
const codeSchema = z.string().regex(/^\d{6}$/, "O código tem 6 números.");

const RESEND_WAIT_S = 60;

export function ForgotPasswordForm() {
  const [step, setStep] = useState<Step>({ name: "email" });
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof ResetError ? cause.message : "Não deu certo. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  function startResendTimer() {
    const until = Date.now() + RESEND_WAIT_S * 1000;
    setResendAt(until);
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) window.clearInterval(timer);
    }, 1000);
  }

  function onEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = emailSchema.safeParse(new FormData(event.currentTarget).get("email") ?? "");
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    const email = parsed.data.toLowerCase();
    void run(async () => {
      await requestResetCode(email);
      setInfo("Se existir uma conta com este e-mail, enviamos um código de 6 números. Confira também o spam.");
      setStep({ name: "code", email });
      startResendTimer();
    });
  }

  function onCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name !== "code") return;
    const raw = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    const parsed = codeSchema.safeParse(raw);
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    const { email } = step;
    void run(async () => {
      const token = await verifyResetCode(email, parsed.data);
      setInfo(null);
      setStep({ name: "password", token });
    });
  }

  function onResend() {
    if (step.name !== "code" || now < resendAt) return;
    const { email } = step;
    void run(async () => {
      await resendResetCode(email);
      setInfo("Enviamos um código novo. O anterior deixou de valer.");
      startResendTimer();
    });
  }

  function onPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name !== "password") return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirm") ?? "");
    const parsed = newPasswordSchema.safeParse(password);
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    if (password !== confirm) return setError("As senhas não são iguais.");
    const { token } = step;
    void run(async () => {
      await resetPassword(token, parsed.data);
      setStep({ name: "done" });
    });
  }

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <div className="flex w-full flex-col">
      <h1
        id="reset-heading"
        className="font-helvetica text-[30px] leading-[30px] font-bold tracking-[0.3px] text-white"
      >
        {step.name === "done" ? "SENHA ALTERADA" : "RECUPERAR SENHA"}
      </h1>

      <hr className="mt-[25px] border-0 border-t border-brand-hairline" />

      {step.name === "code" ? (
        <div role="status" className="mt-[25px] font-helvetica text-[14px] leading-[20px] text-brand-fg-subtle">
          {/* E-mail fora do rótulo e com quebra em qualquer ponto (2026-12-01):
              endereço longo, sem espaço, estourava o cartão. */}
          <p>
            E-mail: <strong className="break-all text-white">{step.email}</strong>
          </p>
          {info ? <p className="mt-[8px]">{info}</p> : null}
        </div>
      ) : null}

      {step.name === "email" ? (
        <form noValidate onSubmit={onEmail} className="flex flex-col">
          <p className="mt-[25px] font-helvetica text-[14px] leading-[20px] text-brand-fg-subtle">
            Digite o e-mail da sua conta. Vamos mandar um código para você criar uma senha nova.
          </p>
          <div className="mt-[25px]">
            <TextField
              name="email"
              label="E-mail"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="Digite Seu E-mail"
              autoFocus
            />
          </div>
          <Feedback error={error} />
          <Button type="submit" variant="primary" fullWidth disabled={busy} className="mt-[25px]">
            {busy ? "ENVIANDO..." : "ENVIAR CÓDIGO"}
          </Button>
        </form>
      ) : null}

      {step.name === "code" ? (
        <form noValidate onSubmit={onCode} className="flex flex-col">
          <div className="mt-[25px]">
            <TextField
              key="code"
              name="code"
              label="Código de 6 números"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              autoFocus
            />
          </div>
          <Feedback error={error} />
          <Button type="submit" variant="primary" fullWidth disabled={busy} className="mt-[25px]">
            {busy ? "CONFERINDO..." : "CONTINUAR"}
          </Button>
          <div className="mt-[18px] flex items-center justify-between gap-3 font-helvetica text-[13px]">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setInfo(null);
                setStep({ name: "email" });
              }}
              className="text-brand-fg-subtle underline-offset-[3px] hover:text-white hover:underline"
            >
              Trocar e-mail
            </button>
            <button
              type="button"
              onClick={onResend}
              disabled={busy || wait > 0}
              className="text-brand-fg-subtle underline-offset-[3px] hover:text-white hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-60"
            >
              {wait > 0 ? `Reenviar em ${wait}s` : "Reenviar código"}
            </button>
          </div>
        </form>
      ) : null}

      {step.name === "password" ? (
        <form noValidate onSubmit={onPassword} className="flex flex-col">
          <div className="mt-[25px] flex flex-col gap-[25px]">
            <TextField
              key="password"
              name="password"
              label="Nova senha"
              type="password"
              autoComplete="new-password"
              placeholder="Digite a nova senha"
              autoFocus
            />
            <TextField
              name="confirm"
              label="Confirme a nova senha"
              type="password"
              autoComplete="new-password"
              placeholder="Digite de novo"
            />
          </div>
          <p className="mt-[12px] font-helvetica text-[12px] leading-[16px] text-brand-fg-subtle">{PASSWORD_RULE_TEXT}</p>
          <Feedback error={error} />
          <Button type="submit" variant="primary" fullWidth disabled={busy} className="mt-[25px]">
            {busy ? "SALVANDO..." : "SALVAR NOVA SENHA"}
          </Button>
        </form>
      ) : null}

      {step.name === "done" ? (
        <div className="flex flex-col">
          <p role="status" className="mt-[25px] font-helvetica text-[14px] leading-[20px] text-brand-fg-subtle">
            Pronto! Sua senha foi trocada e as sessões antigas foram encerradas. Entre com a senha nova.
          </p>
          <Link
            href="/login"
            className="mt-[25px] flex h-[50px] items-center justify-center rounded-full bg-[image:var(--brand-orange-gradient)] font-poppins text-[15px] font-bold text-black transition-opacity hover:opacity-90"
          >
            IR PARA O LOGIN
          </Link>
        </div>
      ) : null}

      {step.name !== "done" ? (
        <>
          <hr className="mt-[25px] border-0 border-t border-brand-hairline" />
          <Link
            href="/login"
            className="mt-[25px] self-center font-poppins text-[15px] leading-[19px] font-bold tracking-[0.15px] text-brand-fg-muted transition-colors hover:text-white"
          >
            VOLTAR PARA O LOGIN
          </Link>
        </>
      ) : null}
    </div>
  );
}

function Feedback({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p
      role="alert"
      className="mt-[25px] rounded-2xl border border-red-9/40 bg-red-9/10 px-4 py-3 text-center font-helvetica text-[14px] text-red-9"
    >
      {error}
    </p>
  );
}
