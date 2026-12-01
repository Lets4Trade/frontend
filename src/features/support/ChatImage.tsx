"use client";

import { ImagePlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";

/**
 * Imagem no chat (2026-12-01, pedido do usuário: "anexar imagem e dar CTRL V
 * e colar imagem"). Peças compartilhadas pelo chat do pedido, pelo popup do
 * atendimento e pelo painel de Chats da equipe:
 *
 *   - `useChatImageDraft`: a imagem escolhida/colada ANTES de enviar (prévia).
 *   - `AttachImageButton`: o clipe que abre o seletor de arquivo.
 *   - `PendingImage`: a miniatura com "×" acima do campo.
 *   - `MessageImage`: a imagem dentro do balão (abre inteira em outra aba).
 *
 * O servidor re-codifica tudo (WebP, sem EXIF) e recusa o que não for imagem;
 * a conferência aqui é só para a pessoa saber na hora.
 */

export const CHAT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/avif"];
export const CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = CHAT_IMAGE_TYPES.join(",");

export function checkChatImage(file: File): string | null {
  if (!CHAT_IMAGE_TYPES.includes(file.type)) return "Envie uma imagem PNG, JPEG ou WebP.";
  if (file.size > CHAT_IMAGE_MAX_BYTES) return "A imagem passa de 5 MB. Envie uma menor.";
  return null;
}

/** Primeira imagem da área de transferência (Ctrl+V de print ou de arquivo copiado). */
export function imageFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

export function useChatImageDraft() {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  // A URL temporária da prévia é liberada ao trocar/limpar — senão fica na memória.
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const pick = useCallback((next: File | null | undefined) => {
    if (!next) return;
    const problem = checkChatImage(next);
    setError(problem);
    setFile(problem ? null : next);
  }, []);

  /**
   * Para o `onPaste` do campo de texto: com imagem na área de transferência,
   * vira a imagem pendente; só texto, cola normal.
   */
  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLElement>) => {
      const pasted = imageFromClipboard(event.clipboardData);
      if (!pasted) return;
      event.preventDefault();
      pick(pasted);
    },
    [pick],
  );

  const clear = useCallback(() => {
    setFile(null);
    setError(null);
  }, []);

  return { file, previewUrl, error, setError, pick, onPaste, clear };
}

export function AttachImageButton({
  onPick,
  disabled,
  className = "",
}: {
  onPick: (file: File | undefined) => void;
  disabled?: boolean;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={disabled}
        aria-label="Anexar imagem"
        title="Anexar imagem (ou cole com Ctrl+V)"
        className={`flex shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <ImagePlus aria-hidden className="size-[20px]" />
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          onPick(event.target.files?.[0]);
          // Escolher a MESMA imagem de novo também dispara.
          event.target.value = "";
        }}
      />
    </>
  );
}

export function PendingImage({
  url,
  onRemove,
  error,
}: {
  url: string | null;
  onRemove: () => void;
  error?: string | null;
}) {
  if (!url && !error) return null;
  return (
    <div className="flex items-end gap-[10px]">
      {url ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- URL temporária (blob:) do arquivo local */}
          <img
            src={url}
            alt="Imagem que será enviada"
            className="max-h-[96px] max-w-[160px] rounded-[10px] border border-white/15 object-contain"
          />
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remover imagem"
            className="absolute -top-[8px] -right-[8px] flex size-[22px] items-center justify-center rounded-full border border-white/20 bg-black text-white hover:bg-white/10"
          >
            <X aria-hidden className="size-[13px]" />
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="font-helvetica text-[12px] text-red-300">
          {error}
        </p>
      ) : url ? (
        <p className="font-helvetica text-[12px] text-brand-fg-subtle">Escreva uma legenda (opcional) e envie.</p>
      ) : null}
    </div>
  );
}

/** A imagem no balão. Arquivo privado: a sessão vai pelo cookie. */
export function MessageImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <p className="font-helvetica text-[13px] text-white/60 italic">Imagem indisponível.</p>;
  }
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="block" title="Abrir a imagem inteira">
      {/* eslint-disable-next-line @next/next/no-img-element -- arquivo privado servido pela API com a sessão */}
      <img
        src={src}
        alt="Imagem enviada no chat"
        loading="lazy"
        onError={() => setFailed(true)}
        className="max-h-[240px] w-auto max-w-full rounded-[10px] object-contain"
      />
    </a>
  );
}
