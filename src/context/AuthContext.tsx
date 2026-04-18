import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

export type Usuario = {
  id: string;
  primer_nombre: string;
  segundo_nombre: string | null;
  primer_apellido: string;
  segundo_apellido: string | null;
  numero_cc: string;
  correo: string;
  celular: string | null;
  rol: 'aprendiz' | 'funcionario' | 'contratista' | 'admin';
  ficha_id: number | null;
  centro_formacion: string | null;
  regional: string | null;
  rh: string | null;
  fecha_vencimiento_carne: string | null;
  foto_url: string | null;
  estado_carne: 'activo' | 'bloqueado' | 'prestamo' | 'vencido';
  eps: string | null;
  condicion_medica: string | null;
  contacto_emergencia_nombre: string | null;
  contacto_emergencia_telefono: string | null;
  perfil_profesional: string | null;
  carnet_trasero_completado: boolean;
  activo: boolean;
  created_at: string;
  updated_at: string;
  fichas?: {
    codigo_ficha: string;
    nombre_programa: string;
    centro_formacion: string;
    regional: string;
  } | null;
};

type AuthContextType = {
  session: any;
  usuario: Usuario | null;
  cargando: boolean;
  cerrarSesion: () => Promise<void>;
  recargarUsuario: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  session: null, usuario: null, cargando: true,
  cerrarSesion: async () => {}, recargarUsuario: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession]   = useState<any>(null);
  const [usuario, setUsuario]   = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);
  const realtimeChannelRef      = useRef<any>(null);

  const cargarUsuario = async (uid: string, intentos = 3): Promise<void> => {
    for (let i = 0; i < intentos; i++) {
      const { data } = await supabase
        .from('usuarios')
        .select('*, fichas(codigo_ficha, nombre_programa, centro_formacion, regional)')
        .eq('id', uid)
        .maybeSingle();

      if (data) {
        const u = data as Usuario;
        // Auto-vencer carné si pasó la fecha
        if (u.fecha_vencimiento_carne && u.estado_carne === 'activo') {
          if (new Date(u.fecha_vencimiento_carne) < new Date()) {
            await supabase.from('usuarios').update({ estado_carne: 'vencido' }).eq('id', uid);
            u.estado_carne = 'vencido';
          }
        }
        setUsuario(u);
        return;
      }
      if (i < intentos - 1) await new Promise(r => setTimeout(r, 800));
    }
    setUsuario(null);
  };

  // ── Suscripción Realtime al perfil del usuario ─────────────────────────────
  const suscribirRealtime = (uid: string) => {
    // Limpiar canal anterior si existe
    if (realtimeChannelRef.current) {
      supabase.removeChannel(realtimeChannelRef.current);
    }

    const channel = supabase
      .channel(`usuario-perfil-${uid}`)
      .on(
        'postgres_changes',
        {
          event:  'UPDATE',
          schema: 'public',
          table:  'usuarios',
          filter: `id=eq.${uid}`,
        },
        (payload) => {
          // Actualizar el usuario en memoria con los cambios del servidor
          // sin necesidad de hacer un fetch completo
          setUsuario(prev => {
            if (!prev) return prev;
            return { ...prev, ...(payload.new as Partial<Usuario>) };
          });
        }
      )
      .subscribe();

    realtimeChannelRef.current = channel;
  };

  const recargarUsuario = async () => {
    if (session?.user?.id) await cargarUsuario(session.user.id);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user?.id) {
        cargarUsuario(session.user.id).finally(() => setCargando(false));
        suscribirRealtime(session.user.id);
      } else {
        setCargando(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
      if (sess?.user?.id) {
        cargarUsuario(sess.user.id);
        suscribirRealtime(sess.user.id);
      } else {
        setUsuario(null);
        // Limpiar canal al cerrar sesión
        if (realtimeChannelRef.current) {
          supabase.removeChannel(realtimeChannelRef.current);
          realtimeChannelRef.current = null;
        }
      }
    });

    return () => {
      subscription.unsubscribe();
      if (realtimeChannelRef.current) {
        supabase.removeChannel(realtimeChannelRef.current);
      }
    };
  }, []);

  const cerrarSesion = async () => {
    if (realtimeChannelRef.current) {
      supabase.removeChannel(realtimeChannelRef.current);
      realtimeChannelRef.current = null;
    }
    await supabase.auth.signOut();
    setSession(null);
    setUsuario(null);
  };

  return (
    <AuthContext.Provider value={{ session, usuario, cargando, cerrarSesion, recargarUsuario }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);