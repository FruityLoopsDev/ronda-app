import { useState } from 'react';
import { Lock, Mail, Eye, EyeOff, Sparkles, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import {
  signInWithEmail,
  resetPassword,
  getFriendlyAuthErrorMessage,
  isEmulatorMode,
  setEmulatorMode,
} from '../services/firebaseAuth';

export function LoginView() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setError(getFriendlyAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfo('');
    setResetting(true);
    try {
      await resetPassword(email);
      setInfo('Te enviamos un enlace de recuperación a tu correo electrónico.');
    } catch (err) {
      setError(getFriendlyAuthErrorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F5F5F5] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#141414] border border-[#262626] p-7 shadow-2xl">
        <div className="text-center mb-6">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center mx-auto mb-3">
            <Sparkles className="w-5 h-5 text-[#D4AF37]" />
          </div>
          <span className="inline-block text-[10px] font-mono uppercase tracking-[0.2em] text-[#D4AF37] bg-[#D4AF37]/10 border border-[#D4AF37]/30 px-3 py-1 rounded-full mb-2.5">
            RONDA · MAIL STUDIO
          </span>
          <h1 className="text-xl font-semibold text-white">Acceso al Gestor de Correos</h1>
          <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
            Inicia sesión con tu cuenta staff de RONDA para redactar, administrar plantillas y gestionar envíos.
          </p>
        </div>

        <div className="rounded-xl bg-[#0E0E0E] border border-dashed border-[#2A2A2A] px-3.5 py-2.5 mb-5 flex items-center gap-2 text-[11px] text-neutral-400">
          <Lock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <span>
            Roles permitidos:{' '}
            <strong className="text-neutral-200 font-mono">SUPERADMIN · ADMIN · SALES</strong>
          </span>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 mb-4 flex items-center justify-between gap-2 text-[11px] font-mono border ${
            isEmulatorMode
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
          }`}
        >
          <span>
            {isEmulatorMode
              ? 'Emulador Local (9099 · 8081)'
              : 'Firebase Producción (ronda-uno)'}
          </span>
          <button
            type="button"
            onClick={() => setEmulatorMode(!isEmulatorMode)}
            className="underline hover:text-white cursor-pointer shrink-0"
          >
            {isEmulatorMode ? 'Usar Producción' : 'Usar Emulador'}
          </button>
        </div>

        {isEmulatorMode && (
          <button
            type="button"
            disabled={loading}
            onClick={async () => {
              setEmail('superadmin@ronda.uno');
              setPassword('Ronda2026*');
              setError('');
              setInfo('');
              setLoading(true);
              try {
                await signInWithEmail('superadmin@ronda.uno', 'Ronda2026*');
              } catch (err) {
                setError(getFriendlyAuthErrorMessage(err));
              } finally {
                setLoading(false);
              }
            }}
            className="w-full mb-4 py-2.5 px-3 rounded-xl bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/45 text-xs font-semibold text-[#F5E6B3] transition-colors disabled:opacity-60 cursor-pointer"
          >
            ⚡ Entrar directo como SuperAdmin Local (1 clic)
          </button>
        )}

        {error && (
          <div className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 flex items-start gap-2 text-xs text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 flex items-start gap-2 text-xs text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{info}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@ronda.uno"
                className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-[#D4AF37]/60"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-neutral-300">Contraseña</label>
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={resetting || loading}
                className="text-[11px] font-mono text-[#D4AF37] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {resetting ? 'Enviando...' : '¿Olvidaste tu contraseña?'}
              </button>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 pl-10 pr-10 rounded-xl bg-[#0A0A0A] border border-[#262626] text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-[#D4AF37]/60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-200 cursor-pointer"
                aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-xl bg-[#D4AF37] hover:bg-[#E2C15A] disabled:opacity-60 text-[#0A0A0A] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verificando acceso...</span>
              </>
            ) : (
              <span>Ingresar al Mail Studio</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
