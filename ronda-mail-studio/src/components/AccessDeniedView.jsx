import { ShieldAlert, LogOut } from 'lucide-react';
import { signOutStudio } from '../services/firebaseAuth';

export function AccessDeniedView({ user }) {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F5F5F5] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#141414] border border-red-500/30 p-7 text-center shadow-2xl">
        <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/35 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="w-6 h-6 text-red-400" />
        </div>
        <h1 className="text-lg font-semibold text-white">Acceso Restringido</h1>
        <p className="text-xs text-neutral-400 mt-2 leading-relaxed">
          La cuenta <strong className="text-neutral-200">{user?.email || 'actual'}</strong> tiene el rol{' '}
          <span className="font-mono text-red-300">{user?.roleLabel || user?.role || 'sin rol'}</span> y no cuenta con permisos para operar{' '}
          <strong className="text-[#D4AF37]">RONDA Mail Studio</strong>.
        </p>
        <div className="mt-5 rounded-xl bg-[#0E0E0E] border border-[#262626] px-4 py-3 text-[11px] text-neutral-400">
          Se requiere un rol autorizado (<span className="font-mono text-neutral-200">SUPERADMIN</span>,{' '}
          <span className="font-mono text-neutral-200">ADMIN</span> o{' '}
          <span className="font-mono text-neutral-200">SALES</span>).
        </div>
        <button
          type="button"
          onClick={() => signOutStudio()}
          className="mt-6 w-full h-10 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-100 text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Cerrar sesión e intentar con otra cuenta</span>
        </button>
      </div>
    </div>
  );
}
