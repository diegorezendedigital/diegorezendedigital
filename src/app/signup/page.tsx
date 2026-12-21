"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import MarcaCodigo from "@/components/MarcaCodigo";

const campo =
  "w-full rounded-lg border border-line bg-white px-4 py-3 text-sm outline-none focus:border-ink focus:ring-2 focus:ring-gold/30";

// Cadastros fechados por enquanto: troque para true quando a assinatura estiver configurada.
const CADASTROS_ABERTOS = false;

function CadastrosFechados() {
  return (
      <main className="min-h-screen bg-paper font-body text-ink antialiased flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <Link href="/" className="font-display text-xl font-semibold">
            <MarcaCodigo className="mr-3 align-[-2px]" />Diego Rezende Digital
          </Link>
          <h1 className="font-display text-2xl font-medium mt-8 mb-1">Cadastros em breve</h1>
          <p className="text-ink/60 text-sm mb-6">
            Os novos cadastros estão fechados por enquanto. A calculadora gratuita continua aberta para todos.
          </p>
          <Link href="/calculadora-gratis" className="block rounded-[10px] bg-ink px-4 py-3 text-center text-sm font-medium text-paper hover:bg-inkdeep transition-colors">
            Usar a calculadora grátis
          </Link>
          <p className="mt-6 text-center text-sm text-ink/60">
            Já tem conta?{" "}
            <Link href="/login" className="font-medium text-ink underline underline-offset-4">Entrar</Link>
          </p>
        </div>
      </main>
  );
}

function SignupForm() {
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = params.get("session_id");
  // "checando": confirmando o pagamento; "liberado": pagamento confirmado; "bloqueado": ainda sem assinatura.
  const [acesso, setAcesso] = useState<"checando" | "liberado" | "bloqueado">(sessionId ? "checando" : "bloqueado");
  const [jaAssinei, setJaAssinei] = useState(false);
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!sessionId) return;
    fetch(`/api/stripe/sessao?id=${encodeURIComponent(sessionId)}`)
      .then((r) => r.json())
      .then((j) => {
        if (j.pago && j.email) {
          setEmail(j.email);
          setAcesso("liberado");
        } else setAcesso("bloqueado");
      })
      .catch(() => setAcesso("bloqueado"));
  }, [sessionId]);

  const mostrarForm = acesso === "liberado" || jaAssinei;

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    setAviso("");
    if (senha.length < 6) {
      setErro("A senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    setEnviando(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password: senha,
      options: { data: { full_name: nome.trim() || "Minha Loja" } },
    });
    setEnviando(false);
    if (error) {
      setErro(
        /assinatura|database error/i.test(error.message)
          ? "Não encontramos uma assinatura ativa para este e-mail. Assine em Planos ou use o e-mail da compra."
          : error.message
      );
      return;
    }
    if (data.session) router.push("/dashboard");
    else setAviso("Conta criada! Confirme o e-mail que enviamos para você e depois entre.");
  }

  async function entrarComGoogle() {
    setErro("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) setErro("Não foi possível continuar com o Google. Tente novamente.");
  }

  return (
    <main className="min-h-screen bg-paper font-body text-ink antialiased flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <Link href="/" className="font-display text-xl font-semibold">
          <MarcaCodigo className="mr-3 align-[-2px]" />Diego Rezende Digital
        </Link>
        <h1 className="font-display text-2xl font-medium mt-8 mb-1">Criar conta</h1>
        <p className="text-ink/60 text-sm mb-8">Última etapa: crie o seu acesso.</p>

        {acesso === "checando" && <p className="text-sm text-ink/60">Confirmando o seu pagamento…</p>}

        {!mostrarForm && acesso !== "checando" && (
          <div className="rounded-2xl border border-line bg-white p-5 text-sm">
            <p className="font-medium">Para criar a conta é preciso uma assinatura.</p>
            <p className="mt-1 text-ink/60">A calculadora gratuita continua aberta para todos.</p>
            <Link href="/planos" className="mt-4 block rounded-[10px] bg-ink px-4 py-3 text-center font-medium text-paper hover:bg-inkdeep transition-colors">
              Ver planos e assinar
            </Link>
            <button type="button" onClick={() => setJaAssinei(true)} className="mt-3 w-full text-center text-ink/70 underline underline-offset-4">
              Já assinei, criar minha conta
            </button>
          </div>
        )}

        {mostrarForm && (
          <>
        <button
          type="button"
          onClick={entrarComGoogle}
          className="w-full rounded-[10px] border-[1.5px] border-ink px-4 py-3 text-sm font-medium hover:bg-ink hover:text-paper transition-colors"
        >
          Continuar com Google
        </button>

        <div className="my-6 flex items-center gap-3 text-xs text-ink/40">
          <span className="h-px flex-1 bg-line" />
          ou
          <span className="h-px flex-1 bg-line" />
        </div>

        <form onSubmit={criar} className="space-y-4">
          <div>
            <label htmlFor="nome" className="mb-1 block text-sm font-medium text-slate-500">
              Nome da loja
            </label>
            <input id="nome" className={campo} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Minha Loja" />
          </div>
          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-500">
              E-mail
            </label>
            <input id="email" type="email" className={campo} value={email} onChange={(e) => setEmail(e.target.value)} required readOnly={acesso === "liberado"} />
          </div>
          <div>
            <label htmlFor="senha" className="mb-1 block text-sm font-medium text-slate-500">
              Senha
            </label>
            <input id="senha" type="password" className={campo} value={senha} onChange={(e) => setSenha(e.target.value)} required />
          </div>
          {erro && <p className="text-sm text-red-700">{erro}</p>}
          {aviso && <p className="text-sm text-emerald-800">{aviso}</p>}
          <button
            disabled={enviando}
            className="w-full rounded-[10px] bg-ink px-4 py-3 text-sm font-medium text-paper hover:bg-inkdeep transition-colors disabled:opacity-60"
          >
            {enviando ? "Criando…" : "Criar conta"}
          </button>
        </form>

          </>
        )}

        <p className="mt-6 text-center text-sm text-ink/60">
          Já tem conta?{" "}
          <Link href="/login" className="font-medium text-ink underline underline-offset-4">
            Entrar
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      {CADASTROS_ABERTOS ? <SignupForm /> : <CadastrosFechados />}
    </Suspense>
  );
}
