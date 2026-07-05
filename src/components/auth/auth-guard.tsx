"use client";

import { useAuth } from "@/context/auth-context";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

interface AuthGuardProps {
  children: React.ReactNode;
}

const PUBLIC_PATHS = ['/login', '/signup', '/forgot-password', '/welcome'];

export function AuthGuard({ children }: AuthGuardProps) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const isPublic = PUBLIC_PATHS.includes(pathname);

  useEffect(() => {
    if (loading) return;

    if (!user && !isPublic) {
      router.replace('/login');
    } else if (user && (pathname === '/login' || pathname === '/signup')) {
      router.replace('/');
    }
  }, [user, loading, pathname, router, isPublic]);

  if (isPublic) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] w-full bg-[#0f172a] space-y-4">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-white border-t-transparent"></div>
        <p className="text-sm text-white/60">Sincronizando...</p>
      </div>
    );
  }

  if (!user && !isPublic) {
    return null;
  }

  return <>{children}</>;
}