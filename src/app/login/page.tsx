"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import MarcaCodigo from "@/components/MarcaCodigo";

const campo =
  "w-full rounded-lg border border-line bg-white px-4 py-3 text-sm outline-none focus:border-ink focus:ring-2 focus:ring-gold/30";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState("");

  async function esqueciSenha() {
    setErro("");
    setAviso("");
    if (!email.trim()) {
      setErro("Digite seu e-mail acima e clique de novo em “Esqueci minha senha”.");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/redefinir-senha` });
    if (error) setErro("Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.");
    else setAviso("Se esse e-mail tiver conta, enviamos um link para criar uma nova senha. Confira a caixa de entrada e o spam.");
  }

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setEnviando(false);
    if (error) {
      setErro("E-mail ou senha incorretos.");
      return;
    }
    router.push("/dashboard");
  }

  async function entrarComGoogle() {
    setErro("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) setErro("Não foi possível entrar com o Google. Tente novamente.");
  }

  return (
    <main className="min-h-screen bg-paper font-body text-ink antialiased flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <Link href="/" className="font-display text-xl font-semibold">
          <MarcaCodigo className="mr-3 align-[-2px]" />Diego Rezende Digital
        </Link>
        <h1 className="font-display text-2xl font-medium mt-8 mb-1">Entrar na sua loja</h1>
        <p className="text-ink/60 text-sm mb-8">Acesse seus produtos e acompanhe o lucro real das suas vendas.</p>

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

        <form onSubmit={entrar} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-500">
              E-mail
            </label>
            <input id="email" type="email" className={campo} value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="senha" className="mb-1 block text-sm font-medium text-slate-500">
              Senha
            </label>
            <input id="senha" type="password" className={campo} value={senha} onChange={(e) => setSenha(e.target.value)} required />
          </div>
          <div className="-mt-2 text-right">
            <button type="button" onClick={esqueciSenha} className="text-xs text-ink/60 underline underline-offset-4 hover:text-ink">
              Esqueci minha senha
            </button>
          </div>
          {erro && <p className="text-sm text-red-700">{erro}</p>}
          {aviso && <p className="text-sm text-emerald-700">{aviso}</p>}
          <button
            disabled={enviando}
            className="w-full rounded-[10px] bg-ink px-4 py-3 text-sm font-medium text-paper hover:bg-inkdeep transition-colors disabled:opacity-60"
          >
            {enviando ? "Entrando…" : "Entrar"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-ink/60">
          Ainda não tem conta?{" "}
          <Link href="/signup" className="font-medium text-ink underline underline-offset-4">
            Criar conta
          </Link>
        </p>
      </div>
    </main>
  );
}
